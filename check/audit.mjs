// SPDX-License-Identifier: Apache-2.0
// Lengths in millimetres per unit. INSUNITS describes insertion metadata.
const surveyFoot = 1200000 / 3937;
const au = 149597870700000;
const insertionScale = [
  null, 25.4, 304.8, 1609344, 1, 10, 1000, 1e6,   // 0–7
  0.0000254, 0.0254, 914.4, 1e-7, 1e-6, 0.001,   // 8–13
  100, 1e4, 1e5, 1e12, au, 9.4607304725808e18,   // 14–19
  au * 648000 / Math.PI, surveyFoot, surveyFoot / 12,
  surveyFoot * 3, surveyFoot * 5280,               // 20–24
];
const lengths = { mm: 1, cm: 10, dm: 100, m: 1000, in: 25.4, ft: 304.8, yd: 914.4 };
const slack = 16 * Number.EPSILON;

function requireValid(condition, message) {
  if (!condition) throw new TypeError(message);
}

function record(value, allowed, path) {
  requireValid(value && typeof value === 'object' && !Array.isArray(value), path + ' must be an object');
  for (const key of Object.keys(value)) {
    requireValid(allowed.includes(key), path + ' has an unknown field ' + JSON.stringify(key));
  }
}

function gap(a, b) {
  const ratio = Math.max(a, b) / Math.min(a, b);
  const pct = (ratio - 1) * 100;
  requireValid(Number.isFinite(pct), 'Scale ratio exceeds numeric range');
  return pct;
}

// Ignore only floating-point rounding at the chosen boundary.
function exceeds(pct, tolerance) {
  return pct > tolerance + slack * (100 + tolerance);
}

function measure(c, i, ids, declared) {
  const path = 'controls[' + i + ']';
  record(c, ['id', 'from', 'to', 'known', 'unit'], path);
  requireValid(typeof c.id === 'string' && c.id.trim() && c.id === c.id.trim() && !ids.has(c.id),
    path + '.id must be a unique nonempty trimmed string');
  ids.add(c.id);
  for (const k of ['from', 'to']) {
    requireValid(Array.isArray(c[k]) && c[k].length === 2 && c[k].every(Number.isFinite),
      path + '.' + k + ' must be a finite [x,y] pair');
  }
  requireValid(typeof c.unit === 'string' && Object.hasOwn(lengths, c.unit),
    path + '.unit must be mm, cm, dm, m, in, ft or yd');
  requireValid(Number.isFinite(c.known) && c.known > 0, path + '.known must be a positive number');
  const dx = c.to[0] - c.from[0];
  const dy = c.to[1] - c.from[1];
  const drawingLength = Math.hypot(dx, dy);
  const knownMm = c.known * lengths[c.unit];
  const mmPerDrawingUnit = knownMm / drawingLength;
  requireValid(drawingLength > 0, path + ' has coincident endpoints');
  requireValid([drawingLength, knownMm, mmPerDrawingUnit].every(v => Number.isFinite(v) && v > 0),
    path + ' exceeds numeric range');
  const axis = dy === 0 ? 'x' : dx === 0 ? 'y' : 'oblique';
  const declaredGapPct = declared === null ? null : gap(mmPerDrawingUnit, declared);
  return {
    result: { id: c.id, axis, drawingLength, knownMm, mmPerDrawingUnit, declaredGapPct },
    ux: dx / drawingLength, uy: dy / drawingLength,
  };
}

function median(sorted) {
  const i = Math.floor(sorted.length / 2);
  if (sorted.length % 2) return sorted[i];
  return sorted[i - 1] + (sorted[i] - sorted[i - 1]) / 2;
}

export function audit(input) {
  record(input, ['insunits', 'controls', 'tolerancePct'], 'input');
  const { insunits, controls: raw, tolerancePct = 0.5 } = input;
  requireValid(insunits === undefined || (Number.isInteger(insunits) && insunits >= 0 && insunits <= 24),
    'insunits must be omitted or an integer from 0 to 24');
  requireValid(Number.isFinite(tolerancePct) && tolerancePct >= 0 && tolerancePct < 100,
    'tolerancePct must be a number from 0 up to, but excluding, 100');
  requireValid(Array.isArray(raw), 'controls must be an array');
  const declared = insertionScale[insunits ?? 0];
  const ids = new Set();
  const measured = raw.map((c, i) => measure(c, i, ids, declared));
  const controls = measured.map(m => m.result);
  const scales = controls.map(c => c.mmPerDrawingUnit).sort((a, b) => a - b);
  const controlSpreadPct = scales.length ? gap(scales[0], scales.at(-1)) : null;
  const findings = [];
  const add = (code, message) => findings.push({ code, message });
  const mismatch = controls.filter(c => c.declaredGapPct !== null && exceeds(c.declaredGapPct, tolerancePct));
  const conflicting = controlSpreadPct !== null && exceeds(controlSpreadPct, tolerancePct);
  let independentPair = null;
  let axisConflict = false;
  for (let i = 0; i < measured.length; i++) {
    const a = measured[i];
    for (let j = i + 1; j < measured.length; j++) {
      const b = measured[j];
      if (!independentPair && Math.abs(a.ux * b.uy - a.uy * b.ux) >= 0.5 - slack) {
        independentPair = [a.result.id, b.result.id];
      }
      if (conflicting && a.result.axis !== b.result.axis &&
          a.result.axis !== 'oblique' && b.result.axis !== 'oblique' &&
          exceeds(gap(a.result.mmPerDrawingUnit, b.result.mmPerDrawingUnit), tolerancePct)) {
        axisConflict = true;
      }
    }
  }
  if (mismatch.length) {
    add('DECLARED_MISMATCH', 'Check the insertion units against ' + mismatch.map(c => c.id).join(', ') + '.');
  }
  if (conflicting) add('CONTROL_CONFLICT', 'Control scales disagree. Check the measured spans before choosing any scale.');
  if (axisConflict) add('AXIS_CONFLICT', 'X and Y spans disagree. Check for unequal stretching or a wrong reference.');
  if (!controls.length) add('NO_CONTROLS', 'Measure two known lengths in different directions.');
  else if (!independentPair) add('NEED_SECOND_DIRECTION', 'Measure another known span at least 30 degrees from an existing span.');

  let status = 'insufficient';
  let mmPerDrawingUnit = null;
  if (conflicting || mismatch.length) {
    status = 'conflict';
  } else if (independentPair) {
    if (declared === null) {
      status = 'inferred';
      mmPerDrawingUnit = median(scales);
      add('INFERRED_SCALE', 'The controls support this candidate scale. Confirm it before use.');
    } else {
      status = 'consistent';
      mmPerDrawingUnit = declared;
      add('CONSISTENT_SCALE', 'The measured spans agree with the declared insertion scale within tolerance.');
    }
  }
  return {
    status, mmPerDrawingUnit, insunits: insunits ?? null, declaredMmPerDrawingUnit: declared,
    tolerancePct, controlSpreadPct, independentPair, controls, findings,
  };
}
