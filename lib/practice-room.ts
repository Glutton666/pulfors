import AsyncStorage from "@/lib/profile-storage";
import * as Location from "expo-location";
import * as Crypto from "expo-crypto";
import { Platform } from "react-native";
import { logger } from "./logger";

const PRACTICE_ROOMS_KEY = "metronome_practice_rooms";
const LAB_UNLOCKED_KEY = "metronome_lab_unlocked";
const PROXIMITY_RADIUS_METERS = 20;

export interface PracticeRoom {
  id: string;
  name: string;
  latitude?: number;
  longitude?: number;
  createdAt: number;
}

export function hasPracticeRoomLocation(
  room: PracticeRoom,
): room is PracticeRoom & { latitude: number; longitude: number } {
  return Number.isFinite(room.latitude) && Math.abs(room.latitude!) <= 90
    && Number.isFinite(room.longitude) && Math.abs(room.longitude!) <= 180;
}

export function isLabPracticeRoomName(name: string): boolean {
  return name.normalize("NFKC").trim().toLowerCase() === "lab";
}

async function persistLabUnlock(): Promise<void> {
  try {
    await AsyncStorage.setItem(LAB_UNLOCKED_KEY, "true");
  } catch (e) {
    logger.warn("Failed to save lab unlock state:", e);
  }
}

export async function loadLabUnlocked(): Promise<boolean> {
  try {
    if ((await AsyncStorage.getItem(LAB_UNLOCKED_KEY)) === "true") return true;
  } catch (e) {
    logger.warn("Failed to load lab unlock state:", e);
  }

  const rooms = await loadPracticeRooms();
  const hasLabRoom = rooms.some((room) => isLabPracticeRoomName(room.name));
  if (hasLabRoom) await persistLabUnlock();
  return hasLabRoom;
}

export async function loadPracticeRooms(): Promise<PracticeRoom[]> {
  try {
    const settings = await AsyncStorage.getItem("metronome_settings");
    if (settings) {
      const overrides = JSON.parse(settings).profileRooms;
      if (Array.isArray(overrides)) return overrides;
    }
    const data = await AsyncStorage.getItem(PRACTICE_ROOMS_KEY);
    if (data) return JSON.parse(data);
  } catch (e) {
    logger.warn("Failed to load practice rooms:", e);
  }
  return [];
}

export async function savePracticeRooms(rooms: PracticeRoom[]): Promise<void> {
  try {
    const raw = await AsyncStorage.getItem("metronome_settings");
    if (raw) {
      const settings = JSON.parse(raw);
      if (settings.profileRooms) {
        settings.profileRooms = rooms;
        await AsyncStorage.setItem("metronome_settings", JSON.stringify(settings));
      }
    }
    await AsyncStorage.setItem(PRACTICE_ROOMS_KEY, JSON.stringify(rooms));
  } catch (e) {
    logger.warn("Failed to save practice rooms:", e);
    throw e;
  }
}

export async function addPracticeRoom(name: string, currentLocation?: Location.LocationObject): Promise<PracticeRoom | null> {
  try {
    const room: PracticeRoom = {
      id: Crypto.randomUUID(),
      name,
      createdAt: Date.now(),
      ...(currentLocation ? {
        latitude: currentLocation.coords.latitude,
        longitude: currentLocation.coords.longitude,
      } : {}),
    };

    const rooms = await loadPracticeRooms();
    rooms.push(room);
    await savePracticeRooms(rooms);
    if (isLabPracticeRoomName(name)) await persistLabUnlock();
    return room;
  } catch (e) {
    logger.warn("Failed to add practice room:", e);
    return null;
  }
}

/** Location is optional for room registration; preserve the room when the host denies or cannot resolve GPS. */
export async function getOptionalPracticeRoomLocation(): Promise<Location.LocationObject | undefined> {
  try {
    return await requestPracticeRoomLocation();
  } catch {
    return undefined;
  }
}

export async function deletePracticeRoom(id: string): Promise<void> {
  const rooms = await loadPracticeRooms();
  const updated = rooms.filter((r) => r.id !== id);
  await savePracticeRooms(updated);
}

export async function renamePracticeRoom(id: string, newName: string): Promise<void> {
  const rooms = await loadPracticeRooms();
  const idx = rooms.findIndex((r) => r.id === id);
  if (idx >= 0) {
    rooms[idx].name = newName;
    await savePracticeRooms(rooms);
  }
}

export async function requestLocationPermission(): Promise<boolean> {
  if (Platform.OS === "web") {
    try {
      const pos = await new Promise<GeolocationPosition>((resolve, reject) => {
        navigator.geolocation.getCurrentPosition(resolve, reject, { timeout: 5000 });
      });
      return !!pos;
    } catch {
      return false;
    }
  }
  const { status } = await Location.requestForegroundPermissionsAsync();
  return status === "granted";
}

export async function checkLocationPermission(): Promise<boolean> {
  if (Platform.OS === "web") return true;
  const { status } = await Location.getForegroundPermissionsAsync();
  return status === "granted";
}

export class PracticeRoomLocationError extends Error {
  constructor(public translationKey: "permissionLocationMsg" | "locationTimeout" | "locationError" | "locationUnsupported") {
    super(translationKey);
  }
}

/** Registration needs one position fix, not a second fix disguised as a permission check. */
export async function requestPracticeRoomLocation(): Promise<Location.LocationObject> {
  if (Platform.OS !== "web" && !(await requestLocationPermission())) {
    throw new PracticeRoomLocationError("permissionLocationMsg");
  }
  return readCurrentLocation();
}

async function readCurrentLocation(): Promise<Location.LocationObject> {
    if (Platform.OS === "web") {
      if (typeof navigator === "undefined" || !navigator.geolocation) {
        throw new PracticeRoomLocationError("locationUnsupported");
      }
      const pos = await new Promise<GeolocationPosition>((resolve, reject) => {
        navigator.geolocation.getCurrentPosition(resolve, (error) => reject(new PracticeRoomLocationError(
          error.code === 1 ? "permissionLocationMsg" : error.code === 3 ? "locationTimeout" : "locationError",
        )), {
          enableHighAccuracy: true,
          timeout: 15000,
          maximumAge: 60000,
        });
      });
      return {
        coords: {
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          altitude: pos.coords.altitude,
          accuracy: pos.coords.accuracy,
          altitudeAccuracy: pos.coords.altitudeAccuracy,
          heading: pos.coords.heading,
          speed: pos.coords.speed,
        },
        timestamp: pos.timestamp,
      } as Location.LocationObject;
    }
    return await Location.getCurrentPositionAsync({
      accuracy: Location.Accuracy.Balanced,
    });
}

export async function getCurrentLocation(): Promise<Location.LocationObject | null> {
  try {
    return await readCurrentLocation();
  } catch (e) {
    logger.warn("Failed to get current location:", e);
    return null;
  }
}

function haversineDistance(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function findNearbyRoom(
  latitude: number,
  longitude: number,
  rooms: PracticeRoom[],
  radiusMeters: number = PROXIMITY_RADIUS_METERS
): PracticeRoom | null {
  for (const room of rooms) {
    if (!hasPracticeRoomLocation(room)) continue;
    const dist = haversineDistance(latitude, longitude, room.latitude, room.longitude);
    if (dist <= radiusMeters) return room;
  }
  return null;
}
