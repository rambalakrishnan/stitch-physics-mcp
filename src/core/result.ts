export interface Ok<T> {
  readonly status: "ok";
  readonly data: T;
}

export interface Err<E> {
  readonly status: "error";
  readonly error: E;
}

export type Result<T, E> = Ok<T> | Err<E>;

export interface ToolError {
  readonly code:
    | "INVALID_INPUT"
    | "IMPOSSIBLE_GEOMETRY"
    | "UNKNOWN_STITCH"
    | "INVALID_GRID"
    | "FIBER_SUM_INVALID";
  readonly message: string;
  readonly details: ReadonlyArray<string>;
}

export function ok<T>(data: T): Ok<T> {
  return { status: "ok", data };
}

export function err<E>(error: E): Err<E> {
  return { status: "error", error };
}

export function toolError(
  code: ToolError["code"],
  message: string,
  details: ReadonlyArray<string> = [],
): Err<ToolError> {
  return err({ code, message, details });
}

export function assertNever(value: never, context: string): never {
  throw new Error(`Unhandled discriminated union variant in ${context}: ${JSON.stringify(value)}`);
}

export function formatUnknownError(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  if (typeof error === "string") {
    return error;
  }
  try {
    return JSON.stringify(error);
  } catch {
    return "Unserializable unknown error";
  }
}

export function getAt<T>(items: ReadonlyArray<T>, index: number): T | undefined {
  if (!Number.isInteger(index) || index < 0 || index >= items.length) {
    return undefined;
  }
  return items[index];
}
