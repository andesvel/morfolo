// Runs on the main thread. Must never be imported from worker/.
import { FFmpeg } from "@ffmpeg/ffmpeg";
import { canonicalize, extensionFor } from "../../formats.ts";
import { abortError } from "../../shared.ts";
import { ConversionError } from "../../types.ts";
import type { ConversionAdapter } from "../types.ts";
import type { AdapterParams } from "../../params.ts";

// The one pinned core version; configureEngine can override it per app.
const FFMPEG_CORE_VERSION = "0.12.9";
const ENGINE_CACHE_PREFIX = "morfolo-ffmpeg-";

export type EngineConfig = {
  /** @ffmpeg/core version. Defaults to the version this release was tested with. */
  version?: string;
  /**
   * Directory serving ffmpeg-core.js and ffmpeg-core.wasm (the package's
   * dist/esm), e.g. on your own origin. Defaults to unpkg for `version`.
   */
  baseURL?: string;
};

type EngineFiles = { js: string; wasm: string; cache: string };

function resolveFiles({ version = FFMPEG_CORE_VERSION, baseURL }: EngineConfig): EngineFiles {
  const base = (baseURL ?? `https://unpkg.com/@ffmpeg/core@${version}/dist/esm`).replace(/\/+$/, "");
  return {
    js: `${base}/ffmpeg-core.js`,
    wasm: `${base}/ffmpeg-core.wasm`,
    // Entries are keyed by full URL, so two origins of one version never mix.
    cache: `${ENGINE_CACHE_PREFIX}${version}`,
  };
}

let files = resolveFiles({});

// ffmpeg.wasm keeps the whole input in a 32-bit WebAssembly heap.
const MAX_INPUT_BYTES = 2 * 1024 ** 3;

const ffmpeg = new FFmpeg();
let loadPromise: Promise<void> | undefined;
let queue: Promise<unknown> = Promise.resolve();
let fileSeq = 0;
const LOG_TAIL_LIMIT = 20;
const logTail: string[] = [];

function captureLog({ type, message }: { type: string; message: string }): void {
  logTail.push(`${type} ${message}`);
  if (logTail.length > LOG_TAIL_LIMIT) {
    logTail.shift();
  }
}

