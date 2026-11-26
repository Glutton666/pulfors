import { Platform } from "react-native";
import * as FileSystem from "expo-file-system/legacy";
import { activeStorageProfile } from "@/lib/profile-storage";

const TOKEN_PREFIX = "pulfors-draft-file:";
const DB_NAME = "pulfors-setup-draft-media";
const STORE_NAME = "assets";
const objectUrlLeases = new Map<string, Set<string>>();

type DraftAsset = { token: string; profileScope: string; blob: Blob; mimeType: string };
type ParsedToken = { profileScope: string; fileName: string };

function profileScopeFor(profileId: string): string {
  if (!profileId) throw new Error("Active profile is unavailable");
  return Array.from(profileId, char => char.codePointAt(0)!.toString(16).padStart(6, "0")).join("");
}
function activeProfileScope(): string {
  return profileScopeFor(activeStorageProfile());
}

function parseToken(value: unknown): ParsedToken | null {
  if (typeof value !== "string") return null;
  const match = value.match(/^pulfors-draft-file:((?:[0-9a-f]{6})+)_([a-z0-9]+)_([a-z0-9]+)(\.(?:wav|mp3|ogg|webm|aac|m4a|aiff|3gp|audio))$/);
  if (!match) return null;
  return { profileScope: match[1], fileName: `${match[2]}-${match[3]}${match[4]}` };
}

function tokenId(token: string): string | null {
  return parseToken(token)?.fileName ?? null;
}

function assertActiveToken(token: string): ParsedToken {
  const parsed = parseToken(token);
  if (!parsed) throw new Error("Invalid draft media reference");
  if (parsed.profileScope !== activeProfileScope()) throw new Error("Draft media belongs to another profile");
  return parsed;
}

export function isSetupDraftFileToken(value: unknown): value is string {
  const parsed = parseToken(value);
  if (!parsed) return false;
  try { return parsed.profileScope === activeProfileScope(); } catch { return false; }
}

function getDb(profileScope: string): Promise<IDBDatabase> {
  if (typeof indexedDB === "undefined") return Promise.reject(new Error("Draft media storage unavailable"));
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(`${DB_NAME}_${profileScope}`, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) db.createObjectStore(STORE_NAME, { keyPath: "token" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Draft media database unavailable"));
  });
}

async function idbRequest<T>(profileScope: string, mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await getDb(profileScope);
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, mode);
      const req = run(tx.objectStore(STORE_NAME));
      let result: T;
      req.onsuccess = () => { result = req.result; };
      req.onerror = () => reject(req.error ?? new Error("Draft media operation failed"));
      tx.onabort = () => reject(tx.error ?? new Error("Draft media operation failed"));
      tx.onerror = () => reject(tx.error ?? new Error("Draft media operation failed"));
      tx.oncomplete = () => resolve(result!);
    });
  } finally {
    db.close();
  }
}

