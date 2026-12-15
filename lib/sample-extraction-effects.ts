export const MAX_EXTRACTION_TAIL_SECONDS = 4;
export const MAX_EFFECT_CHAIN_LENGTH = 16;

export type FadeCurveType = "linear" | "smooth" | "sharp";
export type SaturationMode = "tape" | "tube" | "hard";
export type PitchShiftMode = "resample" | "preserve";
export type ModulationMode = "phaser" | "flanger" | "chorus";
export type AutoFilterSource = "envelope" | "lfo";

export interface CompressorEffectNode {
  id: string;
  type: "compressor";
  enabled: boolean;
  thresholdDb: number; // -48..0
  ratio: number; // 1..20
  attackMs: number; // 0.5..100
  releaseMs: number; // 10..500
  makeupDb: number; // 0..24
}

export interface TransientEffectNode {
  id: string;
  type: "transient";
  enabled: boolean;
  attack: number; // -100..100
  sustain: number; // -100..100
}

export interface GateEffectNode {
  id: string;
  type: "gate";
  enabled: boolean;
  thresholdDb: number; // -60..-6
  holdMs: number; // 0..200
  releaseMs: number; // 5..300
}

export interface LimiterEffectNode {
  id: string;
  type: "limiter";
  enabled: boolean;
  ceilingDb: number; // -12..-0.1
  driveDb: number; // 0..18
}

export interface EnvelopeEffectNode {
  id: string;
  type: "envelope";
  enabled: boolean;
  fadeInMs: number; // 0..2000
  fadeOutMs: number; // 0..2000
  fadeInCurve: FadeCurveType;
  fadeOutCurve: FadeCurveType;
}

export interface EqEffectNode {
  id: string;
  type: "eq";
  enabled: boolean;
  lowDb: number; // -12..12
  midDb: number; // -12..12
  highDb: number; // -12..12
}

export interface SaturationEffectNode {
  id: string;
  type: "saturation";
  enabled: boolean;
  mode: SaturationMode;
  drive: number; // 0..100
  mix: number; // 0..100
}

export interface SubHarmonicEffectNode {
  id: string;
  type: "subHarmonic";
  enabled: boolean;
  amount: number; // 0..100
  cutoffHz: number; // 60..180
}

export interface ExciterEffectNode {
  id: string;
  type: "exciter";
  enabled: boolean;
  amount: number; // 0..100
  freqHz: number; // 2000..8000
}

export interface ReverbEffectNode {
  id: string;
  type: "reverb";
  enabled: boolean;
  roomSize: number; // 10..100
  decayMs: number; // 100..3000
  mix: number; // 0..100
  gated: boolean;
  gateMs: number; // 50..1200
}

export interface DelayEffectNode {
  id: string;
  type: "delay";
  enabled: boolean;
  delayMs: number; // 15..800
  feedback: number; // 0..85
  mix: number; // 0..100
}

export interface ReverseEffectNode {
  id: string;
  type: "reverse";
  enabled: boolean;
}

export interface PitchEffectNode {
  id: string;
  type: "pitch";
  enabled: boolean;
  semitones: number; // -12..12
  cents: number; // -50..50
  mode: PitchShiftMode;
}

export interface ModulationEffectNode {
  id: string;
  type: "modulation";
  enabled: boolean;
  mode: ModulationMode;
  rateHz: number; // 0.2..12
  depth: number; // 0..100
  mix: number; // 0..100
}

export interface AutoFilterEffectNode {
  id: string;
  type: "autoFilter";
  enabled: boolean;
  source: AutoFilterSource;
  cutoffHz: number; // 150..6000
  resonance: number; // 0..90
  depth: number; // 0..100
  rateHz: number; // 0.5..12
}

export interface CombEffectNode {
  id: string;
  type: "comb";
  enabled: boolean;
  freqHz: number; // 60..1200
  feedback: number; // 0..92
  mix: number; // 0..100
}

export interface RingModEffectNode {
  id: string;
  type: "ringMod";
  enabled: boolean;
  freqHz: number; // 20..2000
  mix: number; // 0..100
}

export interface BitcrusherEffectNode {
  id: string;
  type: "bitcrusher";
  enabled: boolean;
  bits: number; // 2..16
  downsample: number; // 1..32
  mix: number; // 0..100
}

export interface StutterEffectNode {
  id: string;
  type: "stutter";
  enabled: boolean;
  sliceMs: number; // 15..250
  repeats: number; // 2..8
  decay: number; // 0..90
}

export interface TapeEffectNode {
  id: string;
  type: "tape";
  enabled: boolean;
  wowFlutter: number; // 0..100
  warmth: number; // 0..100
  drive: number; // 0..100
}

export type ExtractionEffectNode =
  | CompressorEffectNode
  | TransientEffectNode
  | GateEffectNode
  | LimiterEffectNode
  | EnvelopeEffectNode
  | EqEffectNode
  | SaturationEffectNode
  | SubHarmonicEffectNode
  | ExciterEffectNode
  | ReverbEffectNode
  | DelayEffectNode
  | ReverseEffectNode
  | PitchEffectNode
  | ModulationEffectNode
  | AutoFilterEffectNode
  | CombEffectNode
  | RingModEffectNode
  | BitcrusherEffectNode
  | StutterEffectNode
  | TapeEffectNode;

export type ExtractionEffectType = ExtractionEffectNode["type"];
export type ExtractionEffectCategory = "dynamics" | "tone" | "space" | "modulation" | "creative";

export const EFFECT_CATALOG: ReadonlyArray<{
  type: ExtractionEffectType;
  category: ExtractionEffectCategory;
}> = [
  { type: "compressor", category: "dynamics" },
  { type: "transient", category: "dynamics" },
  { type: "gate", category: "dynamics" },
  { type: "limiter", category: "dynamics" },
  { type: "envelope", category: "dynamics" },
  { type: "eq", category: "tone" },
  { type: "saturation", category: "tone" },
  { type: "subHarmonic", category: "tone" },
  { type: "exciter", category: "tone" },
  { type: "reverb", category: "space" },
  { type: "delay", category: "space" },
  { type: "reverse", category: "space" },
  { type: "pitch", category: "space" },
  { type: "modulation", category: "modulation" },
  { type: "autoFilter", category: "modulation" },
  { type: "comb", category: "modulation" },
  { type: "ringMod", category: "modulation" },
  { type: "bitcrusher", category: "creative" },
  { type: "stutter", category: "creative" },
  { type: "tape", category: "creative" },
];

