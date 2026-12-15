export const MAX_EXTRACTION_TAIL_SECONDS = 4;
export const MAX_EFFECT_CHAIN_LENGTH = 16;

export type FadeCurveType = "linear" | "smooth" | "sharp";
export type SaturationMode = "tape" | "tube" | "hard";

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

export type ExtractionEffectNode =
  | CompressorEffectNode
  | TransientEffectNode
  | GateEffectNode
  | LimiterEffectNode
  | EnvelopeEffectNode
  | EqEffectNode
  | SaturationEffectNode
  | SubHarmonicEffectNode
  | ExciterEffectNode;

export type ExtractionEffectType = ExtractionEffectNode["type"];
export type ExtractionEffectCategory = "dynamics" | "tone";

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
];

const FADE_CURVES: readonly FadeCurveType[] = ["linear", "smooth", "sharp"];
const SAT_MODES: readonly SaturationMode[] = ["tape", "tube", "hard"];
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

export function applyEffectNode(pcm: Float32Array, node: ExtractionEffectNode, rate: number): Float32Array {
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
  }
}

export function applyEffectChain(pcm: Float32Array, chain: ExtractionEffectNode[], rate: number): Float32Array {
  let current = pcm;
  for (const node of chain) {
    if (!node.enabled) continue;
    current = applyEffectNode(current, node, rate);
  }
  return current === pcm ? pcm.slice() : current;
}
