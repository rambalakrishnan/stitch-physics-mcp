# Tool Reference

Four MCP tools are exposed. Every tool returns either:

- a success payload serialized as pretty JSON in a `text` content block; or
- `isError: true` with a JSON `ToolError`:

```json
{
  "code": "IMPOSSIBLE_GEOMETRY",
  "message": "Human-readable explanation",
  "details": []
}
```

`ToolError.code` is one of `INVALID_INPUT`, `IMPOSSIBLE_GEOMETRY`, `UNKNOWN_STITCH`, `INVALID_GRID`, or `FIBER_SUM_INVALID`. Zod input validation runs before the tool body and rejects malformed arguments at the MCP protocol layer.

All tool functions are pure and exported from `src/tools/*`; `src/server.ts` only registers them on an `McpServer`.

---

## 1. `crochet_garment_and_sock_calculator`

Input is `{ "project": <discriminated union by "kind"> }`. Units are converted through centimeters internally; outputs are returned in the project's `unit`.

Common building blocks:

```json
{
  "gauge": {
    "stitches": 24, "rows": 22,
    "swatchWidth": 4, "swatchHeight": 4,
    "unit": "in", "blocked": true
  }
}
```

- `terminology`: `"US"` or `"UK"` (affects generated stitch labels and border notes).
- `cycWeight`: CYC yarn weight category 0–7 (used for yarn-density estimates).
- `repeat`: `{ "kind": "none" }` or `{ "kind": "multiple", "multiple": 8, "addExtra": 0 }`.
- `safetyBufferPercent`: 0–50 yarn buffer.

### 1a. Sock — `project.kind = "sock"`

| Field | Type | Notes |
| --- | --- | --- |
| `footCircumference` | number > 0 | Widest ball-of-foot circumference. |
| `footLength` | number > 0 | Back of heel to tip of longest toe. |
| `legHeight`, `cuffHeight` | number >= 0 | Leg above heel and ribbed cuff height. |
| `direction` | `"toe_up"` \| `"cuff_down"` | `toe_up` recommended for try-on; visible in guidance. |
| `heelStyle` | `"short_row"` \| `"heel_flap_and_gusset"` | Short-row preserves instep colorwork; flap+gusset fits higher insteps. |
| `fabricType` | `"elastic_blo_ribbing"` \| `"hdc_or_dc_rounds"` \| `"dense_sc_or_colorwork"` | Selects negative ease (10%, 7%, 3% recommended) and density multiplier (1.1, 1.05, 1.35). |
| `negativeEaseSpec` | `{ "kind": "recommended" }` \| `{ "kind": "custom", "percent": 0..25 }` | Negative ease applied to foot circumference. |
| `targetToeLengthSpec` | `{ "kind": "auto" }` \| `{ "kind": "custom", "length": >0 }` | Auto targets 20% of foot length clamped to 3.8–6.0 cm. |
| `repeat` | see above | Sock rounds round to a multiple of `lcm(multiple, 2)` and at least 24 stitches; non-zero `addExtra` triggers a warning. |

Computed behavior:

- Target circumference = `footCircumference × (1 − ease/100)`; total stitches = rounded, even, repeat-compatible; `instepStitches = soleStitches = total/2`.
- Toe: starts at roughly 28% of total (clamped 8–24) adjusted so `(total − toeStart) % 4 == 0`; each shaping round changes 4 stitches. Chooses 0/1/2 plain rounds between shaping rounds to land closest to the target toe length.
- Short-row heel: heel stitches = half the total; center ≈ 1/3 with matching parity; `shortRowTurnsPerSide = (heelStitches − centerStitches) / 2`; total heel rows = `2 × turnsPerSide`.
- Flap-and-gusset heel: flap rows from 25% of foot circumference (min 6) at row gauge; heel turn split `side / center / side`; gusset pickups = `round(flapDepthCm × stsPerCm)` per side (min 4); decreases 2 stitches per decrease round, worked every 1 or 2 rounds based on row gauge (`rowsPerCm >= 2.2` → every 2nd round). Longitudinal budget warns if heel + gusset + toe exceed foot length.
- Yarn estimate is for a **pair** using CYC midpoint density × fabric multiplier + buffer.

