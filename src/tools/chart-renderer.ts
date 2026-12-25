import { assertNever, getAt, ok, toolError } from "../core/result.js";
import type { Result, ToolError } from "../core/result.js";
import { fromMeters, roundTo } from "../core/units.js";
import type { RenderChartInput } from "../schemas.js";

interface LegendEntry {
  readonly symbol: string;
  readonly label: string;
  readonly hexColor: string;
  readonly textColor: "#111111" | "#FFFFFF";
}

export interface ColorStitchSummary {
  readonly symbol: string;
  readonly label: string;
  readonly hexColor: string;
  readonly stitchCount: number;
  readonly percentOfChart: number;
  readonly estimatedLength: number | null;
  readonly estimatedLengthUnit: "m" | "yd" | null;
}

export interface RenderChartOutput {
  readonly title: string;
  readonly technique: RenderChartInput["technique"];
  readonly widthCols: number;
  readonly heightRows: number;
  readonly totalCells: number;
  readonly svg: string;
  readonly writtenInstructions: ReadonlyArray<string>;
  readonly colorTotals: ReadonlyArray<ColorStitchSummary>;
  readonly colorSumCheck: number;
}

function escapeXml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function parseHexChannel(hex: string, start: number): number {
  const slice = hex.slice(start, start + 2);
  const parsed = Number.parseInt(slice, 16);
  return Number.isFinite(parsed) ? parsed : 0;
}

function contrastTextColor(hexColor: string): "#111111" | "#FFFFFF" {
  const r = parseHexChannel(hexColor, 1) / 255;
  const g = parseHexChannel(hexColor, 3) / 255;
  const b = parseHexChannel(hexColor, 5) / 255;
  const toLinear = (c: number): number => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  const luminance = 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
  return luminance > 0.45 ? "#111111" : "#FFFFFF";
}

function runLengthEncode(
  symbols: ReadonlyArray<string>,
  legendMap: ReadonlyMap<string, LegendEntry>,
): string {
  const first = getAt(symbols, 0);
  if (first === undefined) {
    return "";
  }
  const parts: string[] = [];
  let current = first;
  let count = 1;

  for (let i = 1; i < symbols.length; i += 1) {
    const sym = getAt(symbols, i);
    if (sym === undefined) {
      break;
    }
    if (sym === current) {
      count += 1;
    } else {
      const entry = legendMap.get(current);
      const label = entry !== undefined ? `${entry.symbol} (${entry.label})` : current;
      parts.push(`${count} ${label}`);
      current = sym;
      count = 1;
    }
  }
  const lastEntry = legendMap.get(current);
  const lastLabel = lastEntry !== undefined ? `${lastEntry.symbol} (${lastEntry.label})` : current;
  parts.push(`${count} ${lastLabel}`);
  return parts.join(", ");
}

interface RowReadPlan {
  readonly rowNumber: number; // 1-indexed from bottom
  readonly sideLabel: string;
  readonly readDirection: "right_to_left" | "left_to_right";
}

function buildRowReadPlan(
  rowNumber: number,
  direction: Exclude<RenderChartInput["direction"], { readonly kind: "c2c_diagonal" }>,
): RowReadPlan {
  switch (direction.kind) {
    case "flat_alternating": {
      const isOdd = rowNumber % 2 === 1;
      const side = isOdd
        ? direction.firstRowSide
        : direction.firstRowSide === "RS"
          ? "WS"
          : "RS";
      const readDirection =
        side === "RS"
          ? direction.rsReadDirection
          : direction.rsReadDirection === "right_to_left"
            ? "left_to_right"
            : "right_to_left";
      return { rowNumber, sideLabel: side, readDirection };
    }
    case "in_the_round":
      return { rowNumber, sideLabel: "Rnd (RS)", readDirection: direction.readDirection };
    case "overlay_mosaic_rs_only":
      return {
        rowNumber,
        sideLabel: `RS only, cut/rejoin (${rowNumber % 2 === 1 ? "Color A row" : "Color B row"})`,
        readDirection: direction.readDirection,
      };
    default:
      return assertNever(direction, "buildRowReadPlan");
  }
}