function extensionFor(uri: string, mimeType?: string): string {
  const path = uri.split(/[?#]/, 1)[0];
  const match = path.match(/\.([a-zA-Z0-9]{1,8})$/);
  if (match) return `.${match[1].toLowerCase()}`;
  if (mimeType?.includes("wav")) return ".wav";
  if (mimeType?.includes("mpeg")) return ".mp3";
  if (mimeType?.includes("ogg")) return ".ogg";
  if (mimeType?.includes("webm")) return ".webm";
  if (mimeType?.includes("aac")) return ".aac";
  if (mimeType?.includes("mp4")) return ".m4a";
  if (mimeType?.includes("aiff")) return ".aiff";
  if (mimeType?.includes("3gpp")) return ".3gp";
  return ".audio";
}

function newToken(profileScope: string, sourceUri: string, mimeType?: string): string {
  const timestamp = Date.now().toString(36);
  const random = Math.random().toString(36).slice(2) || "0";
  return `${TOKEN_PREFIX}${profileScope}_${timestamp}_${random}${extensionFor(sourceUri, mimeType)}`;
}

function requireDocumentDirectory(profileScope: string): string {
  const base = FileSystem.documentDirectory;
  if (!base) throw new Error("Persistent draft media storage unavailable");
  return `${base}pulfors_setup_draft_media/${profileScope}/`;
}

function nativeUriForToken(token: string): string {
  const { profileScope } = assertActiveToken(token);
  const id = tokenId(token);
  if (!id) throw new Error("Invalid draft media reference");
  return `${requireDocumentDirectory(profileScope)}${id}`;
}

/** Copies a temporary recording/import into media owned by its setup draft. */
export async function storeSetupDraftFile(
  sourceUri: string,
  mimeType?: string,
  options: { cleanupSource?: boolean } = {},
): Promise<string> {
  if (!sourceUri) throw new Error("Audio source is empty");
  const profileScope = activeProfileScope();
  const token = newToken(profileScope, sourceUri, mimeType);
  if (Platform.OS === "web") {
    const response = await fetch(sourceUri);
    if (!response.ok) throw new Error("Could not read audio for the setup draft");
    const blob = await response.blob();
    if (!blob.size) throw new Error("Audio source is empty");
    const asset: DraftAsset = { token, profileScope, blob, mimeType: mimeType || blob.type || "application/octet-stream" };
    await idbRequest(profileScope, "readwrite", store => store.put(asset));
    if (options.cleanupSource && sourceUri.startsWith("blob:")) URL.revokeObjectURL(sourceUri);
  } else {
    const dir = requireDocumentDirectory(profileScope);
    await FileSystem.makeDirectoryAsync(dir, { intermediates: true });
    const destination = nativeUriForToken(token);
    await FileSystem.copyAsync({ from: sourceUri.split("#")[0], to: destination });
    const info = await FileSystem.getInfoAsync(destination);
    if (!info.exists || (info.size ?? 0) <= 0) {
      try { await FileSystem.deleteAsync(destination, { idempotent: true }); } catch {}
      throw new Error("Could not persist audio for the setup draft");
    }
    const cacheDir = FileSystem.cacheDirectory;
    const stagingUri = sourceUri.split("#")[0];
    if (options.cleanupSource && cacheDir && stagingUri.startsWith(cacheDir)) {
      await FileSystem.deleteAsync(stagingUri, { idempotent: true }).catch(() => {});
    }
  }
  return token;
}

/** Returns a playable URI; web callers own the returned object URL lease. */
export async function resolveSetupDraftFile(token: string): Promise<string> {
  const { profileScope } = assertActiveToken(token);
  if (Platform.OS !== "web") {
    const uri = nativeUriForToken(token);
    const info = await FileSystem.getInfoAsync(uri);
    if (!info.exists) throw new Error("Draft audio file is missing");
    return uri;
  }
  const asset = await idbRequest<DraftAsset | undefined>(profileScope, "readonly", store => store.get(token));
  if (!asset?.blob || asset.profileScope !== profileScope) throw new Error("Draft audio file is missing");
  const url = URL.createObjectURL(asset.blob);
  const leases = objectUrlLeases.get(token) ?? new Set<string>();
  leases.add(url);
  objectUrlLeases.set(token, leases);
  return url;
}

/** Create a durable URI for the real save. It is not draft-owned after success. */
export async function promoteSetupDraftFile(token: string): Promise<string> {
  const { profileScope, fileName } = assertActiveToken(token);
  if (Platform.OS !== "web") {
    const source = nativeUriForToken(token);
    const info = await FileSystem.getInfoAsync(source);
    if (!info.exists) throw new Error("Draft audio file is missing");
    const dir = `${requireDocumentDirectory(profileScope)}committed/`;
    await FileSystem.makeDirectoryAsync(dir, { intermediates: true });
    const destination = `${dir}${fileName}`;
    const committedInfo = await FileSystem.getInfoAsync(destination);
    if (!committedInfo.exists) await FileSystem.copyAsync({ from: source, to: destination });
    return destination;
  }
  const asset = await idbRequest<DraftAsset | undefined>(profileScope, "readonly", store => store.get(token));
  if (!asset?.blob || asset.profileScope !== profileScope) throw new Error("Draft audio file is missing");
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("Could not prepare audio for saving"));
    reader.onerror = () => reject(reader.error ?? new Error("Could not prepare audio for saving"));
    reader.readAsDataURL(asset.blob);
  });
  return dataUrl;
}

/** Roll back a promotion only when the persistence caller explicitly rejected it. */
export async function cleanupPromotedSetupDraftFile(uri: string): Promise<void> {
  if (Platform.OS === "web") return;
  const committedDir = `${requireDocumentDirectory(activeProfileScope())}committed/`;
  const fileName = uri.startsWith(committedDir) ? uri.slice(committedDir.length) : "";
  if (/^[a-z0-9]+-[a-z0-9]+\.(?:wav|mp3|ogg|webm|aac|m4a|aiff|3gp|audio)$/.test(fileName)) {
    await FileSystem.deleteAsync(uri, { idempotent: true });
  }
}

/** Revoke only the live preview lease; the IndexedDB draft remains resumable. */
export function releaseSetupDraftFileLease(token: string): void {
  if (!isSetupDraftFileToken(token)) return;
  const leases = objectUrlLeases.get(token);
  if (!leases) return;
  leases.forEach(url => URL.revokeObjectURL(url));
  objectUrlLeases.delete(token);
}

/** Remove draft-owned bytes. Promoted files are outside this namespace. */
export async function cleanupSetupDraftFiles(tokens: string[]): Promise<void> {
  const unique = [...new Set(tokens)].filter(token => isSetupDraftFileToken(token));
  const profileScope = activeProfileScope();
  await Promise.all(unique.map(async token => {
    releaseSetupDraftFileLease(token);
    if (Platform.OS === "web") {
      await idbRequest(profileScope, "readwrite", store => store.delete(token));
    } else {
      await FileSystem.deleteAsync(nativeUriForToken(token), { idempotent: true });
    }
  }));
}
