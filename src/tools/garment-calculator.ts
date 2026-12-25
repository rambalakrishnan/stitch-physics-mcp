import { getStitchLabels } from "../core/crochet-terms.js";
import { assertNever, ok, toolError } from "../core/result.js";
import type { Result, ToolError } from "../core/result.js";
import {
  estimateMetersForAreaCm2,
  fromCm,
  fromMeters,
  getCycSpec,
  lcm,
  roundTo,
  roundToEven,
  roundToMultipleWithOffset,
  toCm,
} from "../core/units.js";
import type {
  GarmentCalculatorInput,
  GaugeInput,
  LengthUnit,
  RepeatConstraint,
} from "../schemas.js";

interface NormalizedGauge {
  readonly stsPerCm: number;
  readonly rowsPerCm: number;
  readonly stsPerTargetUnit: number;
  readonly rowsPerTargetUnit: number;
}

function normalizeGauge(gauge: GaugeInput, targetUnit: LengthUnit): NormalizedGauge {
  const widthCm = toCm(gauge.swatchWidth, gauge.unit);
  const heightCm = toCm(gauge.swatchHeight, gauge.unit);
  const stsPerCm = gauge.stitches / widthCm;
  const rowsPerCm = gauge.rows / heightCm;
  const unitInCm = toCm(1, targetUnit);
  return {
    stsPerCm,
    rowsPerCm,
    stsPerTargetUnit: stsPerCm * unitInCm,
    rowsPerTargetUnit: rowsPerCm * unitInCm,
  };
}

function roundSockTotalSts(rawTarget: number, repeat: RepeatConstraint): number {
  switch (repeat.kind) {
    case "none":
      return Math.max(24, roundToEven(rawTarget));
    case "multiple": {
      if (repeat.addExtra !== 0) {
        // Rounds typically have 0 offset; honor multiple cleanly as even step.
        const evenStep = lcm(repeat.multiple, 2);
        return Math.max(evenStep, Math.round(rawTarget / evenStep) * evenStep);
      }
      const evenStep = lcm(repeat.multiple, 2);
      const rounded = Math.round(rawTarget / evenStep) * evenStep;
      return Math.max(evenStep, rounded);
    }
    default:
      return assertNever(repeat, "roundSockTotalSts");
  }
}

export interface EvenShapingInstruction {
  readonly actionType: "increase" | "decrease";
  readonly currentStitches: number;
  readonly targetStitches: number;
  readonly deltaCount: number;
  readonly plainSegmentLengths: ReadonlyArray<number>;
  readonly summary: string;
  readonly expandedPattern: string;
  readonly auditConsumed: number;
  readonly auditProduced: number;
}

/**
 * Pure Bresenham-style even distribution of increases or decreases across a crochet row or round.
 * Mathematically guarantees: auditConsumed === currentStitches && auditProduced === targetStitches.
 */
export function computeEvenShaping(
  terminology: "US" | "UK",
  stitchName: string,
  currentStitches: number,
  targetStitches: number,
  workMode: "round" | "row",
): Result<EvenShapingInstruction, ToolError> {
  if (currentStitches === targetStitches) {
    return ok({
      actionType: "increase",
      currentStitches,
      targetStitches,
      deltaCount: 0,
      plainSegmentLengths: [currentStitches],
      summary: `No shaping needed: work ${currentStitches} ${stitchName} evenly.`,
      expandedPattern: `${currentStitches} ${stitchName} (${targetStitches} sts)`,
      auditConsumed: currentStitches,
      auditProduced: targetStitches,
    });
  }

  const labels = getStitchLabels(terminology);
  const isIncrease = targetStitches > currentStitches;
  const deltaCount = Math.abs(targetStitches - currentStitches);

  if (isIncrease && deltaCount > currentStitches) {
    return toolError(
      "IMPOSSIBLE_GEOMETRY",
      `Cannot increase by ${deltaCount} in one ${workMode} using only 2-stitch increases across ${currentStitches} stitches (max +${currentStitches}). Split across multiple ${workMode}s or use 3-stitch shells/increases.`,
    );
  }
  if (!isIncrease && deltaCount * 2 > currentStitches) {
    return toolError(
      "IMPOSSIBLE_GEOMETRY",
      `Cannot decrease by ${deltaCount} in one ${workMode} using 2-stitch decreases across ${currentStitches} stitches (requires at least ${deltaCount * 2} stitches). Split across multiple ${workMode}s.`,
    );
  }

  const consumedPerOp = isIncrease ? 1 : 2;
  const producedPerOp = isIncrease ? 2 : 1;
  const plainSts = currentStitches - deltaCount * consumedPerOp;
  const basePlain = Math.floor(plainSts / deltaCount);
  const remainder = plainSts % deltaCount;

  // Distribute remainder evenly using error accumulator (Bresenham)
  const segments: number[] = [];
  let error = 0;
  for (let i = 0; i < deltaCount; i += 1) {
    error += remainder;
    if (error >= deltaCount) {
      error -= deltaCount;
      segments.push(basePlain + 1);
    } else {
      segments.push(basePlain);
    }
  }

  // Group consecutive identical segment lengths into clean crochet shorthand
  const opLabel = isIncrease ? labels.inc : labels.dec2;
  const runs: Array<{ readonly plainBefore: number; readonly reps: number }> = [];
  for (const seg of segments) {
    const prev = runs[runs.length - 1];
    if (prev !== undefined && prev.plainBefore === seg) {
      runs[runs.length - 1] = { plainBefore: prev.plainBefore, reps: prev.reps + 1 };
    } else {
      runs.push({ plainBefore: seg, reps: 1 });
    }
  }

  const parts: string[] = runs.map((run) => {
    const step =
      run.plainBefore === 0
        ? opLabel
        : `${run.plainBefore} ${stitchName}, ${opLabel}`;
    return run.reps === 1 ? step : `[${step}] × ${run.reps}`;
  });

  const auditConsumed = plainSts + deltaCount * consumedPerOp;
  const auditProduced = plainSts + deltaCount * producedPerOp;

  return ok({
    actionType: isIncrease ? "increase" : "decrease",
    currentStitches,
    targetStitches,
    deltaCount,
    plainSegmentLengths: segments,
    summary: isIncrease
      ? `Add ${deltaCount} stitches evenly across ${currentStitches} stitches to reach ${targetStitches} stitches.`
      : `Decrease ${deltaCount} stitches evenly across ${currentStitches} stitches to reach ${targetStitches} stitches.`,
    expandedPattern: `${parts.join(", ")} (${auditProduced} sts)`,
    auditConsumed,
    auditProduced,
  });
}

