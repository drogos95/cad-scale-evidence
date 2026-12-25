# Check a candidate CAD scale

Two measured spans can expose a scale error before an import. This offline tool reads a JSON description of independent model-space measurements. It never opens a drawing or edits geometry.

From the project root with Node.js 20 or later, run the following commands. No installation is needed.

```sh
node --test check/scale.test.mjs
node check/scale.mjs - <<'JSON'
{
  "insunits": 0,
  "controls": [
    {"id": "width", "from": [0,0], "to": [8,0], "known": 8000, "unit": "mm"},
    {"id": "depth", "from": [0,0], "to": [0,6], "known": 6, "unit": "m"}
  ]
}
JSON
```

The two references agree at 1,000 mm per drawing unit. Change the depth to 6.6 m and the result becomes a conflict. Both ratios remain visible in the report. To read a file, replace `-` with its path and omit the here-document.

## Input and decision

- Copy the DXF `$INSUNITS` integer into `insunits` when available. Omit the field for a missing header. Value 0 means unspecified. Codes 1 through 24 use the [Autodesk insertion units table](https://help.autodesk.com/cloudhelp/2026/ENU/AutoCAD-Core/files/GUID-A58A87BB-482B-4042-A00A-EEF55A2B4FD8.htm). The [US survey foot](https://www.nist.gov/pml/us-surveyfoot/revised-unit-conversion-factors) has a different conversion from the international foot.
- Provide a `controls` array of spans in one coordinate frame. Each needs a unique string `id`, two distinct 2D points and a positive real-world length `known` in `mm`, `cm`, `dm`, `m`, `in`, `ft` or `yd`. A printed sheet ratio or a label derived from the drawing itself gives no independent evidence.
- Divide each known length in mm by the Euclidean distance between the endpoints. Compare the extremes of those ratios, then each ratio with the declared scale. In both comparisons, the gap in percent is `100 × (larger / smaller − 1)`. The optional `tolerancePct` defaults to 0.5 and accepts values from 0 up to 100 exclusive. Equality passes, allowing floating-point rounding.
- Any failed comparison takes priority over missing evidence. Otherwise, require two spans whose smaller undirected angle is at least 30°. Reversing a span adds no evidence. This threshold and the default tolerance are local review choices.

| Status | Meaning of top-level `mmPerDrawingUnit` | Exit |
| --- | --- | --- |
| `consistent` | Exact declared factor, supported by the controls | 0 |
| `inferred` | Median of the measured factors, pending confirmation | 0 |
| `conflict` | Null. Resolve the inconsistent evidence first. | 1 |
| `insufficient` | Null. Supply more directions or references. | 1 |

A JSON error on stderr and exit 2 indicate invalid input or a read error. Reports go to stdout. For library use, import `audit` from `./check/audit.mjs`. It returns the report or throws on invalid input.

The tool compares small sets of control spans pairwise. The special `AXIS_CONFLICT` finding identifies disagreement between exactly horizontal and vertical spans. Oblique spans still count toward the overall comparison. Agreement supports a uniform scale hypothesis only at the sampled spans. It cannot rule out shear, distortion elsewhere, a shared reference error or precision loss in the supplied coordinates.
