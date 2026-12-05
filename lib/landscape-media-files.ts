import { Platform } from "react-native";
import * as Crypto from "expo-crypto";
import * as FileSystem from "expo-file-system/legacy";

export async function retainLandscapePhoto(uri: string, profile: string): Promise<string> {
  if (Platform.OS === "web") {
    if (/^data:image\//.test(uri)) return uri;
    if (!uri.startsWith("blob:")) throw new Error("Unsupported photo source");
    const blob = await (await fetch(uri)).blob();
    if (!blob.type.startsWith("image/") || blob.size > 20 * 1024 * 1024) throw new Error("Unsupported photo");
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
  }
  if (!FileSystem.documentDirectory || !/^(file:|content:)/.test(uri)) throw new Error("Photo storage unavailable");
  const directory = `${FileSystem.documentDirectory}landscape-photos/${encodeURIComponent(profile)}/`;
  await FileSystem.makeDirectoryAsync(directory, { intermediates: true });
  const extension = /\.(png|webp|heic|jpe?g)(?:\?|$)/i.exec(uri)?.[1] ?? "jpg";
  const target = `${directory}${Crypto.randomUUID()}.${extension}`;
  try { await FileSystem.copyAsync({ from: uri, to: target }); }
  catch (error) { await FileSystem.deleteAsync(target, { idempotent: true }).catch(() => {}); throw error; }
  return target;
}

export async function discardLandscapePhoto(uri: string, profile: string): Promise<void> {
  const directory = `${FileSystem.documentDirectory}landscape-photos/${encodeURIComponent(profile)}/`;
  if (Platform.OS !== "web" && FileSystem.documentDirectory && uri.startsWith(directory))
    await FileSystem.deleteAsync(uri, { idempotent: true });
}