export interface SockCalculation {
  readonly kind: "sock";
  readonly terminology: "US" | "UK";
  readonly unit: LengthUnit;
  readonly direction: "toe_up" | "cuff_down";
  readonly heelStyle: "short_row" | "heel_flap_and_gusset";
  readonly negativeEasePercentUsed: number;
  readonly totalCircumferenceStitches: number;
  readonly instepStitches: number;
  readonly soleStitches: number;
  readonly achievedCircumference: number;
  readonly targetCircumferenceWithEase: number;
  readonly cuffRounds: number;
  readonly legRounds: number;
  readonly toePlan: {
    readonly toeStartStitches: number;
    readonly shapingRoundsCount: number;
    readonly stitchesChangedPerShapingRound: 4;
    readonly plainRoundsBetweenShape: number;
    readonly totalToeRounds: number;
    readonly achievedToeLength: number;
    readonly summary: string;
  };
  readonly heelPlan:
    | {
        readonly style: "short_row";
        readonly heelStitches: number;
        readonly centerStitches: number;
        readonly shortRowTurnsPerSide: number;
        readonly totalHeelRows: number;
        readonly heelDepth: number;
        readonly summary: string;
      }
    | {
        readonly style: "heel_flap_and_gusset";
        readonly heelFlapStitches: number;
        readonly heelFlapRows: number;
        readonly heelFlapDepth: number;
        readonly heelTurnSideStitches: number;
        readonly heelTurnCenterStitches: number;
        readonly gussetPickupsPerSide: number;
        readonly gussetPeakTotalStitches: number;
        readonly gussetDecreaseRounds: number;
        readonly decreaseEveryNRounds: 1 | 2;
        readonly gussetTotalRounds: number;
        readonly gussetLength: number;
        readonly summary: string;
      };
  readonly straightFootRounds: number;
  readonly straightFootLength: number;
  readonly longitudinalBudgetCheck: {
    readonly heelContribution: number;
    readonly gussetContribution: number;
    readonly straightFootContribution: number;
    readonly toeContribution: number;
    readonly sumLength: number;
    readonly targetFootLength: number;
  };
  readonly estimatedPairYarn: {
    readonly lengthMeters: number;
    readonly lengthYards: number;
    readonly withBufferMeters: number;
    readonly withBufferYards: number;
    readonly note: string;
  };
  readonly warnings: ReadonlyArray<string>;
}

export interface RaglanSweaterCalculation {
  readonly kind: "raglan_sweater";
  readonly terminology: "US" | "UK";
  readonly unit: LengthUnit;
  readonly neckStartingStitches: number;
  readonly initialSplit: {
    readonly front: number;
    readonly back: number;
    readonly leftSleeve: number;
    readonly rightSleeve: number;
    readonly cornerStsTotal: number;
    readonly sumCheck: number;
  };
  readonly yokeIncreaseRounds: number;
  readonly yokeTotalRounds: number;
  readonly plainYokeRoundsInserted: number;
  readonly preSeparationSplit: {
    readonly front: number;
    readonly back: number;
    readonly leftSleeve: number;
    readonly rightSleeve: number;
    readonly cornerStsTotal: number;
    readonly totalBeforeSplit: number;
  };
  readonly underarmChainsPerSide: number;
  readonly bodyStitchesAtSeparation: number;
  readonly achievedBodyCircumference: number;
  readonly targetBodyCircumference: number;
  readonly sleeveStitchesAtSeparation: number;
  readonly achievedUpperArmCircumference: number;
  readonly targetUpperArmCircumference: number;
  readonly wristStitches: number;
  readonly bodyRoundsAfterUnderarm: number;
  readonly sleeveTotalRoundsAfterUnderarm: number;
  readonly sleeveCuffRounds: number;
  readonly sleeveTaper: {
    readonly decreasesNeeded: number;
    readonly decreaseRoundsCount: number;
    readonly everyNRounds: number;
    readonly summary: string;
  };
  readonly estimatedGarmentYarn: {
    readonly lengthMeters: number;
    readonly lengthYards: number;
    readonly withBufferMeters: number;
    readonly withBufferYards: number;
    readonly note: string;
  };
  readonly warnings: ReadonlyArray<string>;
}