function runExclusive<T>(task: () => Promise<T>): Promise<T> {
  const run = queue.then(task);
  queue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

function extensionForFile(mime: string): string {
  const ext = extensionFor(canonicalize(mime) ?? mime);
  if (!ext) {
    throw new Error(`Unsupported ffmpeg format: ${mime}`);
  }
  return ext;
}

/** Codecs ffmpeg would otherwise pick per container, made explicit so results never depend on the build. */
const DEFAULT_CODECS: Readonly<Record<string, { video?: string; audio: string }>> = {
  "audio/mpeg": { audio: "libmp3lame" },
  "audio/aac": { audio: "aac" },
  "audio/mp4": { audio: "aac" },
  "audio/ogg": { audio: "libvorbis" },
  "audio/webm": { audio: "libopus" },
  "audio/flac": { audio: "flac" },
  "audio/wav": { audio: "pcm_s16le" },
  "video/mp4": { video: "libx264", audio: "aac" },
  "video/webm": { video: "libvpx-vp9", audio: "libopus" },
  "video/ogg": { video: "libtheora", audio: "libvorbis" },
};

/** Audio formats whose files can carry cover art. */
const COVER_TARGETS: ReadonlySet<string> = new Set(["audio/mpeg", "audio/mp4", "audio/flac"]);
// Every video stream (v) minus the real ones (V) leaves the cover art, copied as it is.
const COVER_ARGS = ["-map", "0:v?", "-map", "-0:V?", "-c:v", "copy", "-disposition:v", "attached_pic"];

function num(params: AdapterParams, key: string): number | undefined {
  const value = params[key];
  return typeof value === "number" ? value : undefined;
}

function str(params: AdapterParams, key: string): string | undefined {
  const value = params[key];
  return typeof value === "string" ? value : undefined;
}

/** Maps params (already checked by validateParams for this target) to ffmpeg flags. */
function flagArgs(to: string, params: AdapterParams = {}): string[] {
  if (to === "image/webp") {
    // libwebp's scale is 0 to 100, and 80 is what a canvas uses by default.
    return ["-c:v", "libwebp", "-q:v", String(Math.round((num(params, "quality") ?? 0.8) * 100))];
  }

  const defaults = DEFAULT_CODECS[to];
  const args: string[] = [];
  const add = (flag: string, value: string | number | undefined) => {
    if (value !== undefined) args.push(flag, String(value));
  };

  if (defaults?.video) {
    const videoCodec = str(params, "videoCodec") ?? defaults.video;
    const bitrate = num(params, "videoBitrateKbps");
    const crf = num(params, "crf");
    args.push("-c:v", videoCodec);
    add("-b:v", bitrate === undefined ? undefined : `${bitrate}k`);
    add("-crf", crf);
    // VP9 needs a zero target bitrate for constant-quality mode.
    if (videoCodec === "libvpx-vp9" && crf !== undefined && bitrate === undefined) args.push("-b:v", "0");
    add("-q:v", num(params, "videoQuality"));
    add("-preset", str(params, "preset"));
    if (videoCodec.startsWith("libvpx")) {
      const fast = params.speed === "fast";
      args.push("-deadline", fast ? "realtime" : "good", "-cpu-used", fast ? "8" : "4");
    }
    if (params.dropAudio === true) {
      args.push("-an");
      return args;
    }
    args.push("-c:a", defaults.audio);
    const audioBitrate = num(params, "audioBitrateKbps");
    add("-b:a", audioBitrate === undefined ? undefined : `${audioBitrate}k`);
    return args;
  }

  // Audio only: ffmpeg would keep a video in M4A and OGG, and crash on cover art in OGG.
  args.push("-map", "0:a:0");
  if (defaults) args.push("-c:a", str(params, "audioCodec") ?? defaults.audio);
  // ffmpeg doesn't know .weba.
  if (to === "audio/webm") args.push("-f", "webm");
  const bitrate = num(params, "bitrateKbps");
  add("-b:a", bitrate === undefined ? undefined : `${bitrate}k`);
  add("-q:a", num(params, "vbrQuality") ?? num(params, "vorbisQuality"));
  add("-compression_level", num(params, "compressionLevel"));
  add("-ar", num(params, "sampleRate"));
  add("-ac", num(params, "channels"));
  return args;
}

async function cleanup(path: string): Promise<void> {
  try {
    await ffmpeg.deleteFile(path);
  } catch {
    // Best effort: the in-memory FS is rebuilt on every load.
  }
}

export type EngineStatus = "idle" | "loading" | "ready" | "error";

type DownloadEvent = {
  url: string | URL;
  total: number;
  received: number;
};

let engine: EngineStatus = "idle";
ffmpeg.on("log", captureLog);
let warmupListener: ((pct: number) => void) | undefined;

export function engineStatus(): EngineStatus {
  return engine;
}

/**
 * Points the engine at another core version or origin (self-hosting keeps
 * unpkg out of your CSP). Call it before the engine loads; while it is
 * loading or loaded this throws, since the running core can't be swapped.
 * configureEngine({}) restores the defaults.
 */
export function configureEngine(config: EngineConfig): void {
  if (engine === "loading" || engine === "ready") {
    throw new Error("configureEngine must run before the ffmpeg engine loads");
  }
  files = resolveFiles(config);
}

/**
 * Warms up the ffmpeg engine ahead of the first conversion.
 * onProgress receives 0..100 (byte-weighted across both core files),
 * or -1 while any download size is unknown (missing Content-Length).
 */
export function warmupEngine(
  onProgress?: (pct: number) => void,
): Promise<void> {
  if (onProgress) {
    warmupListener = onProgress;
  }
  return ensureLoaded();
}

function createDownloadTracker(
  urls: readonly string[],
): (event: DownloadEvent) => void {
  const totals = new Map<string, number>(urls.map((url) => [url, -1]));
  const received = new Map<string, number>(urls.map((url) => [url, 0]));

  return (event) => {
    const url = String(event.url);
    totals.set(url, event.total);
    received.set(url, event.received);

    let anyUnknown = false;
    let totalBytes = 0;
    for (const value of totals.values()) {
      if (value < 0) {
        anyUnknown = true;
      }
      totalBytes += Math.max(0, value);
    }
    let receivedBytes = 0;
    for (const value of received.values()) {
      receivedBytes += value;
    }

    if (anyUnknown || totalBytes <= 0) {
      warmupListener?.(-1);
      return;
    }

    const pct = Math.round((receivedBytes / totalBytes) * 100);
    warmupListener?.(Math.max(0, Math.min(100, pct)));
  };
}

function cacheAvailable(): boolean {
  return typeof caches !== "undefined";
}

/** True when both core files are already in this browser's Cache Storage. */
export async function isEngineCached(): Promise<boolean> {
  // caches.has first: caches.open would create an empty cache as a side effect.
  const { cache: name, js: jsURL, wasm: wasmURL } = files;
  if (!cacheAvailable() || !(await caches.has(name))) return false;
  const cache = await caches.open(name);
  const [js, wasm] = await Promise.all([cache.match(jsURL), cache.match(wasmURL)]);
  return Boolean(js && wasm);
}

/**
 * Deletes every cached ffmpeg core (any version) and unloads the running
 * engine, so the next audio/video conversion downloads it again.
 */
export async function clearEngineCache(): Promise<void> {
  if (cacheAvailable()) {
    const names = await caches.keys();
    await Promise.all(
      names.filter((name) => name.startsWith(ENGINE_CACHE_PREFIX)).map((name) => caches.delete(name)),
    );
  }
  if (engine === "ready") {
    ffmpeg.terminate();
  }
  if (engine !== "loading") {
    engine = "idle";
    loadPromise = undefined;
  }
}

/**
 * Downloads a core file, reporting bytes as they arrive. Content-Length only
 * counts as the total when the body is not compressed: a compressing CDN
 * (jsDelivr, most self-hosted origins) sends the compressed length, which
 * never matches the decoded bytes. @ffmpeg/util's toBlobURL fails on exactly
 * that, so the engine downloads on its own.
 */
async function download(url: string, mime: string, tracker: (event: DownloadEvent) => void): Promise<Blob> {
  const response = await fetch(url);
  if (!response.ok || !response.body) {
    throw new Error(`HTTP ${response.status} for ${url}`);
  }
  const length = Number(response.headers.get("Content-Length"));
  const total = response.headers.has("Content-Encoding") || !length ? -1 : length;

  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let received = 0;
  const reader = response.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    received += value.byteLength;
    tracker({ url, total, received });
  }
  tracker({ url, total: received, received });
  return new Blob(chunks, { type: mime });
}

