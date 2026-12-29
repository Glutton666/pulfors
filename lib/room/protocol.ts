import { z } from "zod";

export const ROOM_VERSION = 1;
export const MAX_ROOM_MEMBERS = 12;
export const MAX_POOL_ITEMS = 100;
export const MAX_CUES = 200;
/** One bundle: an item's settings, samples and pictures. */
export const MAX_BUNDLE_BYTES = 100 * 1024 * 1024;
export const MAX_MEDIA_BYTES = 150 * 1024 * 1024;

const id = z.string().regex(/^[A-Za-z0-9-]{1,64}$/);
const name = z.string().max(60);

const itemSchema = z.object({
  id,
  label: z.string().max(200),
  bpm: z.number().finite(),
  beats: z.number().finite(),
  /** Has no end of its own; plays until the host moves on. */
  repeats: z.boolean(),
  media: z.enum(["none", "file", "youtube", "notebook"]),
  denominator: z.union([z.literal(2), z.literal(4), z.literal(8)]),
  bundleBytes: z.number().int().nonnegative().max(MAX_BUNDLE_BYTES),
  /** File extension of a separately sent recording or video. */
  mediaExt: z.string().regex(/^(mp4|webm|mov|m4v|mp3|m4a|wav)$/).optional(),
  mediaBytes: z.number().int().nonnegative().max(MAX_MEDIA_BYTES).optional(),
});
export type RoomItem = z.infer<typeof itemSchema>;

const cueSchema = z.object({ id, itemId: id });
export type RoomCue = z.infer<typeof cueSchema>;

const cueRun = {
  /** The same number from preparing a cue to its start. */
  seq: z.number().int(),
  cueId: id,
  itemId: id,
  /** The host moved on by hand, so whatever still sounds must stop now. */
  cut: z.boolean(),
};
/** Load everything the cue needs, then report. The start is not chosen yet. */
const prepareSchema = z.object({ t: z.literal("prepare"), ...cueRun });
export type RoomPrepare = z.infer<typeof prepareSchema>;
const playSchema = z.object({
  t: z.literal("play"),
  ...cueRun,
  /** On the host's link clock. */
  startAt: z.number().finite(),
});
export type RoomPlay = z.infer<typeof playSchema>;

/** How preparing the cue numbered `seq` ended on a phone. */
const preparedSchema = z.object({ seq: z.number().int(), ok: z.boolean() }).nullable();
export type RoomPrepared = z.infer<typeof preparedSchema>;

const memberSchema = z.object({
  id, name,
  online: z.boolean(),
  excluded: z.boolean(),
  /** Pool items this phone has stored. */
  have: z.array(id).max(MAX_POOL_ITEMS),
  failed: z.array(id).max(MAX_POOL_ITEMS),
  matched: z.boolean(),
  prepared: preparedSchema,
});
export type RoomMember = z.infer<typeof memberSchema>;

const hostMessage = z.discriminatedUnion("t", [
  z.object({ t: z.literal("welcome"), v: z.number(), token: z.string().max(100), hostId: id, roomName: name }),
  z.object({ t: z.literal("reject"), reason: z.enum(["version", "full"]) }),
  z.object({
    t: z.literal("state"),
    /** Names the phone and output the others matched their sound to. */
    soundKey: z.string().max(100),
    members: z.array(memberSchema).max(MAX_ROOM_MEMBERS),
    pool: z.array(itemSchema).max(MAX_POOL_ITEMS),
    cues: z.array(cueSchema).max(MAX_CUES),
    playingCueId: id.nullable(),
    nextCueId: id.nullable(),
    /** The playing cue is still loading on some phone. */
    preparing: z.number().int().nullable(),
  }),
  prepareSchema,
  playSchema,
  z.object({ t: z.literal("stop"), seq: z.number().int() }),
  z.object({ t: z.literal("closed") }),
]);
export type HostMessage = z.infer<typeof hostMessage>;

const memberMessage = z.discriminatedUnion("t", [
  z.object({ t: z.literal("hello"), v: z.number(), id, name }),
  z.object({
    t: z.literal("status"),
    have: z.array(id).max(MAX_POOL_ITEMS),
    failed: z.array(id).max(MAX_POOL_ITEMS),
    matched: z.boolean(),
    prepared: preparedSchema,
  }),
  z.object({ t: z.literal("bye") }),
]);
export type MemberMessage = z.infer<typeof memberMessage>;

function read<T>(schema: z.ZodType<T>, text: string): T | null {
  try {
    const result = schema.safeParse(JSON.parse(text));
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}
export const readHostMessage = (text: string) => read<HostMessage>(hostMessage, text);
export const readMemberMessage = (text: string) => read<MemberMessage>(memberMessage, text);
