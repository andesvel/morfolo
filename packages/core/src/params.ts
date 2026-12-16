import { ConversionError } from "./types.ts";

// Public parameter types, one per output format ---------------------------------

/** Optional resampling and downmixing, shared by every audio target. */
export type AudioChannelParams = {
  /** Output sample rate in Hz (8000 to 192000). Omit to keep the source's. */
  sampleRate?: number;
  /** 1 (mono) or 2 (stereo). Omit to keep the source's. */
  channels?: 1 | 2;
};

export type ImageScaleParams = {
  /** Resize factor, above 0 and up to 1 (no upscaling). Default 1. */
  scale?: number;
};

export type LossyImageParams = ImageScaleParams & {
  /** Encoder quality, 0 to 1. Default: the browser's. */
  quality?: number;
};

/** Opus or Vorbis, in OGG or WEBA. */
export type XiphAudioParams = AudioChannelParams & {
  /** Default "libvorbis" for OGG, "libopus" for WEBA. */
  audioCodec?: "libvorbis" | "libopus";
  /** Target bitrate, 8 to 512. */
  bitrateKbps?: number;
  /** Vorbis quality, 0 to 10 (10 is best). Only with libvorbis. */
  vorbisQuality?: number;
};

export type VideoAudioParams = {
  /** Remove the audio track. */
  dropAudio?: boolean;
  /** Bitrate of the audio track, 8 to 512. */
  audioBitrateKbps?: number;
};

/**
 * Parameters per output format (canonical MIME type). Every key is optional;
 * what is left out falls back to the encoder's default. Values are checked
 * before converting: a wrong key or value rejects with INVALID_PARAMS.
 */
export type TargetParams = {
  "image/png": ImageScaleParams;
  "image/jpeg": LossyImageParams & {
    /** Fill behind transparent pixels (JPEG has no alpha). Default "white". */
    matte?: "white" | "black";
  };
  "image/webp": LossyImageParams;

  "audio/mpeg": AudioChannelParams & {
    /** Constant bitrate, 8 to 320. Not with vbrQuality. */
    bitrateKbps?: number;
    /** LAME VBR quality, 0 to 9 (0 is best). Not with bitrateKbps. */
    vbrQuality?: number;
  };
  "audio/aac": AudioChannelParams & {
    /** 8 to 512. */
    bitrateKbps?: number;
  };
  "audio/mp4": AudioChannelParams & {
    /** Default "aac". "alac" is lossless. */
    audioCodec?: "aac" | "alac";
    /** 8 to 512. AAC only. */
    bitrateKbps?: number;
  };
  "audio/ogg": XiphAudioParams;
  "audio/webm": XiphAudioParams;
  "audio/flac": AudioChannelParams & {
    /** 0 to 12; higher is smaller and slower. Always lossless. */
    compressionLevel?: number;
  };
  "audio/wav": AudioChannelParams & {
    /** Sample format. Default "pcm_s16le". */
    audioCodec?: "pcm_s16le" | "pcm_s24le" | "pcm_f32le";
  };

  "video/mp4": VideoAudioParams & {
    /** H.264, the only choice: libx265 waits for threads that the single-threaded core can't start. */
    videoCodec?: "libx264";
    /** Constant rate factor, 0 to 51 (lower is better). */
    crf?: number;
    /** Encoder speed; faster gives bigger files. */
    preset?: "ultrafast" | "superfast" | "veryfast" | "faster" | "fast" | "medium";
    /** 50 to 50000. */
    videoBitrateKbps?: number;
  };
  "video/webm": VideoAudioParams & {
    /** Default "libvpx-vp9". */
    videoCodec?: "libvpx-vp9" | "libvpx";
    /** Constant rate factor, 0 to 63 (lower is better). */
    crf?: number;
    /** 50 to 50000. */
    videoBitrateKbps?: number;
    /** "fast" trades size for speed. Default "good". */
    speed?: "fast" | "good";
  };
  "video/ogg": VideoAudioParams & {
    /** Theora quality, 0 to 10 (10 is best). */
    videoQuality?: number;
  };
};

