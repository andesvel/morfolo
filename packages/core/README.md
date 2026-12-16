# @morfolo/core

Client-side file conversion for the browser. Images are converted with the Canvas API inside a Web Worker; audio and video with [ffmpeg.wasm](https://github.com/ffmpegwasm/ffmpeg.wasm) on the main thread. Files never leave the device: there is no server and no upload.

This is the engine behind [Morfolo](https://morfolo.andesvel.workers.dev). It has no UI and no framework dependency.

> **Status: 0.x.** The API can change between minor versions until 1.0. See the [roadmap](../../README.md#roadmap).

## Install

```bash
npm install @morfolo/core
```

## Usage

```ts
import { convert, identify, targetsFor } from "@morfolo/core";

const from = identify(file); // "image/png", or undefined if unsupported
const targets = targetsFor(from); // ["image/jpeg", "image/png", "image/webp"]

const webp = await convert(
  { file, to: "image/webp", params: { quality: 0.8 } },
  (pct) => console.log(`${pct}%`),
);
```

`convert` returns a `Blob`. It picks the adapter by source and target type: Canvas for images, ffmpeg.wasm for audio and video. Safari's canvas can't write WEBP, so there ffmpeg encodes it.

### Cancelling

Pass an `AbortSignal`; the promise rejects with a `ConversionError` whose code is `ABORTED`.

```ts
const controller = new AbortController();
const pending = convert({ file, to: "audio/mpeg", signal: controller.signal });
controller.abort();
```

ffmpeg can't pause a running job, so aborting one terminates the engine; the next audio or video conversion reloads it from Cache Storage (a second or two, no download). A job still queued behind another is just dropped. Image conversions are short: the worker finishes and its result is discarded.

### The ffmpeg engine

Audio and video need the ffmpeg core (about 32 MB), and so does WEBP output in Safari; `needsEngine` takes the browser into account. It is fetched at runtime from unpkg, pinned to an exact version, and stored in Cache Storage after the first download.

```ts
import { needsEngine, isEngineCached, warmupEngine, clearEngineCache } from "@morfolo/core";

if (needsEngine("audio/wav", "audio/mpeg") && !(await isEngineCached())) {
  // ask the user before downloading 32 MB
}
await warmupEngine((pct) => console.log(pct)); // optional: load ahead of the first conversion
await clearEngineCache(); // delete the cached core and unload it
```

To serve the core yourself (or pin another version), configure it before the first load:

```ts
import { configureEngine } from "@morfolo/core";

// A directory with @ffmpeg/core's dist/esm files: ffmpeg-core.js and ffmpeg-core.wasm.
configureEngine({ version: "0.12.9", baseURL: "/vendor/ffmpeg-core" });
```

It throws once the engine is loading or loaded; `configureEngine({})` restores the defaults. Each version gets its own cache, keyed by file URL.

If your site sets a Content Security Policy, allow the core's origin in `connect-src` (`https://unpkg.com` by default, nothing extra when self-hosted), plus `script-src blob: 'wasm-unsafe-eval'` and `worker-src blob:`.

### Parameters

`params` is typed per output format (`TargetParams`). With a literal `to`, TypeScript checks the keys and values; with a `to` known only at runtime it accepts any format's params. Either way they are validated before converting: an unknown key, a value out of range or a conflicting pair rejects with `INVALID_PARAMS`, and the message names the key. Leave a key out (or `undefined`) to get the encoder's default.

```ts
await convert({ file, to: "video/mp4", params: { crf: 26, preset: "veryfast" } });
```

| Target | Keys |
|---|---|
| PNG | `scale` (above 0, up to 1) |
| JPEG | `quality` (0 to 1), `scale`, `matte` (`"white"`, `"black"`) |
| WEBP | `quality`, `scale` |
| MP3 | `bitrateKbps` (8 to 320) or `vbrQuality` (0 to 9), not both |
| AAC | `bitrateKbps` (8 to 512) |
| M4A | `audioCodec` (`"aac"`, `"alac"`), `bitrateKbps` (AAC only) |
| OGG, WEBA | `audioCodec` (`"libvorbis"`, `"libopus"`; default Vorbis for OGG, Opus for WEBA), `bitrateKbps`, `vorbisQuality` (0 to 10, Vorbis only) |
| FLAC | `compressionLevel` (0 to 12) |
| WAV | `audioCodec` (`"pcm_s16le"`, `"pcm_s24le"`, `"pcm_f32le"`) |
| MP4 | `videoCodec` (`"libx264"`), `crf` (0 to 51), `preset`, `videoBitrateKbps`, `dropAudio`, `audioBitrateKbps` |
| WEBM | `videoCodec` (`"libvpx-vp9"`, `"libvpx"`), `crf` (0 to 63), `videoBitrateKbps`, `speed` (`"fast"`, `"good"`), `dropAudio`, `audioBitrateKbps` |
| OGV | `videoQuality` (0 to 10), `dropAudio`, `audioBitrateKbps` |

Every audio target also takes `sampleRate` (Hz) and `channels` (`1`, `2`); Opus only encodes at 8, 12, 16, 24 or 48 kHz. The audio track of a video uses the container's codec (AAC for MP4, Opus for WEBM, Vorbis for OGV).

MP3, M4A and FLAC keep the source's cover art; the other audio formats drop it. Converting a video to audio keeps only its first audio track.

#### Migrating from 0.3

- MP4 no longer takes `videoCodec: "libx265"`. It never finished: the encoder waits for threads that the single-threaded ffmpeg core can't start. Leave `videoCodec` out to get H.264.

#### Migrating from 0.2

- `qualityValue` is now `quality`.
- MP3 VBR uses `vbrQuality`, and Vorbis `vorbisQuality`, instead of `audioQuality`.
- Video bitrate is `videoBitrateKbps`; `bitrateKbps` is audio only.
- `vpxSpeed` is `speed`. Video targets no longer take `audioCodec`.
- `ConvertParams` is gone: use `TargetParams["image/jpeg"]`, `ParamsFor<T>` or `AnyParams`.
- Bad params used to be dropped silently; they now reject with `INVALID_PARAMS`.

### Errors

Failures reject with a `ConversionError`. Match on its `code` (typed as `ConversionErrorCode`), not on the message:

| Code | When |
|---|---|
| `UNKNOWN_SOURCE` | The file has no type and no `from` was given |
| `UNSUPPORTED_FORMAT` | No adapter converts this pair |
| `INVALID_PARAMS` | A `params` key or value is wrong for the target format |
| `INPUT_TOO_LARGE` | The file is over the engine's limit (2 GiB for ffmpeg), checked before downloading anything |
| `ENGINE_LOAD_FAILED` | The ffmpeg core could not be downloaded or started |
| `WORKER_FAILED` | The conversion worker crashed |
| `ABORTED` | The input's `signal` was aborted |
| `CONVERSION_FAILED` | The conversion ran and failed; for ffmpeg the message carries the tail of its log |

Errors that wrap another keep it as `cause`.

## Bundler notes

- The Canvas worker is loaded with `new URL("./worker/conversion.worker.js", import.meta.url)`. Vite and webpack 5 bundle this pattern natively; other bundlers may need a plugin.
- With Vite, exclude ffmpeg from dependency pre-bundling, as ffmpeg.wasm recommends, so its own worker resolves:

  ```ts
  // vite.config.ts
  export default { optimizeDeps: { exclude: ["@ffmpeg/ffmpeg"] } };
  ```

## Browser support

| | Chrome, Edge | Firefox | Safari |
|---|---|---|---|
| Oldest version | 93 | 114 | 16.4 |
| PNG and JPG output | Canvas | Canvas | Canvas |
| WEBP output | Canvas | Canvas | ffmpeg |
| Audio and video | ffmpeg | ffmpeg | ffmpeg |

Every pull request runs the test suite in the current Chromium, Firefox and WebKit. The oldest versions come from the browser features the package uses (module workers, `OffscreenCanvas`, WebAssembly SIMD); they are not tested. Pages need HTTPS or localhost.

## Supported formats

| Kind | Input | Output |
|---|---|---|
| Image | PNG, JPG, WEBP, BMP | PNG, JPG, WEBP |
| Audio | MP3, WAV, FLAC, OGG, AAC, M4A, WEBA | MP3, WAV, FLAC, OGG, AAC, M4A (AAC or ALAC), WEBA |
| Video | MP4, WEBM, OGV | MP4 (H.264), WEBM (VP9, VP8), OGV (Theora) |

## License

[MPL-2.0](./LICENSE). You can use it in closed-source apps; changes to this package's own files must stay open. The Morfolo web app is AGPL-3.0.

The ffmpeg core it downloads is distributed by the ffmpeg.wasm project under its own license (GPL, as it includes x264 and x265).
