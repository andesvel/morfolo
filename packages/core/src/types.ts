import type { ParamsFor } from "./params.ts";

/**
 * A conversion request. With a literal `to` ("image/jpeg"), `params` is typed
 * for that format; with a plain string it accepts any target's params, and
 * the check happens at runtime (INVALID_PARAMS).
 */
export type ConvertInput<T extends string = string> = {
  file: Blob;
  to: T;
  from?: string;
  params?: ParamsFor<T>;
  /** Aborting rejects with ABORTED; a running ffmpeg job is killed and the engine reloads (from cache) on next use. */
  signal?: AbortSignal;
};

/**
 * Why a conversion failed. Stable across minor versions: match on these, not
 * on messages.
 * - UNKNOWN_SOURCE: the file has no type and no `from` was given.
 * - UNSUPPORTED_FORMAT: no adapter converts this pair.
 * - INVALID_PARAMS: a params key or value is wrong for the target format.
 * - INPUT_TOO_LARGE: the file exceeds what the engine can hold in memory.
 * - ENGINE_LOAD_FAILED: the ffmpeg core could not be downloaded or started.
 * - WORKER_FAILED: the conversion worker crashed.
 * - ABORTED: the input's signal was aborted.
 * - CONVERSION_FAILED: the adapter ran and failed (ffmpeg's log tail is in the message).
 */
export type ConversionErrorCode =
  | "UNKNOWN_SOURCE"
  | "UNSUPPORTED_FORMAT"
  | "INVALID_PARAMS"
  | "INPUT_TOO_LARGE"
  | "ENGINE_LOAD_FAILED"
  | "WORKER_FAILED"
  | "ABORTED"
  | "CONVERSION_FAILED";

export class ConversionError extends Error {
  readonly code: ConversionErrorCode;

  constructor(message: string, code: ConversionErrorCode = "CONVERSION_FAILED", options?: ErrorOptions) {
    super(message, options);
    this.name = "ConversionError";
    this.code = code;
  }
}