/** Every output format convert() accepts. */
export type TargetFormat = keyof TargetParams;

/** Parameters of any target, for code that picks the target at runtime. */
export type AnyParams = TargetParams[TargetFormat];

/** Params for `T`: exact for a known target, any target's when `T` is just `string`. */
export type ParamsFor<T extends string> = T extends TargetFormat ? TargetParams[T] : AnyParams;

/** What adapters receive once params are validated. */
export type AdapterParams = { readonly [key: string]: string | number | boolean | undefined };

// Validation ----------------------------------------------------------------------

type NumberRule = { kind: "number"; min: number; max: number; integer?: boolean };
type ChoiceRule<T> = { kind: "choice"; values: readonly T[] };
type BooleanRule = { kind: "boolean" };

type Rule<T> = [T] extends [boolean] ? BooleanRule : [T] extends [number] ? NumberRule | ChoiceRule<T> : ChoiceRule<T>;

/** One rule per key of the target's params type, no more and no less. */
type TargetRules<P> = { readonly [K in keyof Required<P>]: Rule<Exclude<P[K], undefined>> };

type TargetSpec<P> = {
  rules: TargetRules<P>;
  /** Combinations the type can't express; returns why they are invalid. */
  check?(params: P): string | undefined;
};

const int = (min: number, max: number): NumberRule => ({ kind: "number", min, max, integer: true });
const choice = <T>(...values: readonly T[]): ChoiceRule<T> => ({ kind: "choice", values });

const CHANNEL_RULES: TargetRules<AudioChannelParams> = {
  sampleRate: int(8000, 192_000),
  channels: choice(1, 2),
};
const SCALE_RULES: TargetRules<ImageScaleParams> = { scale: { kind: "number", min: 0.01, max: 1 } };
const LOSSY_IMAGE_RULES: TargetRules<LossyImageParams> = {
  ...SCALE_RULES,
  quality: { kind: "number", min: 0, max: 1 },
};
const VIDEO_AUDIO_RULES: TargetRules<VideoAudioParams> = {
  dropAudio: { kind: "boolean" },
  audioBitrateKbps: int(8, 512),
};

// libopus only encodes at these rates.
const OPUS_RATES: readonly number[] = [8000, 12_000, 16_000, 24_000, 48_000];

function xiph(defaultCodec: "libvorbis" | "libopus"): TargetSpec<XiphAudioParams> {
  return {
    rules: {
      ...CHANNEL_RULES,
      audioCodec: choice("libvorbis", "libopus"),
      bitrateKbps: int(8, 512),
      vorbisQuality: { kind: "number", min: 0, max: 10 },
    },
    check: ({ audioCodec = defaultCodec, vorbisQuality, sampleRate }) => {
      if (audioCodec !== "libopus") return undefined;
      if (vorbisQuality !== undefined) return "vorbisQuality needs audioCodec libvorbis";
      if (sampleRate !== undefined && !OPUS_RATES.includes(sampleRate)) {
        return `libopus can't encode at ${sampleRate} Hz (use ${OPUS_RATES.join(", ")})`;
      }
      return undefined;
    },
  };
}