Output `SockCalculation`:

- Scalars: `terminology`, `unit`, `direction`, `heelStyle`, `negativeEasePercentUsed`, `totalCircumferenceStitches`, `instepStitches`, `soleStitches`, `achievedCircumference`, `targetCircumferenceWithEase`, `cuffRounds`, `legRounds`, `straightFootRounds`, `straightFootLength`.
- `toePlan`: `toeStartStitches`, `shapingRoundsCount`, `stitchesChangedPerShapingRound` (always `4`), `plainRoundsBetweenShape`, `totalToeRounds`, `achievedToeLength`, `summary`.
- `heelPlan` (discriminated by `style`):
  - `short_row`: `heelStitches`, `centerStitches`, `shortRowTurnsPerSide`, `totalHeelRows`, `heelDepth`, `summary`.
  - `heel_flap_and_gusset`: `heelFlapStitches`, `heelFlapRows`, `heelFlapDepth`, `heelTurnSideStitches`, `heelTurnCenterStitches`, `gussetPickupsPerSide`, `gussetPeakTotalStitches`, `gussetDecreaseRounds`, `decreaseEveryNRounds`, `gussetTotalRounds`, `gussetLength`, `summary`.
- `longitudinalBudgetCheck`: `heelContribution`, `gussetContribution`, `straightFootContribution`, `toeContribution`, `sumLength`, `targetFootLength`.
- `estimatedPairYarn`: `lengthMeters`, `lengthYards`, `withBufferMeters`, `withBufferYards`, `note`.
- `warnings`: array of strings (unblocked gauge, tight dense ease, bulky yarn, toe-up flap heel, non-zero repeat offset, negative straight-foot budget).

Example call (abridged):

```json
{
  "project": {
    "kind": "sock",
    "terminology": "US",
    "unit": "in",
    "gauge": { "stitches": 24, "rows": 22, "swatchWidth": 4, "swatchHeight": 4, "unit": "in", "blocked": true },
    "footCircumference": 8.5,
    "footLength": 9.5,
    "legHeight": 5,
    "cuffHeight": 1.5,
    "direction": "toe_up",
    "heelStyle": "short_row",
    "fabricType": "dense_sc_or_colorwork",
    "negativeEaseSpec": { "kind": "recommended" },
    "targetToeLengthSpec": { "kind": "auto" },
    "repeat": { "kind": "multiple", "multiple": 8, "addExtra": 0 },
    "cycWeight": 1,
    "safetyBufferPercent": 15
  }
}
```

### 1b. Top-down raglan sweater — `project.kind = "raglan_sweater"`

| Field | Type | Notes |
| --- | --- | --- |
| `chestCircumference` | number > 0 | Body chest measurement. |
| `positiveEase` | -10..40 | Added to chest; 0 fitted, 2–6 in relaxed. |
| `neckCircumference`, `upperArmCircumference`, `wristCircumference` | number > 0 | Targets. |
| `yokeDepth` | number > 0 | Neck edge to underarm separation. |
| `bodyLengthFromUnderarm`, `sleeveLengthFromUnderarm` | number > 0 | After separation. |
| `cuffDepth` | number >= 0 | Sleeve cuff rounds. |
| `cornerStsPerCorner` | 1 \| 2 | Raglan spine stitches per corner. |
| `increasesPerCornerPerIncreaseRound` | 1 \| 2 | 2 = standard +8 sts/increase round. |
| `underarmChainSpec` | `{ "kind": "auto" }` \| `{ "kind": "custom", "chainsPerUnderarm": 0..40 }` | Auto defaults to ~5% of target body stitches clamped 4–18. |

Computed behavior:

