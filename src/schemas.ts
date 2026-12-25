import * as z from "zod/v4";

export const LengthUnitSchema = z.enum(["in", "cm"]);
export const YarnLengthUnitSchema = z.enum(["yd", "m"]);
export const CrochetTerminologySchema = z.enum(["US", "UK"]);
export const CycWeightSchema = z.union([
  z.literal(0),
  z.literal(1),
  z.literal(2),
  z.literal(3),
  z.literal(4),
  z.literal(5),
  z.literal(6),
  z.literal(7),
]);

export const GaugeSchema = z.object({
  stitches: z.number().positive().finite().describe("Stitches measured across swatchWidth"),
  rows: z.number().positive().finite().describe("Rows or rounds measured across swatchHeight"),
  swatchWidth: z.number().positive().finite().describe("Swatch width (commonly 4 in or 10 cm)"),
  swatchHeight: z.number().positive().finite().describe("Swatch height (commonly 4 in or 10 cm)"),
  unit: LengthUnitSchema,
  blocked: z.boolean().describe("True if gauge was measured after blocking/washing"),
});

export const RepeatConstraintSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("none") }),
  z.object({
    kind: z.literal("multiple"),
    multiple: z.number().int().min(1).max(200).describe("Stitch repeat multiple, e.g., 8 for an 8-stitch pattern"),
    addExtra: z.number().int().min(0).max(100).describe("Constant extra stitches added to multiple (0 for rounds)"),
  }),
]);

// ---------- Tool 1: Garment, Sock, Blanket & Even-Shaping Calculator ----------

export const SockProjectSchema = z.object({
  kind: z.literal("sock"),
  terminology: CrochetTerminologySchema,
  unit: LengthUnitSchema,
  gauge: GaugeSchema,
  footCircumference: z.number().positive().finite().describe("Widest ball-of-foot circumference"),
  footLength: z.number().positive().finite().describe("Back of heel to tip of longest toe"),
  legHeight: z.number().min(0).finite().describe("Length from top of heel flap/turn up to cuff start"),
  cuffHeight: z.number().min(0).finite().describe("Ribbed cuff height"),
  direction: z.enum(["toe_up", "cuff_down"]).describe("toe_up is recommended for crochet so length can be tried on"),
  heelStyle: z.enum(["short_row", "heel_flap_and_gusset"]).describe("short_row preserves unbroken instep colorwork; heel_flap_and_gusset fits higher insteps better"),
  fabricType: z
    .enum(["elastic_blo_ribbing", "hdc_or_dc_rounds", "dense_sc_or_colorwork"])
    .describe("Controls recommended negative ease and crochet stretch warnings"),
  negativeEaseSpec: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("recommended") }),
    z.object({
      kind: z.literal("custom"),
      percent: z.number().min(0).max(25).describe("Negative ease percentage (0-25). Crochet usually needs 3-10%"),
    }),
  ]),
  targetToeLengthSpec: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("auto") }),
    z.object({ kind: z.literal("custom"), length: z.number().positive().finite() }),
  ]),
  repeat: RepeatConstraintSchema,
  cycWeight: CycWeightSchema,
  safetyBufferPercent: z.number().min(0).max(50).describe("Yardage safety buffer percentage (15 recommended)"),
});

export const RaglanSweaterProjectSchema = z.object({
  kind: z.literal("raglan_sweater"),
  terminology: CrochetTerminologySchema,
  unit: LengthUnitSchema,
  gauge: GaugeSchema,
  chestCircumference: z.number().positive().finite(),
  positiveEase: z.number().min(-10).max(40).finite().describe("Positive ease added to chest circumference (0 for fitted, 2-6 in / 5-15 cm for relaxed)"),
  neckCircumference: z.number().positive().finite(),
  upperArmCircumference: z.number().positive().finite(),
  wristCircumference: z.number().positive().finite(),
  yokeDepth: z.number().positive().finite().describe("Vertical depth from neckline edge to underarm separation"),
  bodyLengthFromUnderarm: z.number().positive().finite(),
  sleeveLengthFromUnderarm: z.number().positive().finite(),
  cuffDepth: z.number().min(0).finite(),
  cornerStsPerCorner: z.union([z.literal(1), z.literal(2)]).describe("Corner spine stitches per raglan seam (exclude ch-2 space if not counted as live post)"),
  increasesPerCornerPerIncreaseRound: z.union([z.literal(1), z.literal(2)]).describe("Stitches added per corner per increase round (2 = +8 sts/rnd standard raglan)"),
  underarmChainSpec: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("auto") }),
    z.object({ kind: z.literal("custom"), chainsPerUnderarm: z.number().int().min(0).max(40) }),
  ]),
  cycWeight: CycWeightSchema,
  safetyBufferPercent: z.number().min(0).max(50),
});

