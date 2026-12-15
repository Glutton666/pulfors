import Storage from "./profile-storage";
import { releaseRenderedWav, saveRenderedWav } from "./audio-renderer";
import { cleanupPromotedSetupDraftFile, cleanupSetupDraftFiles, promoteSetupDraftFile, storeSetupDraftFile } from "./setup-draft-files";
import { EXTRACTION_RATE, processExtraction, extractRange, retainExtractionSource, type ExtractionEffects } from "./sample-extraction-pure";
import { EXTRACTED_SAMPLES_KEY, validateExtractedSamples, type ExtractedSample } from "./extracted-sample-types";

export async function loadExtractedSamples(): Promise<ExtractedSample[]> {
  const raw = await Storage.getItem(EXTRACTED_SAMPLES_KEY);
  return raw ? validateExtractedSamples(JSON.parse(raw)) : [];
}
let queue: Promise<unknown> = Promise.resolve();
export function withExtractedSampleMutation<T>(run: () => Promise<T>): Promise<T> {
  const next = queue.catch(() => {}).then(async () => {
    if (typeof navigator !== "undefined" && navigator.locks) {
      return navigator.locks.request("metronome-extracted-samples", run);
    }
    return run();
  });
  queue = next;
  return next;
}
async function persistPCM(pcm: Float32Array): Promise<string> {
  const uri = await saveRenderedWav(pcm, `extracted-${Date.now()}-${Math.random().toString(36).slice(2)}.wav`);
  let token: string | undefined;
  try {
    token = await storeSetupDraftFile(uri, "audio/wav");
    return await promoteSetupDraftFile(token);
  } finally {
    releaseRenderedWav(uri);
    if (token) await cleanupSetupDraftFiles([token]).catch(() => {});
  }
}
export function saveExtractedSample(input: {
  pcm: Float32Array; start: number; end: number; effects: ExtractionEffects; name: string;
  previous?: ExtractedSample; signal?: AbortSignal;
}): Promise<ExtractedSample> {
  return withExtractedSampleMutation(async () => {
    const { pcm, start, end, effects, previous, signal } = input;
    const owned: string[] = [];
    let committed = false;
    const check = () => { if (signal?.aborted) throw new Error("EXTRACTION_CANCELLED"); };
    try {
      check();
      const entries = await loadExtractedSamples();
      if (previous && !entries.some(item => item.id === previous.id && item.revision === previous.revision)) throw new Error("saveConflict");
      if (!previous && entries.length >= 100) throw new Error("libraryFull");
      const source = retainExtractionSource(pcm, EXTRACTION_RATE, start, end);
      const result = processExtraction(extractRange(source.pcm, EXTRACTION_RATE, source.start, source.end), effects);
      await new Promise(resolve => setTimeout(resolve, 0)); check();
      const sourceUri = await persistPCM(source.pcm); owned.push(sourceUri); check();
      const sampleUri = await persistPCM(result); owned.push(sampleUri); check();
      const id = previous?.id ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
      const entry: ExtractedSample = {
        id, revision: `${Date.now()}-${Math.random()}`, name: input.name.trim(),
        sourceUri, sampleUri, sourceDuration: source.pcm.length / EXTRACTION_RATE,
        start: source.start, end: source.end, duration: result.length / EXTRACTION_RATE,
        effects: {
          ...effects,
          ...(effects.chain ? { chain: effects.chain.map(node => ({ ...node })) } : {}),
        },
      };
      const updated = validateExtractedSamples([...entries.filter(item => item.id !== id), entry]);
      await Storage.setItem(EXTRACTED_SAMPLES_KEY, JSON.stringify(updated));
      committed = true;
      // Applied sounds own their own result copy; no source sharing/refcount system.
      if (previous) {
        await Promise.all([previous.sourceUri, previous.sampleUri].map(uri => cleanupPromotedSetupDraftFile(uri).catch(() => {})));
      }
      return entry;
    } finally {
      if (!committed) await Promise.all(owned.map(uri => cleanupPromotedSetupDraftFile(uri).catch(() => {})));
    }
  });
}

/** Applying owns a separate rendered copy, never the re-editable source. */
export async function copyExtractedResult(entry: ExtractedSample): Promise<string> {
  const token = await storeSetupDraftFile(entry.sampleUri, "audio/wav");
  try { return await promoteSetupDraftFile(token); }
  finally { await cleanupSetupDraftFiles([token]).catch(() => {}); }
}
