import React, { useEffect, useRef, useState } from "react";
import { Image, Platform, Pressable, Text, TextInput, View } from "react-native";
import * as ImagePicker from "expo-image-picker";
import * as FileSystem from "expo-file-system/legacy";
import * as Crypto from "expo-crypto";
import { useTheme } from "@/contexts/ThemeContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { SetupWizard, type SetupStep } from "@/components/setup/SetupWizard";
import { useSetupDraft } from "@/hooks/useSetupDraft";
import { createProfile, listProfiles, type ProfileInput } from "@/lib/profiles";
import { filterPrimaryInstrumentCategories } from "@/lib/primary-instrument-search";
import { getCurrentLocation, requestLocationPermission, type PracticeRoom } from "@/lib/practice-room";

function validDraft(value: unknown): value is ProfileInput {
  if (!value || typeof value !== "object") return false;
  const v = value as ProfileInput;
  return typeof v.name === "string" && v.name.length <= 30 &&
    (v.photoUri === undefined || typeof v.photoUri === "string") &&
    (v.primaryInstrumentId === null || typeof v.primaryInstrumentId === "string") &&
    Array.isArray(v.rooms) && v.rooms.every(r => !!r && typeof r.id === "string" && typeof r.name === "string" &&
      Number.isFinite(r.latitude) && Number.isFinite(r.longitude) && Number.isFinite(r.createdAt));
}

