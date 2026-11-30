import { Platform } from "react-native";
import * as Location from "expo-location";
import { requestPracticeRoomLocation, getOptionalPracticeRoomLocation, addPracticeRoom, loadPracticeRooms } from "@/lib/practice-room";
import { validateProfileBackupData } from "@/lib/backup/profile-validation";

describe("practice room registration location", () => {
  const originalOS = Platform.OS;
  const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  const position = { coords: { latitude: 37, longitude: 127, accuracy: 10 }, timestamp: 100 };
  let locate: jest.Mock;
  beforeEach(() => {
    Platform.OS = "web";
    locate = jest.fn();
    Object.defineProperty(globalThis, "navigator", { configurable: true, value: { geolocation: { getCurrentPosition: locate } } });
    require("./_stubs/async-storage").__reset();
  });
  afterEach(() => {
    Platform.OS = originalOS;
    if (originalNavigator) Object.defineProperty(globalThis, "navigator", originalNavigator);
    else Reflect.deleteProperty(globalThis, "navigator");
    jest.restoreAllMocks();
  });
  it("requests one fix and reuses it for saving instead of locating twice", async () => {
    locate.mockImplementation((success) => success(position));
    const location = await requestPracticeRoomLocation();
    const room = await addPracticeRoom("Studio", location);
    expect(room).toMatchObject({ name: "Studio", latitude: 37, longitude: 127 });
    expect(locate).toHaveBeenCalledTimes(1);
  });
  it("saves the named room without coordinates when location access is unavailable", async () => {
    locate.mockImplementation((_success, failure) => failure({ code: 1 }));
    const location = await getOptionalPracticeRoomLocation();
    expect(location).toBeUndefined();
    const room = await addPracticeRoom("Preview studio", location);
    expect(room).toMatchObject({ name: "Preview studio" });
    expect(room).not.toHaveProperty("latitude");
    expect(room).not.toHaveProperty("longitude");
    expect(await loadPracticeRooms()).toEqual([room]);
    expect(() => validateProfileBackupData({
      metronome_practice_rooms: JSON.stringify([room]),
      metronome_settings: JSON.stringify({ profileRooms: [room] }),
    })).not.toThrow();
    expect(() => validateProfileBackupData({
      metronome_practice_rooms: JSON.stringify([{ ...room, latitude: 37 }]),
    })).toThrow("Invalid practice rooms");
  });
  it.each([[1, "permissionLocationMsg"], [2, "locationError"], [3, "locationTimeout"]])(
    "distinguishes browser error %s as %s", async (code, translationKey) => {
      locate.mockImplementation((_success, failure) => failure({ code }));
      await expect(requestPracticeRoomLocation()).rejects.toMatchObject({ translationKey });
    },
  );
  it("reports unsupported browsers explicitly", async () => {
    Object.defineProperty(globalThis, "navigator", { configurable: true, value: {} });
    await expect(requestPracticeRoomLocation()).rejects.toMatchObject({ translationKey: "locationUnsupported" });
  });
  it("retains foreground permission checks on native", async () => {
    Platform.OS = "ios";
    jest.spyOn(Location, "requestForegroundPermissionsAsync").mockResolvedValue({ status: "denied" } as any);
    await expect(requestPracticeRoomLocation()).rejects.toMatchObject({ translationKey: "permissionLocationMsg" });
    expect(locate).not.toHaveBeenCalled();
  });
});
