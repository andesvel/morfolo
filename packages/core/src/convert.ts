import type { ConversionAdapter } from "./adapters/types.ts";
import { wasmAdapters, webpEncoder } from "./adapters/wasm/index.ts";
import { needsWebpEncoder } from "./catalog.ts";
import { validateParams } from "./params.ts";
import type { AdapterParams } from "./params.ts";
import { findAdapter, registerAdapter } from "./registry.ts";
import { abortError, sourceFormat, toConversionError, untilAborted } from "./shared.ts";
import { ConversionError } from "./types.ts";
import type { ConvertInput } from "./types.ts";
import type { WorkerRequest, WorkerResponse } from "./worker/protocol.ts";

type PendingJob = {
  resolve: (result: Blob) => void;
  reject: (error: ConversionError) => void;
  onProgress?: (pct: number) => void;
};

let worker: Worker | undefined;
const pending = new Map<string, PendingJob>();

for (const adapter of wasmAdapters) {
  registerAdapter(adapter);
}

export async function convert<T extends string>(
  input: ConvertInput<T>,
  onProgress?: (pct: number) => void,
): Promise<Blob> {
  const { signal } = input;
  if (signal?.aborted) throw abortError(signal);
  const from = sourceFormat(input.file, input.from);
  const params = validateParams(input.to, input.params);
  const adapter = findAdapter(from, input.to);
  if (adapter) return runAdapter(adapter, input, params, onProgress);

  if (needsWebpEncoder(from, input.to)) {
    // The canvas still decodes and scales, so ffmpeg only ever gets a PNG.
    const { scale, ...encoding } = params ?? {};
    const toPng = { file: input.file, to: "image/png", signal };
    const png = await requestWorkerConversion(toPng, from, scale === undefined ? undefined : { scale });
    return runAdapter(webpEncoder, { file: png, to: input.to, signal }, encoding, onProgress);
  }

  return requestWorkerConversion(input, from, params, onProgress);
}

type Job = Pick<ConvertInput, "file" | "to" | "signal">;

/** Runs an adapter on this thread. */
async function runAdapter(
  adapter: ConversionAdapter,
  { file, to, signal }: Job,
  params: AdapterParams | undefined,
  onProgress?: (pct: number) => void,
): Promise<Blob> {
  if (adapter.maxInputBytes !== undefined && file.size > adapter.maxInputBytes) {
    throw new ConversionError(
      `Input is ${file.size} bytes; this engine holds at most ${adapter.maxInputBytes}`,
      "INPUT_TOO_LARGE",
    );
  }

  try {
    // The load is shared: aborting stops waiting for it, not the download.
    await untilAborted(adapter.load?.() ?? Promise.resolve(), signal);
    // Also rejects at once when the job is still queued behind another one.
    return await untilAborted(adapter.convert(file, to, params, onProgress, signal), signal);
  } catch (caught) {
    throw toConversionError(caught);
  }
}

function requestWorkerConversion(
  input: Job,
  from: string,
  params: AdapterParams | undefined,
  onProgress?: (pct: number) => void,
): Promise<Blob> {
  const id = crypto.randomUUID();
  const request: WorkerRequest = {
    id,
    type: "convert",
    file: input.file,
    to: input.to,
    from,
    params,
  };

  // On abort the job is forgotten: the worker finishes the image, and its reply is dropped.
  const result = new Promise<Blob>((resolve, reject) => {
    pending.set(id, { resolve, reject, onProgress });
    getWorker().postMessage(request);
  });
  const { signal } = input;
  signal?.addEventListener("abort", () => pending.delete(id), { once: true });
  return untilAborted(result, signal);
}

function getWorker(): Worker {
  if (worker) {
    return worker;
  }

  const next = new Worker(
    new URL("./worker/conversion.worker.ts", import.meta.url),
    { type: "module" },
  );

  next.addEventListener("message", onMessage);
  next.addEventListener("error", onError);
  worker = next;
  return next;
}

function onMessage(event: MessageEvent<WorkerResponse>): void {
  const response = event.data;
  const job = pending.get(response.id);
  if (!job) return;

  if (response.type === "progress") {
    job.onProgress?.(response.pct);
    return;
  }

  pending.delete(response.id);
  if (response.type === "success") {
    job.resolve(response.result);
    return;
  }
  job.reject(new ConversionError(response.error.message, response.error.code));
}

function onError(event: ErrorEvent): void {
  const error = new ConversionError(
    event.message || "Worker failed",
    "WORKER_FAILED",
  );

  for (const job of pending.values()) {
    job.reject(error);
  }

  pending.clear();
  worker?.removeEventListener("message", onMessage);
  worker?.removeEventListener("error", onError);
  worker = undefined;
}