export function ProfileAddWizard({ onDone, onCancel }: { onDone: () => Promise<void>; onCancel: () => void }) {
  const { colors: C } = useTheme();
  const { language } = useLanguage();
  const ko = language === "ko";
  const [value, setValue] = useState<ProfileInput>({ name: "", primaryInstrumentId: null, rooms: [] });
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState(false);
  const [error, setError] = useState("");
  const [roomName, setRoomName] = useState("");
  const [search, setSearch] = useState("");
  const [ownedPhotos, setOwnedPhotos] = useState<string[]>([]);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  type Snapshot = { value: ProfileInput; step: number; roomName: string; search: string; ownedPhotos: string[] };
  const snapshot: Snapshot = { value, step, roomName, search, ownedPhotos };
  const draft = useSetupDraft<Snapshot | ProfileInput>({
    id: "profile-add",
    enabled: true,
    snapshot,
    restore: data => {
      if (validDraft(data)) { setValue(data); return; }
      setValue(data.value); setStep(data.step); setRoomName(data.roomName); setSearch(data.search); setOwnedPhotos(data.ownedPhotos);
    },
    validate: (raw): raw is Snapshot | ProfileInput => {
      if (validDraft(raw)) return true;
      const d = raw as Snapshot | null;
      return !!d && validDraft(d.value) && Number.isInteger(d.step) && d.step >= 0 && d.step <= 3 &&
        typeof d.roomName === "string" && typeof d.search === "string" &&
        Array.isArray(d.ownedPhotos) && d.ownedPhotos.every(uri => typeof uri === "string" &&
          uri.startsWith(`${FileSystem.documentDirectory}profile_draft_photos/`) && !uri.includes(".."));
    },
  });
  const inputStyle = { color: C.text, borderWidth: 1, borderColor: C.border, borderRadius: 10, padding: 12, minHeight: 46 };
  const clearOwnedPhotos = async (keep?: string) => {
    const confirmed = new Set((await listProfiles()).map(profile => profile.photoUri).filter(Boolean));
    for (const uri of ownedPhotos) if (uri !== keep && !confirmed.has(uri)) {
      await FileSystem.deleteAsync(uri, { idempotent: true });
    }
  };
  const choosePhoto = async () => {
    setBusy(true); setError("");
    let createdUri: string | undefined;
    try {
      const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], allowsEditing: true, aspect: [1, 1], quality: 0.7, base64: true });
      if (result.canceled || !result.assets[0]) return;
      if (!mounted.current) return;
      const asset = result.assets[0];
      let photoUri: string;
      if (Platform.OS === "web") {
        if (!asset.base64) throw new Error(ko ? "사진을 읽을 수 없습니다." : "Could not read photo.");
        photoUri = `data:${asset.mimeType ?? "image/jpeg"};base64,${asset.base64}`;
      } else {
        if (!FileSystem.documentDirectory) throw new Error("Persistent photo storage is unavailable");
        const dir = `${FileSystem.documentDirectory}profile_draft_photos/`;
        await FileSystem.makeDirectoryAsync(dir, { intermediates: true });
        photoUri = `${dir}${Crypto.randomUUID()}.jpg`;
        createdUri = photoUri;
        await FileSystem.copyAsync({ from: asset.uri, to: photoUri });
      }
      if (!mounted.current) { if (createdUri) await FileSystem.deleteAsync(createdUri, { idempotent: true }); return; }
      const next = { ...snapshot, value: { ...value, photoUri }, ownedPhotos: createdUri ? [...ownedPhotos, createdUri] : ownedPhotos };
      // Old photos remain owned until final Save/Discard; a crash cannot leave
      // the previously persisted draft pointing at a deleted replacement.
      setOwnedPhotos(next.ownedPhotos); setValue(next.value);
      createdUri = undefined;
    } catch (e) {
      if (createdUri) await FileSystem.deleteAsync(createdUri, { idempotent: true }).catch(() => {});
      if (mounted.current) setError((ko ? "사진을 불러오지 못했습니다. " : "Could not load photo. ") + String(e));
    } finally { if (mounted.current) setBusy(false); }
  };
  const addRoom = async () => {
    if (!roomName.trim()) return;
    setBusy(true); setError("");
    try {
      if (!(await requestLocationPermission())) throw new Error(ko ? "위치 권한이 허용되지 않았습니다." : "Location permission was not granted.");
      const location = await getCurrentLocation();
      if (!mounted.current) return;
      if (!location) throw new Error(ko ? "현재 위치를 확인할 수 없습니다." : "Current location is unavailable.");
      const room: PracticeRoom = { id: Crypto.randomUUID(), name: roomName.trim(), latitude: location.coords.latitude, longitude: location.coords.longitude, createdAt: Date.now() };
      setValue(v => ({ ...v, rooms: [...(v.rooms ?? []), room] }));
      setRoomName("");
    } catch (e) { setError((ko ? "연습실을 추가하지 못했습니다. " : "Could not add practice room. ") + String(e)); }
    finally { setBusy(false); }
  };
  const complete = async () => {
    if (!draft.ready || !value.name.trim()) return;
    setBusy(true); setError("");
    let didCreate = created;
    try {
      if (!didCreate) {
        await createProfile({ ...value, name: value.name.trim() });
        didCreate = true;
        setCreated(true);
      }
      await draft.clear();
      await clearOwnedPhotos(value.photoUri);
      setOwnedPhotos([]);
      await onDone();
    } catch (e) {
      setError((didCreate
        ? (ko ? "프로필은 만들어졌지만 임시본을 정리하지 못했습니다. 완료를 다시 눌러 정리를 재시도하세요. " : "Profile created, but draft cleanup failed. Finish again to retry. ")
        : (ko ? "프로필을 저장하지 못했습니다. 임시본은 유지됩니다. " : "Could not save profile. Your draft is retained. ")) + String(e));
    }
    finally { setBusy(false); }
  };
  const discard = async () => {
    setBusy(true);
    try {
      if (created) {
        await draft.clear();
        await onDone();
        return;
      }
      await draft.clear();
      await clearOwnedPhotos();
      setOwnedPhotos([]);
      onCancel();
    } catch (e) { setError((ko ? "임시본을 지우지 못했습니다. " : "Could not discard draft. ") + String(e)); }
    finally { setBusy(false); }
  };
  const steps: SetupStep[] = [
    { id: "identity", title: ko ? "닉네임과 사진" : "Name & photo", valid: value.name.trim().length > 0, summary: value.name || (ko ? "닉네임 필요" : "Name required"), content:
      <View style={{ gap: 12 }}>
        <TextInput testID="profile-name" accessibilityLabel={ko ? "닉네임" : "Nickname"} editable={draft.ready && !busy && !created} value={value.name} maxLength={30}
          onChangeText={name => setValue(v => ({ ...v, name }))} placeholder={ko ? "연습할 이름" : "Your practice name"} placeholderTextColor={C.textSecondary} style={inputStyle} />
        {value.photoUri ? <Image testID="profile-photo-preview" source={{ uri: value.photoUri }} style={{ width: 86, height: 86, borderRadius: 43 }} /> :
          <Text style={{ color: C.textSecondary }}>{ko ? "사진은 선택 사항입니다." : "A photo is optional."}</Text>}
        <Pressable testID="profile-photo" accessibilityRole="button" disabled={!draft.ready || busy || created} onPress={() => void choosePhoto()} style={{ minHeight: 44, justifyContent: "center", padding: 12, borderWidth: 1, borderColor: C.border, borderRadius: 10, opacity: created ? 0.5 : 1 }}>
          <Text style={{ color: C.accent }}>{ko ? "사진 선택" : "Choose photo"}</Text>
        </Pressable>
        {!!value.photoUri && <Pressable accessibilityRole="button" disabled={created} onPress={() => {
          setValue(v => ({ ...v, photoUri: undefined }));
        }}><Text style={{ color: C.textSecondary }}>{ko ? "사진 제거" : "Remove photo"}</Text></Pressable>}
      </View> },
    { id: "instrument", title: ko ? "주악기" : "Primary instrument", summary: value.primaryInstrumentId ?? (ko ? "미지정" : "Not set"), content:
      <View style={{ gap: 10 }}>
        <TextInput testID="primary-instrument-search" accessibilityLabel={ko ? "악기 검색" : "Search instruments"} value={search} onChangeText={setSearch} editable={draft.ready && !busy && !created} placeholder={ko ? "악기 검색" : "Search instruments"} placeholderTextColor={C.textSecondary} style={inputStyle} />
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 7 }}>
          <Pressable testID="primary-instrument-none" accessibilityRole="button" disabled={created} onPress={() => setValue(v => ({ ...v, primaryInstrumentId: null }))} style={{ padding: 10, borderWidth: 1, borderColor: C.border, borderRadius: 9 }}><Text style={{ color: C.text }}>{ko ? "미지정" : "None"}</Text></Pressable>
          {filterPrimaryInstrumentCategories(search).flatMap(cat => cat.instruments.map(instrument => (
            <Pressable key={instrument.id} accessibilityRole="button" disabled={created} testID={`primary-instrument-${instrument.id}`}
              onPress={() => setValue(v => ({ ...v, primaryInstrumentId: instrument.id }))} style={{ padding: 10, borderWidth: 1, borderColor: value.primaryInstrumentId === instrument.id ? C.accent : C.border, borderRadius: 9 }}>
              <Text style={{ color: value.primaryInstrumentId === instrument.id ? C.accent : C.text }}>{instrument.name[language]}</Text>
            </Pressable>
          )))}
        </View>
      </View> },
    { id: "room", title: ko ? "연습실 (선택)" : "Practice room (optional)", summary: value.rooms?.length ? value.rooms.map(r => r.name).join(", ") : (ko ? "추가 안 함" : "Skip for now"), content:
      <View style={{ gap: 10 }}>
        <Text style={{ color: C.textSecondary, lineHeight: 20 }}>{ko ? "위치는 이 단계에서 직접 연습실 추가를 선택할 때만 요청합니다." : "Location is requested only when you explicitly add a practice room here."}</Text>
        {(value.rooms ?? []).map(room => <View key={room.id} style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
          <Text style={{ flex: 1, color: C.text }}>{room.name}</Text><Pressable accessibilityRole="button" onPress={() => setValue(v => ({ ...v, rooms: v.rooms?.filter(r => r.id !== room.id) }))}><Text style={{ color: C.danger }}>{ko ? "제거" : "Remove"}</Text></Pressable>
        </View>)}
        <TextInput accessibilityLabel={ko ? "새 연습실 이름" : "New room name"} editable={draft.ready && !busy && !created} value={roomName} onChangeText={setRoomName} placeholder={ko ? "연습실 이름" : "Room name"} placeholderTextColor={C.textSecondary} maxLength={30} style={inputStyle} />
        <Pressable testID="profile-room-add" accessibilityRole="button" disabled={!draft.ready || busy || created || !roomName.trim()} onPress={() => void addRoom()} style={{ minHeight: 44, justifyContent: "center", padding: 12, borderWidth: 1, borderColor: C.accent, borderRadius: 10, opacity: !roomName.trim() || created ? 0.45 : 1 }}>
          <Text style={{ color: C.accent }}>{ko ? "현재 위치를 사용해 연습실 추가" : "Add room using current location"}</Text>
        </Pressable>
      </View> },
  ];
  const translatedDraftError = draft.error ? (ko ? "임시본을 불러오거나 저장하지 못했습니다." : "Could not load or save the draft.") : "";
  return <View style={{ flex: 1, minHeight: 0, width: "100%", gap: 10 }}>
    {(!draft.ready || draft.error || error) && <Text accessibilityRole="alert" style={{ color: C.danger }}>{error || translatedDraftError || (ko ? "임시본을 불러오는 중입니다." : "Loading saved draft…")}</Text>}
    <SetupWizard testID="profile-add-wizard" steps={steps} step={step} onStepChange={setStep} busy={busy || !draft.ready || !!draft.error}
      draftLoadFailed={draft.error === "draft-load"}
      error={error || translatedDraftError} onDiscard={() => void discard()} onComplete={() => void complete()}
      completeLabel={ko ? "프로필 만들기" : "Create profile"}
      review={<Text style={{ color: C.textSecondary }}>{ko ? "기존 프로필과 데이터는 완료를 누르기 전까지 변경되지 않습니다." : "Existing profiles remain untouched until you create this one."}</Text>} />
  </View>;
}