export const BlanketProjectSchema = z.object({
  kind: z.literal("blanket"),
  terminology: CrochetTerminologySchema,
  unit: LengthUnitSchema,
  gauge: GaugeSchema,
  targetWidth: z.number().positive().finite(),
  targetLength: z.number().positive().finite(),
  borderWidthPerSide: z.number().min(0).finite(),
  turningChainCount: z.number().int().min(0).max(6).describe("Turning chains used at row ends (e.g., 1 for sc, 2 for hdc, 3 for dc)"),
  turningChainCountsAsStitch: z.boolean(),
  repeat: RepeatConstraintSchema,
  cycWeight: CycWeightSchema,
  yarnPackSpec: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("none") }),
    z.object({
      kind: z.literal("provided"),
      lengthPerSkein: z.number().positive().finite(),
      lengthUnit: YarnLengthUnitSchema,
      gramsPerSkein: z.number().positive().finite(),
    }),
  ]),
  safetyBufferPercent: z.number().min(0).max(50),
});

export const EvenShapingProjectSchema = z.object({
  kind: z.literal("even_shaping"),
  terminology: CrochetTerminologySchema,
  stitchName: z.string().min(1).max(32).describe("Plain stitch abbreviation, e.g., sc, hdc, dc, tr"),
  currentStitches: z.number().int().min(2).max(2000),
  targetStitches: z.number().int().min(1).max(4000),
  workMode: z.enum(["round", "row"]),
});

export const GarmentCalculatorInputSchema = z.object({
  project: z.discriminatedUnion("kind", [
    SockProjectSchema,
    RaglanSweaterProjectSchema,
    BlanketProjectSchema,
    EvenShapingProjectSchema,
  ]),
});

// ---------- Tool 2: Row-by-Row Crochet Math Verifier ----------

export const CustomStitchSchema = z.object({
  canonicalName: z.string().min(1).max(48),
  consumed: z.number().int().min(0).max(50),
  produced: z.number().int().min(0).max(50),
  note: z.string().max(160),
});

export const OpTokenSchema = z.object({
  kind: z.literal("stitch"),
  name: z.string().min(1).max(48).describe("Stitch key, e.g., sc, hdc, dc, inc, dec, sc2tog, dc_inc, ch, sk, sl_st_join"),
  count: z.number().int().min(1).max(1000),
});

export const OpGroupSchema = z.object({
  kind: z.literal("group"),
  repeat: z.number().int().min(1).max(500),
  ops: z.array(OpTokenSchema).min(1).max(60),
});

export const RowOpSchema = z.discriminatedUnion("kind", [OpTokenSchema, OpGroupSchema]);

export const TurnChainSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("none") }),
  z.object({
    kind: z.literal("not_counted"),
    chainCount: z.number().int().min(1).max(6),
  }),
  z.object({
    kind: z.literal("counted_as_stitch"),
    producedStitches: z.number().int().min(1).max(4),
    skipsFirstBaseStitch: z
      .boolean()
      .describe("True when the turning chain replaces stitch #1 so it consumes 1 base stitch; false if base stitch #1 is already listed as sk in ops"),
  }),
]);

export const RowSideSchema = z.enum(["RS", "WS", "round", "foundation"]);

export const CrochetRowSchema = z.object({
  rowId: z.string().min(1).max(40),
  mode: z.enum(["foundation", "flat_turn", "spiral_round", "joined_round", "turned_round", "short_row"]),
  side: RowSideSchema,
  turnChain: TurnChainSchema,
  ops: z.array(RowOpSchema).min(1).max(100),
  repeatRow: z.number().int().min(1).max(200).describe("How many consecutive identical rows/rounds to simulate (1 for single row)"),
  claimedProducedStitches: z.number().int().min(0).max(5000).nullable().describe("Stated end-of-row stitch count in the drafted English pattern, or null if omitted"),
});

export const VerifyRowMathInputSchema = z.object({
  terminology: CrochetTerminologySchema,
  startingStitches: z.number().int().min(0).max(5000).describe("0 if row 1 is a foundation chain or magic ring"),
  customStitches: z.array(CustomStitchSchema).max(50),
  rows: z.array(CrochetRowSchema).min(1).max(300),
});

// ---------- Tool 3: Colorwork / Mosaic / Tapestry / C2C / Filet Chart Renderer ----------

