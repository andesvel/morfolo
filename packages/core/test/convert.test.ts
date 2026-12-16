import { describe, expect, it } from "vitest";
import { ConversionError, convert, identify, needsEngine, targetsFor } from "../src/index.ts";
import { imageSize, pngFixture } from "./helpers.ts";

describe("catalog", () => {
  it("identifies by MIME type and lists targets", () => {
    const png = new File([], "a.png", { type: "image/png" });
    expect(identify(png)).toBe("image/png");
    expect(targetsFor("image/png")).toEqual(["image/jpeg", "image/png", "image/webp"]);
  });

  it("knows which pairs need the ffmpeg engine", () => {
    expect(needsEngine("image/png", "image/jpeg")).toBe(false);
    expect(needsEngine("audio/wav", "image/webp")).toBe(false);
    expect(needsEngine("audio/wav", "audio/mpeg")).toBe(true);
  });
});

describe("convert (canvas, in the worker)", () => {
  it("converts PNG to JPEG, and to WEBP where the canvas can", async () => {
    const canvas = new OffscreenCanvas(1, 1);
    canvas.getContext("2d");
    const { type } = await canvas.convertToBlob({ type: "image/webp" });
    // Where it can't (Safari), ffmpeg does it: see engine.test.ts.
    expect(needsEngine("image/png", "image/webp")).toBe(type !== "image/webp");

    const targets = type === "image/webp" ? ["image/jpeg", "image/webp"] : ["image/jpeg"];
    for (const to of targets) {
      const out = await convert({ file: await pngFixture(), to });
      expect(out.type).toBe(to);
      expect(await imageSize(out)).toEqual({ width: 8, height: 6 });
    }
  });

  it("scales and reports progress", async () => {
    const progress: number[] = [];
    const out = await convert({ file: await pngFixture(), to: "image/png", params: { scale: 0.5 } }, (pct) =>
      progress.push(pct),
    );
    expect(await imageSize(out)).toEqual({ width: 4, height: 3 });
    expect(progress.at(-1)).toBe(100);
  });

  it("rejects an unknown source with UNKNOWN_SOURCE", async () => {
    const error = await convert({ file: new Blob([]), to: "image/png" }).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ConversionError);
    expect((error as ConversionError).code).toBe("UNKNOWN_SOURCE");
  });

  it("rejects an unsupported pair with UNSUPPORTED_FORMAT", async () => {
    const error = await convert({ file: await pngFixture(), to: "image/gif" }).catch((caught: unknown) => caught);
    expect((error as ConversionError).code).toBe("UNSUPPORTED_FORMAT");
  });
});

describe("error codes", () => {
  it("rejects files over the engine limit with INPUT_TOO_LARGE, before loading it", async () => {
    // Blob.size is a prototype getter: an own property fakes a 3 GiB file without allocating it.
    const file = new Blob([], { type: "audio/wav" });
    Object.defineProperty(file, "size", { value: 3 * 1024 ** 3 });
    const error = await convert({ file, to: "audio/mpeg" }).catch((caught: unknown) => caught);
    expect((error as ConversionError).code).toBe("INPUT_TOO_LARGE");
  });

  it("reports an undecodable image as CONVERSION_FAILED", async () => {
    const error = await convert({ file: new Blob(["not an image"], { type: "image/png" }), to: "image/jpeg" }).catch(
      (caught: unknown) => caught,
    );
    expect((error as ConversionError).code).toBe("CONVERSION_FAILED");
  });
});

describe("cancellation (canvas)", () => {
  it("rejects with ABORTED when the signal is already aborted", async () => {
    const error = await convert({ file: await pngFixture(), to: "image/webp", signal: AbortSignal.abort() }).catch(
      (caught: unknown) => caught,
    );
    expect((error as ConversionError).code).toBe("ABORTED");
  });

  it("rejects with ABORTED when aborted mid-flight, and the worker keeps serving", async () => {
    const controller = new AbortController();
    const running = convert({ file: await pngFixture(), to: "image/webp", signal: controller.signal });
    controller.abort();
    const error = await running.catch((caught: unknown) => caught);
    expect((error as ConversionError).code).toBe("ABORTED");

    const next = await convert({ file: await pngFixture(), to: "image/jpeg" });
    expect(next.type).toBe("image/jpeg");
  });
});
