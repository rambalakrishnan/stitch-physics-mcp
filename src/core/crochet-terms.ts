import { assertNever } from "./result.js";

export type CrochetTerminology = "US" | "UK";

export interface StitchLabels {
  readonly single: string;
  readonly halfDouble: string;
  readonly double: string;
  readonly treble: string;
  readonly doubleTreble: string;
  readonly slipStitch: string;
  readonly inc: string;
  readonly dec2: string;
  readonly ch: string;
  readonly sk: string;
}

export function getStitchLabels(terminology: CrochetTerminology): StitchLabels {
  switch (terminology) {
    case "US":
      return {
        single: "sc",
        halfDouble: "hdc",
        double: "dc",
        treble: "tr",
        doubleTreble: "dtr",
        slipStitch: "sl st",
        inc: "inc (2 sts in next st)",
        dec2: "dec (2 sts worked together)",
        ch: "ch",
        sk: "sk",
      };
    case "UK":
      return {
        single: "dc",
        halfDouble: "htr",
        double: "tr",
        treble: "dtr",
        doubleTreble: "ttr",
        slipStitch: "ss",
        inc: "inc (2 sts in next st)",
        dec2: "dec (2 sts worked together)",
        ch: "ch",
        sk: "miss",
      };
    default:
      return assertNever(terminology, "getStitchLabels");
  }
}

export interface StitchSignature {
  readonly canonicalName: string;
  /** Number of stitches/spaces consumed from the previous row/round. */
  readonly consumed: number;
  /** Number of live stitches/spaces produced in the current row/round. */
  readonly produced: number;
  readonly note: string;
}