function buildC2cDiagonals(
  bottomToTop: ReadonlyArray<ReadonlyArray<string>>,
  width: number,
  height: number,
  firstSquareCorner: "bottom_right" | "bottom_left",
  legendMap: ReadonlyMap<string, LegendEntry>,
): ReadonlyArray<string> {
  const maxDiag = width + height - 2;
  const lines: string[] = [];

  for (let d = 0; d <= maxDiag; d += 1) {
    // Collect coordinates (x from left=0..w-1, y from bottom=0..h-1) along diagonal d.
    const coords: Array<{ readonly x: number; readonly y: number }> = [];
    for (let y = 0; y < height; y += 1) {
      const xFromStart = d - y;
      if (xFromStart >= 0 && xFromStart < width) {
        const x = firstSquareCorner === "bottom_right" ? width - 1 - xFromStart : xFromStart;
        coords.push({ x, y });
      }
    }

    // Alternate direction each diagonal pass (even: bottom-up, odd: top-down)
    const ordered = d % 2 === 0 ? coords : [...coords].reverse();
    const syms: string[] = [];
    for (const pt of ordered) {
      const row = getAt(bottomToTop, pt.y);
      const cell = row !== undefined ? getAt(row, pt.x) : undefined;
      if (cell !== undefined) {
        syms.push(cell);
      }
    }

    const phase =
      d < Math.min(width, height)
        ? "Increase"
        : d > Math.max(width, height) - 1
          ? "Decrease"
          : "Transition";
    const arrow = d % 2 === 0 ? "↗" : "↙";
    lines.push(
      `Diag ${d + 1} (${phase}, ${arrow}, ${syms.length} tile(s)): ${runLengthEncode(syms, legendMap)}`,
    );
  }

  return lines;
}