export interface BlanketCalculation {
  readonly kind: "blanket";
  readonly terminology: "US" | "UK";
  readonly unit: LengthUnit;
  readonly innerPanelWidth: number;
  readonly innerPanelLength: number;
  readonly foundationStitches: number;
  readonly foundationChainsToWork: number;
  readonly achievedInnerWidth: number;
  readonly achievedTotalWidth: number;
  readonly innerRows: number;
  readonly achievedInnerLength: number;
  readonly achievedTotalLength: number;
  readonly borderNote: string;
  readonly estimatedYarn: {
    readonly lengthMeters: number;
    readonly lengthYards: number;
    readonly withBufferMeters: number;
    readonly withBufferYards: number;
    readonly skeinsNeeded: number | null;
    readonly totalGramsEstimate: number | null;
    readonly note: string;
  };
  readonly warnings: ReadonlyArray<string>;
}

export type GarmentCalculationOutput =
  | SockCalculation
  | RaglanSweaterCalculation
  | BlanketCalculation
  | { readonly kind: "even_shaping"; readonly shaping: EvenShapingInstruction };

function recommendedSockEase(fabricType: "elastic_blo_ribbing" | "hdc_or_dc_rounds" | "dense_sc_or_colorwork"): number {
  switch (fabricType) {
    case "elastic_blo_ribbing":
      return 10;
    case "hdc_or_dc_rounds":
      return 7;
    case "dense_sc_or_colorwork":
      return 3;
    default:
      return assertNever(fabricType, "recommendedSockEase");
  }
}

function fabricDensityMultiplier(fabricType: "elastic_blo_ribbing" | "hdc_or_dc_rounds" | "dense_sc_or_colorwork"): number {
  switch (fabricType) {
    case "elastic_blo_ribbing":
      return 1.1;
    case "hdc_or_dc_rounds":
      return 1.05;
    case "dense_sc_or_colorwork":
      return 1.35;
    default:
      return assertNever(fabricType, "fabricDensityMultiplier");
  }
}

