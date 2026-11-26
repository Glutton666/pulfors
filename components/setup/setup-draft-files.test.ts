/** @jest-environment jsdom */
import { Platform } from "react-native";
import * as FileSystem from "expo-file-system/legacy";
import { bindProfileStorage } from "@/lib/profile-storage";
import {
  cleanupSetupDraftFiles,
  isSetupDraftFileToken,
  promoteSetupDraftFile,
  releaseSetupDraftFileLease,
  resolveSetupDraftFile,
  storeSetupDraftFile,
} from "@/lib/setup-draft-files";

jest.mock("@/lib/profile-storage", () => jest.requireActual("@/lib/profile-storage"));

const stored = new Map<string, { token: string; blob: Blob; mimeType: string }>();
const testProfile = "setup-draft-files-test";
const testProfileScope = Array.from(testProfile, char => char.codePointAt(0)!.toString(16).padStart(6, "0")).join("");
const openedDatabases: string[] = [];
bindProfileStorage(testProfile);

function mockIndexedDb() {
  const db: any = {
    objectStoreNames: { contains: () => true },
    createObjectStore: jest.fn(),
    close: jest.fn(),
    transaction: jest.fn(() => {
      const tx: any = {
        objectStore: () => ({
          put: (value: { token: string; blob: Blob; mimeType: string }) => {
            const req: any = {};
            setTimeout(() => {
              stored.set(value.token, value);
              req.result = value.token;
              req.onsuccess?.({ target: req });
              tx.oncomplete?.();
            }, 0);
            return req;
          },
          get: (key: string) => {
            const req: any = {};
            setTimeout(() => {
              req.result = stored.get(key);
              req.onsuccess?.({ target: req });
              tx.oncomplete?.();
            }, 0);
            return req;
          },
          delete: (key: string) => {
            const req: any = {};
            setTimeout(() => {
              stored.delete(key);
              req.result = undefined;
              req.onsuccess?.({ target: req });
              tx.oncomplete?.();
            }, 0);
            return req;
          },
        }),
      };
      return tx;
    }),
  };
  (globalThis as any).indexedDB = {
    open: jest.fn((name: string) => {
      openedDatabases.push(name);
      const request: any = {};
      setTimeout(() => {
        request.result = db;
        request.onupgradeneeded?.({ target: request });
        request.onsuccess?.({ target: request });
      }, 0);
      return request;
    }),
  };
}

beforeEach(() => {
  stored.clear();
  openedDatabases.length = 0;
  Platform.OS = "web";
  mockIndexedDb();
  globalThis.fetch = jest.fn(async () => ({
    ok: true,
    blob: async () => ({ size: 8, type: "audio/wav" } as Blob),
  })) as any;
  URL.createObjectURL = jest.fn()
    .mockReturnValueOnce("blob:setup-draft-lease-1")
    .mockReturnValue("blob:setup-draft-lease-2") as any;
  URL.revokeObjectURL = jest.fn() as any;
  (globalThis as any).FileReader = class {
    result: string | null = null;
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    readAsDataURL(blob: Blob) {
      this.result = `data:${blob.type};base64,ZHJ1bSBoaXQ=`;
      this.onload?.();
    }
  };
});

afterEach(() => {
  jest.restoreAllMocks();
  delete (globalThis as any).indexedDB;
});

test("web drafts persist the Blob in IndexedDB, recreate a preview URL, and promote durable data", async () => {
  const token = await storeSetupDraftFile("blob:recording-source", "audio/wav", { cleanupSource: true });
  expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:recording-source");
  expect(stored.get(token)?.blob.size).toBeGreaterThan(0);
  expect(openedDatabases).toContain(`pulfors-setup-draft-media_${testProfileScope}`);
  expect(await resolveSetupDraftFile(token)).toBe("blob:setup-draft-lease-1");
  releaseSetupDraftFileLease(token);
  expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:setup-draft-lease-1");
  expect(await resolveSetupDraftFile(token)).toBe("blob:setup-draft-lease-2");
  expect(await promoteSetupDraftFile(token)).toMatch(/^data:audio\/wav;base64,/);
  await cleanupSetupDraftFiles([token]);
  expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:setup-draft-lease-2");
  expect(stored.has(token)).toBe(false);
  await expect(resolveSetupDraftFile(token)).rejects.toThrow("Draft audio file is missing");
});

test("malformed references are rejected and never treated as owned files", async () => {
  const token = await storeSetupDraftFile("blob:recording-source", "audio/wav");
  for (const badToken of [
    token.replace("pulfors-draft-file:", "pulfors-draft-file:../"),
    `${token}/../../other.wav`,
    `${token}%2fother.wav`,
    token.replace(/_[a-z0-9]+(\.[a-z0-9]+)$/, "_..$1"),
  ]) {
    expect(isSetupDraftFileToken(badToken)).toBe(false);
    await expect(resolveSetupDraftFile(badToken)).rejects.toThrow("Invalid draft media reference");
    await cleanupSetupDraftFiles([badToken]);
  }
  expect(stored.has(token)).toBe(true);
});

test("tokens cannot read or delete another active profile's media", async () => {
  const token = await storeSetupDraftFile("blob:recording-source", "audio/wav");
  const openedBeforeForeignAccess = [...openedDatabases];
  const otherProfileScope = Array.from("different-profile", char => char.codePointAt(0)!.toString(16).padStart(6, "0")).join("");
  const foreignToken = token.replace(`:${testProfileScope}_`, `:${otherProfileScope}_`);
  expect(isSetupDraftFileToken(foreignToken)).toBe(false);
  await cleanupSetupDraftFiles([foreignToken]);
  await expect(resolveSetupDraftFile(foreignToken)).rejects.toThrow("Draft media belongs to another profile");
  expect(openedDatabases).toEqual(openedBeforeForeignAccess);
  expect(stored.has(token)).toBe(true);
  expect(await resolveSetupDraftFile(token)).toBe("blob:setup-draft-lease-1");
});

test("native drafts copy into Documents and promotion survives draft cleanup", async () => {
  Platform.OS = "ios";
  const files = new Set<string>();
  files.add("file:///stub/cache/recording.wav");
  jest.spyOn(FileSystem, "makeDirectoryAsync").mockResolvedValue(undefined);
  jest.spyOn(FileSystem, "copyAsync").mockImplementation(async ({ to }) => { files.add(to); });
  jest.spyOn(FileSystem, "getInfoAsync").mockImplementation(async uri => ({ exists: files.has(uri), size: 128 } as any));
  jest.spyOn(FileSystem, "deleteAsync").mockImplementation(async uri => { files.delete(uri); });

  const token = await storeSetupDraftFile("file:///stub/cache/recording.wav", "audio/wav", { cleanupSource: true });
  expect(files.has("file:///stub/cache/recording.wav")).toBe(false);
  const restored = await resolveSetupDraftFile(token);
  expect(restored).toContain("file:///stub/doc/pulfors_setup_draft_media/");
  const committed = await promoteSetupDraftFile(token);
  expect(committed).toContain(`file:///stub/doc/pulfors_setup_draft_media/${testProfileScope}/committed/`);
  await cleanupSetupDraftFiles([token]);
  expect(files.has(restored)).toBe(false);
  expect(files.has(committed)).toBe(true);
});