const FADE_CURVES: readonly FadeCurveType[] = ["linear", "smooth", "sharp"];
const SAT_MODES: readonly SaturationMode[] = ["tape", "tube", "hard"];
const PITCH_MODES: readonly PitchShiftMode[] = ["resample", "preserve"];
const MOD_MODES: readonly ModulationMode[] = ["phaser", "flanger", "chorus"];
const FILTER_SOURCES: readonly AutoFilterSource[] = ["envelope", "lfo"];
const ID_PATTERN = /^[a-zA-Z0-9_-]{1,64}$/;

export function createEffectNode(type: ExtractionEffectType, id?: string): ExtractionEffectNode {
  const safeId = id && ID_PATTERN.test(id)
    ? id
    : `${type}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  switch (type) {
    case "compressor":
      return { id: safeId, type, enabled: true, thresholdDb: -18, ratio: 4, attackMs: 5, releaseMs: 80, makeupDb: 3 };
    case "transient":
      return { id: safeId, type, enabled: true, attack: 35, sustain: 0 };
    case "gate":
      return { id: safeId, type, enabled: true, thresholdDb: -36, holdMs: 20, releaseMs: 50 };
    case "limiter":
      return { id: safeId, type, enabled: true, ceilingDb: -0.5, driveDb: 3 };
    case "envelope":
      return { id: safeId, type, enabled: true, fadeInMs: 0, fadeOutMs: 30, fadeInCurve: "smooth", fadeOutCurve: "smooth" };
    case "eq":
      return { id: safeId, type, enabled: true, lowDb: 0, midDb: 0, highDb: 0 };
    case "saturation":
      return { id: safeId, type, enabled: true, mode: "tape", drive: 35, mix: 60 };
    case "subHarmonic":
      return { id: safeId, type, enabled: true, amount: 35, cutoffHz: 110 };
    case "exciter":
      return { id: safeId, type, enabled: true, amount: 35, freqHz: 3800 };
    case "reverb":
      return { id: safeId, type, enabled: true, roomSize: 45, decayMs: 900, mix: 35, gated: false, gateMs: 220 };
    case "delay":
      return { id: safeId, type, enabled: true, delayMs: 120, feedback: 35, mix: 35 };
    case "reverse":
      return { id: safeId, type, enabled: true };
    case "pitch":
      return { id: safeId, type, enabled: true, semitones: 0, cents: 0, mode: "resample" };
    case "modulation":
      return { id: safeId, type, enabled: true, mode: "chorus", rateHz: 2.5, depth: 55, mix: 50 };
    case "autoFilter":
      return { id: safeId, type, enabled: true, source: "envelope", cutoffHz: 800, resonance: 45, depth: 70, rateHz: 4 };
    case "comb":
      return { id: safeId, type, enabled: true, freqHz: 220, feedback: 65, mix: 55 };
    case "ringMod":
      return { id: safeId, type, enabled: true, freqHz: 320, mix: 60 };
    case "bitcrusher":
      return { id: safeId, type, enabled: true, bits: 6, downsample: 4, mix: 80 };
    case "stutter":
      return { id: safeId, type, enabled: true, sliceMs: 45, repeats: 4, decay: 25 };
    case "tape":
      return { id: safeId, type, enabled: true, wowFlutter: 35, warmth: 45, drive: 35 };
  }
}

function finiteIn(value: unknown, min: number, max: number): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max) {
    throw new Error("INVALID_EXTRACTION_EFFECT_CHAIN");
  }
  return value;
}

export function validateEffectChain(value: unknown): ExtractionEffectNode[] {
  if (!Array.isArray(value) || value.length > MAX_EFFECT_CHAIN_LENGTH) {
    throw new Error("INVALID_EXTRACTION_EFFECT_CHAIN");
  }
  const seen = new Set<string>();
  return value.map((raw) => {
    if (!raw || typeof raw !== "object") throw new Error("INVALID_EXTRACTION_EFFECT_CHAIN");
    const item = raw as Record<string, unknown>;
    if (typeof item.id !== "string" || !ID_PATTERN.test(item.id) || seen.has(item.id) || typeof item.enabled !== "boolean") {
      throw new Error("INVALID_EXTRACTION_EFFECT_CHAIN");
    }
    seen.add(item.id);
    switch (item.type) {
      case "compressor":
        return {
          id: item.id,
          type: "compressor",
          enabled: item.enabled,
          thresholdDb: finiteIn(item.thresholdDb, -48, 0),
          ratio: finiteIn(item.ratio, 1, 20),
          attackMs: finiteIn(item.attackMs, 0.5, 100),
          releaseMs: finiteIn(item.releaseMs, 10, 500),
          makeupDb: finiteIn(item.makeupDb, 0, 24),
        };
      case "transient":
        return {
          id: item.id,
          type: "transient",
          enabled: item.enabled,
          attack: finiteIn(item.attack, -100, 100),
          sustain: finiteIn(item.sustain, -100, 100),
        };
      case "gate":
        return {
          id: item.id,
          type: "gate",
          enabled: item.enabled,
          thresholdDb: finiteIn(item.thresholdDb, -60, -6),
          holdMs: finiteIn(item.holdMs, 0, 200),
          releaseMs: finiteIn(item.releaseMs, 5, 300),
        };
      case "limiter":
        return {
          id: item.id,
          type: "limiter",
          enabled: item.enabled,
          ceilingDb: finiteIn(item.ceilingDb, -12, -0.1),
          driveDb: finiteIn(item.driveDb, 0, 18),
        };
      case "envelope":
        if (!FADE_CURVES.includes(item.fadeInCurve as FadeCurveType) || !FADE_CURVES.includes(item.fadeOutCurve as FadeCurveType)) {
          throw new Error("INVALID_EXTRACTION_EFFECT_CHAIN");
        }
        return {
          id: item.id,
          type: "envelope",
          enabled: item.enabled,
          fadeInMs: finiteIn(item.fadeInMs, 0, 2000),
          fadeOutMs: finiteIn(item.fadeOutMs, 0, 2000),
          fadeInCurve: item.fadeInCurve as FadeCurveType,
          fadeOutCurve: item.fadeOutCurve as FadeCurveType,
        };
      case "eq":
        return {
          id: item.id,
          type: "eq",
          enabled: item.enabled,
          lowDb: finiteIn(item.lowDb, -12, 12),
          midDb: finiteIn(item.midDb, -12, 12),
          highDb: finiteIn(item.highDb, -12, 12),
        };
      case "saturation":
        if (!SAT_MODES.includes(item.mode as SaturationMode)) {
          throw new Error("INVALID_EXTRACTION_EFFECT_CHAIN");
        }
        return {
          id: item.id,
          type: "saturation",
          enabled: item.enabled,
          mode: item.mode as SaturationMode,
          drive: finiteIn(item.drive, 0, 100),
          mix: finiteIn(item.mix, 0, 100),
        };
      case "subHarmonic":
        return {
          id: item.id,
          type: "subHarmonic",
          enabled: item.enabled,
          amount: finiteIn(item.amount, 0, 100),
          cutoffHz: finiteIn(item.cutoffHz, 60, 180),
        };
      case "exciter":
        return {
          id: item.id,
          type: "exciter",
          enabled: item.enabled,
          amount: finiteIn(item.amount, 0, 100),
          freqHz: finiteIn(item.freqHz, 2000, 8000),
        };
      case "reverb":
        if (typeof item.gated !== "boolean") throw new Error("INVALID_EXTRACTION_EFFECT_CHAIN");
        return {
          id: item.id,
          type: "reverb",
          enabled: item.enabled,
          roomSize: finiteIn(item.roomSize, 10, 100),
          decayMs: finiteIn(item.decayMs, 100, 3000),
          mix: finiteIn(item.mix, 0, 100),
          gated: item.gated,
          gateMs: finiteIn(item.gateMs, 50, 1200),
        };
      case "delay":
        return {
          id: item.id,
          type: "delay",
          enabled: item.enabled,
          delayMs: finiteIn(item.delayMs, 15, 800),
          feedback: finiteIn(item.feedback, 0, 85),
          mix: finiteIn(item.mix, 0, 100),
        };
      case "reverse":
        return {
          id: item.id,
          type: "reverse",
          enabled: item.enabled,
        };
      case "pitch":
        if (!PITCH_MODES.includes(item.mode as PitchShiftMode)) {
          throw new Error("INVALID_EXTRACTION_EFFECT_CHAIN");
        }
        return {
          id: item.id,
          type: "pitch",
          enabled: item.enabled,
          semitones: Math.round(finiteIn(item.semitones, -12, 12)),
          cents: finiteIn(item.cents, -50, 50),
          mode: item.mode as PitchShiftMode,
        };
      case "modulation":
        if (!MOD_MODES.includes(item.mode as ModulationMode)) {
          throw new Error("INVALID_EXTRACTION_EFFECT_CHAIN");
        }
        return {
          id: item.id,
          type: "modulation",
          enabled: item.enabled,
          mode: item.mode as ModulationMode,
          rateHz: finiteIn(item.rateHz, 0.2, 12),
          depth: finiteIn(item.depth, 0, 100),
          mix: finiteIn(item.mix, 0, 100),
        };
      case "autoFilter":
        if (!FILTER_SOURCES.includes(item.source as AutoFilterSource)) {
          throw new Error("INVALID_EXTRACTION_EFFECT_CHAIN");
        }
        return {
          id: item.id,
          type: "autoFilter",
          enabled: item.enabled,
          source: item.source as AutoFilterSource,
          cutoffHz: finiteIn(item.cutoffHz, 150, 6000),
          resonance: finiteIn(item.resonance, 0, 90),
          depth: finiteIn(item.depth, 0, 100),
          rateHz: finiteIn(item.rateHz, 0.5, 12),
        };
      case "comb":
        return {
          id: item.id,
          type: "comb",
          enabled: item.enabled,
          freqHz: finiteIn(item.freqHz, 60, 1200),
          feedback: finiteIn(item.feedback, 0, 92),
          mix: finiteIn(item.mix, 0, 100),
        };
      case "ringMod":
        return {
          id: item.id,
          type: "ringMod",
          enabled: item.enabled,
          freqHz: finiteIn(item.freqHz, 20, 2000),
          mix: finiteIn(item.mix, 0, 100),
        };
      case "bitcrusher":
        return {
          id: item.id,
          type: "bitcrusher",
          enabled: item.enabled,
          bits: Math.round(finiteIn(item.bits, 2, 16)),
          downsample: Math.round(finiteIn(item.downsample, 1, 32)),
          mix: finiteIn(item.mix, 0, 100),
        };
      case "stutter":
        return {
          id: item.id,
          type: "stutter",
          enabled: item.enabled,
          sliceMs: finiteIn(item.sliceMs, 15, 250),
          repeats: Math.round(finiteIn(item.repeats, 2, 8)),
          decay: finiteIn(item.decay, 0, 90),
        };
      case "tape":
        return {
          id: item.id,
          type: "tape",
          enabled: item.enabled,
          wowFlutter: finiteIn(item.wowFlutter, 0, 100),
          warmth: finiteIn(item.warmth, 0, 100),
          drive: finiteIn(item.drive, 0, 100),
        };
      default:
        throw new Error("INVALID_EXTRACTION_EFFECT_CHAIN");
    }
  });
}

function dbToLin(db: number): number {
  return Math.pow(10, db / 20);
}

function linToDb(lin: number): number {
  return 20 * Math.log10(Math.max(1e-8, lin));
}

function clampSample(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return v > 1 ? 1 : v < -1 ? -1 : v;
}

function shapeFade(t: number, curve: FadeCurveType): number {
  const x = Math.max(0, Math.min(1, t));
  if (curve === "linear") return x;
  if (curve === "smooth") return 0.5 - 0.5 * Math.cos(Math.PI * x);
  return x * x * x;
}

function applyCompressor(pcm: Float32Array, node: CompressorEffectNode, rate: number): { out: Float32Array; maxGrDb: number } {
  const out = new Float32Array(pcm.length);
  const atk = Math.exp(-1 / Math.max(1, (node.attackMs / 1000) * rate));
  const rel = Math.exp(-1 / Math.max(1, (node.releaseMs / 1000) * rate));
  const makeup = dbToLin(node.makeupDb);
  let env = 0;
  let maxGrDb = 0;
  for (let i = 0; i < pcm.length; i++) {
    const s = Number.isFinite(pcm[i]) ? pcm[i] : 0;
    const abs = Math.abs(s);
    env = abs > env ? atk * env + (1 - atk) * abs : rel * env + (1 - rel) * abs;
    const levelDb = linToDb(env);
    let grDb = 0;
    if (levelDb > node.thresholdDb && node.ratio > 1) {
      const over = levelDb - node.thresholdDb;
      grDb = over * (1 - 1 / node.ratio);
      if (grDb > maxGrDb) maxGrDb = grDb;
    }
    const gain = dbToLin(-grDb) * makeup;
    out[i] = clampSample(s * gain);
  }
  return { out, maxGrDb };
}

export function measureCompressorGainReductionDb(pcm: Float32Array, node: CompressorEffectNode, rate: number): number {
  if (!pcm.length || !node.enabled) return 0;
  return applyCompressor(pcm, node, rate).maxGrDb;
}

function applyTransient(pcm: Float32Array, node: TransientEffectNode, rate: number): Float32Array {
  const out = new Float32Array(pcm.length);
  const fastAtk = Math.exp(-1 / Math.max(1, 0.001 * rate));
  const fastRel = Math.exp(-1 / Math.max(1, 0.015 * rate));
  const slowAtk = Math.exp(-1 / Math.max(1, 0.025 * rate));
  const slowRel = Math.exp(-1 / Math.max(1, 0.14 * rate));
  const atkAmt = node.attack / 100;
  const susAmt = node.sustain / 100;
  let fast = 0;
  let slow = 0;
  for (let i = 0; i < pcm.length; i++) {
    const s = Number.isFinite(pcm[i]) ? pcm[i] : 0;
    const abs = Math.abs(s);
    fast = abs > fast ? fastAtk * fast + (1 - fastAtk) * abs : fastRel * fast + (1 - fastRel) * abs;
    slow = abs > slow ? slowAtk * slow + (1 - slowAtk) * abs : slowRel * slow + (1 - slowRel) * abs;
    const diff = fast - slow;
    let dbMod = 0;
    if (diff > 0) {
      // Attack phase
      const norm = Math.min(1, diff / Math.max(1e-4, fast));
      dbMod = atkAmt * 12 * norm;
    } else if (slow > 1e-5) {
      // Sustain / release phase
      const norm = Math.min(1, (-diff) / slow);
      dbMod = susAmt * 12 * norm;
    }
    out[i] = clampSample(s * dbToLin(dbMod));
  }
  return out;
}

function applyGate(pcm: Float32Array, node: GateEffectNode, rate: number): Float32Array {
  const out = new Float32Array(pcm.length);
  const thresh = dbToLin(node.thresholdDb);
  const holdSamples = Math.round((node.holdMs / 1000) * rate);
  const relCoeff = Math.exp(-1 / Math.max(1, (node.releaseMs / 1000) * rate));
  const atkCoeff = Math.exp(-1 / Math.max(1, 0.0015 * rate));
  const envRel = Math.exp(-1 / Math.max(1, 0.01 * rate));
  let env = 0;
  let gain = 0;
  let holdLeft = 0;
  for (let i = 0; i < pcm.length; i++) {
    const s = Number.isFinite(pcm[i]) ? pcm[i] : 0;
    const abs = Math.abs(s);
    env = abs > env ? abs : envRel * env + (1 - envRel) * abs;
    if (env >= thresh) {
      holdLeft = holdSamples;
      gain = atkCoeff * gain + (1 - atkCoeff);
    } else if (holdLeft > 0) {
      holdLeft--;
      gain = atkCoeff * gain + (1 - atkCoeff);
    } else {
      gain = relCoeff * gain;
    }
    out[i] = clampSample(s * gain);
  }
  return out;
}

function applyLimiter(pcm: Float32Array, node: LimiterEffectNode, rate: number): { out: Float32Array; maxGrDb: number } {
  const out = new Float32Array(pcm.length);
  const drive = dbToLin(node.driveDb);
  const ceiling = dbToLin(node.ceilingDb);
  const rel = Math.exp(-1 / Math.max(1, 0.04 * rate));
  let gain = 1;
  let maxGrDb = 0;
  for (let i = 0; i < pcm.length; i++) {
    const s = (Number.isFinite(pcm[i]) ? pcm[i] : 0) * drive;
    const abs = Math.abs(s);
    const target = abs > ceiling ? ceiling / abs : 1;
    gain = target < gain ? target : rel * gain + (1 - rel) * target;
    const grDb = -linToDb(gain);
    if (grDb > maxGrDb) maxGrDb = grDb;
    const limited = s * gain;
    out[i] = clampSample(Math.max(-ceiling, Math.min(ceiling, limited)));
  }
  return { out, maxGrDb };
}

export function measureLimiterGainReductionDb(pcm: Float32Array, node: LimiterEffectNode, rate: number): number {
  if (!pcm.length || !node.enabled) return 0;
  return applyLimiter(pcm, node, rate).maxGrDb;
}

function applyEnvelope(pcm: Float32Array, node: EnvelopeEffectNode, rate: number): Float32Array {
  const out = new Float32Array(pcm.length);
  const fadeInLen = Math.min(pcm.length, Math.round((node.fadeInMs / 1000) * rate));
  const fadeOutLen = Math.min(pcm.length, Math.round((node.fadeOutMs / 1000) * rate));
  for (let i = 0; i < pcm.length; i++) {
    let gain = 1;
    if (fadeInLen > 0 && i < fadeInLen) {
      gain *= shapeFade(i / Math.max(1, fadeInLen - 1), node.fadeInCurve);
    }
    if (fadeOutLen > 0 && i >= pcm.length - fadeOutLen) {
      const rem = pcm.length - 1 - i;
      gain *= shapeFade(rem / Math.max(1, fadeOutLen - 1), node.fadeOutCurve);
    }
    out[i] = clampSample((Number.isFinite(pcm[i]) ? pcm[i] : 0) * gain);
  }
  return out;
}

function applyEq(pcm: Float32Array, node: EqEffectNode, rate: number): Float32Array {
  const out = new Float32Array(pcm.length);
  const gLow = dbToLin(node.lowDb);
  const gMid = dbToLin(node.midDb);
  const gHigh = dbToLin(node.highDb);
  const alphaLow = 1 - Math.exp((-2 * Math.PI * 250) / rate);
  const alphaHigh = 1 - Math.exp((-2 * Math.PI * 2500) / rate);
  let low = 0;
  let high = 0;
  for (let i = 0; i < pcm.length; i++) {
    const s = Number.isFinite(pcm[i]) ? pcm[i] : 0;
    low += alphaLow * (s - low);
    high += alphaHigh * (s - high);
    const mid = high - low;
    const hi = s - high;
    out[i] = clampSample(low * gLow + mid * gMid + hi * gHigh);
  }
  return out;
}

function applySaturation(pcm: Float32Array, node: SaturationEffectNode): Float32Array {
  const out = new Float32Array(pcm.length);
  const mix = node.mix / 100;
  const k = 1 + (node.drive / 100) * 11;
  const normTanh = Math.tanh(k);
  for (let i = 0; i < pcm.length; i++) {
    const s = Number.isFinite(pcm[i]) ? pcm[i] : 0;
    let wet = s;
    if (node.mode === "tape") {
      wet = normTanh > 0 ? Math.tanh(s * k) / normTanh : s;
    } else if (node.mode === "tube") {
      // Gentle asymmetric warm harmonic shaping
      const shifted = s * k + 0.15 * k * 0.1;
      const shaped = Math.tanh(shifted) - Math.tanh(0.15 * k * 0.1);
      wet = normTanh > 0 ? shaped / normTanh : s;
    } else {
      // Hard clip
      const driven = s * (1 + (node.drive / 100) * 6);
      wet = Math.max(-0.85, Math.min(0.85, driven)) / 0.85;
    }
    out[i] = clampSample(s * (1 - mix) + wet * mix);
  }
  return out;
}

function applySubHarmonic(pcm: Float32Array, node: SubHarmonicEffectNode, rate: number): Float32Array {
  const out = new Float32Array(pcm.length);
  const amount = (node.amount / 100) * 0.85;
  const alphaIn = 1 - Math.exp((-2 * Math.PI * node.cutoffHz) / rate);
  const alphaSub = 1 - Math.exp((-2 * Math.PI * (node.cutoffHz * 0.65)) / rate);
  const envRel = Math.exp(-1 / Math.max(1, 0.02 * rate));
  let lp = 0;
  let prevSign = 1;
  let flip = 1;
  let env = 0;
  let subLp = 0;
  for (let i = 0; i < pcm.length; i++) {
    const s = Number.isFinite(pcm[i]) ? pcm[i] : 0;
    lp += alphaIn * (s - lp);
    const abs = Math.abs(lp);
    env = abs > env ? abs : envRel * env + (1 - envRel) * abs;
    const sign = lp >= 0 ? 1 : -1;
    // Flip polarity on every positive zero crossing -> half frequency (1 octave down)
    if (prevSign < 0 && sign > 0) flip = -flip;
    prevSign = sign;
    const rawSub = flip * env;
    subLp += alphaSub * (rawSub - subLp);
    out[i] = clampSample(s + subLp * amount);
  }
  return out;
}

function applyExciter(pcm: Float32Array, node: ExciterEffectNode, rate: number): Float32Array {
  const out = new Float32Array(pcm.length);
  const amount = (node.amount / 100) * 0.65;
  const alphaHp = 1 - Math.exp((-2 * Math.PI * node.freqHz) / rate);
  let lp = 0;
  let prevHp = 0;
  for (let i = 0; i < pcm.length; i++) {
    const s = Number.isFinite(pcm[i]) ? pcm[i] : 0;
    lp += alphaHp * (s - lp);
    const hp = s - lp;
    // Generate bright odd/even high-frequency harmonics via soft rectification + tanh
    const harmonic = Math.tanh(hp * 4.5) - hp * 0.5;
    // High-pass the generated harmonics slightly to avoid mud
    const bright = harmonic - prevHp * 0.35;
    prevHp = harmonic;
    out[i] = clampSample(s + bright * amount);
  }
  return out;
}

function trimSilentTail(buf: Float32Array, minLength: number, threshold = 1e-4): Float32Array {
  let end = buf.length;
  while (end > minLength && Math.abs(buf[end - 1]) < threshold) {
    end--;
  }
  return end === buf.length ? buf : buf.slice(0, end);
}

function applyReverb(pcm: Float32Array, node: ReverbEffectNode, rate: number, maxOutLength: number): Float32Array {
  const mix = node.mix / 100;
  if (mix <= 0 || pcm.length === 0) return pcm.slice();
  const scale = rate / 44100;
  const sizeFactor = 0.55 + (node.roomSize / 100) * 0.95;
  const combDelays = [1116, 1188, 1277, 1356].map((d) => Math.max(8, Math.round(d * scale * sizeFactor)));
  const allpassDelays = [225, 556].map((d) => Math.max(8, Math.round(d * scale * sizeFactor)));
  const decaySec = node.decayMs / 1000;
  const combGains = combDelays.map((d) => Math.min(0.94, Math.pow(0.001, d / (Math.max(0.05, decaySec) * rate))));
  const tailDurationSec = node.gated ? (node.gateMs + 25) / 1000 : decaySec * 1.15;
  const totalLen = Math.min(maxOutLength, Math.max(pcm.length, pcm.length + Math.round(tailDurationSec * rate)));

  const combBuffers = combDelays.map((len) => new Float32Array(len));
  const combIdx = combDelays.map(() => 0);
  const combLp = combDelays.map(() => 0);
  const apBuffers = allpassDelays.map((len) => new Float32Array(len));
  const apIdx = allpassDelays.map(() => 0);

  const wet = new Float32Array(totalLen);
  const damp = 0.28;
  for (let i = 0; i < totalLen; i++) {
    const dryIn = i < pcm.length && Number.isFinite(pcm[i]) ? pcm[i] : 0;
    let sum = 0;
    for (let c = 0; c < combDelays.length; c++) {
      const buf = combBuffers[c];
      const idx = combIdx[c];
      const delayed = buf[idx];
      combLp[c] = delayed * (1 - damp) + combLp[c] * damp;
      buf[idx] = dryIn + combLp[c] * combGains[c];
      combIdx[c] = (idx + 1) % buf.length;
      sum += delayed;
    }
    let y = sum * 0.25;
    for (let a = 0; a < allpassDelays.length; a++) {
      const buf = apBuffers[a];
      const idx = apIdx[a];
      const delayed = buf[idx];
      const g = 0.5;
      buf[idx] = y + delayed * g;
      y = delayed - y * g;
      apIdx[a] = (idx + 1) % buf.length;
    }
    wet[i] = y;
  }

  // Apply gated reverb cutoff if enabled
  if (node.gated) {
    const gateSamples = Math.round((node.gateMs / 1000) * rate);
    const fadeSamples = Math.max(1, Math.round(0.012 * rate));
    const cutStart = Math.min(totalLen, gateSamples);
    for (let i = cutStart; i < totalLen; i++) {
      const pos = i - cutStart;
      if (pos < fadeSamples) {
        wet[i] *= 1 - pos / fadeSamples;
      } else {
        wet[i] = 0;
      }
    }
  }

  const out = new Float32Array(totalLen);
  for (let i = 0; i < totalLen; i++) {
    const dry = i < pcm.length && Number.isFinite(pcm[i]) ? pcm[i] : 0;
    out[i] = clampSample(dry * (1 - mix) + wet[i] * mix);
  }
  return trimSilentTail(out, pcm.length);
}

function applyDelay(pcm: Float32Array, node: DelayEffectNode, rate: number, maxOutLength: number): Float32Array {
  const mix = node.mix / 100;
  if (mix <= 0 || pcm.length === 0) return pcm.slice();
  const delaySamples = Math.max(1, Math.round((node.delayMs / 1000) * rate));
  const fb = node.feedback / 100;
  const repeats = fb > 0.01 ? Math.min(24, Math.ceil(Math.log(0.008) / Math.log(fb))) : 1;
  const totalLen = Math.min(maxOutLength, Math.max(pcm.length, pcm.length + delaySamples * repeats));
  const out = new Float32Array(totalLen);
  const wet = new Float32Array(totalLen);

  for (let i = 0; i < totalLen; i++) {
    const dry = i < pcm.length && Number.isFinite(pcm[i]) ? pcm[i] : 0;
    const prevIdx = i - delaySamples;
    const delayed = prevIdx >= 0 ? (prevIdx < pcm.length ? pcm[prevIdx] : 0) + wet[prevIdx] * fb : 0;
    wet[i] = delayed;
    out[i] = clampSample(dry * (1 - mix) + delayed * mix);
  }
  return trimSilentTail(out, pcm.length);
}

function applyReverse(pcm: Float32Array): Float32Array {
  const out = new Float32Array(pcm.length);
  for (let i = 0; i < pcm.length; i++) {
    const s = pcm[pcm.length - 1 - i];
    out[i] = clampSample(Number.isFinite(s) ? s : 0);
  }
  return out;
}

function applyPitch(pcm: Float32Array, node: PitchEffectNode, rate: number, maxOutLength: number): Float32Array {
  if (pcm.length === 0 || (node.semitones === 0 && node.cents === 0)) return pcm.slice();
  const factor = Math.pow(2, (node.semitones + node.cents / 100) / 12);
  if (node.mode === "resample") {
    const outLen = Math.max(1, Math.min(maxOutLength, Math.round(pcm.length / factor)));
    const out = new Float32Array(outLen);
    for (let i = 0; i < outLen; i++) {
      const pos = i * factor;
      const idx = Math.floor(pos);
      const frac = pos - idx;
      const a = idx < pcm.length && Number.isFinite(pcm[idx]) ? pcm[idx] : 0;
      const b = idx + 1 < pcm.length && Number.isFinite(pcm[idx + 1]) ? pcm[idx + 1] : a;
      out[i] = clampSample(a + (b - a) * frac);
    }
    return out;
  }

  // Length-preserving Hann-windowed OLA grain pitch shift
  const out = new Float32Array(pcm.length);
  const weight = new Float32Array(pcm.length);
  const grainLen = Math.max(128, Math.min(Math.round(0.03 * rate), Math.max(128, pcm.length)));
  const hop = Math.max(32, Math.floor(grainLen / 4));
  for (let center = 0; center < pcm.length; center += hop) {
    for (let j = 0; j < grainLen; j++) {
      const outIdx = center + j;
      if (outIdx >= pcm.length) break;
      const w = 0.5 * (1 - Math.cos((2 * Math.PI * j) / Math.max(1, grainLen - 1)));
      const srcPos = center + j * factor;
      const sIdx = Math.floor(srcPos);
      const frac = srcPos - sIdx;
      const a = sIdx >= 0 && sIdx < pcm.length && Number.isFinite(pcm[sIdx]) ? pcm[sIdx] : 0;
      const b = sIdx + 1 >= 0 && sIdx + 1 < pcm.length && Number.isFinite(pcm[sIdx + 1]) ? pcm[sIdx + 1] : a;
      out[outIdx] += (a + (b - a) * frac) * w;
      weight[outIdx] += w;
    }
  }
  for (let i = 0; i < pcm.length; i++) {
    out[i] = clampSample(weight[i] > 1e-6 ? out[i] / weight[i] : 0);
  }
  return out;
}

function applyModulation(pcm: Float32Array, node: ModulationEffectNode, rate: number): Float32Array {
  const out = new Float32Array(pcm.length);
  const mix = node.mix / 100;
  const depth = node.depth / 100;
  if (node.mode === "phaser") {
    const z = [0, 0, 0, 0];
    for (let i = 0; i < pcm.length; i++) {
      const s = Number.isFinite(pcm[i]) ? pcm[i] : 0;
      const lfo = 0.5 + 0.5 * Math.sin((2 * Math.PI * node.rateHz * i) / rate);
      const fc = 300 + lfo * depth * 2800;
      const a = (1 - Math.tan((Math.PI * fc) / rate)) / (1 + Math.tan((Math.PI * fc) / rate));
      const coeff = Math.max(-0.95, Math.min(0.95, a));
      let y = s;
      for (let st = 0; st < 4; st++) {
        const next = -coeff * y + z[st];
        z[st] = y + coeff * next;
        y = next;
      }
      out[i] = clampSample(s * (1 - mix) + y * mix);
    }
    return out;
  }

  // Flanger (0.5..5.5ms) or Chorus (8..22ms)
  const baseMs = node.mode === "flanger" ? 1.0 : 12.0;
  const sweepMs = node.mode === "flanger" ? 4.5 : 10.0;
  const maxDelay = Math.ceil(((baseMs + sweepMs + 2) / 1000) * rate);
  const ring = new Float32Array(Math.max(16, maxDelay));
  const fb = node.mode === "flanger" ? 0.35 * depth : 0.1 * depth;
  let w = 0;
  for (let i = 0; i < pcm.length; i++) {
    const s = Number.isFinite(pcm[i]) ? pcm[i] : 0;
    const lfo = 0.5 + 0.5 * Math.sin((2 * Math.PI * node.rateHz * i) / rate);
    const delaySamples = ((baseMs + lfo * sweepMs * depth) / 1000) * rate;
    let rPos = w - delaySamples;
    while (rPos < 0) rPos += ring.length;
    const idx = Math.floor(rPos) % ring.length;
    const nextIdx = (idx + 1) % ring.length;
    const frac = rPos - Math.floor(rPos);
    const wet = ring[idx] + (ring[nextIdx] - ring[idx]) * frac;
    ring[w] = clampSample(s + wet * fb);
    w = (w + 1) % ring.length;
    out[i] = clampSample(s * (1 - mix) + wet * mix);
  }
  return out;
}

function applyAutoFilter(pcm: Float32Array, node: AutoFilterEffectNode, rate: number): Float32Array {
  const out = new Float32Array(pcm.length);
  const depth = node.depth / 100;
  const q = 1 / (1.05 - (node.resonance / 100) * 0.92);
  const envAtk = Math.exp(-1 / Math.max(1, 0.004 * rate));
  const envRel = Math.exp(-1 / Math.max(1, 0.06 * rate));
  let env = 0;
  let lp = 0;
  let bp = 0;
  for (let i = 0; i < pcm.length; i++) {
    const s = Number.isFinite(pcm[i]) ? pcm[i] : 0;
    const abs = Math.abs(s);
    env = abs > env ? envAtk * env + (1 - envAtk) * abs : envRel * env + (1 - envRel) * abs;
    const mod = node.source === "envelope"
      ? Math.min(1, env * 2.5)
      : 0.5 + 0.5 * Math.sin((2 * Math.PI * node.rateHz * i) / rate);
    const fc = Math.max(80, Math.min(rate * 0.4, node.cutoffHz * Math.pow(2, mod * depth * 3.2)));
    const f = Math.min(0.85, 2 * Math.sin((Math.PI * fc) / rate));
    const hp = s - lp - bp / q;
    bp = clampSample(bp + f * hp);
    lp = clampSample(lp + f * bp);
    out[i] = clampSample(lp * 0.65 + bp * 0.35);
  }
  return out;
}

function applyComb(pcm: Float32Array, node: CombEffectNode, rate: number, maxOutLength: number): Float32Array {
  const mix = node.mix / 100;
  if (mix <= 0 || pcm.length === 0) return pcm.slice();
  const delaySamples = Math.max(4, Math.round(rate / node.freqHz));
  const fb = node.feedback / 100;
  const decayRepeats = fb > 0.01 ? Math.min(180, Math.ceil(Math.log(0.005) / Math.log(fb))) : 1;
  const totalLen = Math.min(maxOutLength, Math.max(pcm.length, pcm.length + delaySamples * decayRepeats));
  const wet = new Float32Array(totalLen);
  const out = new Float32Array(totalLen);
  for (let i = 0; i < totalLen; i++) {
    const dry = i < pcm.length && Number.isFinite(pcm[i]) ? pcm[i] : 0;
    const prev = i - delaySamples >= 0 ? wet[i - delaySamples] : 0;
    wet[i] = clampSample(dry + prev * fb);
    out[i] = clampSample(dry * (1 - mix) + wet[i] * mix);
  }
  return trimSilentTail(out, pcm.length);
}

function applyRingMod(pcm: Float32Array, node: RingModEffectNode, rate: number): Float32Array {
  const out = new Float32Array(pcm.length);
  const mix = node.mix / 100;
  for (let i = 0; i < pcm.length; i++) {
    const s = Number.isFinite(pcm[i]) ? pcm[i] : 0;
    const carrier = Math.sin((2 * Math.PI * node.freqHz * i) / rate);
    const wet = s * carrier;
    out[i] = clampSample(s * (1 - mix) + wet * mix);
  }
  return out;
}

function applyBitcrusher(pcm: Float32Array, node: BitcrusherEffectNode): Float32Array {
  const out = new Float32Array(pcm.length);
  const mix = node.mix / 100;
  const levels = Math.pow(2, node.bits - 1);
  let held = 0;
  for (let i = 0; i < pcm.length; i++) {
    const s = Number.isFinite(pcm[i]) ? pcm[i] : 0;
    if (i % node.downsample === 0) {
      held = Math.round(s * levels) / levels;
    }
    out[i] = clampSample(s * (1 - mix) + held * mix);
  }
  return out;
}

function applyStutter(pcm: Float32Array, node: StutterEffectNode, rate: number, maxOutLength: number): Float32Array {
  if (pcm.length === 0) return pcm.slice();
  const sliceLen = Math.max(32, Math.min(pcm.length, Math.round((node.sliceMs / 1000) * rate)));
  const fadeLen = Math.min(Math.floor(sliceLen / 4), Math.round(0.002 * rate));
  const decayFactor = 1 - (node.decay / 100) * 0.7;
  const stutterLen = sliceLen * node.repeats;
  const totalLen = Math.min(maxOutLength, stutterLen + pcm.length);
  const out = new Float32Array(totalLen);

  for (let r = 0; r < node.repeats; r++) {
    const gain = Math.pow(decayFactor, r);
    const offset = r * sliceLen;
    for (let j = 0; j < sliceLen && offset + j < totalLen; j++) {
      let env = 1;
      if (fadeLen > 0 && j < fadeLen) env = j / fadeLen;
      else if (fadeLen > 0 && j >= sliceLen - fadeLen) env = (sliceLen - 1 - j) / fadeLen;
      const s = Number.isFinite(pcm[j]) ? pcm[j] : 0;
      out[offset + j] = clampSample(s * gain * env);
    }
  }
  for (let i = 0; i < pcm.length && stutterLen + i < totalLen; i++) {
    const s = Number.isFinite(pcm[i]) ? pcm[i] : 0;
    out[stutterLen + i] = clampSample(s);
  }
  return out;
}

function applyTape(pcm: Float32Array, node: TapeEffectNode, rate: number): Float32Array {
  const out = new Float32Array(pcm.length);
  const wobble = (node.wowFlutter / 100) * 0.003 * rate;
  const maxDelay = Math.max(16, Math.ceil(wobble * 2 + 8));
  const ring = new Float32Array(maxDelay);
  const cutoffHz = 18000 - (node.warmth / 100) * 14500;
  const alphaLp = 1 - Math.exp((-2 * Math.PI * Math.max(1500, cutoffHz)) / rate);
  const k = 1 + (node.drive / 100) * 4.5;
  const norm = Math.tanh(k) || 1;
  let lp = 0;
  let w = 0;
  for (let i = 0; i < pcm.length; i++) {
    const s = Number.isFinite(pcm[i]) ? pcm[i] : 0;
    ring[w] = s;
    const wow = Math.sin((2 * Math.PI * 1.2 * i) / rate);
    const flutter = 0.35 * Math.sin((2 * Math.PI * 6.5 * i) / rate);
    const d = Math.max(1, wobble + (wow + flutter) * wobble * 0.65);
    let rPos = w - d;
    while (rPos < 0) rPos += ring.length;
    const idx = Math.floor(rPos) % ring.length;
    const nextIdx = (idx + 1) % ring.length;
    const frac = rPos - Math.floor(rPos);
    const delayed = ring[idx] + (ring[nextIdx] - ring[idx]) * frac;
    w = (w + 1) % ring.length;
    lp += alphaLp * (delayed - lp);
    out[i] = clampSample(Math.tanh(lp * k) / norm);
  }
  return out;
}

export function applyEffectNode(
  pcm: Float32Array,
  node: ExtractionEffectNode,
  rate: number,
  maxOutLength = pcm.length + Math.round(MAX_EXTRACTION_TAIL_SECONDS * rate),
): Float32Array {
  if (!node.enabled || pcm.length === 0) return pcm.slice();
  switch (node.type) {
    case "compressor":
      return applyCompressor(pcm, node, rate).out;
    case "transient":
      return applyTransient(pcm, node, rate);
    case "gate":
      return applyGate(pcm, node, rate);
    case "limiter":
      return applyLimiter(pcm, node, rate).out;
    case "envelope":
      return applyEnvelope(pcm, node, rate);
    case "eq":
      return applyEq(pcm, node, rate);
    case "saturation":
      return applySaturation(pcm, node);
    case "subHarmonic":
      return applySubHarmonic(pcm, node, rate);
    case "exciter":
      return applyExciter(pcm, node, rate);
    case "reverb":
      return applyReverb(pcm, node, rate, maxOutLength);
    case "delay":
      return applyDelay(pcm, node, rate, maxOutLength);
    case "reverse":
      return applyReverse(pcm);
    case "pitch":
      return applyPitch(pcm, node, rate, maxOutLength);
    case "modulation":
      return applyModulation(pcm, node, rate);
    case "autoFilter":
      return applyAutoFilter(pcm, node, rate);
    case "comb":
      return applyComb(pcm, node, rate, maxOutLength);
    case "ringMod":
      return applyRingMod(pcm, node, rate);
    case "bitcrusher":
      return applyBitcrusher(pcm, node);
    case "stutter":
      return applyStutter(pcm, node, rate, maxOutLength);
    case "tape":
      return applyTape(pcm, node, rate);
  }
}

export function applyEffectChain(pcm: Float32Array, chain: ExtractionEffectNode[], rate: number): Float32Array {
  const maxOutLength = pcm.length + Math.round(MAX_EXTRACTION_TAIL_SECONDS * rate);
  let current = pcm;
  for (const node of chain) {
    if (!node.enabled) continue;
    current = applyEffectNode(current, node, rate, maxOutLength);
  }
  return current === pcm ? pcm.slice() : current;
}