function calculateSock(
  input: Extract<GarmentCalculatorInput["project"], { readonly kind: "sock" }>,
): Result<SockCalculation, ToolError> {
  const gauge = normalizeGauge(input.gauge, input.unit);
  const warnings: string[] = [];

  if (!input.gauge.blocked) {
    warnings.push("Gauge was measured unblocked. Socks stretch/bloom on first wash—swatch and block before committing to final stitch counts.");
  }

  const easePercent =
    input.negativeEaseSpec.kind === "recommended"
      ? recommendedSockEase(input.fabricType)
      : input.negativeEaseSpec.percent;

  if (input.fabricType === "dense_sc_or_colorwork" && easePercent > 6) {
    warnings.push(
      `Dense single-crochet or stranded colorwork fabric has very low stretch. ${easePercent}% negative ease may feel painfully tight over the instep/heel—consider 0%–5% ease or a slightly larger hook.`,
    );
  }
  if (input.cycWeight > 2) {
    warnings.push(`CYC #${input.cycWeight} yarn makes thick slipper/boot socks; double-check shoe clearance.`);
  }
  if (input.heelStyle === "heel_flap_and_gusset" && input.direction === "toe_up") {
    warnings.push(
      "Classic heel-flap-and-gusset reads most naturally cuff-down. Toe-up gusset heels work (increase gusset before heel turn), so verify direction during shaping.",
    );
  }
  if (input.repeat.kind === "multiple" && input.repeat.addExtra !== 0) {
    warnings.push("Sock rounds ignore non-zero repeat offset (addExtra); rounded total stitches to an even multiple of the pattern repeat.");
  }

  const footCircCm = toCm(input.footCircumference, input.unit);
  const footLenCm = toCm(input.footLength, input.unit);
  const targetCircCm = footCircCm * (1 - easePercent / 100);
  const rawTotalSts = targetCircCm * gauge.stsPerCm;
  const totalSts = roundSockTotalSts(rawTotalSts, input.repeat);
  const halfSts = totalSts / 2;
  const achievedCircCm = totalSts / gauge.stsPerCm;

  // Toe wedge: changes 4 sts per shaping round (2 each side), so (totalSts - toeStartSts) % 4 === 0.
  const targetToeMod = totalSts % 4;
  const idealToeStart = Math.max(8, Math.min(24, Math.round(totalSts * 0.28)));
  let toeStartSts = idealToeStart;
  while (toeStartSts % 4 !== targetToeMod) {
    toeStartSts += 1;
  }
  if (toeStartSts >= totalSts) {
    toeStartSts = Math.max(targetToeMod === 0 ? 4 : 6, totalSts - 8);
  }
  const shapingRoundsCount = (totalSts - toeStartSts) / 4;

  const targetToeLenCm =
    input.targetToeLengthSpec.kind === "auto"
      ? Math.max(3.8, Math.min(6.0, footLenCm * 0.2))
      : toCm(input.targetToeLengthSpec.length, input.unit);

  // Choose plain rounds between shaping rounds (0 = every rnd, 1 = alt rnds, 2 = every 3rd rnd) closest to targetToeLen
  const candidateSpacings: ReadonlyArray<number> = [0, 1, 2];
  let bestPlainBetween = 1;
  let bestDiff = Number.POSITIVE_INFINITY;
  for (const spacing of candidateSpacings) {
    const rnds = shapingRoundsCount * (1 + spacing);
    const lenCm = rnds / gauge.rowsPerCm;
    const diff = Math.abs(lenCm - targetToeLenCm);
    if (diff < bestDiff) {
      bestDiff = diff;
      bestPlainBetween = spacing;
    }
  }
  const totalToeRounds = shapingRoundsCount * (1 + bestPlainBetween);
  const achievedToeLenCm = totalToeRounds / gauge.rowsPerCm;

  const toeSummary =
    input.direction === "toe_up"
      ? `Start with magic ring/Foundation oval of ${toeStartSts} sts, then work ${shapingRoundsCount} increase rounds (+4 sts/rnd: 2 per side) with ${bestPlainBetween} plain round(s) between each increase round until ${totalSts} sts (${totalToeRounds} toe rounds total).`
      : `Work ${shapingRoundsCount} decrease rounds (-4 sts/rnd: 2 per side) with ${bestPlainBetween} plain round(s) between each decrease round down to ${toeStartSts} sts, then cinch/whipstitch closed (${totalToeRounds} toe rounds total).`;

  // Heel calculation
  let heelPlan: SockCalculation["heelPlan"];
  let heelContributionCm: number;
  let gussetContributionCm: number;

  if (input.heelStyle === "short_row") {
    // Center stitches roughly 1/3 of halfSts with matching parity so turnsPerSide is exact integer.
    const rawCenter = Math.max(4, Math.round(halfSts / 3));
    const centerSts = rawCenter % 2 === halfSts % 2 ? rawCenter : rawCenter + 1;
    const clampedCenter = Math.min(halfSts - 2, Math.max(2, centerSts));
    const turnsPerSide = (halfSts - clampedCenter) / 2;
    const totalHeelRows = turnsPerSide * 2;
    const heelDepthCm = totalHeelRows / gauge.rowsPerCm;
    heelContributionCm = heelDepthCm;
    gussetContributionCm = 0;

    heelPlan = {
      style: "short_row",
      heelStitches: halfSts,
      centerStitches: clampedCenter,
      shortRowTurnsPerSide: turnsPerSide,
      totalHeelRows,
      heelDepth: roundTo(fromCm(heelDepthCm, input.unit), 2),
      summary: `Work back-and-forth across ${halfSts} heel sts: ${turnsPerSide} short-row turns per side narrowing to ${clampedCenter} center sts, then ${turnsPerSide} widening rows back to ${halfSts} sts. (For high insteps, add a 2–4 st mini-gusset on each side before the heel.)`,
    };
  } else {
    const targetFlapDepthCm = footCircCm * 0.25;
    const heelFlapRows = Math.max(6, Math.round(targetFlapDepthCm * gauge.rowsPerCm));
    const achievedFlapDepthCm = heelFlapRows / gauge.rowsPerCm;

    // Heel turn balanced thirds: 2 * side + center === halfSts
    const rawCenter = Math.max(4, Math.round(halfSts / 3));
    const centerSts = rawCenter % 2 === halfSts % 2 ? rawCenter : rawCenter + 1;
    const clampedCenter = Math.min(halfSts - 2, Math.max(2, centerSts));
    const sideSts = (halfSts - clampedCenter) / 2;

    // Pick up at horizontal stitch gauge along flap edge to prevent gusset bunching or pulling
    const gussetPickupsPerSide = Math.max(4, Math.round(achievedFlapDepthCm * gauge.stsPerCm));
    const gussetPeakTotalSts = halfSts + clampedCenter + gussetPickupsPerSide * 2;
    const excessSts = gussetPeakTotalSts - totalSts;
    const balancedExcess = excessSts % 2 === 0 ? excessSts : excessSts + 1;
    const adjustedPeak = totalSts + balancedExcess;
    const gussetDecreaseRounds = Math.max(1, balancedExcess / 2);

    // Tall stitches (dc/hdc) taper in 1 round intervals; dense sc tapers nicely every 2nd round
    const decreaseEveryNRounds: 1 | 2 = gauge.rowsPerCm >= 2.2 ? 2 : 1;
    const gussetTotalRounds = gussetDecreaseRounds * decreaseEveryNRounds;
    const gussetLenCm = gussetTotalRounds / gauge.rowsPerCm;

    // Depth along bottom of foot for flap+turn is roughly half the flap height (turn curves under heel)
    heelContributionCm = achievedFlapDepthCm * 0.65;
    gussetContributionCm = gussetLenCm;

    heelPlan = {
      style: "heel_flap_and_gusset",
      heelFlapStitches: halfSts,
      heelFlapRows,
      heelFlapDepth: roundTo(fromCm(achievedFlapDepthCm, input.unit), 2),
      heelTurnSideStitches: sideSts,
      heelTurnCenterStitches: clampedCenter,
      gussetPickupsPerSide,
      gussetPeakTotalStitches: adjustedPeak,
      gussetDecreaseRounds,
      decreaseEveryNRounds,
      gussetTotalRounds,
      gussetLength: roundTo(fromCm(gussetLenCm, input.unit), 2),
      summary: `Heel flap: ${heelFlapRows} rows on ${halfSts} sts. Heel turn: ${sideSts} / ${clampedCenter} / ${sideSts} split leaving ${clampedCenter} live turn sts. Pick up ${gussetPickupsPerSide} sts along each flap edge (+1 adjustment if odd) to reach ${adjustedPeak} peak sts, then decrease 2 sts/dec round (${gussetDecreaseRounds} dec rounds worked every ${decreaseEveryNRounds} round(s)) back to ${totalSts} sts.`,
    };
  }

  const straightFootCmRaw = footLenCm - heelContributionCm - gussetContributionCm - achievedToeLenCm;
  if (straightFootCmRaw < 0) {
    warnings.push(
      `Heel (${roundTo(fromCm(heelContributionCm, input.unit), 2)} ${input.unit}) + gusset (${roundTo(fromCm(gussetContributionCm, input.unit), 2)} ${input.unit}) + toe (${roundTo(fromCm(achievedToeLenCm, input.unit), 2)} ${input.unit}) exceeds total foot length (${input.footLength} ${input.unit}). Switch to short_row heel or decrease every round on the gusset.`,
    );
  }
  const straightFootCm = Math.max(0, straightFootCmRaw);
  const straightFootRounds = Math.round(straightFootCm * gauge.rowsPerCm);
  const cuffRounds = Math.round(toCm(input.cuffHeight, input.unit) * gauge.rowsPerCm);
  const legRounds = Math.round(toCm(input.legHeight, input.unit) * gauge.rowsPerCm);

  // Pair yarn estimate (2 socks)
  const legAndCuffCm = toCm(input.legHeight + input.cuffHeight, input.unit);
  const areaOneSockCm2 = achievedCircCm * (legAndCuffCm + footLenCm + 2.0);
  const baseMetersPair = estimateMetersForAreaCm2(
    areaOneSockCm2 * 2,
    input.cycWeight,
    fabricDensityMultiplier(input.fabricType),
  );
  const bufferedMetersPair = baseMetersPair * (1 + input.safetyBufferPercent / 100);

  return ok({
    kind: "sock",
    terminology: input.terminology,
    unit: input.unit,
    direction: input.direction,
    heelStyle: input.heelStyle,
    negativeEasePercentUsed: easePercent,
    totalCircumferenceStitches: totalSts,
    instepStitches: halfSts,
    soleStitches: halfSts,
    achievedCircumference: roundTo(fromCm(achievedCircCm, input.unit), 2),
    targetCircumferenceWithEase: roundTo(fromCm(targetCircCm, input.unit), 2),
    cuffRounds,
    legRounds,
    toePlan: {
      toeStartStitches: toeStartSts,
      shapingRoundsCount,
      stitchesChangedPerShapingRound: 4,
      plainRoundsBetweenShape: bestPlainBetween,
      totalToeRounds,
      achievedToeLength: roundTo(fromCm(achievedToeLenCm, input.unit), 2),
      summary: toeSummary,
    },
    heelPlan,
    straightFootRounds,
    straightFootLength: roundTo(fromCm(straightFootCm, input.unit), 2),
    longitudinalBudgetCheck: {
      heelContribution: roundTo(fromCm(heelContributionCm, input.unit), 2),
      gussetContribution: roundTo(fromCm(gussetContributionCm, input.unit), 2),
      straightFootContribution: roundTo(fromCm(straightFootCm, input.unit), 2),
      toeContribution: roundTo(fromCm(achievedToeLenCm, input.unit), 2),
      sumLength: roundTo(
        fromCm(heelContributionCm + gussetContributionCm + straightFootCm + achievedToeLenCm, input.unit),
        2,
      ),
      targetFootLength: input.footLength,
    },
    estimatedPairYarn: {
      lengthMeters: roundTo(baseMetersPair, 0),
      lengthYards: roundTo(fromMeters(baseMetersPair, "yd"), 0),
      withBufferMeters: roundTo(bufferedMetersPair, 0),
      withBufferYards: roundTo(fromMeters(bufferedMetersPair, "yd"), 0),
      note: `Estimated for a PAIR of socks using ${getCycSpec(input.cycWeight).label} midpoint crochet density + ${input.safetyBufferPercent}% buffer. Confirm by weighing a swatch if yarn is tight.`,
    },
    warnings,
  });
}

