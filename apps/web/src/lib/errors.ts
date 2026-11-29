import { ConversionError } from "@morfolo/core";
import type { ConversionErrorCode } from "@morfolo/core";
import type { Messages } from "../i18n/en.ts";

/** Codes whose raw message carries engine output worth showing (never translated). */
const WITH_DETAIL: ReadonlySet<ConversionErrorCode> = new Set([
  "CONVERSION_FAILED",
  "INVALID_PARAMS",
  "ENGINE_LOAD_FAILED",
  "WORKER_FAILED",
]);

/** A failure kept by code, so its text follows the current locale. */
export type AppError = {
  code: ConversionErrorCode;
  /** The engine's own message (ffmpeg log tail, HTTP status), untranslated. */
  detail?: string;
};

export function toAppError(caught: unknown): AppError {
  if (caught instanceof ConversionError) {
    return { code: caught.code, detail: WITH_DETAIL.has(caught.code) ? caught.message : undefined };
  }
  return { code: "CONVERSION_FAILED", detail: caught instanceof Error ? caught.message : undefined };
}

export function isAborted(caught: unknown): boolean {
  return caught instanceof ConversionError && caught.code === "ABORTED";
}

/** Localized summary for the code. */
export function errorSummary(t: Messages, error: AppError): string {
  return t.errors.codes[error.code];
}

/** Summary plus the engine's detail, for toasts and tooltips. */
export function errorText(t: Messages, error: AppError): string {
  const summary = errorSummary(t, error);
  return error.detail ? `${summary}. ${error.detail}` : summary;
}
