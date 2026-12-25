import {
  buildStitchLookup,
  normalizeStitchName,
} from "../core/crochet-terms.js";
import type { StitchSignature } from "../core/crochet-terms.js";
import { assertNever, ok, toolError } from "../core/result.js";
import type { Result, ToolError } from "../core/result.js";
import type { VerifyRowMathInput } from "../schemas.js";

export interface RowAuditEntry {
  readonly rowId: string;
  readonly iteration: number;
  readonly mode: VerifyRowMathInput["rows"][number]["mode"];
  readonly side: VerifyRowMathInput["rows"][number]["side"];
  readonly baseStitchesAvailable: number;
  readonly consumedFromBase: number;
  readonly producedStitches: number;
  readonly claimedProducedStitches: number | null;
  readonly leftoverBaseStitches: number;
  readonly status: "ok" | "mismatch";
}

export interface RowMathIssue {
  readonly rowId: string;
  readonly iteration: number;
  readonly kind:
    | "CONSUMED_EXCEEDS_AVAILABLE"
    | "UNCONSUMED_STITCHES_LEFT"
    | "CLAIMED_COUNT_MISMATCH"
    | "SIDE_PARITY_WARNING"
    | "TERMINOLOGY_AMBIGUITY";
  readonly message: string;
}

export type VerifyRowMathOutput =
  | {
      readonly status: "valid";
      readonly totalSimulatedRows: number;
      readonly finalStitchCount: number;
      readonly warnings: ReadonlyArray<RowMathIssue>;
      readonly audit: ReadonlyArray<RowAuditEntry>;
    }
  | {
      readonly status: "mismatch";
      readonly totalSimulatedRows: number;
      readonly finalStitchCount: number;
      readonly issues: ReadonlyArray<RowMathIssue>;
      readonly warnings: ReadonlyArray<RowMathIssue>;
      readonly audit: ReadonlyArray<RowAuditEntry>;
    };

function tallyOps(
  ops: VerifyRowMathInput["rows"][number]["ops"],
  lookup: ReadonlyMap<string, StitchSignature>,
  rowId: string,
): Result<{ readonly consumed: number; readonly produced: number }, ToolError> {
  let consumed = 0;
  let produced = 0;

  for (const op of ops) {
    switch (op.kind) {
      case "stitch": {
        const key = normalizeStitchName(op.name);
        const sig = lookup.get(key);
        if (sig === undefined) {
          return toolError(
            "UNKNOWN_STITCH",
            `Row "${rowId}" references unknown stitch "${op.name}". Supply it via customStitches with exact { consumed, produced } counts.`,
          );
        }
        consumed += sig.consumed * op.count;
        produced += sig.produced * op.count;
        break;
      }
      case "group": {
        let groupConsumed = 0;
        let groupProduced = 0;
        for (const inner of op.ops) {
          const key = normalizeStitchName(inner.name);
          const sig = lookup.get(key);
          if (sig === undefined) {
            return toolError(
              "UNKNOWN_STITCH",
              `Row "${rowId}" group references unknown stitch "${inner.name}". Supply it via customStitches with exact { consumed, produced } counts.`,
            );
          }
          groupConsumed += sig.consumed * inner.count;
          groupProduced += sig.produced * inner.count;
        }
        consumed += groupConsumed * op.repeat;
        produced += groupProduced * op.repeat;
        break;
      }
      default:
        return assertNever(op, "tallyOps");
    }
  }

  return ok({ consumed, produced });
}

function flipSide(side: "RS" | "WS"): "RS" | "WS" {
  return side === "RS" ? "WS" : "RS";
}

function containsRawStitch(
  ops: VerifyRowMathInput["rows"][number]["ops"],
  target: string,
): boolean {
  for (const op of ops) {
    switch (op.kind) {
      case "stitch":
        if (normalizeStitchName(op.name) === target) {
          return true;
        }
        break;
      case "group":
        for (const inner of op.ops) {
          if (normalizeStitchName(inner.name) === target) {
            return true;
          }
        }
        break;
      default:
        return assertNever(op, "containsRawStitch");
    }
  }
  return false;
}