function calculateRaglanSweater(
  input: Extract<GarmentCalculatorInput["project"], { readonly kind: "raglan_sweater" }>,
): Result<RaglanSweaterCalculation, ToolError> {
  const gauge = normalizeGauge(input.gauge, input.unit);
  const warnings: string[] = [];

  if (!input.gauge.blocked) {
    warnings.push("Measure swatch blocked and hanging gently if using superwash wool, bamboo, or alpaca—crochet garments grow vertically.");
  }

  const targetBodyCm = toCm(input.chestCircumference + input.positiveEase, input.unit);
  const neckCm = toCm(input.neckCircumference, input.unit);
  const upperArmCm = toCm(input.upperArmCircumference, input.unit);
  const wristCm = toCm(input.wristCircumference, input.unit);
  const yokeDepthCm = toCm(input.yokeDepth, input.unit);
  const bodyLenCm = toCm(input.bodyLengthFromUnderarm, input.unit);
  const sleeveLenCm = toCm(input.sleeveLengthFromUnderarm, input.unit);
  const cuffCm = toCm(input.cuffDepth, input.unit);

  const cornerStsTotal = input.cornerStsPerCorner * 4;
  const rawNeckSts = Math.max(cornerStsTotal + 12, Math.round(neckCm * gauge.stsPerCm));
  const neckNonCornerEven = roundToEven(rawNeckSts - cornerStsTotal);

  // Classic 33% / 33% / 17% / 17% neckline split (front === back, leftSleeve === rightSleeve)
  const frontStart = Math.max(4, Math.round(neckNonCornerEven * 0.33));
  let sleeveStart = Math.floor((neckNonCornerEven - frontStart * 2) / 2);
  let adjustedFrontStart = frontStart;
  if (sleeveStart < 2) {
    sleeveStart = 2;
    adjustedFrontStart = Math.floor((neckNonCornerEven - sleeveStart * 2) / 2);
  }
  const actualStartSum = adjustedFrontStart * 2 + sleeveStart * 2 + cornerStsTotal;

  const yokeTotalRounds = Math.max(2, Math.round(yokeDepthCm * gauge.rowsPerCm));
  const targetBodySts = roundToEven(targetBodyCm * gauge.stsPerCm);

  // Determine how many increase rounds are needed so front+back reaches ~90-95% of targetBodySts (leaving comfortable underarm chains)
  const incPerSectionPerRound = input.increasesPerCornerPerIncreaseRound; // 2 sts per front/back/sleeve per inc round
  const desiredUnderarmEachSide =
    input.underarmChainSpec.kind === "custom"
      ? input.underarmChainSpec.chainsPerUnderarm
      : Math.max(4, Math.min(18, Math.round(targetBodySts * 0.05)));

  const neededBodyFromYoke = targetBodySts - desiredUnderarmEachSide * 2;
  const currentFrontPlusBack = adjustedFrontStart * 2;
  const neededIncreaseRoundsForBody = Math.max(
    1,
    Math.round((neededBodyFromYoke - currentFrontPlusBack) / (incPerSectionPerRound * 2)),
  );

  const yokeIncreaseRounds = Math.min(yokeTotalRounds, neededIncreaseRoundsForBody);
  const plainYokeRoundsInserted = Math.max(0, yokeTotalRounds - yokeIncreaseRounds);

  if (neededIncreaseRoundsForBody > yokeTotalRounds) {
    warnings.push(
      `At ${yokeTotalRounds} yoke rounds, raglan increases alone may fall short of chest target (${targetBodySts} sts). Compensate with extra underarm chains, or work more stitches per row / add increase rounds.`,
    );
  }
  if (plainYokeRoundsInserted > 0) {
    warnings.push(
      `Inserted ${plainYokeRoundsInserted} plain (non-increase) yoke round(s) near the end of the yoke so bust width doesn't balloon while hitting ${input.yokeDepth} ${input.unit} armhole depth.`,
    );
  }

  const frontEnd = adjustedFrontStart + yokeIncreaseRounds * incPerSectionPerRound;
  const backEnd = adjustedFrontStart + yokeIncreaseRounds * incPerSectionPerRound;
  const sleeveEnd = sleeveStart + yokeIncreaseRounds * incPerSectionPerRound;
  const totalBeforeSplit = frontEnd + backEnd + sleeveEnd * 2 + cornerStsTotal;

  const autoUnderarm = Math.max(
    0,
    Math.round((targetBodySts - (frontEnd + backEnd + input.cornerStsPerCorner * 2)) / 2),
  );
  const underarmChainsPerSide =
    input.underarmChainSpec.kind === "custom"
      ? input.underarmChainSpec.chainsPerUnderarm
      : autoUnderarm;

  // Assign half of each corner seam to body (front/back) and half conceptually to sleeves if 2 sts/corner; here corners go cleanly to body (standard crochet).
  const bodyStsAtSeparation = frontEnd + backEnd + input.cornerStsPerCorner * 4 + underarmChainsPerSide * 2;
  const sleeveStsAtSeparation = sleeveEnd + underarmChainsPerSide;

  const achievedBodyCm = bodyStsAtSeparation / gauge.stsPerCm;
  const achievedUpperArmCm = sleeveStsAtSeparation / gauge.stsPerCm;

  if (achievedUpperArmCm < upperArmCm - 1.5) {
    warnings.push(
      `Achieved upper arm (${roundTo(fromCm(achievedUpperArmCm, input.unit), 2)} ${input.unit}) is tighter than upperArmCircumference (${input.upperArmCircumference} ${input.unit}). Increase underarm chains or lengthen yoke.`,
    );
  } else if (achievedUpperArmCm > upperArmCm + 10) {
    warnings.push(
      `Achieved upper arm (${roundTo(fromCm(achievedUpperArmCm, input.unit), 2)} ${input.unit}) is much wider than upperArmCircumference (${input.upperArmCircumference} ${input.unit})—consider reducing sleeve raglan increases to every 2nd round.`,
    );
  }

  const wristSts = Math.max(12, Math.round(wristCm * gauge.stsPerCm));
  const bodyRoundsAfterUnderarm = Math.round(bodyLenCm * gauge.rowsPerCm);
  const sleeveTotalRounds = Math.max(4, Math.round(sleeveLenCm * gauge.rowsPerCm));
  const sleeveCuffRounds = Math.round(cuffCm * gauge.rowsPerCm);
  const taperZoneRounds = Math.max(2, sleeveTotalRounds - sleeveCuffRounds);

  const rawDiff = sleeveStsAtSeparation - wristSts;
  const decCount = Math.max(0, Math.floor(rawDiff / 2)); // 2 sts decreased per taper round
  const everyNRounds = decCount === 0 ? 0 : Math.max(1, Math.floor(taperZoneRounds / decCount));

  // Garment area estimate (yoke + body cylinder + 2 tapered sleeves)
  const avgSleeveCircCm = (achievedUpperArmCm + wristCm) / 2;
  const areaCm2 =
    ((neckCm + achievedBodyCm) / 2) * yokeDepthCm +
    achievedBodyCm * bodyLenCm +
    2 * avgSleeveCircCm * sleeveLenCm;
  const baseMeters = estimateMetersForAreaCm2(areaCm2, input.cycWeight, 1.08);
  const bufferedMeters = baseMeters * (1 + input.safetyBufferPercent / 100);

  return ok({
    kind: "raglan_sweater",
    terminology: input.terminology,
    unit: input.unit,
    neckStartingStitches: actualStartSum,
    initialSplit: {
      front: adjustedFrontStart,
      back: adjustedFrontStart,
      leftSleeve: sleeveStart,
      rightSleeve: sleeveStart,
      cornerStsTotal,
      sumCheck: actualStartSum,
    },
    yokeIncreaseRounds,
    yokeTotalRounds,
    plainYokeRoundsInserted,
    preSeparationSplit: {
      front: frontEnd,
      back: backEnd,
      leftSleeve: sleeveEnd,
      rightSleeve: sleeveEnd,
      cornerStsTotal,
      totalBeforeSplit,
    },
    underarmChainsPerSide,
    bodyStitchesAtSeparation: bodyStsAtSeparation,
    achievedBodyCircumference: roundTo(fromCm(achievedBodyCm, input.unit), 2),
    targetBodyCircumference: roundTo(fromCm(targetBodyCm, input.unit), 2),
    sleeveStitchesAtSeparation: sleeveStsAtSeparation,
    achievedUpperArmCircumference: roundTo(fromCm(achievedUpperArmCm, input.unit), 2),
    targetUpperArmCircumference: input.upperArmCircumference,
    wristStitches: wristSts,
    bodyRoundsAfterUnderarm,
    sleeveTotalRoundsAfterUnderarm: sleeveTotalRounds,
    sleeveCuffRounds,
    sleeveTaper: {
      decreasesNeeded: Math.max(0, rawDiff),
      decreaseRoundsCount: decCount,
      everyNRounds,
      summary:
        decCount === 0
          ? `No taper decreases needed—work ${sleeveTotalRounds} straight rounds to cuff.`
          : `Decrease 2 sts (1 each side of underarm seam) ${decCount} time(s), spaced roughly every ${everyNRounds} round(s) across ${taperZoneRounds} rounds before ${sleeveCuffRounds} cuff rounds (reaches ${sleeveStsAtSeparation - decCount * 2} sts; adjust last round by ${rawDiff % 2} st if needed to hit ${wristSts}).`,
    },
    estimatedGarmentYarn: {
      lengthMeters: roundTo(baseMeters, 0),
      lengthYards: roundTo(fromMeters(baseMeters, "yd"), 0),
      withBufferMeters: roundTo(bufferedMeters, 0),
      withBufferYards: roundTo(fromMeters(bufferedMeters, "yd"), 0),
      note: `Estimated from surface area using ${getCycSpec(input.cycWeight).label} midpoint crochet density + ${input.safetyBufferPercent}% buffer. Actual usage varies strongly with stitch pattern (cables/popcorns/bobbles use 25–40% more).`,
    },
    warnings,
  });
}

