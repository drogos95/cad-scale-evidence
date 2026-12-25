# Declared mismatch in DXF insertion metadata

Read $INSUNITS in the HEADER section, group 70. Record the raw code. Common conversions to millimetres per drawing unit are 1 → 25.4 (inch), 2 → 304.8 (international foot), 4 → 1, 5 → 10, 6 → 1000 and 14 → 100 (decimetre). Preserve 21 as a distinct US survey foot. Missing or zero leaves the scale open.

Insertion metadata guides block, image and reference placement. A stale declaration can coexist with internally consistent geometry. For example, 84 units spanning 8.4 m and 60 spanning 6 m both give 100 mm per unit. Code 4 would imply 1. Return conflict, withhold a factor and ask which export stage changed units. Never silently rewrite the header or multiply the scene. Check whether an importer already applied the conversion.
