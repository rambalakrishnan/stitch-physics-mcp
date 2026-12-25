import { ok, toolError } from "../core/result.js";
import type { Result, ToolError } from "../core/result.js";
import { fromMeters, getCycSpec, roundTo, toCm, toMeters } from "../core/units.js";
import type { CheckYarnSubstitutionInput, FiberEntry, YarnSpec } from "../schemas.js";

export interface SubstitutionFinding {
  readonly severity: "info" | "warning" | "critical";
  readonly topic: "weight_grist" | "fiber_stretch" | "drape_growth" | "durability" | "care" | "ply_definition" | "gauge";
  readonly message: string;
}

export interface YarnSubstitutionOutput {
  readonly overallVerdict:
    | "great_match"
    | "usable_with_swatch_adjustment"
    | "caution_fiber_or_weight_mismatch"
    | "poor_match";
  readonly originalGristMetersPerGram: number;
  readonly originalGristYardsPerGram: number;
  readonly substituteGristMetersPerGram: number;
  readonly substituteGristYardsPerGram: number;
  readonly gristDifferencePercent: number;
  readonly cycCategoryDelta: number;
  readonly totalMetersRequired: number;
  readonly totalYardsRequired: number;
  readonly totalMetersWithBuffer: number;
  readonly totalYardsWithBuffer: number;
  readonly substituteSkeinsByLength: number;
  readonly substituteSkeinsByWeightMatch: number;
  readonly recommendedSubstituteSkeins: number;
  readonly gaugeScaling:
    | { readonly kind: "unavailable"; readonly note: string }
    | {
        readonly kind: "computed";
        readonly widthStitchCountMultiplier: number;
        readonly lengthRowCountMultiplier: number;
        readonly note: string;
      };
  readonly findings: ReadonlyArray<SubstitutionFinding>;
}

function fiberShare(fibers: ReadonlyArray<FiberEntry>, target: FiberEntry["fiber"]): number {
  let sum = 0;
  for (const f of fibers) {
    if (f.fiber === target) {
      sum += f.percent;
    }
  }
  return sum;
}

function plantFiberShare(fibers: ReadonlyArray<FiberEntry>): number {
  return (
    fiberShare(fibers, "cotton") +
    fiberShare(fibers, "mercerized_cotton") +
    fiberShare(fibers, "linen") +
    fiberShare(fibers, "bamboo_viscose")
  );
}

function woolOrElasticShare(fibers: ReadonlyArray<FiberEntry>): number {
  return (
    fiberShare(fibers, "wool_non_superwash") +
    fiberShare(fibers, "wool_superwash") +
    fiberShare(fibers, "merino")
  );
}

function nylonShare(fibers: ReadonlyArray<FiberEntry>): number {
  return fiberShare(fibers, "nylon_polyamide");
}

function highGrowthFiberShare(fibers: ReadonlyArray<FiberEntry>): number {
  return (
    fiberShare(fibers, "alpaca") +
    fiberShare(fibers, "bamboo_viscose") +
    fiberShare(fibers, "silk") +
    fiberShare(fibers, "wool_superwash")
  );
}

function validateFiberTotal(yarn: YarnSpec): Result<number, ToolError> {
  let total = 0;
  for (const f of yarn.fibers) {
    total += f.percent;
  }
  if (total < 98 || total > 102) {
    return toolError(
      "FIBER_SUM_INVALID",
      `Fiber percentages for "${yarn.name}" sum to ${roundTo(total, 1)}% (must be between 98% and 102%).`,
    );
  }
  return ok(total);
}

