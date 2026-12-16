import { describe, expect, expectTypeOf, it } from "vitest";
import { ConversionError, convert } from "../src/index.ts";
import type { AnyParams, ParamsFor, TargetParams } from "../src/index.ts";
import { pngFixture, wavFixture } from "./helpers.ts";

/** Random pixels, so encoder quality changes the output size. */
async function noisyPng(size = 64): Promise<Blob> {
  const canvas = new OffscreenCanvas(size, size);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("No 2D context");
  const image = ctx.createImageData(size, size);
  crypto.getRandomValues(image.data);
  for (let i = 3; i < image.data.length; i += 4) image.data[i] = 255;
  ctx.putImageData(image, 0, 0);
  return canvas.convertToBlob({ type: "image/png" });
}

/** Params a plain JS caller could pass, outside what the types allow. */
const loose = (params: Record<string, unknown>) => params as AnyParams;

async function codeOf(work: Promise<unknown>): Promise<string | undefined> {
  const caught = await work.then(
    () => undefined,
    (error: unknown) => error,
  );
  return caught instanceof ConversionError ? caught.code : undefined;
}

describe("params types", () => {
  it("narrows params to the literal target", () => {
    expectTypeOf<ParamsFor<"image/jpeg">>().toEqualTypeOf<TargetParams["image/jpeg"]>();
    expectTypeOf<ParamsFor<string>>().toEqualTypeOf<AnyParams>();
    expectTypeOf<TargetParams["video/mp4"]["videoCodec"]>().toEqualTypeOf<"libx264" | undefined>();
  });

  it("rejects keys and values of other targets at compile time", () => {
    const file = new Blob([], { type: "image/png" });
    // Only type-checked: the promises are never awaited, so nothing runs.
    const typed = () => {
      void convert({ file, to: "image/jpeg", params: { quality: 0.5, matte: "black" } });
      // @ts-expect-error bitrateKbps belongs to audio targets
      void convert({ file, to: "image/jpeg", params: { bitrateKbps: 128 } });
      // @ts-expect-error libvpx is not an MP4 codec
      void convert({ file, to: "video/mp4", params: { videoCodec: "libvpx" } });
    };
    expect(typed).toBeTypeOf("function");
  });
});

describe("params validation", () => {
  it("applies image quality", async () => {
    const file = await noisyPng();
    const low = await convert({ file, to: "image/jpeg", params: { quality: 0.1 } });
    const high = await convert({ file, to: "image/jpeg", params: { quality: 1 } });
    expect(low.size).toBeLessThan(high.size);
  });

  it("accepts undefined values as left out", async () => {
    const out = await convert({ file: await pngFixture(), to: "image/jpeg", params: { quality: undefined } });
    expect(out.type).toBe("image/jpeg");
  });

  it("rejects out-of-range numbers, wrong choices and unknown keys with INVALID_PARAMS", async () => {
    const file = await pngFixture();
    // A string `to` takes any target's params, so these only fail at runtime.
    const to: string = "image/jpeg";
    expect(await codeOf(convert({ file, to, params: { quality: 2 } }))).toBe("INVALID_PARAMS");
    expect(await codeOf(convert({ file, to, params: loose({ matte: "red" }) }))).toBe("INVALID_PARAMS");
    expect(await codeOf(convert({ file, to, params: { bitrateKbps: 128 } }))).toBe("INVALID_PARAMS");
  });

  it("names the key and the rule in the message", async () => {
    const error = await convert({ file: await pngFixture(), to: "image/webp", params: { scale: 0 } }).catch(
      (caught: unknown) => caught,
    );
    expect((error as ConversionError).message).toMatch(/image\/webp: scale must be a number from 0\.01 to 1, got 0/);
  });

  it("checks combinations before loading the engine", async () => {
    const file = wavFixture();
    expect(await codeOf(convert({ file, to: "audio/mpeg", params: { bitrateKbps: 192, vbrQuality: 2 } }))).toBe(
      "INVALID_PARAMS",
    );
    expect(await codeOf(convert({ file, to: "audio/mp4", params: { audioCodec: "alac", bitrateKbps: 256 } }))).toBe(
      "INVALID_PARAMS",
    );
    // WEBA defaults to Opus, which only encodes at a few rates and has no Vorbis quality.
    expect(await codeOf(convert({ file, to: "audio/webm", params: { sampleRate: 44_100 } }))).toBe("INVALID_PARAMS");
    expect(await codeOf(convert({ file, to: "audio/webm", params: { vorbisQuality: 5 } }))).toBe("INVALID_PARAMS");
    expect(await codeOf(convert({ file, to: "audio/mpeg" as string, params: loose({ channels: 3 }) }))).toBe(
      "INVALID_PARAMS",
    );
  });

  it("rejects H.265, which hangs the single-threaded core", async () => {
    const params = loose({ videoCodec: "libx265" });
    expect(await codeOf(convert({ file: wavFixture(), to: "video/mp4" as string, params }))).toBe("INVALID_PARAMS");
  });

  it("leaves unknown targets to the adapter lookup", async () => {
    expect(await codeOf(convert({ file: await pngFixture(), to: "image/gif", params: {} }))).toBe(
      "UNSUPPORTED_FORMAT",
    );
  });
});