function calculateBlanket(
  input: Extract<GarmentCalculatorInput["project"], { readonly kind: "blanket" }>,
): Result<BlanketCalculation, ToolError> {
  const gauge = normalizeGauge(input.gauge, input.unit);
  const warnings: string[] = [];

  const innerWidth = input.targetWidth - input.borderWidthPerSide * 2;
  const innerLength = input.targetLength - input.borderWidthPerSide * 2;
  if (innerWidth <= 0 || innerLength <= 0) {
    return toolError(
      "IMPOSSIBLE_GEOMETRY",
      `Border width (${input.borderWidthPerSide} ${input.unit} × 2 sides) leaves no room inside ${input.targetWidth} × ${input.targetLength} ${input.unit} blanket.`,
    );
  }

  const innerWidthCm = toCm(innerWidth, input.unit);
  const innerLengthCm = toCm(innerLength, input.unit);
  const rawFoundationSts = innerWidthCm * gauge.stsPerCm;

  const foundationSts =
    input.repeat.kind === "none"
      ? Math.max(1, Math.round(rawFoundationSts))
      : roundToMultipleWithOffset(rawFoundationSts, input.repeat.multiple, input.repeat.addExtra);

  const foundationChainsToWork = input.turningChainCountsAsStitch
    ? foundationSts + Math.max(0, input.turningChainCount - 1)
    : foundationSts + input.turningChainCount;

  const achievedInnerWidthCm = foundationSts / gauge.stsPerCm;
  const innerRows = Math.max(1, Math.round(innerLengthCm * gauge.rowsPerCm));
  const achievedInnerLengthCm = innerRows / gauge.rowsPerCm;

  const totalAreaCm2 =
    (achievedInnerWidthCm + toCm(input.borderWidthPerSide * 2, input.unit)) *
    (achievedInnerLengthCm + toCm(input.borderWidthPerSide * 2, input.unit));
  const baseMeters = estimateMetersForAreaCm2(totalAreaCm2, input.cycWeight, 1.0);
  const bufferedMeters = baseMeters * (1 + input.safetyBufferPercent / 100);

  let skeinsNeeded: number | null = null;
  let totalGramsEstimate: number | null = null;
  if (input.yarnPackSpec.kind === "provided") {
    const metersPerSkein =
      input.yarnPackSpec.lengthUnit === "m"
        ? input.yarnPackSpec.lengthPerSkein
        : input.yarnPackSpec.lengthPerSkein * 0.9144;
    skeinsNeeded = Math.ceil(bufferedMeters / metersPerSkein);
    totalGramsEstimate = roundTo(skeinsNeeded * input.yarnPackSpec.gramsPerSkein, 0);
  }

  const labels = getStitchLabels(input.terminology);
  const borderNote =
    input.borderWidthPerSide === 0
      ? "No border requested."
      : `For flat square corners: work 3 ${labels.single} in each corner (or [${labels.double}, ${labels.ch} 2, ${labels.double}] for taller ${labels.double} borders) on Round 1 of the border.`;

  if (!input.gauge.blocked) {
    warnings.push("Unblocked gauge used. Blankets relax slightly lengthwise under their own weight when blocked/washed.");
  }

  return ok({
    kind: "blanket",
    terminology: input.terminology,
    unit: input.unit,
    innerPanelWidth: roundTo(innerWidth, 2),
    innerPanelLength: roundTo(innerLength, 2),
    foundationStitches: foundationSts,
    foundationChainsToWork,
    achievedInnerWidth: roundTo(fromCm(achievedInnerWidthCm, input.unit), 2),
    achievedTotalWidth: roundTo(
      fromCm(achievedInnerWidthCm, input.unit) + input.borderWidthPerSide * 2,
      2,
    ),
    innerRows,
    achievedInnerLength: roundTo(fromCm(achievedInnerLengthCm, input.unit), 2),
    achievedTotalLength: roundTo(
      fromCm(achievedInnerLengthCm, input.unit) + input.borderWidthPerSide * 2,
      2,
    ),
    borderNote,
    estimatedYarn: {
      lengthMeters: roundTo(baseMeters, 0),
      lengthYards: roundTo(fromMeters(baseMeters, "yd"), 0),
      withBufferMeters: roundTo(bufferedMeters, 0),
      withBufferYards: roundTo(fromMeters(bufferedMeters, "yd"), 0),
      skeinsNeeded,
      totalGramsEstimate,
      note: `Midpoint crochet estimate for ${getCycSpec(input.cycWeight).label} + ${input.safetyBufferPercent}% buffer. Textured/cable/waffle stitches require 25–45% extra yarn.`,
    },
    warnings,
  });
}

export function runGarmentCalculator(
  input: GarmentCalculatorInput,
): Result<GarmentCalculationOutput, ToolError> {
  const { project } = input;
  switch (project.kind) {
    case "sock":
      return calculateSock(project);
    case "raglan_sweater":
      return calculateRaglanSweater(project);
    case "blanket":
      return calculateBlanket(project);
    case "even_shaping": {
      const shaping = computeEvenShaping(
        project.terminology,
        project.stitchName,
        project.currentStitches,
        project.targetStitches,
        project.workMode,
      );
      if (shaping.status === "error") {
        return shaping;
      }
      return ok({ kind: "even_shaping", shaping: shaping.data });
    }
    default:
      return assertNever(project, "runGarmentCalculator");
  }
}