export function checkCrochetYarnSubstitution(
  input: CheckYarnSubstitutionInput,
): Result<YarnSubstitutionOutput, ToolError> {
  const origFiberCheck = validateFiberTotal(input.originalYarn);
  if (origFiberCheck.status === "error") {
    return origFiberCheck;
  }
  const subFiberCheck = validateFiberTotal(input.substituteYarn);
  if (subFiberCheck.status === "error") {
    return subFiberCheck;
  }

  const origMetersPerSkein = toMeters(input.originalYarn.lengthPerSkein, input.originalYarn.lengthUnit);
  const subMetersPerSkein = toMeters(input.substituteYarn.lengthPerSkein, input.substituteYarn.lengthUnit);

  const origGrist = origMetersPerSkein / input.originalYarn.gramsPerSkein;
  const subGrist = subMetersPerSkein / input.substituteYarn.gramsPerSkein;
  const gristDiffPct = ((subGrist - origGrist) / origGrist) * 100;
  const absGristDiff = Math.abs(gristDiffPct);
  const cycDelta = input.substituteYarn.cycWeight - input.originalYarn.cycWeight;

  const findings: SubstitutionFinding[] = [];

  // 1. Grist & weight equivalence (better than CYC label alone!)
  const origSpec = getCycSpec(input.originalYarn.cycWeight);
  const subSpec = getCycSpec(input.substituteYarn.cycWeight);

  if (absGristDiff > 35) {
    findings.push({
      severity: "critical",
      topic: "weight_grist",
      message: `Large grist mismatch: "${input.substituteYarn.name}" (${roundTo(subGrist, 2)} m/g) differs by ${roundTo(gristDiffPct, 1)}% from "${input.originalYarn.name}" (${roundTo(origGrist, 2)} m/g). Expect major gauge/fabric changes.`,
    });
  } else if (absGristDiff > 15) {
    findings.push({
      severity: "warning",
      topic: "weight_grist",
      message: `Moderate grist difference (${roundTo(gristDiffPct, 1)}%). Swatch carefully—your hook size may need to move up or down 0.5–1.0 mm.`,
    });
  } else {
    findings.push({
      severity: "info",
      topic: "weight_grist",
      message: `Close grist match (${roundTo(gristDiffPct, 1)}% difference). Weight equivalence looks strong even beyond CYC labels (${origSpec.label} → ${subSpec.label}).`,
    });
  }

  if (Math.abs(cycDelta) >= 2) {
    findings.push({
      severity: "critical",
      topic: "weight_grist",
      message: `CYC weight differs by ${Math.abs(cycDelta)} categories (${origSpec.label} → ${subSpec.label}). Direct pattern substitution will alter garment proportions drastically.`,
    });
  }

  // 2. Project-specific crochet fiber checks
  const subPlant = plantFiberShare(input.substituteYarn.fibers);
  const subWool = woolOrElasticShare(input.substituteYarn.fibers);
  const subNylon = nylonShare(input.substituteYarn.fibers);
  const subGrowth = highGrowthFiberShare(input.substituteYarn.fibers);
  const origGrowth = highGrowthFiberShare(input.originalYarn.fibers);
  const subChenille = fiberShare(input.substituteYarn.fibers, "polyester_chenille");

  if (input.projectType === "sock") {
    if (subNylon < 10 && subWool >= 50) {
      findings.push({
        severity: "warning",
        topic: "durability",
        message: `Sock contains ${subNylon}% nylon/polyamide. Pure wool crochet socks wear through rapidly at heel/ball unless tightly spun/multi-ply or reinforced with nylon thread.`,
      });
    }
    if (subPlant >= 50) {
      findings.push({
        severity: "critical",
        topic: "fiber_stretch",
        message: `Substitute is ${roundTo(subPlant, 0)}% plant fiber (cotton/linen/bamboo). Plant fibers have almost no elastic rebound—cuffs will slouch and heels will bag out quickly in crochet socks.`,
      });
    }
    if (subWool < 30 && subPlant < 50 && subNylon < 15) {
      findings.push({
        severity: "warning",
        topic: "fiber_stretch",
        message: "Low wool/nylon content for socks. Consider elastic ribbing (sl st BLO or fpdc/bpdc) and check breathability/memory.",
      });
    }
    if (input.substituteYarn.plyConstruction === "singles" || input.substituteYarn.plyConstruction === "chenille") {
      findings.push({
        severity: "critical",
        topic: "durability",
        message: `"${input.substituteYarn.plyConstruction}" construction pills and snaps easily under shoe friction. Use tight multi-ply yarn for socks.`,
      });
    }
  }

  if (input.projectType === "garment") {
    if (subGrowth >= 40 && origGrowth < 25) {
      findings.push({
        severity: "warning",
        topic: "drape_growth",
        message: `Substitute has ${roundTo(subGrowth, 0)}% high-growth fiber (superwash wool, alpaca, bamboo, or silk). Crochet garments are heavy—block swatches hanging gently to catch vertical stretch before committing to yoke/body length.`,
      });
    }
    if (subPlant >= 60 && woolOrElasticShare(input.originalYarn.fibers) >= 60) {
      findings.push({
        severity: "warning",
        topic: "drape_growth",
        message: "Switching from wool to mostly plant fiber changes drape, weight, and elasticity significantly (heavier fabric, sharper stitch definition, minimal bounce).",
      });
    }
  }

  if (input.projectType === "blanket") {
    if (subPlant >= 70 && woolOrElasticShare(input.originalYarn.fibers) >= 50) {
      findings.push({
        severity: "warning",
        topic: "drape_growth",
        message: "A large cotton/linen blanket is substantially heavier and denser than a wool or acrylic blanket—verify finished drape and washer load weight.",
      });
    }
  }

  if (input.projectType === "amigurumi" && subChenille > 0 && input.originalYarn.plyConstruction === "multi_ply_tight") {
    findings.push({
      severity: "warning",
      topic: "ply_definition",
      message: "Chenille hides stitch topology and sheds on tight magic rings; plan a larger hook and reinforced starter ring.",
    });
  }

  // 3. Machine-washable care check
  const nonSuperwashWool =
    fiberShare(input.substituteYarn.fibers, "wool_non_superwash") +
    fiberShare(input.substituteYarn.fibers, "merino") +
    fiberShare(input.substituteYarn.fibers, "alpaca") +
    fiberShare(input.substituteYarn.fibers, "mohair");
  if (input.preferMachineWashable && nonSuperwashWool >= 20) {
    findings.push({
      severity: "warning",
      topic: "care",
      message: `Substitute contains ${roundTo(nonSuperwashWool, 0)}% non-superwash animal fiber and may felt in a washing machine.`,
    });
  }

  // 4. Skein count math (always buy enough by length; note weight-equivalent too)
  const totalMetersRequired = origMetersPerSkein * input.originalSkeinsNeeded;
  const totalMetersWithBuffer = totalMetersRequired * (1 + input.safetyBufferPercent / 100);
  const skeinsByLength = Math.ceil(totalMetersWithBuffer / subMetersPerSkein);

  const totalGramsOrig = input.originalYarn.gramsPerSkein * input.originalSkeinsNeeded;
  const skeinsByWeight = Math.ceil((totalGramsOrig * (1 + input.safetyBufferPercent / 100)) / input.substituteYarn.gramsPerSkein);

  // Use length-based requirement as primary (meters of stitch length govern crochet fabric coverage)
  const recommendedSkeins = skeinsByLength;

  // 5. Optional gauge scaling factor
  let gaugeScaling: YarnSubstitutionOutput["gaugeScaling"];
  if (
    input.originalYarn.gaugeSpec.kind === "provided" &&
    input.substituteYarn.gaugeSpec.kind === "provided"
  ) {
    const oG = input.originalYarn.gaugeSpec.gauge;
    const sG = input.substituteYarn.gaugeSpec.gauge;
    const oStsPerCm = oG.stitches / toCm(oG.swatchWidth, oG.unit);
    const oRowsPerCm = oG.rows / toCm(oG.swatchHeight, oG.unit);
    const sStsPerCm = sG.stitches / toCm(sG.swatchWidth, sG.unit);
    const sRowsPerCm = sG.rows / toCm(sG.swatchHeight, sG.unit);
    const wMult = sStsPerCm / oStsPerCm;
    const hMult = sRowsPerCm / oRowsPerCm;

    if (Math.abs(wMult - 1) > 0.08 || Math.abs(hMult - 1) > 0.08) {
      findings.push({
        severity: "warning",
        topic: "gauge",
        message: `Gauge mismatch: multiply pattern stitch counts by ${roundTo(wMult, 3)}× and row counts by ${roundTo(hMult, 3)}× (or change hook size and re-swatch).`,
      });
    }

    gaugeScaling = {
      kind: "computed",
      widthStitchCountMultiplier: roundTo(wMult, 3),
      lengthRowCountMultiplier: roundTo(hMult, 3),
      note: "Apply stitch multiplier to widths/circumferences and row multiplier to vertical lengths before rounding to pattern repeats.",
    };
  } else {
    gaugeScaling = {
      kind: "unavailable",
      note: "Provide gauge swatches for both yarns to compute exact stitch/row scaling multipliers.",
    };
  }

  let criticalCount = 0;
  let warningCount = 0;
  for (const f of findings) {
    if (f.severity === "critical") {
      criticalCount += 1;
    } else if (f.severity === "warning") {
      warningCount += 1;
    }
  }

  const overallVerdict: YarnSubstitutionOutput["overallVerdict"] =
    criticalCount >= 2
      ? "poor_match"
      : criticalCount === 1
        ? "caution_fiber_or_weight_mismatch"
        : warningCount >= 1
          ? "usable_with_swatch_adjustment"
          : "great_match";

  return ok({
    overallVerdict,
    originalGristMetersPerGram: roundTo(origGrist, 2),
    originalGristYardsPerGram: roundTo(fromMeters(origGrist, "yd"), 2),
    substituteGristMetersPerGram: roundTo(subGrist, 2),
    substituteGristYardsPerGram: roundTo(fromMeters(subGrist, "yd"), 2),
    gristDifferencePercent: roundTo(gristDiffPct, 1),
    cycCategoryDelta: cycDelta,
    totalMetersRequired: roundTo(totalMetersRequired, 0),
    totalYardsRequired: roundTo(fromMeters(totalMetersRequired, "yd"), 0),
    totalMetersWithBuffer: roundTo(totalMetersWithBuffer, 0),
    totalYardsWithBuffer: roundTo(fromMeters(totalMetersWithBuffer, "yd"), 0),
    substituteSkeinsByLength: skeinsByLength,
    substituteSkeinsByWeightMatch: skeinsByWeight,
    recommendedSubstituteSkeins: recommendedSkeins,
    gaugeScaling,
    findings,
  });
}
