import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  CheckYarnSubstitutionInputSchema,
  GarmentCalculatorInputSchema,
  RenderChartInputSchema,
  VerifyRowMathInputSchema,
} from "../src/schemas.js";
import { renderCrochetChart } from "../src/tools/chart-renderer.js";
import { runGarmentCalculator } from "../src/tools/garment-calculator.js";
import { verifyCrochetRowMath } from "../src/tools/row-math-verifier.js";
import { checkCrochetYarnSubstitution } from "../src/tools/yarn-substitution.js";

describe("crochet_garment_and_sock_calculator", () => {
  it("computes a toe-up short-row patterned crochet sock with exact even splits", () => {
    const parsed = GarmentCalculatorInputSchema.parse({
      project: {
        kind: "sock",
        terminology: "US",
        unit: "in",
        gauge: { stitches: 24, rows: 22, swatchWidth: 4, swatchHeight: 4, unit: "in", blocked: true },
        footCircumference: 8.5,
        footLength: 9.5,
        legHeight: 5,
        cuffHeight: 1.5,
        direction: "toe_up",
        heelStyle: "short_row",
        fabricType: "dense_sc_or_colorwork",
        negativeEaseSpec: { kind: "recommended" },
        targetToeLengthSpec: { kind: "auto" },
        repeat: { kind: "multiple", multiple: 8, addExtra: 0 },
        cycWeight: 1,
        safetyBufferPercent: 15,
      },
    });
    const res = runGarmentCalculator(parsed);
    assert.equal(res.status, "ok");
    if (res.status !== "ok" || res.data.kind !== "sock") {
      assert.fail("Expected sock result");
    }
    assert.equal(res.data.totalCircumferenceStitches % 8, 0);
    assert.equal(res.data.instepStitches + res.data.soleStitches, res.data.totalCircumferenceStitches);
    assert.equal(
      (res.data.totalCircumferenceStitches - res.data.toePlan.toeStartStitches) % 4,
      0,
    );
    assert.equal(res.data.heelPlan.style, "short_row");
    if (res.data.heelPlan.style === "short_row") {
      assert.equal(
        res.data.heelPlan.centerStitches + res.data.heelPlan.shortRowTurnsPerSide * 2,
        res.data.heelPlan.heelStitches,
      );
    }
  });

  it("computes a raglan sweater with verified neckline sum", () => {
    const parsed = GarmentCalculatorInputSchema.parse({
      project: {
        kind: "raglan_sweater",
        terminology: "US",
        unit: "in",
        gauge: { stitches: 15, rows: 10, swatchWidth: 4, swatchHeight: 4, unit: "in", blocked: true },
        chestCircumference: 38,
        positiveEase: 4,
        neckCircumference: 20,
        upperArmCircumference: 14,
        wristCircumference: 8,
        yokeDepth: 9,
        bodyLengthFromUnderarm: 14,
        sleeveLengthFromUnderarm: 18,
        cuffDepth: 2,
        cornerStsPerCorner: 1,
        increasesPerCornerPerIncreaseRound: 2,
        underarmChainSpec: { kind: "auto" },
        cycWeight: 4,
        safetyBufferPercent: 15,
      },
    });
    const res = runGarmentCalculator(parsed);
    assert.equal(res.status, "ok");
    if (res.status !== "ok" || res.data.kind !== "raglan_sweater") {
      assert.fail("Expected raglan_sweater result");
    }
    const s = res.data.initialSplit;
    assert.equal(s.front + s.back + s.leftSleeve + s.rightSleeve + s.cornerStsTotal, s.sumCheck);
  });

  it("distributes even crochet increases exactly (Bresenham invariant)", () => {
    const parsed = GarmentCalculatorInputSchema.parse({
      project: {
        kind: "even_shaping",
        terminology: "US",
        stitchName: "sc",
        currentStitches: 53,
        targetStitches: 64,
        workMode: "round",
      },
    });
    const res = runGarmentCalculator(parsed);
    assert.equal(res.status, "ok");
    if (res.status !== "ok" || res.data.kind !== "even_shaping") {
      assert.fail("Expected even_shaping result");
    }
    assert.equal(res.data.shaping.auditConsumed, 53);
    assert.equal(res.data.shaping.auditProduced, 64);
  });

  it("rejects impossible blanket border geometry cleanly", () => {
    const parsed = GarmentCalculatorInputSchema.parse({
      project: {
        kind: "blanket",
        terminology: "US",
        unit: "in",
        gauge: { stitches: 14, rows: 10, swatchWidth: 4, swatchHeight: 4, unit: "in", blocked: true },
        targetWidth: 10,
        targetLength: 10,
        borderWidthPerSide: 6,
        turningChainCount: 2,
        turningChainCountsAsStitch: false,
        repeat: { kind: "none" },
        cycWeight: 4,
        yarnPackSpec: { kind: "none" },
        safetyBufferPercent: 15,
      },
    });
    const res = runGarmentCalculator(parsed);
    assert.equal(res.status, "error");
    if (res.status === "error") {
      assert.equal(res.error.code, "IMPOSSIBLE_GEOMETRY");
    }
  });
});

