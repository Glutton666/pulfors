/** @jest-environment jsdom */
import React from "react";
import { act, fireEvent, render, waitFor } from "@testing-library/react";
import { Platform } from "react-native";
import { ProfileAddWizard } from "@/components/ProfileAddWizard";
import * as ImagePicker from "expo-image-picker";
import * as FS from "expo-file-system/legacy";
import { createProfile, listProfiles } from "@/lib/profiles";
import { requestLocationPermission } from "@/lib/practice-room";
jest.mock("react-native", () => ({
  ...jest.requireActual("react-native"),
  TextInput: ({ value, onChangeText, editable = true, testID, accessibilityLabel, placeholder }: any) =>
    <input data-testid={testID} aria-label={accessibilityLabel} placeholder={placeholder} value={value}
      disabled={!editable} onChange={event => onChangeText(event.target.value)} />,
}));
jest.mock("@/contexts/ThemeContext", () => ({ useTheme: () => ({ colors: {} }) }));
jest.mock("@/contexts/LanguageContext", () => ({ useLanguage: () => ({ language: "en" }) }));
jest.mock("@/lib/profiles", () => ({ createProfile: jest.fn(async () => ({})), listProfiles: jest.fn(async () => []) }));
jest.mock("@/lib/practice-room", () => ({ requestLocationPermission: jest.fn(), getCurrentLocation: jest.fn() }));
jest.mock("expo-image-picker", () => ({ launchImageLibraryAsync: jest.fn() }));
jest.mock("expo-file-system/legacy", () => ({
  documentDirectory: "file:///docs/", copyAsync: jest.fn(async () => {}), makeDirectoryAsync: jest.fn(async () => {}),
  deleteAsync: jest.fn(async () => {}),
}));
let mockPhotoId = 0;
jest.mock("expo-crypto", () => ({ randomUUID: () => `photo-${++mockPhotoId}` }));
const mockDrafts = new Map<string, unknown>();
jest.mock("@/lib/setup-drafts", () => ({
  readSetupDraft: jest.fn(async id => mockDrafts.get(id) ?? null),
  writeSetupDraft: jest.fn(async (id, value) => { mockDrafts.set(id, JSON.parse(JSON.stringify(value))); }),
  clearSetupDraft: jest.fn(async id => { mockDrafts.delete(id); }),
}));
const oldPlatform = Platform.OS;
beforeEach(() => {
  mockDrafts.clear(); jest.clearAllMocks(); mockPhotoId = 0;
  Object.defineProperty(Platform, "OS", { configurable: true, value: "ios" });
  (listProfiles as jest.Mock).mockResolvedValue([]);
});
afterEach(() => { Object.defineProperty(Platform, "OS", { configurable: true, value: oldPlatform }); });
async function open() {
  const done = jest.fn(async () => {}), cancel = jest.fn();
  const view = render(<ProfileAddWizard onDone={done} onCancel={cancel} />);
  await waitFor(() => expect((view.getByTestId("profile-name") as HTMLInputElement).disabled).toBe(false));
  return { ...view, done, cancel };
}
it("resumes the page and unfinished room name, without requesting GPS or creating a profile early", async () => {
  let view = await open();
  fireEvent.change(view.getByTestId("profile-name"), { target: { value: "Practice" } });
  fireEvent.click(view.getByTestId("profile-add-wizard-next"));
  fireEvent.click(view.getByTestId("profile-add-wizard-next"));
  fireEvent.change(view.getByLabelText("New room name"), { target: { value: "Unfinished room" } });
  view.unmount();
  await act(async () => { await Promise.resolve(); });
  const done = jest.fn(async () => {});
  const resumed = render(<ProfileAddWizard onDone={done} onCancel={jest.fn()} />);
  await waitFor(() => expect((resumed.getByLabelText("New room name") as HTMLInputElement).value).toBe("Unfinished room"));
  expect(createProfile).not.toHaveBeenCalled();
  expect(requestLocationPermission).not.toHaveBeenCalled();
  fireEvent.click(resumed.getByTestId("profile-add-wizard-next"));
  fireEvent.click(resumed.getByTestId("profile-add-wizard-complete"));
  await waitFor(() => expect(done).toHaveBeenCalled());
  expect(createProfile).toHaveBeenCalledWith(expect.objectContaining({ name: "Practice", rooms: [] }));
  expect(requestLocationPermission).not.toHaveBeenCalled();
});
it("retains replaced photos until explicit discard and then cleans only its owned files", async () => {
  (ImagePicker.launchImageLibraryAsync as jest.Mock).mockResolvedValue({ canceled: false, assets: [{ uri: "file:///cache/photo.jpg" }] });
  const view = await open();
  fireEvent.click(view.getByText("Choose photo"));
  await waitFor(() => expect(FS.copyAsync).toHaveBeenCalledTimes(1));
  await waitFor(() => expect(view.getByText("Remove photo")).toBeTruthy());
  fireEvent.click(view.getByText("Choose photo"));
  await waitFor(() => expect(FS.copyAsync).toHaveBeenCalledTimes(2));
  expect(FS.deleteAsync).not.toHaveBeenCalled();
  fireEvent.click(view.getByTestId("profile-add-wizard-discard"));
  await waitFor(() => expect(view.cancel).toHaveBeenCalled());
  expect(FS.deleteAsync).toHaveBeenCalledWith("file:///docs/profile_draft_photos/photo-1.jpg", { idempotent: true });
  expect(FS.deleteAsync).toHaveBeenCalledWith("file:///docs/profile_draft_photos/photo-2.jpg", { idempotent: true });
});

it("accepts a custom instrument name and restores it after resuming the draft", async () => {
  const view = await open();
  fireEvent.change(view.getByTestId("profile-name"), { target: { value: "Musician" } });
  fireEvent.click(view.getByTestId("profile-add-wizard-next"));
  fireEvent.change(view.getByTestId("primary-instrument-input"), { target: { value: "Custom electric violin" } });
  view.unmount();
  await act(async () => { await Promise.resolve(); });
  const resumed = render(<ProfileAddWizard onDone={jest.fn()} onCancel={jest.fn()} />);
  await waitFor(() => expect((resumed.getByTestId("primary-instrument-input") as HTMLInputElement).value).toBe("Custom electric violin"));
  fireEvent.click(resumed.getByTestId("profile-add-wizard-next"));
  fireEvent.click(resumed.getByTestId("profile-add-wizard-next"));
  fireEvent.click(resumed.getByTestId("profile-add-wizard-complete"));
  await waitFor(() => expect(createProfile).toHaveBeenCalledWith(expect.objectContaining({ primaryInstrumentId: "Custom electric violin" })));
});
it("never deletes a photo already referenced by a confirmed profile", async () => {
  const uri = "file:///docs/profile_draft_photos/confirmed.jpg";
  mockDrafts.set("profile-add", { value: { name: "Draft", primaryInstrumentId: null, rooms: [], photoUri: uri },
    step: 0, roomName: "", search: "", ownedPhotos: [uri] });
  (listProfiles as jest.Mock).mockResolvedValue([{ id: "saved", photoUri: uri }]);
  const view = render(<ProfileAddWizard onDone={jest.fn()} onCancel={jest.fn()} />);
  await waitFor(() => expect((view.getByTestId("profile-name") as HTMLInputElement).value).toBe("Draft"));
  fireEvent.click(view.getByTestId("profile-add-wizard-discard"));
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });
  expect(FS.deleteAsync).not.toHaveBeenCalled();
});
