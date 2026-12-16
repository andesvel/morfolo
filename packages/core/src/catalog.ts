// Main thread only. Must never be imported from worker/.
import { canvasAdapters } from "./adapters/canvas/index.ts";
import { wasmAdapters } from "./adapters/wasm/index.ts";
import { canonicalize } from "./formats.ts";

const targetsBySource = new Map<string, Set<string>>();

for (const adapters of [canvasAdapters, wasmAdapters]) {
  for (const adapter of adapters) {
    for (const from of adapter.from) {
      let targets = targetsBySource.get(from);
      if (!targets) {
        targets = new Set<string>();
        targetsBySource.set(from, targets);
      }
      for (const to of adapter.to) {
        targets.add(to);
      }
    }
  }
}

export function targetsFor(from: string): readonly string[] {
  const canonical = canonicalize(from) ?? from;
  const targets = targetsBySource.get(canonical);
  return targets ? [...targets].sort() : [];
}

let canvasWritesWebp: boolean | undefined;

/** True for an image -> WEBP that ffmpeg has to encode, because this browser's canvas (Safari) can't. */
export function needsWebpEncoder(from: string, to: string): boolean {
  // No document, no canvas to ask: needsEngine can also run on a server.
  if (to !== "image/webp" || typeof document === "undefined") return false;
  if (!canvasAdapters.some((adapter) => adapter.from.includes(from))) return false;
  canvasWritesWebp ??= document.createElement("canvas").toDataURL(to).startsWith(`data:${to}`);
  return !canvasWritesWebp;
}

/**
 * True when from -> to runs on the ffmpeg engine (needs the CDN core).
 * Image -> WEBP depends on the browser: Safari needs it.
 */
export function needsEngine(from: string, to: string): boolean {
  const canonical = canonicalize(from) ?? from;
  return (
    needsWebpEncoder(canonical, to) ||
    wasmAdapters.some((adapter) => adapter.from.includes(canonical) && adapter.to.includes(to))
  );
}