- Starts with `round(neckCm × stsPerCm)` stitches made even after subtracting `4 × cornerStsPerCorner`; split 33% front / 33% back / 17% per sleeve with a minimum sleeve of 2 and front/back rebalanced so the sum check holds.
- Increase rounds = smallest count whose front+back approaches target body stitches minus underarm chains; capped by yoke rounds (`round(yokeDepth × rowsPerCm)`), with any remainder inserted as plain yoke rounds and warned.
- Body at separation = front + back + all corners + both underarm chains; sleeve at separation = sleeve + one underarm chain. Achieved circumferences converted back to the project unit and compared to targets (warnings for tight/wide upper arm).
- Sleeve taper decreases 2 stitches per taper round across the non-cuff sleeve; reports spacing and leftover stitch note.
- Yarn estimate from approximate surface area (yoke frustum + body cylinder + 2 tapered sleeves) × CYC midpoint × 1.08 + buffer.

Output `RaglanSweaterCalculation`: `terminology`, `unit`, `neckStartingStitches`, `initialSplit` (`front`, `back`, `leftSleeve`, `rightSleeve`, `cornerStsTotal`, `sumCheck`), `yokeIncreaseRounds`, `yokeTotalRounds`, `plainYokeRoundsInserted`, `preSeparationSplit` (`front`, `back`, `leftSleeve`, `rightSleeve`, `cornerStsTotal`, `totalBeforeSplit`), `underarmChainsPerSide`, `bodyStitchesAtSeparation`, `achievedBodyCircumference`, `targetBodyCircumference`, `sleeveStitchesAtSeparation`, `achievedUpperArmCircumference`, `targetUpperArmCircumference`, `wristStitches`, `bodyRoundsAfterUnderarm`, `sleeveTotalRoundsAfterUnderarm`, `sleeveCuffRounds`, `sleeveTaper` (`decreasesNeeded`, `decreaseRoundsCount`, `everyNRounds`, `summary`), `estimatedGarmentYarn`, `warnings`.

### 1c. Blanket — `project.kind = "blanket"`

| Field | Type | Notes |
| --- | --- | --- |
| `targetWidth`, `targetLength` | number > 0 | Finished outer dimensions. |
| `borderWidthPerSide` | number >= 0 | Border width on each side; inner panel = target − 2×border. Returns `IMPOSSIBLE_GEOMETRY` if inner panel ≤ 0. |
| `turningChainCount` | int 0..6 | Turning chains at row ends (1 sc, 2 hdc, 3 dc). |
| `turningChainCountsAsStitch` | boolean | Foundation chains to work = stitches + (count − 1) if counted, else stitches + count. |
| `repeat` | see above | Foundation stitches rounded to `k × multiple + addExtra`. |
| `yarnPackSpec` | `{ "kind": "none" }` \| `{ "kind": "provided", "lengthPerSkein": >0, "lengthUnit": "yd"\|"m", "gramsPerSkein": >0 }` | When provided, adds skein and gram estimates. |

Output `BlanketCalculation`: `terminology`, `unit`, `innerPanelWidth`, `innerPanelLength`, `foundationStitches`, `foundationChainsToWork`, `achievedInnerWidth`, `achievedTotalWidth`, `innerRows`, `achievedInnerLength`, `achievedTotalLength`, `borderNote`, `estimatedYarn` (`lengthMeters`, `lengthYards`, `withBufferMeters`, `withBufferYards`, `skeinsNeeded`, `totalGramsEstimate`, `note`), `warnings`.

### 1d. Even shaping — `project.kind = "even_shaping"`

| Field | Type | Notes |
| --- | --- | --- |
| `terminology` | `"US"` \| `"UK"` | Selects `inc` / `dec` wording (`dec2`). |
| `stitchName` | string 1–32 | Plain stitch worked between shaping ops (e.g. `sc`, `hdc`, `dc`, `tr`). |
| `currentStitches` | int 2..2000 | Base stitches available. |
| `targetStitches` | int 1..4000 | Desired produced stitches. |
| `workMode` | `"round"` \| `"row"` | Used in error/explanation text. |

Behavior: Bresenham-style distribution of 2-stitch increases (+1 per op, consumes 1) or decreases (−1 per op, consumes 2). Returns `IMPOSSIBLE_GEOMETRY` when increases exceed `currentStitches` or decreases require more than `currentStitches / 2`. When equal, returns a single plain segment.