const SPECS: { readonly [K in TargetFormat]: TargetSpec<TargetParams[K]> } = {
  "image/png": { rules: SCALE_RULES },
  "image/jpeg": { rules: { ...LOSSY_IMAGE_RULES, matte: choice("white", "black") } },
  "image/webp": { rules: LOSSY_IMAGE_RULES },

  "audio/mpeg": {
    rules: { ...CHANNEL_RULES, bitrateKbps: int(8, 320), vbrQuality: int(0, 9) },
    check: ({ bitrateKbps, vbrQuality }) =>
      bitrateKbps !== undefined && vbrQuality !== undefined ? "use bitrateKbps or vbrQuality, not both" : undefined,
  },
  "audio/aac": { rules: { ...CHANNEL_RULES, bitrateKbps: int(8, 512) } },
  "audio/mp4": {
    rules: { ...CHANNEL_RULES, audioCodec: choice("aac", "alac"), bitrateKbps: int(8, 512) },
    check: ({ audioCodec, bitrateKbps }) =>
      audioCodec === "alac" && bitrateKbps !== undefined ? "alac is lossless and takes no bitrateKbps" : undefined,
  },
  "audio/ogg": xiph("libvorbis"),
  "audio/webm": xiph("libopus"),
  "audio/flac": { rules: { ...CHANNEL_RULES, compressionLevel: int(0, 12) } },
  "audio/wav": { rules: { ...CHANNEL_RULES, audioCodec: choice("pcm_s16le", "pcm_s24le", "pcm_f32le") } },

  "video/mp4": {
    rules: {
      ...VIDEO_AUDIO_RULES,
      videoCodec: choice("libx264"),
      crf: int(0, 51),
      preset: choice("ultrafast", "superfast", "veryfast", "faster", "fast", "medium"),
      videoBitrateKbps: int(50, 50_000),
    },
  },
  "video/webm": {
    rules: {
      ...VIDEO_AUDIO_RULES,
      videoCodec: choice("libvpx-vp9", "libvpx"),
      crf: int(0, 63),
      videoBitrateKbps: int(50, 50_000),
      speed: choice("fast", "good"),
    },
  },
  "video/ogg": { rules: { ...VIDEO_AUDIO_RULES, videoQuality: { kind: "number", min: 0, max: 10 } } },
};

function isTarget(to: string): to is TargetFormat {
  return Object.hasOwn(SPECS, to);
}

type AnyRule = NumberRule | ChoiceRule<unknown> | BooleanRule;

/** A spec with its target's types erased, for checking values of unknown shape. */
type AnySpec = {
  rules: Readonly<Record<string, AnyRule>>;
  check?(params: Record<string, unknown>): string | undefined;
};

function ruleError(key: string, rule: AnyRule, value: unknown): string | undefined {
  switch (rule.kind) {
    case "boolean":
      return typeof value === "boolean" ? undefined : `${key} must be a boolean`;
    case "choice":
      return rule.values.includes(value) ? undefined : `${key} must be one of ${rule.values.map((v) => JSON.stringify(v)).join(", ")}`;
    case "number": {
      const ok =
        typeof value === "number" &&
        Number.isFinite(value) &&
        value >= rule.min &&
        value <= rule.max &&
        (!rule.integer || Number.isInteger(value));
      return ok ? undefined : `${key} must be ${rule.integer ? "an integer" : "a number"} from ${rule.min} to ${rule.max}`;
    }
  }
}

/**
 * Checks params against the target's rules and returns them as adapters read
 * them. Undefined values count as left out. Targets without a spec are left
 * to the adapter lookup, which rejects them with UNSUPPORTED_FORMAT.
 */
export function validateParams(to: string, params: unknown): AdapterParams | undefined {
  if (params === undefined) return undefined;
  if (typeof params !== "object" || params === null || Array.isArray(params)) {
    throw invalid(to, "params must be an object");
  }
  if (!isTarget(to)) return undefined;

  const spec: AnySpec = SPECS[to];
  const { rules } = spec;
  const clean: Record<string, string | number | boolean> = {};

  for (const [key, value] of Object.entries(params)) {
    if (value === undefined) continue;
    const rule = Object.hasOwn(rules, key) ? rules[key] : undefined;
    if (!rule) throw invalid(to, `unknown key "${key}"`);
    const reason = ruleError(key, rule, value);
    if (reason) throw invalid(to, `${reason}, got ${JSON.stringify(value)}`);
    clean[key] = value as string | number | boolean;
  }

  const reason = spec.check?.(clean);
  if (reason) throw invalid(to, reason);
  return clean;
}

function invalid(to: string, reason: string): ConversionError {
  return new ConversionError(`Invalid params for ${to}: ${reason}`, "INVALID_PARAMS");
}