const COMMON_STITCH_SIGNATURES: ReadonlyArray<readonly [string, StitchSignature]> = [
  // Basic non-height-dependent ops
  ["ch", { canonicalName: "ch", consumed: 0, produced: 1, note: "chain stitch adds 1 stitch without consuming a base stitch" }],
  ["ch_sp_counted", { canonicalName: "ch_sp_counted", consumed: 1, produced: 1, note: "stitch worked into a counted chain space" }],
  ["ch_sp_uncounted", { canonicalName: "ch_sp_uncounted", consumed: 0, produced: 1, note: "stitch worked into an uncounted chain space" }],
  ["sk", { canonicalName: "sk", consumed: 1, produced: 0, note: "skip 1 base stitch" }],
  ["miss", { canonicalName: "miss", consumed: 1, produced: 0, note: "UK skip 1 base stitch" }],
  ["sl_st", { canonicalName: "sl_st", consumed: 1, produced: 1, note: "slip stitch worked as a live stitch" }],
  ["sl_st_join", { canonicalName: "sl_st_join", consumed: 1, produced: 0, note: "joining slip stitch to close round (does not count as next round stitch)" }],
  ["ss", { canonicalName: "ss", consumed: 1, produced: 1, note: "slip stitch (UK/CrochetPARADE alias)" }],
  ["ss_join", { canonicalName: "ss_join", consumed: 1, produced: 0, note: "joining slip stitch to close round" }],

  // Generic shaping ops
  ["inc", { canonicalName: "inc", consumed: 1, produced: 2, note: "2 stitches in 1 base stitch" }],
  ["inc3", { canonicalName: "inc3", consumed: 1, produced: 3, note: "3 stitches in 1 base stitch" }],
  ["dec", { canonicalName: "dec", consumed: 2, produced: 1, note: "2 stitches crocheted together" }],
  ["dec3", { canonicalName: "dec3", consumed: 3, produced: 1, note: "3 stitches crocheted together" }],

  // Basic stitch names shared across US/UK (all 1 consumed, 1 produced)
  ["sc", { canonicalName: "sc", consumed: 1, produced: 1, note: "single crochet (US)" }],
  ["sc_blo", { canonicalName: "sc_blo", consumed: 1, produced: 1, note: "single crochet back loop only" }],
  ["sc_flo", { canonicalName: "sc_flo", consumed: 1, produced: 1, note: "single crochet front loop only" }],
  ["hdc", { canonicalName: "hdc", consumed: 1, produced: 1, note: "half double crochet (US)" }],
  ["hdc_blo", { canonicalName: "hdc_blo", consumed: 1, produced: 1, note: "half double crochet back loop only" }],
  ["hdc_flo", { canonicalName: "hdc_flo", consumed: 1, produced: 1, note: "half double crochet front loop only" }],
  ["htr", { canonicalName: "htr", consumed: 1, produced: 1, note: "half treble crochet (UK)" }],
  ["dc", { canonicalName: "dc", consumed: 1, produced: 1, note: "double crochet (US) / double crochet (UK)" }],
  ["dc_blo", { canonicalName: "dc_blo", consumed: 1, produced: 1, note: "double crochet back loop only" }],
  ["dc_flo", { canonicalName: "dc_flo", consumed: 1, produced: 1, note: "double crochet front loop only" }],
  ["fpdc", { canonicalName: "fpdc", consumed: 1, produced: 1, note: "front post double crochet" }],
  ["bpdc", { canonicalName: "bpdc", consumed: 1, produced: 1, note: "back post double crochet" }],
  ["fptr", { canonicalName: "fptr", consumed: 1, produced: 1, note: "front post treble crochet" }],
  ["bptr", { canonicalName: "bptr", consumed: 1, produced: 1, note: "back post treble crochet" }],
  ["tr", { canonicalName: "tr", consumed: 1, produced: 1, note: "treble crochet" }],
  ["dtr", { canonicalName: "dtr", consumed: 1, produced: 1, note: "double treble crochet" }],
  ["ttr", { canonicalName: "ttr", consumed: 1, produced: 1, note: "triple treble crochet (UK)" }],
  ["trtr", { canonicalName: "trtr", consumed: 1, produced: 1, note: "triple treble crochet (US)" }],
  ["puff", { canonicalName: "puff", consumed: 1, produced: 1, note: "puff stitch worked in 1 base stitch" }],
  ["bobble", { canonicalName: "bobble", consumed: 1, produced: 1, note: "bobble stitch worked in 1 base stitch" }],
  ["popcorn", { canonicalName: "popcorn", consumed: 1, produced: 1, note: "popcorn stitch worked in 1 base stitch" }],
  ["cluster2", { canonicalName: "cluster2", consumed: 2, produced: 1, note: "2-stitch cluster across 2 base stitches" }],
  ["cluster3", { canonicalName: "cluster3", consumed: 3, produced: 1, note: "3-stitch cluster across 3 base stitches" }],

  // Specific increases & decreases
  ["sc_inc", { canonicalName: "sc_inc", consumed: 1, produced: 2, note: "2 sc in 1 stitch" }],
  ["sc2inc", { canonicalName: "sc2inc", consumed: 1, produced: 2, note: "2 sc in 1 stitch" }],
  ["sc3inc", { canonicalName: "sc3inc", consumed: 1, produced: 3, note: "3 sc in 1 stitch" }],
  ["hdc_inc", { canonicalName: "hdc_inc", consumed: 1, produced: 2, note: "2 hdc in 1 stitch" }],
  ["hdc2inc", { canonicalName: "hdc2inc", consumed: 1, produced: 2, note: "2 hdc in 1 stitch" }],
  ["htr_inc", { canonicalName: "htr_inc", consumed: 1, produced: 2, note: "2 htr in 1 stitch" }],
  ["dc_inc", { canonicalName: "dc_inc", consumed: 1, produced: 2, note: "2 dc in 1 stitch" }],
  ["dc2inc", { canonicalName: "dc2inc", consumed: 1, produced: 2, note: "2 dc in 1 stitch" }],
  ["dc3inc", { canonicalName: "dc3inc", consumed: 1, produced: 3, note: "3 dc in 1 stitch" }],
  ["tr_inc", { canonicalName: "tr_inc", consumed: 1, produced: 2, note: "2 tr in 1 stitch" }],
  ["tr2inc", { canonicalName: "tr2inc", consumed: 1, produced: 2, note: "2 tr in 1 stitch" }],

  ["sc2tog", { canonicalName: "sc2tog", consumed: 2, produced: 1, note: "sc 2 together" }],
  ["sc3tog", { canonicalName: "sc3tog", consumed: 3, produced: 1, note: "sc 3 together" }],
  ["hdc2tog", { canonicalName: "hdc2tog", consumed: 2, produced: 1, note: "hdc 2 together" }],
  ["hdc3tog", { canonicalName: "hdc3tog", consumed: 3, produced: 1, note: "hdc 3 together" }],
  ["htr2tog", { canonicalName: "htr2tog", consumed: 2, produced: 1, note: "htr 2 together" }],
  ["dc2tog", { canonicalName: "dc2tog", consumed: 2, produced: 1, note: "dc 2 together" }],
  ["dc3tog", { canonicalName: "dc3tog", consumed: 3, produced: 1, note: "dc 3 together" }],
  ["tr2tog", { canonicalName: "tr2tog", consumed: 2, produced: 1, note: "tr 2 together" }],
  ["tr3tog", { canonicalName: "tr3tog", consumed: 3, produced: 1, note: "tr 3 together" }],

  // Common shells & corners
  ["shell3", { canonicalName: "shell3", consumed: 1, produced: 3, note: "3 stitches in 1 base stitch" }],
  ["shell5", { canonicalName: "shell5", consumed: 1, produced: 5, note: "5 stitches in 1 base stitch" }],
  ["shell7", { canonicalName: "shell7", consumed: 1, produced: 7, note: "7 stitches in 1 base stitch" }],
  ["v_st_counted", { canonicalName: "v_st_counted", consumed: 1, produced: 3, note: "V-stitch [st, ch 1, st] counting ch-1 as a stitch" }],
  ["v_st_uncounted", { canonicalName: "v_st_uncounted", consumed: 1, produced: 2, note: "V-stitch [st, ch 1, st] counting only the 2 post stitches" }],
  ["granny3", { canonicalName: "granny3", consumed: 1, produced: 3, note: "3-dc granny cluster into 1 space" }],
  ["corner_3st", { canonicalName: "corner_3st", consumed: 1, produced: 3, note: "3 stitches in 1 corner stitch/space" }],
  ["corner_2ch2_2_counted", { canonicalName: "corner_2ch2_2_counted", consumed: 1, produced: 6, note: "[2 st, ch 2, 2 st] counting chains as stitches" }],
  ["corner_2ch2_2_uncounted", { canonicalName: "corner_2ch2_2_uncounted", consumed: 1, produced: 4, note: "[2 st, ch 2, 2 st] counting only post stitches" }],
  ["corner_1ch2_1_counted", { canonicalName: "corner_1ch2_1_counted", consumed: 1, produced: 4, note: "[1 st, ch 2, 1 st] counting chains as stitches" }],
  ["corner_1ch2_1_uncounted", { canonicalName: "corner_1ch2_1_uncounted", consumed: 1, produced: 2, note: "[1 st, ch 2, 1 st] counting only post stitches" }],

  // Overlay mosaic crochet primitives (all work 1 stitch per column in back loop or front loop 2 rows below)
  ["mosaic_sc_blo", { canonicalName: "mosaic_sc_blo", consumed: 1, produced: 1, note: "overlay mosaic BLO sc" }],
  ["mosaic_dc_flo", { canonicalName: "mosaic_dc_flo", consumed: 1, produced: 1, note: "overlay mosaic drop-down FLO dc (covers 1 base stitch)" }],
];

export function buildStitchLookup(
  customStitches: ReadonlyArray<StitchSignature>,
): ReadonlyMap<string, StitchSignature> {
  const map = new Map<string, StitchSignature>();
  for (const [key, signature] of COMMON_STITCH_SIGNATURES) {
    map.set(key.toLowerCase(), signature);
  }
  for (const custom of customStitches) {
    map.set(custom.canonicalName.trim().toLowerCase(), custom);
  }
  return map;
}

export function normalizeStitchName(raw: string): string {
  return raw.trim().toLowerCase().replaceAll(/\s+/g, "_");
}