export function verifyCrochetRowMath(
  input: VerifyRowMathInput,
): Result<VerifyRowMathOutput, ToolError> {
  const lookup = buildStitchLookup(input.customStitches);
  const issues: RowMathIssue[] = [];
  const warnings: RowMathIssue[] = [];
  const audit: RowAuditEntry[] = [];

  let currentBase = input.startingStitches;
  let lastTurnSide: "RS" | "WS" | null = null;
  let totalSimulatedRows = 0;

  for (const row of input.rows) {
    // Warn on common US/UK mix-ups (non-fatal, since "dc" is valid in both!)
    if (input.terminology === "UK" && containsRawStitch(row.ops, "sc")) {
      warnings.push({
        rowId: row.rowId,
        iteration: 1,
        kind: "TERMINOLOGY_AMBIGUITY",
        message: `Pattern is marked UK terminology, but row "${row.rowId}" uses "sc" (which is US-only; UK equivalent is "dc").`,
      });
    }
    if (input.terminology === "US" && containsRawStitch(row.ops, "htr")) {
      warnings.push({
        rowId: row.rowId,
        iteration: 1,
        kind: "TERMINOLOGY_AMBIGUITY",
        message: `Pattern is marked US terminology, but row "${row.rowId}" uses "htr" (which is UK-only; US equivalent is "hdc").`,
      });
    }

    const opTally = tallyOps(row.ops, lookup, row.rowId);
    if (opTally.status === "error") {
      return opTally;
    }

    let turnConsumed = 0;
    let turnProduced = 0;
    switch (row.turnChain.kind) {
      case "none":
      case "not_counted":
        break;
      case "counted_as_stitch":
        turnProduced = row.turnChain.producedStitches;
        turnConsumed = row.turnChain.skipsFirstBaseStitch ? 1 : 0;
        break;
      default:
        return assertNever(row.turnChain, "verifyCrochetRowMath.turnChain");
    }

    const rowConsumed = opTally.data.consumed + turnConsumed;
    const rowProduced = opTally.data.produced + turnProduced;

    for (let iter = 1; iter <= row.repeatRow; iter += 1) {
      totalSimulatedRows += 1;
      let rowHasError = false;

      // Side parity tracking for turning rows
      if (row.mode === "flat_turn" || row.mode === "turned_round") {
        if (row.side === "round" || row.side === "foundation") {
          warnings.push({
            rowId: row.rowId,
            iteration: iter,
            kind: "SIDE_PARITY_WARNING",
            message: `Row "${row.rowId}" is mode "${row.mode}" but side is "${row.side}". Specify "RS" or "WS" to track colorwork/texture facing.`,
          });
        } else if (lastTurnSide !== null && iter === 1 && row.side === lastTurnSide) {
          warnings.push({
            rowId: row.rowId,
            iteration: iter,
            kind: "SIDE_PARITY_WARNING",
            message: `Row "${row.rowId}" repeats side "${row.side}" back-to-back after turning. Expected "${flipSide(lastTurnSide)}".`,
          });
        }
        if (row.side === "RS" || row.side === "WS") {
          lastTurnSide = iter === 1 ? row.side : flipSide(lastTurnSide ?? row.side);
        }
      } else if (row.mode === "spiral_round" || row.mode === "joined_round") {
        lastTurnSide = null;
      }

      const leftover = currentBase - rowConsumed;
      if (row.mode !== "foundation") {
        if (leftover < 0) {
          rowHasError = true;
          issues.push({
            rowId: row.rowId,
            iteration: iter,
            kind: "CONSUMED_EXCEEDS_AVAILABLE",
            message: `Row "${row.rowId}" (pass ${iter}) consumes ${rowConsumed} base stitches, but only ${currentBase} are available (short by ${Math.abs(leftover)}).`,
          });
        } else if (leftover > 0 && row.mode !== "short_row") {
          rowHasError = true;
          issues.push({
            rowId: row.rowId,
            iteration: iter,
            kind: "UNCONSUMED_STITCHES_LEFT",
            message: `Row "${row.rowId}" (pass ${iter}) consumes ${rowConsumed} of ${currentBase} base stitches, leaving ${leftover} unworked stitch(es). Mark mode="short_row" if intentional.`,
          });
        }
      }

      if (
        row.claimedProducedStitches !== null &&
        rowProduced !== row.claimedProducedStitches
      ) {
        rowHasError = true;
        issues.push({
          rowId: row.rowId,
          iteration: iter,
          kind: "CLAIMED_COUNT_MISMATCH",
          message: `Row "${row.rowId}" (pass ${iter}) actually produces ${rowProduced} stitches, contradicting claimed count ${row.claimedProducedStitches} (delta ${rowProduced - row.claimedProducedStitches}).`,
        });
      }

      audit.push({
        rowId: row.rowId,
        iteration: iter,
        mode: row.mode,
        side: row.side,
        baseStitchesAvailable: currentBase,
        consumedFromBase: rowConsumed,
        producedStitches: rowProduced,
        claimedProducedStitches: row.claimedProducedStitches,
        leftoverBaseStitches: leftover,
        status: rowHasError ? "mismatch" : "ok",
      });

      currentBase = rowProduced;
    }
  }

  if (issues.length > 0) {
    return ok({
      status: "mismatch",
      totalSimulatedRows,
      finalStitchCount: currentBase,
      issues,
      warnings,
      audit,
    });
  }

  return ok({
    status: "valid",
    totalSimulatedRows,
    finalStitchCount: currentBase,
    warnings,
    audit,
  });
}