export function renderCrochetChart(
  input: RenderChartInput,
): Result<RenderChartOutput, ToolError> {
  const legendMap = new Map<string, LegendEntry>();
  const orderedLegend: LegendEntry[] = [];
  for (const item of input.legend) {
    if (legendMap.has(item.symbol)) {
      return toolError("INVALID_GRID", `Duplicate legend symbol "${item.symbol}". Each legend symbol must be unique.`);
    }
    const entry: LegendEntry = {
      symbol: item.symbol,
      label: item.label,
      hexColor: item.hexColor,
      textColor: contrastTextColor(item.hexColor),
    };
    legendMap.set(item.symbol, entry);
    orderedLegend.push(entry);
  }

  const height = input.gridRowsTopToBottom.length;
  const firstRowStr = getAt(input.gridRowsTopToBottom, 0);
  if (firstRowStr === undefined) {
    return toolError("INVALID_GRID", "Grid must contain at least one row.");
  }
  const width = firstRowStr.length;
  if (width === 0) {
    return toolError("INVALID_GRID", "Grid rows must not be empty.");
  }

  const topToBottom: string[][] = [];
  const counts = new Map<string, number>();
  for (const item of orderedLegend) {
    counts.set(item.symbol, 0);
  }

  for (let r = 0; r < height; r += 1) {
    const rowStr = getAt(input.gridRowsTopToBottom, r);
    if (rowStr === undefined) {
      return toolError("INVALID_GRID", `Missing grid row index ${r}.`);
    }
    const chars = Array.from(rowStr);
    if (chars.length !== width) {
      return toolError(
        "INVALID_GRID",
        `Non-rectangular grid: row index ${r} (from top) has length ${chars.length}, expected ${width}.`,
      );
    }
    for (let c = 0; c < chars.length; c += 1) {
      const sym = getAt(chars, c);
      if (sym === undefined || !legendMap.has(sym)) {
        return toolError(
          "INVALID_GRID",
          `Unknown symbol "${sym ?? ""}" at visual row ${r + 1}, col ${c + 1}. Every cell must exist in legend.`,
        );
      }
      counts.set(sym, (counts.get(sym) ?? 0) + 1);
    }
    topToBottom.push(chars);
  }

  // Row 1 is the bottom row (standard crochet chart convention)
  const bottomToTop = [...topToBottom].reverse();

  let writtenInstructions: ReadonlyArray<string>;
  if (input.direction.kind === "c2c_diagonal") {
    writtenInstructions = buildC2cDiagonals(
      bottomToTop,
      width,
      height,
      input.direction.firstSquareCorner,
      legendMap,
    );
  } else {
    const lines: string[] = [];
    for (let rowNum = 1; rowNum <= height; rowNum += 1) {
      const rowCells = getAt(bottomToTop, rowNum - 1);
      if (rowCells === undefined) {
        break;
      }
      const plan = buildRowReadPlan(rowNum, input.direction);
      const orderedCells =
        plan.readDirection === "right_to_left" ? [...rowCells].reverse() : rowCells;
      const arrow = plan.readDirection === "right_to_left" ? "R→L" : "L→R";
      lines.push(
        `Row ${plan.rowNumber} (${plan.sideLabel}, ${arrow}, ${width} sts): ${runLengthEncode(orderedCells, legendMap)}`,
      );
    }
    writtenInstructions = lines;
  }

  // Build self-contained printable SVG with row numbers on the starting edge of each row
  const cellW = roundTo(input.cellSizePx * input.cellAspectRatioWidthToHeight, 1);
  const cellH = input.cellSizePx;
  const gridW = width * cellW;
  const gridH = height * cellH;

  const padLeft = 44;
  const padRight = 44;
  const padTop = 44;
  const legendCols = Math.min(4, orderedLegend.length);
  const legendRows = Math.ceil(orderedLegend.length / legendCols);
  const padBottom = 38 + legendRows * 22;
  const svgW = padLeft + gridW + padRight;
  const svgH = padTop + gridH + padBottom;

  const svgLines: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${svgW} ${svgH}" width="${svgW}" height="${svgH}" font-family="ui-sans-serif, system-ui, sans-serif">`,
    `<rect x="0" y="0" width="${svgW}" height="${svgH}" fill="#FFFFFF"/>`,
    `<text x="${svgW / 2}" y="24" text-anchor="middle" font-size="14" font-weight="700" fill="#111111">${escapeXml(input.title)} (${escapeXml(input.technique)}, ${width}×${height})</text>`,
  ];

  const fontSize = Math.max(8, Math.floor(Math.min(cellW, cellH) * 0.48));
  for (let r = 0; r < height; r += 1) {
    const rowCells = getAt(topToBottom, r);
    if (rowCells === undefined) {
      break;
    }
    const y = padTop + r * cellH;
    for (let c = 0; c < width; c += 1) {
      const sym = getAt(rowCells, c);
      if (sym === undefined) {
        break;
      }
      const entry = legendMap.get(sym);
      if (entry === undefined) {
        break;
      }
      const x = padLeft + c * cellW;
      svgLines.push(
        `<rect x="${x}" y="${y}" width="${cellW}" height="${cellH}" fill="${entry.hexColor}" stroke="#CCCCCC" stroke-width="0.75"/>`,
        `<text x="${x + cellW / 2}" y="${y + cellH / 2 + fontSize * 0.35}" text-anchor="middle" font-size="${fontSize}" fill="${entry.textColor}">${escapeXml(entry.symbol)}</text>`,
      );
    }

    // Row number placed on starting edge of that row (from bottom = 1..height)
    const rowNum = height - r;
    if (input.direction.kind === "c2c_diagonal") {
      svgLines.push(
        `<text x="${padLeft + gridW + 8}" y="${y + cellH / 2 + 4}" font-size="10" fill="#444444">${rowNum}</text>`,
      );
    } else {
      const plan = buildRowReadPlan(rowNum, input.direction);
      const numX = plan.readDirection === "right_to_left" ? padLeft + gridW + 8 : padLeft - 8;
      const anchor = plan.readDirection === "right_to_left" ? "start" : "end";
      svgLines.push(
        `<text x="${numX}" y="${y + cellH / 2 + 4}" text-anchor="${anchor}" font-size="10" font-weight="600" fill="#222222">${rowNum}</text>`,
      );
    }
  }

  // Column numbers (bottom, right-to-left) for quick counting
  for (let c = 0; c < width; c += 1) {
    const colLabel =
      input.direction.kind === "c2c_diagonal"
        ? c + 1
        : width - c;
    if (colLabel === 1 || colLabel % 5 === 0 || c === 0 || c === width - 1) {
      const x = padLeft + c * cellW + cellW / 2;
      svgLines.push(
        `<text x="${x}" y="${padTop + gridH + 14}" text-anchor="middle" font-size="9" fill="#555555">${colLabel}</text>`,
      );
    }
  }

  // Bold 5-stitch and 10-stitch guide lines counted from bottom-right origin
  for (let c = 0; c <= width; c += 1) {
    const fromRight = width - c;
    const isOuter = c === 0 || c === width;
    const isMajor = fromRight % 10 === 0;
    const isMid = fromRight % 5 === 0;
    if (isOuter || isMajor || isMid) {
      const x = padLeft + c * cellW;
      const sw = isOuter ? 2 : isMajor ? 1.6 : 1.0;
      const stroke = isOuter ? "#111111" : isMajor ? "#111111" : "#666666";
      svgLines.push(`<line x1="${x}" y1="${padTop}" x2="${x}" y2="${padTop + gridH}" stroke="${stroke}" stroke-width="${sw}"/>`);
    }
  }
  for (let r = 0; r <= height; r += 1) {
    const fromBottom = height - r;
    const isOuter = r === 0 || r === height;
    const isMajor = fromBottom % 10 === 0;
    const isMid = fromBottom % 5 === 0;
    if (isOuter || isMajor || isMid) {
      const y = padTop + r * cellH;
      const sw = isOuter ? 2 : isMajor ? 1.6 : 1.0;
      const stroke = isOuter ? "#111111" : isMajor ? "#111111" : "#666666";
      svgLines.push(`<line x1="${padLeft}" y1="${y}" x2="${padLeft + gridW}" y2="${y}" stroke="${stroke}" stroke-width="${sw}"/>`);
    }
  }

  // Legend
  const legendStartY = padTop + gridH + 28;
  const legendColW = Math.max(90, gridW / legendCols);
  for (let i = 0; i < orderedLegend.length; i += 1) {
    const item = getAt(orderedLegend, i);
    if (item === undefined) {
      break;
    }
    const col = i % legendCols;
    const row = Math.floor(i / legendCols);
    const lx = padLeft + col * legendColW;
    const ly = legendStartY + row * 22;
    const count = counts.get(item.symbol) ?? 0;
    svgLines.push(
      `<rect x="${lx}" y="${ly}" width="14" height="14" fill="${item.hexColor}" stroke="#333333" stroke-width="0.8"/>`,
      `<text x="${lx + 7}" y="${ly + 11}" text-anchor="middle" font-size="9" fill="${item.textColor}">${escapeXml(item.symbol)}</text>`,
      `<text x="${lx + 20}" y="${ly + 11}" font-size="10" fill="#222222">${escapeXml(item.label)} (${count})</text>`,
    );
  }
  svgLines.push("</svg>");

  // Exact per-color summary & sum invariant
  const totalCells = width * height;
  let colorSumCheck = 0;
  const colorTotals: ColorStitchSummary[] = orderedLegend.map((entry) => {
    const stitchCount = counts.get(entry.symbol) ?? 0;
    colorSumCheck += stitchCount;
    let estimatedLength: number | null = null;
    let estimatedLengthUnit: "m" | "yd" | null = null;
    if (input.metersPerStitchSpec.kind === "provided") {
      const m = stitchCount * input.metersPerStitchSpec.metersPerCell;
      estimatedLength = roundTo(fromMeters(m, input.metersPerStitchSpec.lengthUnit), 1);
      estimatedLengthUnit = input.metersPerStitchSpec.lengthUnit;
    }
    return {
      symbol: entry.symbol,
      label: entry.label,
      hexColor: entry.hexColor,
      stitchCount,
      percentOfChart: roundTo((stitchCount / totalCells) * 100, 1),
      estimatedLength,
      estimatedLengthUnit,
    };
  });

  return ok({
    title: input.title,
    technique: input.technique,
    widthCols: width,
    heightRows: height,
    totalCells,
    svg: svgLines.join("\n"),
    writtenInstructions,
    colorTotals,
    colorSumCheck,
  });
}
