import { McpServer } from "@modelcontextprotocol/server";
import type { ToolError } from "./core/result.js";
import {
  CheckYarnSubstitutionInputSchema,
  GarmentCalculatorInputSchema,
  RenderChartInputSchema,
  VerifyRowMathInputSchema,
} from "./schemas.js";
import { renderCrochetChart } from "./tools/chart-renderer.js";
import { runGarmentCalculator } from "./tools/garment-calculator.js";
import { verifyCrochetRowMath } from "./tools/row-math-verifier.js";
import { checkCrochetYarnSubstitution } from "./tools/yarn-substitution.js";

function toSuccessResponse(data: unknown): {
  readonly content: Array<{ readonly type: "text"; readonly text: string }>;
} {
  return {
    content: [
      {
        type: "text",
        text: JSON.stringify(data, null, 2),
      },
    ],
  };
}

function toErrorResponse(error: ToolError): {
  readonly content: Array<{ readonly type: "text"; readonly text: string }>;
  readonly isError: true;
} {
  return {
    content: [
      {
        type: "text",
        text: JSON.stringify(error, null, 2),
      },
    ],
    isError: true,
  };
}

export function createStitchPhysicsMcpServer(): McpServer {
  const server = new McpServer({
    name: "stitch-physics-mcp",
    version: "1.0.0",
  });

  server.registerTool(
    "crochet_garment_and_sock_calculator",
    {
      description:
        "Deterministic crochet calculator for toe-up/cuff-down socks (short-row or heel-flap-and-gusset with crochet negative ease), top-down raglan sweaters (33/33/17/17 split, yoke depth & sleeve taper), blankets (repeat rounding, border math, skeins), and exact Bresenham even increase/decrease spacing in US or UK terminology.",
      inputSchema: GarmentCalculatorInputSchema,
    },
    async (args) => {
      const result = runGarmentCalculator(args);
      if (result.status === "error") {
        return toErrorResponse(result.error);
      }
      return toSuccessResponse(result.data);
    },
  );

  server.registerTool(
    "verify_crochet_row_math",
    {
      description:
        "Audits drafted English crochet rows using exact (consumed, produced) stitch signatures, turning-chain conventions (counted vs uncounted), nested repeats, RS/WS parity, and US/UK mix-up checks. Always call before presenting multi-row shaping or stitch-count instructions.",
      inputSchema: VerifyRowMathInputSchema,
    },
    async (args) => {
      const result = verifyCrochetRowMath(args);
      if (result.status === "error") {
        return toErrorResponse(result.error);
      }
      return toSuccessResponse(result.data);
    },
  );

  server.registerTool(
    "render_crochet_chart",
    {
      description:
        "Validates a 2D crochet colorwork/mosaic/tapestry/C2C/filet grid and returns a printable, contrast-checked SVG chart with row numbers on the starting edge PLUS guaranteed 1:1 matching written row-by-row (or C2C diagonal) instructions and exact per-color stitch totals.",
      inputSchema: RenderChartInputSchema,
    },
    async (args) => {
      const result = renderCrochetChart(args);
      if (result.status === "error") {
        return toErrorResponse(result.error);
      }
      return toSuccessResponse(result.data);
    },
  );

  server.registerTool(
    "check_crochet_yarn_substitution",
    {
      description:
        "Compares an original pattern yarn against a candidate substitute yarn using grist (m/g & yd/g), CYC weight delta, crochet-specific fiber/elasticity/growth warnings (socks, garments, blankets, amigurumi), machine-washability, optional gauge scaling multipliers, and skein count math.",
      inputSchema: CheckYarnSubstitutionInputSchema,
    },
    async (args) => {
      const result = checkCrochetYarnSubstitution(args);
      if (result.status === "error") {
        return toErrorResponse(result.error);
      }
      return toSuccessResponse(result.data);
    },
  );

  return server;
}
