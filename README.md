# CAD Scale Evidence

**Should an importer trust a scale inferred from two dimensions?** An 84 × 60 rectangle can represent an 8.4 m × 6 m plan. The controls imply 100 mm per drawing unit. A header declaring millimetres contradicts them. This example shows when to withhold a scale, how to explain the decision, and how another agent can replay retrieval of the relevant guidance.

A standalone [Knolo Challenge, lane 3](https://github.com/HiveForensics-AI/knolo-core/issues/294) pack with five original notes, synthetic measurements and a local checker. No CAD files, external model, account or registry service are needed at runtime. The checker accepts JSON measurements. It never parses or changes a drawing.

## Try it

Use Node.js 22.14 or later. The first command needs no packages.

```sh
node check/scale.mjs examples/unitless.json
npm ci --ignore-scripts --no-audit --no-fund
npm test
node tools/explain.mjs examples/unitless.json
```

Change only `insunits` from 0 to 4, as in [stale-header.json](examples/stale-header.json). Run `node tools/explain.mjs examples/stale-header.json`. Expect a null scale, a link to the relevant local receipt and exit 1. Exit 0 indicates a candidate or supported scale. Exit 2 indicates invalid input or a verification error. See the [input format and limits](check/README.md).

| Measurements | Decision | Millimetres per unit | Retrieved rule |
| --- | --- | ---: | --- |
| [Two directions, unspecified units](examples/unitless.json) | Inferred, confirm first | 100 | [Calibration](knowledge/calibration/SKILL.md) |
| [Same spans, code 4](examples/stale-header.json) | Conflict | Withheld | [Header](knowledge/header/SKILL.md) |
| [100 horizontally, 125 vertically](examples/stretch.json) | Conflict | Withheld | [Unequal stretching](knowledge/axis/SKILL.md) |
| [Two parallel spans, reversed](examples/reversed.json) | Insufficient | Withheld | [Directions](knowledge/direction/SKILL.md) |
| [Exactly 0.5% spread, code 14](examples/boundary.json) | Consistent | 100 | [Tolerance](knowledge/tolerance/SKILL.md) |

## Verify a single query

Use the installed CLI from the root. [Verification](evidence/unitless.verify.json) and [citation](evidence/unitless.cite.json) are included for this case and its four counterparts.

```sh
npx --offline knolo receipt verify evidence/unitless.receipt.json --pack evidence/skills.v5
npx --offline knolo receipt cite evidence/unitless.receipt.json --pack evidence/skills.v5
```

[Image pin](evidence/pin.json) for the Apache-2.0 release

```text
sha256     83168769e13401b15dee716d5a0d624a478797c20a320996b41dc491098b87d0
stateRoot  sha256-fedec0153805d7a723b22ff46c1da45de34e5c9fe91950d2269a8452a0d0e723
```

## Why verify the match as well as the file?

A valid citation about two parallel spans can still be the wrong explanation for a stale header. The reviewer runs all 20 wrong pairings between these five valid receipts and their cases. It rejects each wrong question. For the correct pairing it compares the retrieved object, source text, query plan, result and state root. It also checks an unrelated query and verifies that both CLI operations reject a changed image.

`npm run review` rebuilds the image from the five named files in a temporary home, compares every byte and mounts the pin using the read-only MCP server over stdio. It calls knolo_verify, knolo_search and knolo_get, exports fresh redacted receipts, and checks the included verify/cite outputs. No writes to the checkout are needed for review. `npm run build` deliberately regenerates evidence for authors. Fresh receipt timestamps and IDs can change, so a new bundle gets a new citation.

`tools/explain.mjs` reuses the shipped public queries for new local measurements. It returns rule references and a decision without raw coordinates or control names. A receipt establishes retrieval integrity. The geometry, choice of controls and resulting calculation require independent review. The 30° separation and 0.5% tolerance are example policy choices. This is a screening tool for uniform 2D scale, with no claim to detect every distortion.

## Provenance

The examples and notes are original, created with OpenAI assistance. No third-party drawing or private transcript is included. See [Apache-2.0](LICENSE). For the distinction between insertion metadata and a known reference length, consult Autodesk's [DXF header table](https://help.autodesk.com/cloudhelp/2024/ENU/AutoCAD-DXF/files/GUID-A85E8E67-27CD-4C59-BE61-4DC9FADBE74A.htm), [insertion units](https://help.autodesk.com/cloudhelp/2026/ENU/AutoCAD-Core/files/GUID-A58A87BB-482B-4042-A00A-EEF55A2B4FD8.htm) and [scale by reference](https://help.autodesk.com/cloudhelp/2025/ENU/AutoCAD-DidYouKnow/files/GUID-D988658E-0A92-4353-B614-6C30CF6281A2.htm). The workflow follows Knolo's [pack guide](https://github.com/HiveForensics-AI/knolo-core/blob/main/docs/guides/pack-share-mount.md) and [receipt guide](https://github.com/HiveForensics-AI/knolo-core/blob/main/docs/guides/receipt-bundle.md).