// What upstream's build script sets "to support libopus"; no published core has it yet.
const STACK_BYTES = 5 * 1024 ** 2;
const RUN_FFMPEG = 'Module["_ffmpeg"](';

/**
 * The published core runs on a 64 KiB stack. Stereo libopus needs about 73 KiB
 * and libvpx-vp9 up to 79, so both overwrite ffmpeg's globals and crash with
 * "memory access out of bounds". This points the stack at a larger heap block
 * before each run. A core without the expected call loads unchanged.
 */
function growStack(js: string): string {
  const top = `Module["morfoloStackTop"]??=(_malloc(${STACK_BYTES})+${STACK_BYTES})&-16`;
  return js.replace(RUN_FFMPEG, `stackRestore(${top}),${RUN_FFMPEG}`);
}

/**
 * Blob URL for a core file: served from Cache Storage when present,
 * otherwise downloaded once and stored for next time, always as published:
 * `patch` only applies to the copy that runs.
 */
async function coreBlobURL(
  url: string,
  mime: string,
  tracker: (event: DownloadEvent) => void,
  patch?: (source: string) => string,
): Promise<string> {
  const toURL = async (blob: Blob) =>
    URL.createObjectURL(new Blob([patch ? patch(await blob.text()) : blob], { type: mime }));
  const cache = cacheAvailable() ? await caches.open(files.cache) : undefined;
  const hit = await cache?.match(url);
  if (hit) {
    const blob = await hit.blob();
    tracker({ url, total: blob.size, received: blob.size });
    return toURL(blob);
  }

  const blob = await download(url, mime, tracker);
  if (cache) {
    try {
      await cache.put(url, new Response(blob, { headers: { "Content-Type": mime } }));
    } catch {
      // Quota or private mode: the engine still loads, it just won't be cached.
    }
  }
  return toURL(blob);
}