describe("verify_crochet_row_math", () => {
  it("passes balanced multi-round shaping and catches stitch drift", () => {
    const valid = VerifyRowMathInputSchema.parse({
      terminology: "US",
      startingStitches: 0,
      customStitches: [],
      rows: [
        {
          rowId: "Rnd1",
          mode: "foundation",
          side: "round",
          turnChain: { kind: "none" },
          ops: [{ kind: "stitch", name: "sc", count: 6 }],
          repeatRow: 1,
          claimedProducedStitches: 6,
        },
        {
          rowId: "Rnd2",
          mode: "spiral_round",
          side: "round",
          turnChain: { kind: "none" },
          ops: [{ kind: "stitch", name: "inc", count: 6 }],
          repeatRow: 1,
          claimedProducedStitches: 12,
        },
        {
          rowId: "Rnd3",
          mode: "spiral_round",
          side: "round",
          turnChain: { kind: "none" },
          ops: [{ kind: "group", repeat: 6, ops: [{ kind: "stitch", name: "sc", count: 1 }, { kind: "stitch", name: "inc", count: 1 }] }],
          repeatRow: 1,
          claimedProducedStitches: 18,
        },
      ],
    });
    const okRes = verifyCrochetRowMath(valid);
    assert.equal(okRes.status, "ok");
    if (okRes.status === "ok") {
      assert.equal(okRes.data.status, "valid");
      assert.equal(okRes.data.finalStitchCount, 18);
    }

    const broken = VerifyRowMathInputSchema.parse({
      ...valid,
      rows: [
        ...valid.rows,
        {
          rowId: "Rnd4",
          mode: "spiral_round",
          side: "round",
          turnChain: { kind: "none" },
          ops: [{ kind: "stitch", name: "sc", count: 17 }],
          repeatRow: 1,
          claimedProducedStitches: 18,
        },
      ],
    });
    const badRes = verifyCrochetRowMath(broken);
    assert.equal(badRes.status, "ok");
    if (badRes.status === "ok") {
      assert.equal(badRes.data.status, "mismatch");
      if (badRes.data.status === "mismatch") {
        assert.equal(badRes.data.issues.length, 2);
      }
    }
  });
});

describe("render_crochet_chart", () => {
  it("renders valid SVG and matching 1:1 written instructions & color sums", () => {
    const parsed = RenderChartInputSchema.parse({
      title: "Fair Isle Sock Band & Check",
      technique: "tapestry",
      legend: [
        { symbol: "A", label: "Cream", hexColor: "#F6F1E7" },
        { symbol: "B", label: "Forest", hexColor: "#234E3D" },
      ],
      gridRowsTopToBottom: ["ABABAB", "BABABA", "ABABAB", "AAAAAA"],
      direction: { kind: "in_the_round", readDirection: "right_to_left" },
      cellSizePx: 24,
      cellAspectRatioWidthToHeight: 1.0,
      metersPerStitchSpec: { kind: "provided", metersPerCell: 0.04, lengthUnit: "yd" },
    });
    const res = renderCrochetChart(parsed);
    assert.equal(res.status, "ok");
    if (res.status !== "ok") {
      assert.fail("Expected valid chart");
    }
    assert.equal(res.data.colorSumCheck, 24);
    assert.equal(res.data.writtenInstructions.length, 4);
    assert.match(res.data.writtenInstructions[0] ?? "", /Row 1 .*6 A \(Cream\)/);
    assert.match(res.data.svg, /^<svg /);
  });
});

describe("check_crochet_yarn_substitution", () => {
  it("flags cotton substituted into wool/nylon crochet socks as critical", () => {
    const parsed = CheckYarnSubstitutionInputSchema.parse({
      projectType: "sock",
      originalYarn: {
        name: "Heritage Sock",
        cycWeight: 1,
        lengthPerSkein: 400,
        lengthUnit: "m",
        gramsPerSkein: 100,
        plyConstruction: "multi_ply_tight",
        fibers: [
          { fiber: "wool_superwash", percent: 75 },
          { fiber: "nylon_polyamide", percent: 25 },
        ],
        gaugeSpec: { kind: "none" },
      },
      originalSkeinsNeeded: 1,
      substituteYarn: {
        name: "Fingering Cotton",
        cycWeight: 1,
        lengthPerSkein: 350,
        lengthUnit: "m",
        gramsPerSkein: 100,
        plyConstruction: "multi_ply_tight",
        fibers: [{ fiber: "cotton", percent: 100 }],
        gaugeSpec: { kind: "none" },
      },
      safetyBufferPercent: 10,
      preferMachineWashable: true,
    });
    const res = checkCrochetYarnSubstitution(parsed);
    assert.equal(res.status, "ok");
    if (res.status !== "ok") {
      assert.fail("Expected valid substitution check");
    }
    assert.equal(res.data.overallVerdict, "caution_fiber_or_weight_mismatch");
    assert.equal(res.data.recommendedSubstituteSkeins, 2);
  });
});
