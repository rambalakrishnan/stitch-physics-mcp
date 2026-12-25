import { assertNever } from "./result.js";

export type LengthUnit = "in" | "cm";
export type YarnLengthUnit = "yd" | "m";
export type CycWeight = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;

export const CM_PER_INCH = 2.54;
export const METERS_PER_YARD = 0.9144;

export function toCm(value: number, unit: LengthUnit): number {
  switch (unit) {
    case "cm":
      return value;
    case "in":
      return value * CM_PER_INCH;
    default:
      return assertNever(unit, "toCm");
  }
}

export function fromCm(cm: number, unit: LengthUnit): number {
  switch (unit) {
    case "cm":
      return cm;
    case "in":
      return cm / CM_PER_INCH;
    default:
      return assertNever(unit, "fromCm");
  }
}

export function toMeters(value: number, unit: YarnLengthUnit): number {
  switch (unit) {
    case "m":
      return value;
    case "yd":
      return value * METERS_PER_YARD;
    default:
      return assertNever(unit, "toMeters");
  }
}

export function fromMeters(meters: number, unit: YarnLengthUnit): number {
  switch (unit) {
    case "m":
      return meters;
    case "yd":
      return meters / METERS_PER_YARD;
    default:
      return assertNever(unit, "fromMeters");
  }
}

export function roundTo(value: number, decimals: number): number {
  const factor = Math.pow(10, decimals);
  return Math.round(value * factor) / factor;
}

export function gcd(a: number, b: number): number {
  let x = Math.abs(Math.trunc(a));
  let y = Math.abs(Math.trunc(b));
  while (y !== 0) {
    const t = y;
    y = x % y;
    x = t;
  }
  return x === 0 ? 1 : x;
}

export function lcm(a: number, b: number): number {
  const absA = Math.abs(Math.trunc(a));
  const absB = Math.abs(Math.trunc(b));
  if (absA === 0 || absB === 0) {
    return 0;
  }
  return (absA / gcd(absA, absB)) * absB;
}

export function roundToEven(value: number): number {
  const rounded = Math.round(value / 2) * 2;
  return rounded < 2 ? 2 : rounded;
}

export function roundToMultipleWithOffset(
  target: number,
  multiple: number,
  offset: number,
): number {
  if (multiple <= 0) {
    return Math.max(1, Math.round(target));
  }
  const k = Math.max(1, Math.round((target - offset) / multiple));
  const candidate = k * multiple + offset;
  return candidate < 1 ? candidate + multiple : candidate;
}

export interface CycWeightSpec {
  readonly cyc: CycWeight;
  readonly label: string;
  /** Typical meters of yarn per 100 cm^2 of basic crochet fabric (dc/hdc mid-range estimate). */
  readonly estMetersPer100SqCm: number;
  /** Typical meters per gram (grist midpoint) for sanity checking. */
  readonly typicalMetersPerGram: number;
  readonly typicalMinMetersPerGram: number;
  readonly typicalMaxMetersPerGram: number;
  readonly recommendedHookMmRange: readonly [number, number];
}

export function getCycSpec(weight: CycWeight): CycWeightSpec {
  switch (weight) {
    case 0:
      return {
        cyc: 0,
        label: "Lace (#0)",
        estMetersPer100SqCm: 19.5,
        typicalMetersPerGram: 8.0,
        typicalMinMetersPerGram: 6.0,
        typicalMaxMetersPerGram: 16.0,
        recommendedHookMmRange: [1.5, 2.25],
      };
    case 1:
      return {
        cyc: 1,
        label: "Super Fine / Fingering / Sock (#1)",
        estMetersPer100SqCm: 15.0,
        typicalMetersPerGram: 4.0,
        typicalMinMetersPerGram: 3.3,
        typicalMaxMetersPerGram: 5.5,
        recommendedHookMmRange: [2.25, 3.5],
      };
    case 2:
      return {
        cyc: 2,
        label: "Fine / Sport / Baby (#2)",
        estMetersPer100SqCm: 12.2,
        typicalMetersPerGram: 3.0,
        typicalMinMetersPerGram: 2.5,
        typicalMaxMetersPerGram: 3.5,
        recommendedHookMmRange: [3.5, 4.5],
      };
    case 3:
      return {
        cyc: 3,
        label: "Light / DK (#3)",
        estMetersPer100SqCm: 9.8,
        typicalMetersPerGram: 2.35,
        typicalMinMetersPerGram: 2.0,
        typicalMaxMetersPerGram: 2.8,
        recommendedHookMmRange: [4.5, 5.5],
      };
    case 4:
      return {
        cyc: 4,
        label: "Medium / Worsted / Aran (#4)",
        estMetersPer100SqCm: 7.4,
        typicalMetersPerGram: 1.85,
        typicalMinMetersPerGram: 1.4,
        typicalMaxMetersPerGram: 2.2,
        recommendedHookMmRange: [5.5, 6.5],
      };
    case 5:
      return {
        cyc: 5,
        label: "Bulky / Chunky (#5)",
        estMetersPer100SqCm: 5.4,
        typicalMetersPerGram: 1.15,
        typicalMinMetersPerGram: 0.85,
        typicalMaxMetersPerGram: 1.5,
        recommendedHookMmRange: [6.5, 9.0],
      };
    case 6:
      return {
        cyc: 6,
        label: "Super Bulky (#6)",
        estMetersPer100SqCm: 3.8,
        typicalMetersPerGram: 0.72,
        typicalMinMetersPerGram: 0.45,
        typicalMaxMetersPerGram: 0.95,
        recommendedHookMmRange: [9.0, 15.0],
      };
    case 7:
      return {
        cyc: 7,
        label: "Jumbo (#7)",
        estMetersPer100SqCm: 2.5,
        typicalMetersPerGram: 0.35,
        typicalMinMetersPerGram: 0.12,
        typicalMaxMetersPerGram: 0.55,
        recommendedHookMmRange: [15.0, 25.0],
      };
    default:
      return assertNever(weight, "getCycSpec");
  }
}

export function estimateMetersForAreaCm2(
  areaCm2: number,
  cycWeight: CycWeight,
  fabricDensityFactor: number,
): number {
  const spec = getCycSpec(cycWeight);
  return (areaCm2 / 100) * spec.estMetersPer100SqCm * fabricDensityFactor;
}