async function ensureLoaded(): Promise<void> {
  if (!loadPromise) {
    engine = "loading";
    loadPromise = (async () => {
      const tracker = createDownloadTracker([files.js, files.wasm]);
      const [coreURL, wasmURL] = await Promise.all([
        coreBlobURL(files.js, "text/javascript", tracker, growStack),
        coreBlobURL(files.wasm, "application/wasm", tracker),
      ]);
      await ffmpeg.load({ coreURL, wasmURL });
      engine = "ready";
      warmupListener = undefined;
    })().catch((caught: unknown) => {
      engine = "error";
      loadPromise = undefined;
      warmupListener = undefined;
      const reason = caught instanceof Error ? caught.message : String(caught);
      throw new ConversionError(`ffmpeg engine failed to load: ${reason}`, "ENGINE_LOAD_FAILED", {
        cause: caught,
      });
    });
  }

  await loadPromise;
}

export const wasmAdapters: readonly ConversionAdapter[] = [
  {
    id: "wasm-adapter",
    kind: "wasm",
    from: [
      "audio/wav",
      "audio/mpeg",
      "audio/flac",
      "audio/ogg",
      "audio/aac",
      "audio/mp4",
      "audio/webm",
      "video/mp4",
      "video/webm",
      "video/ogg",
    ],
    to: [
      "audio/wav",
      "audio/mpeg",
      "audio/flac",
      "audio/ogg",
      "audio/aac",
      "audio/mp4",
      "audio/webm",
      "video/mp4",
      "video/webm",
      "video/ogg",
    ],
    maxInputBytes: MAX_INPUT_BYTES,
    load: ensureLoaded,
    convert: async (file, to, params, onProgress, signal) =>
      runExclusive(async () => {
        // Aborted while queued behind another job: never touch the engine.
        if (signal?.aborted) throw abortError(signal);
        await ensureLoaded();
        logTail.length = 0;

        const seq = ++fileSeq;
        const inputExt =
          extensionFor(canonicalize(file.type) ?? file.type) ?? "bin";
        const inputPath = `input-${seq}.${inputExt}`;
        const outputPath = `output-${seq}.${extensionForFile(to)}`;

        const reportProgress = ({ progress }: { progress: number }): void => {
          if (progress >= 0) {
            onProgress?.(Math.round(Math.min(progress, 1) * 100));
          }
        };

        // Drops the core, which is also the only way to stop a running exec.
        // The next job reloads it from cache.
        const kill = () => {
          ffmpeg.terminate();
          engine = "idle";
          loadPromise = undefined;
        };
        ffmpeg.on("progress", reportProgress);
        signal?.addEventListener("abort", kill, { once: true });

        try {
          await ffmpeg.writeFile(
            inputPath,
            new Uint8Array(await file.arrayBuffer()),
          );

          const run = (extraArgs: readonly string[]) =>
            ffmpeg
              .exec(["-i", inputPath, ...flagArgs(to, params), ...extraArgs, outputPath])
              .catch((caught: unknown) => {
                // Bad files end in an exit code; a rejection means the core itself
                // crashed and its memory is corrupt, so every later job would fail too.
                if (!signal?.aborted) kill();
                throw caught;
              });

          const takesCover = COVER_TARGETS.has(to);
          let exitCode = await run(takesCover ? COVER_ARGS : []);
          // A cover the format rejects (a GIF, a damaged image) must not cost the audio.
          if (exitCode !== 0 && takesCover) exitCode = await run([]);

          if (exitCode !== 0) {
            const tail = logTail.slice(-5).join(" | ");
            throw new Error(
              tail.length > 0
                ? `ffmpeg exited with code ${exitCode} for ${to}: ${tail}`
                : `ffmpeg exited with code ${exitCode} for ${to}`,
            );
          }

          const data = await ffmpeg.readFile(outputPath);
          onProgress?.(100);

          if (typeof data === "string") {
            throw new Error("Unexpected text output from ffmpeg");
          }

          return new Blob([data as Uint8Array<ArrayBuffer>], { type: to });
        } catch (caught) {
          if (signal?.aborted) throw abortError(signal);
          throw caught;
        } finally {
          signal?.removeEventListener("abort", kill);
          ffmpeg.off("progress", reportProgress);
          void cleanup(inputPath);
          void cleanup(outputPath);
        }
      }),
  },
];

/**
 * Encodes the PNG a canvas made, for browsers whose canvas can't write WEBP.
 * Left out of wasmAdapters: elsewhere the canvas does it without the engine.
 */
export const webpEncoder: ConversionAdapter = {
  ...wasmAdapters[0],
  id: "wasm-webp",
  from: ["image/png"],
  to: ["image/webp"],
};