Output: `{ "kind": "even_shaping", "shaping": EvenShapingInstruction }` where `EvenShapingInstruction` has `actionType` (`"increase"` \| `"decrease"`), `currentStitches`, `targetStitches`, `deltaCount`, `plainSegmentLengths` (array of plain stitches before each shaping op), `summary`, `expandedPattern` (run-grouped shorthand such as `5 sc, inc (2 sts in next st), [2 sc, inc (2 sts in next st)] × 3 (64 sts)`), `auditConsumed`, `auditProduced`. Invariant: `auditConsumed === currentStitches` and `auditProduced === targetStitches`.

---

## 2. `verify_crochet_row_math`

Audits a row-by-row pattern using exact per-stitch signatures.

Input:

| Field | Type | Notes |
| --- | --- | --- |
| `terminology` | `"US"` \| `"UK"` | Enables non-fatal mix-up warnings (`sc` in UK, `htr` in US). |
| `startingStitches` | int 0..5000 | Live stitches before row 1; 0 for foundation chain or magic ring. |
| `customStitches` | array (max 50) | `{ canonicalName, consumed, produced, note }`; overrides/adds to the built-in table. |
| `rows` | array (1..300) | Each row: `rowId`, `mode`, `side`, `turnChain`, `ops`, `repeatRow`, `claimedProducedStitches` (int \| null). |

Row modes: `foundation`, `flat_turn`, `spiral_round`, `joined_round`, `turned_round`, `short_row`.

Sides: `RS`, `WS`, `round`, `foundation`. Flips RS/WS between consecutive `flat_turn`/`turned_round` rows and warns when a row repeats the previous side or uses a non-side label in a turning mode.

Turn chain variants:

- `{ "kind": "none" }`
- `{ "kind": "not_counted", "chainCount": 1..6 }` — consumes and produces 0.
- `{ "kind": "counted_as_stitch", "producedStitches": 1..4, "skipsFirstBaseStitch": boolean }` — adds `producedStitches`; consumes 1 base stitch when `skipsFirstBaseStitch` is true (the chain replaces stitch #1), otherwise 0 (base stitch #1 must be listed as `sk` in ops).

Ops:

```json
{ "kind": "stitch", "name": "dc", "count": 10 }
{ "kind": "group", "repeat": 6, "ops": [ { "kind": "stitch", "name": "sc", "count": 1 }, { "kind": "stitch", "name": "inc", "count": 1 } ] }
```

Stitch names are normalized (trim, lowercase, whitespace → `_`). Built-in signatures include basic stitches (`sc`, `hdc`, `dc`, `tr`, `dtr`, `sl_st`, `ch`, `sk`, `miss`, …), shaping (`inc` 1→2, `inc3` 1→3, `dec` 2→1, `dec3` 3→1, `sc2tog`, `dc3tog`, …), specific increases/decreases, shells/V-stitches, counted/uncounted corners, mosaic primitives, and join variants (`sl_st_join`, `ss_join`: 1→0). Unknown names return `UNKNOWN_STITCH`.

Engine semantics:

1. Simulate `repeatRow` identical passes of each row.
2. For every pass, check consumed vs currently available base stitches:
   - `foundation` rows are exempt from consumption checks.
   - `CONSUMED_EXCEEDS_AVAILABLE` if consumed > available.
   - `UNCONSUMED_STITCHES_LEFT` if consumed < available and mode is not `short_row`.
3. Compare produced vs `claimedProducedStitches` when non-null: `CLAIMED_COUNT_MISMATCH`.
4. `warnings` may include `TERMINOLOGY_AMBIGUITY` and `SIDE_PARITY_WARNING`.
5. After each pass, the next row's available stitches = that pass's produced count.

Output:

- `status: "valid"` with `totalSimulatedRows`, `finalStitchCount`, `warnings`, `audit`; or
- `status: "mismatch"` with `totalSimulatedRows`, `finalStitchCount`, `issues`, `warnings`, `audit`.

Each `audit` entry: `rowId`, `iteration`, `mode`, `side`, `baseStitchesAvailable`, `consumedFromBase`, `producedStitches`, `claimedProducedStitches`, `leftoverBaseStitches`, `status` (`"ok"` \| `"mismatch"`). Each issue/warning: `rowId`, `iteration`, `kind`, `message`.

---

## 3. `render_crochet_chart`

Validates a rectangular grid and renders a self-contained SVG plus 1:1 written instructions.

Input:

| Field | Type | Notes |
| --- | --- | --- |
| `title` | string 1..80 | Escaped in SVG. |
| `technique` | `"tapestry"` \| `"mosaic"` \| `"c2c"` \| `"filet"` \| `"striped_colorwork"` | Displayed in SVG title only. |
| `legend` | array 1..16 | `{ symbol (exactly 1 character), label, hexColor (#RRGGBB) }`; duplicate or unknown symbols error. |
| `gridRowsTopToBottom` | array 1..160 of strings 1..160 | Visual top-to-bottom rows; row 1 is the bottom row. All rows must have equal character length and only legend symbols. |
| `direction` | discriminated union by `kind` | See below. |
| `cellSizePx` | int 12..48 | Cell height in pixels; cell width = `cellSizePx × aspect`. |
| `cellAspectRatioWidthToHeight` | 0.5..1.5 | 1.0 square; ~0.8–0.9 tall stitches; ~1.1–1.2 wide sc. |
| `metersPerStitchSpec` | `{ "kind": "none" }` \| `{ "kind": "provided", "metersPerCell": >0, "lengthUnit": "m" \| "yd" }` | Per-color yarn length estimate. |

Direction variants:

- `{ "kind": "flat_alternating", "firstRowSide": "RS"|"WS", "rsReadDirection": "right_to_left"|"left_to_right" }` — alternating sides; WS reads opposite to RS.
- `{ "kind": "in_the_round", "readDirection": "right_to_left"|"left_to_right" }` — every row same direction.
- `{ "kind": "overlay_mosaic_rs_only", "readDirection": ... }` — each row labeled RS-only with alternating color rows.
- `{ "kind": "c2c_diagonal", "firstSquareCorner": "bottom_right"|"bottom_left" }` — emits diagonal passes with Increase/Transition/Decrease phase, alternating arrow, tile count, and run-length encoded colors.

Written instructions:

- Row mode: `Row N (<side label>, <arrow>, <width> sts): <count> <symbol> (<label>), ...` where row 1 is the bottom grid row and reading order follows the direction rules.
- C2C mode: `Diag D (<phase>, <arrow>, <tiles> tile(s)): ...`.

SVG output:

- Fixed white background, title, grid cells filled with legend hex colors, contrast-checked symbol text (`#111111` or `#FFFFFF` by relative luminance), row numbers on each row's starting edge, column numbers every 5 plus edges, bold 5/10-stitch guide lines counted from bottom-right, legend with per-color counts.
- Every cell is emitted; `colorSumCheck` equals `width × height` whenever symbols are valid.

Output `RenderChartOutput`: `title`, `technique`, `widthCols`, `heightRows`, `totalCells`, `svg`, `writtenInstructions`, `colorTotals` (per legend symbol: `symbol`, `label`, `hexColor`, `stitchCount`, `percentOfChart`, `estimatedLength` \| null, `estimatedLengthUnit` \| null), `colorSumCheck`.

Errors: `INVALID_GRID` for empty grid, non-rectangular rows, unknown symbols, duplicate legend symbols. (Legend hex format and symbol length are enforced by the Zod schema before execution.)

---

## 4. `check_crochet_yarn_substitution`

Input:

| Field | Type | Notes |
| --- | --- | --- |
| `projectType` | `"sock"` \| `"garment"` \| `"blanket"` \| `"accessory"` \| `"amigurumi"` | Selects project-specific advisories. |
| `originalYarn`, `substituteYarn` | `YarnSpec` | See below. |
| `originalSkeinsNeeded` | number > 0 | Pattern quantity. |
| `safetyBufferPercent` | 0..40 | Added to required length/weight. |
| `preferMachineWashable` | boolean | Adds care warning when substitute has ≥ 20% non-superwash animal fiber. |

`YarnSpec`:

- `name` (1..80)
- `cycWeight` 0–7
- `lengthPerSkein` > 0, `lengthUnit` `"yd"` \| `"m"`, `gramsPerSkein` > 0
- `plyConstruction`: `"multi_ply_tight"` \| `"multi_ply_soft"` \| `"singles"` \| `"chainette"` \| `"chenille"`
- `fibers`: 1..8 entries `{ "fiber": <enum>, "percent": >0..100 }`; fiber enum covers non-superwash wool, superwash wool, merino, nylon/polyamide, acrylic, cotton, mercerized cotton, linen, bamboo/viscose, alpaca, silk, mohair, polyester chenille. Each yarn's percentages must sum to 98–102% or the tool returns `FIBER_SUM_INVALID`.
- `gaugeSpec`: `{ "kind": "none" }` or `{ "kind": "provided", "gauge": <Gauge> }`.

Computed outputs and checks:

- Grist: `originalGristMetersPerGram`, `originalGristYardsPerGram`, `substituteGristMetersPerGram`, `substituteGristYardsPerGram`, `gristDifferencePercent`, `cycCategoryDelta`.
  - |grist difference| > 35% → critical; > 15% → warning; otherwise info.
  - |CYC delta| ≥ 2 → critical.
- Project-specific findings (severity `info` \| `warning` \| `critical`; topics `weight_grist`, `fiber_stretch`, `drape_growth`, `durability`, `care`, `ply_definition`, `gauge`):
  - **sock**: low nylon with ≥ 50% wool → durability warning; ≥ 50% plant fiber → critical stretch warning; low wool/plant/nylon combination → warning; `singles`/`chenille` → critical durability warning.
  - **garment**: substitute high-growth fiber ≥ 40% while original < 25% → drape/growth warning; wool ≥ 60% → plant ≥ 60% → drape warning.
  - **blanket**: plant ≥ 70% while original wool ≥ 50% → weight/drape warning.
  - **amigurumi**: chenille substitute against tight multi-ply original → ply/topology warning.
  - **care**: machine-washable preference with non-superwash wool/merino/alpaca/mohair ≥ 20% → warning.
  - **gauge**: when both yarns supply gauge, computes `widthStitchCountMultiplier = subStsPerCm / origStsPerCm` and `lengthRowCountMultiplier = subRowsPerCm / origRowsPerCm`; warns when either differs from 1 by more than 8%.
- Skein math:
  - `totalMetersRequired = originalMetersPerSkein × originalSkeinsNeeded`
  - `totalMetersWithBuffer = required × (1 + buffer/100)`
  - `substituteSkeinsByLength = ceil(totalMetersWithBuffer / substituteMetersPerSkein)` (used as the recommendation)
  - `substituteSkeinsByWeightMatch = ceil(original total grams × (1+buffer) / substitute gramsPerSkein)`
- Verdict: ≥ 2 critical → `poor_match`; exactly 1 critical → `caution_fiber_or_weight_mismatch`; ≥ 1 warning → `usable_with_swatch_adjustment`; otherwise `great_match`.

Output `YarnSubstitutionOutput`:

- `overallVerdict`, the four grist values, `gristDifferencePercent`, `cycCategoryDelta`.
- `totalMetersRequired`, `totalYardsRequired`, `totalMetersWithBuffer`, `totalYardsWithBuffer`.
- `substituteSkeinsByLength`, `substituteSkeinsByWeightMatch`, `recommendedSubstituteSkeins`.
- `gaugeScaling`: `{ "kind": "unavailable", "note": ... }` or `{ "kind": "computed", "widthStitchCountMultiplier", "lengthRowCountMultiplier", "note" }`.
- `findings`: array of `{ severity, topic, message }`.