export const ChartLegendItemSchema = z.object({
  symbol: z.string().length(1).describe("Single-character key used inside grid rows, e.g., A, B, ., X"),
  label: z.string().min(1).max(40).describe("Human yarn color name, e.g., Cream, Navy"),
  hexColor: z.string().regex(/^#[0-9A-Fa-f]{6}$/).describe("6-digit hex color like #1E3A5F"),
});

export const ChartDirectionSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("flat_alternating"),
    firstRowSide: z.enum(["RS", "WS"]),
    rsReadDirection: z.enum(["right_to_left", "left_to_right"]),
  }),
  z.object({
    kind: z.literal("in_the_round"),
    readDirection: z.enum(["right_to_left", "left_to_right"]),
  }),
  z.object({
    kind: z.literal("overlay_mosaic_rs_only"),
    readDirection: z.enum(["right_to_left", "left_to_right"]),
  }),
  z.object({
    kind: z.literal("c2c_diagonal"),
    firstSquareCorner: z.enum(["bottom_right", "bottom_left"]),
  }),
]);

export const RenderChartInputSchema = z.object({
  title: z.string().min(1).max(80),
  technique: z.enum(["tapestry", "mosaic", "c2c", "filet", "striped_colorwork"]),
  legend: z.array(ChartLegendItemSchema).min(1).max(16),
  gridRowsTopToBottom: z
    .array(z.string().min(1).max(160))
    .min(1)
    .max(160)
    .describe("Visual grid strings ordered TOP row to BOTTOM row (Row 1 is the bottom row). Every row must have identical length."),
  direction: ChartDirectionSchema,
  cellSizePx: z.number().int().min(12).max(48).describe("SVG cell size in pixels (20-28 recommended)"),
  cellAspectRatioWidthToHeight: z
    .number()
    .min(0.5)
    .max(1.5)
    .describe("1.0 for square (tapestry/C2C/overlay mosaic); ~0.8-0.9 for tall stitches; ~1.1-1.2 for wide sc stitches"),
  metersPerStitchSpec: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("none") }),
    z.object({
      kind: z.literal("provided"),
      metersPerCell: z.number().positive().finite(),
      lengthUnit: YarnLengthUnitSchema,
    }),
  ]),
});

// ---------- Tool 4: Crochet Yarn Substitution Checker ----------

export const FiberEntrySchema = z.object({
  fiber: z.enum([
    "wool_non_superwash",
    "wool_superwash",
    "merino",
    "nylon_polyamide",
    "acrylic",
    "cotton",
    "mercerized_cotton",
    "linen",
    "bamboo_viscose",
    "alpaca",
    "silk",
    "mohair",
    "polyester_chenille",
  ]),
  percent: z.number().positive().max(100),
});

export const YarnSpecSchema = z.object({
  name: z.string().min(1).max(80),
  cycWeight: CycWeightSchema,
  lengthPerSkein: z.number().positive().finite(),
  lengthUnit: YarnLengthUnitSchema,
  gramsPerSkein: z.number().positive().finite(),
  plyConstruction: z.enum(["multi_ply_tight", "multi_ply_soft", "singles", "chainette", "chenille"]),
  fibers: z.array(FiberEntrySchema).min(1).max(8),
  gaugeSpec: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("none") }),
    z.object({ kind: z.literal("provided"), gauge: GaugeSchema }),
  ]),
});

export const CheckYarnSubstitutionInputSchema = z.object({
  projectType: z.enum(["sock", "garment", "blanket", "accessory", "amigurumi"]),
  originalYarn: YarnSpecSchema,
  originalSkeinsNeeded: z.number().positive().finite(),
  substituteYarn: YarnSpecSchema,
  safetyBufferPercent: z.number().min(0).max(40),
  preferMachineWashable: z.boolean(),
});

// Export inferred types (single source of truth — zero duplicated definitions)
export type GaugeInput = z.infer<typeof GaugeSchema>;
export type RepeatConstraint = z.infer<typeof RepeatConstraintSchema>;
export type GarmentCalculatorInput = z.infer<typeof GarmentCalculatorInputSchema>;
export type VerifyRowMathInput = z.infer<typeof VerifyRowMathInputSchema>;
export type RenderChartInput = z.infer<typeof RenderChartInputSchema>;
export type CheckYarnSubstitutionInput = z.infer<typeof CheckYarnSubstitutionInputSchema>;
export type YarnSpec = z.infer<typeof YarnSpecSchema>;
export type FiberEntry = z.infer<typeof FiberEntrySchema>;
export type LengthUnit = z.infer<typeof LengthUnitSchema>;
