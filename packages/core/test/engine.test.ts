import { afterAll, describe, expect, it, vi } from "vitest";
import {
  ConversionError,
  clearEngineCache,
  configureEngine,
  convert,
  engineStatus,
  isEngineCached,
  warmupEngine,
} from "../src/index.ts";
import { imageSize, pngFixture, videoFixture, wavFixture, withCover } from "./helpers.ts";

// These tests download the ffmpeg core (~32 MB) once, from jsDelivr: a
// non-default origin, which is what configureEngine exists for.
const VERSION = "0.12.9";
const MIRROR = `https://cdn.jsdelivr.net/npm/@ffmpeg/core@${VERSION}/dist/esm/`;

/** Containers name their codecs in plain ASCII. */
const latin1 = async (blob: Blob) => new TextDecoder("latin1").decode(await blob.arrayBuffer());

afterAll(async () => {
  await clearEngineCache();
  configureEngine({});
});

describe("ffmpeg engine", { timeout: 120_000 }, () => {
  it("fails to load from a dead origin with ENGINE_LOAD_FAILED, and can be reconfigured", async () => {
    configureEngine({ baseURL: "http://127.0.0.1:9/core" });
    const error = await warmupEngine().catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ConversionError);
    expect((error as ConversionError).code).toBe("ENGINE_LOAD_FAILED");
    expect(engineStatus()).toBe("error");
  });

  it("loads from a configured origin and caches under its URLs", async () => {
    configureEngine({ version: VERSION, baseURL: MIRROR });
    expect(await isEngineCached()).toBe(false);
    await warmupEngine();
    expect(engineStatus()).toBe("ready");
    expect(await isEngineCached()).toBe(true);

    const cache = await caches.open(`morfolo-ffmpeg-${VERSION}`);
    const urls = (await cache.keys()).map((request) => request.url);
    expect(urls).toContain(`${MIRROR}ffmpeg-core.wasm`);
  });

  it("refuses to be reconfigured while loaded", () => {
    expect(() => configureEngine({})).toThrow(/before the ffmpeg engine loads/);
  });

  it("converts WAV to MP3", async () => {
    const out = await convert({ file: wavFixture(), to: "audio/mpeg", params: { bitrateKbps: 64 } });
    expect(out.type).toBe("audio/mpeg");
    expect(out.size).toBeGreaterThan(0);
  });

  it("picks the codec from params within the container", async () => {
    const alac = await convert({ file: wavFixture(), to: "audio/mp4", params: { audioCodec: "alac" } });
    const aac = await convert({ file: wavFixture(), to: "audio/mp4" });
    // The sample description box names the codec by its fourcc.
    expect(await latin1(alac)).toContain("alac");
    expect(await latin1(aac)).toContain("mp4a");
  });

  // Stereo Opus and VP9 need more stack than the published core has.
  it("encodes stereo Opus", async () => {
    const file = wavFixture(1, 48_000, 2);
    for (const bitrateKbps of [16, 64, 256]) {
      const out = await convert({ file, to: "audio/ogg", params: { audioCodec: "libopus", bitrateKbps } });
      expect(out.size).toBeGreaterThan(0);
    }
  });

  it("encodes VP9 at both speeds", async () => {
    const file = await convert({ file: videoFixture(), to: "video/mp4" });
    for (const speed of ["good", "fast"] as const) {
      const out = await convert({ file, to: "video/webm", params: { speed } });
      expect(await latin1(out)).toContain("V_VP9");
    }
  });

  it("writes WEBA", async () => {
    expect(await latin1(await convert({ file: wavFixture(), to: "audio/webm" }))).toContain("A_OPUS");
  });

  it("never keeps the video in an audio file", async () => {
    const file = videoFixture();
    for (const to of ["audio/mpeg", "audio/mp4", "audio/flac", "audio/ogg", "audio/webm"] as const) {
      // The clip has no audio track, so there is nothing to write: it must fail, not keep the video.
      const error = await convert({ file, to }).catch((caught: unknown) => caught);
      expect((error as ConversionError).code, to).toBe("CONVERSION_FAILED");
    }
  });

  it("keeps cover art where the format can hold it, and drops it elsewhere", async () => {
    const cover = await pngFixture(64, 64);
    const file = await withCover(await convert({ file: wavFixture(), to: "audio/mpeg" }), cover);
    // The picture is copied, so its exact bytes must be in the output.
    const picture = await latin1(cover);
    for (const to of ["audio/mpeg", "audio/mp4", "audio/flac"] as const) {
      expect((await latin1(await convert({ file, to }))).includes(picture), to).toBe(true);
    }
    for (const to of ["audio/ogg", "audio/webm", "audio/aac", "audio/wav"] as const) {
      const out = await convert({ file, to });
      expect(out.size, to).toBeGreaterThan(0);
      expect((await latin1(out)).includes(picture), to).toBe(false);
    }
  });

  it("converts the audio even when the cover is damaged", async () => {
    const damaged = new Blob([new Uint8Array(500).fill(7)], { type: "image/png" });
    const file = await withCover(await convert({ file: wavFixture(), to: "audio/mpeg" }), damaged);
    for (const to of ["audio/mpeg", "audio/mp4", "audio/flac"] as const) {
      expect((await convert({ file, to })).size, to).toBeGreaterThan(0);
    }
  });

  // Safari's canvas answers a WEBP request with a PNG. Core asks the canvas once, so
  // faking that answer sends this file's WEBP jobs to ffmpeg in every browser.
  it("writes WEBP where the canvas can't", async () => {
    const spy = vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue("data:image/png,");
    const file = await pngFixture(64, 48);
    const out = await convert({ file, to: "image/webp", params: { quality: 0.5, scale: 0.5 } });
    expect(spy).toHaveBeenCalledOnce();
    spy.mockRestore();
    expect(out.type).toBe("image/webp");
    expect((await latin1(out)).slice(8, 12)).toBe("WEBP");
    expect(await imageSize(out)).toEqual({ width: 32, height: 24 });
  });

  it("applies WEBP quality and keeps transparency", async () => {
    const canvas = new OffscreenCanvas(64, 64);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("No 2D context");
    for (let x = 0; x < 64; x += 2) {
      ctx.fillStyle = `hsl(${x * 37} 80% 50%)`;
      ctx.fillRect(x, 0, 2, 32); // The lower half stays transparent.
    }
    const file = await canvas.convertToBlob({ type: "image/png" });
    const low = await convert({ file, to: "image/webp", params: { quality: 0.1 } });
    const high = await convert({ file, to: "image/webp", params: { quality: 0.9 } });
    expect(low.size).toBeLessThan(high.size);

    ctx.clearRect(0, 0, 64, 64);
    ctx.drawImage(await createImageBitmap(high), 0, 0);
    expect(ctx.getImageData(32, 8, 1, 1).data[3]).toBe(255);
    expect(ctx.getImageData(32, 56, 1, 1).data[3]).toBe(0);
  });

  it("drops a crashed core, so the next job gets a clean one", async () => {
    // A broken EXEC message makes the core's worker throw, as a WebAssembly trap does.
    const postMessage = Worker.prototype.postMessage;
    const spy = vi.spyOn(Worker.prototype, "postMessage").mockImplementation(function (
      this: Worker,
      message: { type?: string },
    ) {
      postMessage.call(this, message.type === "EXEC" ? { ...message, data: { args: null } } : message);
    });
    const error = await convert({ file: wavFixture(), to: "audio/mpeg" })
      .catch((caught: unknown) => caught)
      .finally(() => spy.mockRestore());
    expect((error as ConversionError).code).toBe("CONVERSION_FAILED");
    expect(engineStatus()).toBe("idle");

    expect((await convert({ file: wavFixture(), to: "audio/mpeg" })).size).toBeGreaterThan(0);
    expect(engineStatus()).toBe("ready");
  });

  it("kills a running job on abort, then reloads for the next one", async () => {
    // ffmpeg reports audio progress only at the end, so abort on a timer.
    // Two minutes of audio take well over the delay to encode.
    const controller = new AbortController();
    const running = convert({ file: wavFixture(120, 44_100), to: "audio/mpeg", signal: controller.signal });
    setTimeout(() => controller.abort(), 150);
    const error = await running.catch((caught: unknown) => caught);
    expect((error as ConversionError).code).toBe("ABORTED");
    expect(engineStatus()).toBe("idle");

    const next = await convert({ file: wavFixture(), to: "audio/ogg" });
    expect(next.size).toBeGreaterThan(0);
    expect(engineStatus()).toBe("ready");
  });

  it("drops a queued job on abort without touching the one running", async () => {
    const controller = new AbortController();
    const first = convert({ file: wavFixture(5, 44_100), to: "audio/mpeg" });
    const queued = convert({ file: wavFixture(), to: "audio/mpeg", signal: controller.signal });
    controller.abort();
    expect(((await queued.catch((caught: unknown) => caught)) as ConversionError).code).toBe("ABORTED");
    expect((await first).size).toBeGreaterThan(0);
  });

  it("clears the cache and unloads", async () => {
    await clearEngineCache();
    expect(engineStatus()).toBe("idle");
    expect(await isEngineCached()).toBe(false);
  });
});
