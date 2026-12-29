import React, { useEffect, useState } from "react";
import { ActivityIndicator, Image, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as ImagePicker from "expo-image-picker";
import * as FileSystem from "expo-file-system/legacy";
import * as Crypto from "expo-crypto";
import { useTheme } from "@/contexts/ThemeContext";
import { useLanguage } from "@/contexts/LanguageContext";
import {
  cleanupLegacyOriginals, createProfile, deleteProfile, getActiveProfileId,
  getLegacyCleanupCount, listProfiles, repairProfile, switchProfile, updateProfile,
  type LocalProfile,
} from "@/lib/profiles";
import { exportProfileRecoveryData } from "@/lib/profile-recovery";
import { PrimaryInstrumentInput } from "@/components/PrimaryInstrumentInput";
import { getOptionalPracticeRoomLocation, hasPracticeRoomLocation, type PracticeRoom } from "@/lib/practice-room";
import { exportBackup, importBackup } from "@/lib/backup";
import { ProfileAddWizard } from "@/components/ProfileAddWizard";
import { FontSize, Radius, Spacing } from "@/constants/tokens";

/** Drafts are local until Save; adding a profile never copies the active one. */
export function ProfileManager({
  onExitStateChange, roomTrackingActive, trackingRoomName, onStartRoomTracking, onStopRoomTracking,
}: {
  onExitStateChange?: (dirty: boolean, busy: boolean) => void;
  roomTrackingActive?: boolean;
  trackingRoomName?: string | null;
  onStartRoomTracking?: (room: { id: string; name: string }) => void;
  onStopRoomTracking?: () => void;
}) {
  const { colors: C } = useTheme();
  const { language } = useLanguage();
  const ko = language === "ko";
  const [profiles, setProfiles] = useState<LocalProfile[]>([]);
  const [draft, setDraft] = useState<LocalProfile | null>(null);
  const [roomName, setRoomName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [cleanupCount, setCleanupCount] = useState(0);
  const [confirmation, setConfirmation] = useState<{ kind: "repair" | "delete" | "cleanup"; profile?: LocalProfile } | null>(null);
  useEffect(() => { onExitStateChange?.(draft !== null, busy); }, [draft, busy, onExitStateChange]);
  const refresh = async () => {
    const [nextProfiles, count] = await Promise.all([listProfiles(), getLegacyCleanupCount()]);
    setProfiles(nextProfiles);
    setCleanupCount(count);
  };
  useEffect(() => { void refresh().catch(e => setError(String(e))); }, []);
  const run = async (action: () => Promise<void>) => {
    if (busy) return;
    setBusy(true); setError(""); setNotice("");
    try { await action(); } catch (e) {
      setError((ko ? "완료하지 못했어요. 변경 내용은 유지돼요. " : "Could not finish. Your draft is retained. ") + String(e));
    } finally { setBusy(false); }
  };
  const button = (label: string, onPress: () => void, testID?: string) => (
    <Pressable key={testID ?? label} accessibilityRole="button" accessibilityLabel={label} disabled={busy}
      testID={testID} onPress={onPress}
      style={{ minHeight: 44, justifyContent: "center", padding: 12, borderWidth: 1, borderColor: C.accentMuted, borderRadius: 10, opacity: busy ? 0.5 : 1 }}>
      <Text style={{ color: C.accent, fontSize: 14 }}>{label}</Text>
    </Pressable>
  );
  const inlineConfirm = (title: string, detail: string, confirmLabel: string, onConfirm: () => void, testID: string) => (
    <View accessibilityRole="alert" testID={`${testID}-confirmation`} style={{ gap: 8, padding: 12, borderRadius: 10, borderWidth: 1, borderColor: C.accentMuted }}>
      <Text style={{ color: C.text, fontWeight: "600" }}>{title}</Text>
      <Text style={{ color: C.textSecondary, lineHeight: 20 }}>{detail}</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {button(confirmLabel, onConfirm, `${testID}-confirm`)}
        {button(ko ? "취소" : "Cancel", () => setConfirmation(null), `${testID}-cancel`)}
      </View>
    </View>
  );
  const inputStyle = { color: C.text, borderWidth: 1, borderColor: C.border, borderRadius: 10, padding: 12, minHeight: 44 };
  const pickPhoto = () => run(async () => {
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], allowsEditing: true, aspect: [1, 1], quality: 0.7, base64: true });
    if (result.canceled || !result.assets[0] || !draft) return;
    const asset = result.assets[0];
    let uri: string;
    if (Platform.OS === "web") {
      if (!asset.base64) throw new Error(ko ? "사진을 읽을 수 없어요." : "Could not read photo");
      uri = `data:${asset.mimeType ?? "image/jpeg"};base64,${asset.base64}`;
    } else {
      const dir = `${FileSystem.documentDirectory}profile_photos/`;
      await FileSystem.makeDirectoryAsync(dir, { intermediates: true });
      uri = `${dir}${Crypto.randomUUID()}.jpg`;
      await FileSystem.copyAsync({ from: asset.uri, to: uri });
    }
    setDraft({ ...draft, photoUri: uri });
  });
  const addRoom = () => run(async () => {
    if (!draft || !roomName.trim()) return;
    const location = await getOptionalPracticeRoomLocation();
    const room: PracticeRoom = {
      id: Crypto.randomUUID(),
      name: roomName.trim(),
      ...(location ? { latitude: location.coords.latitude, longitude: location.coords.longitude } : {}),
      createdAt: Date.now(),
    };
    setDraft({ ...draft, rooms: [...(draft.rooms ?? []), room] }); setRoomName("");
  });
  const startEdit = (profile: LocalProfile) => {
    setDraft({ ...profile, rooms: [...(profile.rooms ?? [])] });
    setRoomName(""); setError(""); setNotice("");
  };
  const activeId = getActiveProfileId();
  const active = profiles.find(profile => profile.id === activeId);
  const others = profiles.filter(profile => profile.id !== activeId);
  const groupStyle = [styles.group, { backgroundColor: C.surface }];
  const sectionTitle = (label: string) => (
    <Text accessibilityRole="header" style={[styles.sectionTitle, { color: C.textSecondary }]}>{label}</Text>
  );
  const caption = (label: string) => <Text style={[styles.caption, { color: C.textSecondary }]}>{label}</Text>;
  const actionRow = (label: string, onPress: () => void, testID: string, options: { accent?: boolean; last?: boolean } = {}) => (
    <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={busy} testID={testID} onPress={onPress}
      style={[styles.row, !options.last && { borderBottomWidth: 1, borderBottomColor: C.border }, { opacity: busy ? 0.5 : 1 }]}>
      <Text style={[styles.rowLabel, { color: options.accent ? C.accent : C.text }]}>{label}</Text>
      {!options.accent && <Ionicons name="chevron-forward" size={18} color={C.textSecondary} />}
    </Pressable>
  );
  const smallButton = (label: string, onPress: () => void, testID: string, color = C.text) => (
    <Pressable key={testID} accessibilityRole="button" accessibilityLabel={label} disabled={busy} testID={testID} onPress={onPress}
      style={[styles.smallButton, { backgroundColor: C.surfaceLight, opacity: busy ? 0.5 : 1 }]}>
      <Text style={{ color, fontSize: FontSize.body }}>{label}</Text>
    </Pressable>
  );
  const backUp = (profile: LocalProfile) => void run(async () => {
    if (!(await exportBackup(profile.id))) throw new Error(ko ? "백업 파일을 만들지 못했어요." : "Backup failed");
    setNotice(ko ? "프로필 백업을 만들었어요." : "Profile backup created.");
  });
  const profileCard = (profile: LocalProfile, isActive: boolean) => (
    <View key={profile.id} testID={`profile-row-${profile.id}`} style={[groupStyle, styles.card]}>
      <View style={styles.cardHead}>
        {profile.photoUri
          ? <Image source={{ uri: profile.photoUri }} style={styles.avatar} />
          : <View style={[styles.avatar, { backgroundColor: C.surfaceLight }]}><Ionicons name="person" size={20} color={C.textSecondary} /></View>}
        <View style={styles.cardName}>
          <Text numberOfLines={2} style={[styles.name, { color: C.text }]}>{profile.name || (ko ? "이름 없는 프로필" : "Unnamed profile")}</Text>
          {isActive && <Text style={{ color: C.accent, fontSize: FontSize.body }}>{ko ? "현재 선택됨" : "Currently selected"}</Text>}
        </View>
        {isActive && !profile.issue && smallButton(ko ? "편집" : "Edit", () => startEdit(profile), `profile-edit-${profile.id}`)}
      </View>
          {!!profile.issue && <View testID={`profile-issue-${profile.id}`} style={{ gap: 6 }}>
            <Text accessibilityRole="alert" style={{ color: C.danger }}>{profile.issue}</Text>
            <Text style={{ color: C.textSecondary }}>{ko ? "손상된 프로필은 복구 전까지 선택하거나 편집할 수 없어요." : "This damaged profile cannot be selected or edited until repaired."}</Text>
          </View>}
      {(!isActive || !!profile.issue) && <View style={styles.buttonRow}>
        {!isActive && !profile.issue && smallButton(ko ? "선택" : "Select", () => void run(() => switchProfile(profile.id)), `profile-select-${profile.id}`, C.accent)}
        {!isActive && !profile.issue && smallButton(ko ? "편집" : "Edit", () => startEdit(profile), `profile-edit-${profile.id}`)}
        {!isActive && smallButton(ko ? "백업" : "Back up", () => backUp(profile), `profile-export-${profile.id}`)}
            {!!profile.issue && smallButton(ko ? "손상 데이터 복구 파일 내보내기" : "Export raw recovery data", () => void run(async () => {
              if (!(await exportProfileRecoveryData())) throw new Error(ko ? "복구 파일을 만들지 못했어요." : "Could not export recovery data.");
              setNotice(ko ? "기기 복구 데이터를 내보냈어요." : "Raw device recovery data exported.");
            }), `profile-recovery-export-${profile.id}`)}
            {!!profile.issue && confirmation?.kind !== "repair" && smallButton(ko ? "복구…" : "Repair…", () => { setConfirmation({ kind: "repair", profile }); setError(""); }, `profile-repair-${profile.id}`)}
            {!!profile.issue && confirmation?.kind === "repair" && confirmation.profile?.id === profile.id && inlineConfirm(
              ko ? `${profile.name || "이름 없는 프로필"} 복구` : `Repair ${profile.name || "Unnamed profile"}`,
              ko ? "손상된 원본 값은 보존돼요. 잘못된 형식의 설정과 연습실만 초기화하며 악보와 연습 데이터는 유지돼요." : "Raw damaged values are preserved. Only malformed settings and rooms are reset; scores and practice data remain.",
              ko ? "복구 진행" : "Repair profile",
              () => void run(async () => { await repairProfile(profile.id); setConfirmation(null); await refresh(); setNotice(ko ? "프로필을 복구했어요." : "Profile repaired."); }),
              `profile-repair-${profile.id}`,
            )}
        {!isActive && smallButton(ko ? "삭제…" : "Delete…", () => { setConfirmation({ kind: "delete", profile }); setError(""); }, `profile-delete-${profile.id}`, C.danger)}
      </View>}
          {confirmation?.kind === "delete" && confirmation.profile?.id === profile.id && (
            <View accessibilityRole="alert" testID={`profile-delete-${profile.id}-confirmation`} style={{ gap: 8, padding: 12, borderRadius: 10, borderWidth: 1, borderColor: C.danger }}>
              <Text style={{ color: C.text, fontWeight: "600" }}>{ko ? `${profile.name || "이름 없는 프로필"}을(를) 영구 삭제할까요?` : `Permanently delete ${profile.name || "Unnamed profile"}?`}</Text>
              <Text style={{ color: C.textSecondary, lineHeight: 20 }}>{ko ? "이 프로필의 설정과 연습 데이터가 영구 삭제돼요. 현재 프로필과 마지막 프로필은 삭제할 수 없어요." : "This permanently deletes this profile’s settings and practice data. The active or last profile cannot be deleted."}</Text>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                {button(ko ? "먼저 백업 후 삭제" : "Back up, then delete", () => void run(async () => {
                  if (!(await exportBackup(profile.id))) throw new Error(ko ? "백업 파일을 만들지 못했어요. 프로필은 삭제되지 않았어요." : "Backup failed; the profile was not deleted.");
                  await deleteProfile(profile.id); setConfirmation(null); await refresh();
                  setNotice(ko ? "백업 후 프로필을 삭제했어요." : "Profile backed up and deleted.");
                }), `profile-delete-export-${profile.id}`)}
                {button(ko ? "영구 삭제" : "Delete permanently", () => void run(async () => {
                  await deleteProfile(profile.id); setConfirmation(null); await refresh();
                  setNotice(ko ? "프로필을 삭제했어요." : "Profile deleted.");
                }), `profile-delete-confirm-${profile.id}`)}
                {button(ko ? "취소" : "Cancel", () => setConfirmation(null), `profile-delete-cancel-${profile.id}`)}
              </View>
            </View>
          )}
    </View>
  );
  return (
    <View style={{ flex: 1, minHeight: 0, gap: 14, width: "100%", maxWidth: 680, alignSelf: "center" }}>
      {error !== "" && <Text accessibilityRole="alert" testID="profile-error" style={{ color: C.danger }}>{error}</Text>}
      {notice !== "" && <Text accessibilityLiveRegion="polite" style={{ color: C.accent }}>{notice}</Text>}
      {busy && <ActivityIndicator color={C.accent} />}
      {draft && !draft.id ? <ProfileAddWizard
        onDone={async () => {
          setDraft(null);
          try { await refresh(); setNotice(ko ? "프로필을 추가했어요." : "Profile created."); }
          catch (e) { setError((ko ? "프로필은 추가됐지만 목록을 새로고치지 못했어요. " : "Profile created, but the list could not refresh. ") + String(e)); }
        }}
        onCancel={() => { setDraft(null); setError(""); }}
      /> : <ScrollView style={{ flex: 1, minHeight: 0 }} contentContainerStyle={{ gap: draft ? 14 : Spacing.lg, paddingBottom: Spacing.sm }}
        keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        {draft ? <>
        <Text accessibilityRole="header" style={{ color: C.text, fontSize: 20 }}>
          {draft.id ? (ko ? "프로필 편집" : "Edit profile") : (ko ? "프로필 추가" : "Add profile")}
        </Text>
        <Text style={{ color: C.text }}>{ko ? "닉네임" : "Nickname"}</Text>
        <TextInput testID="profile-name" accessibilityLabel={ko ? "닉네임" : "Nickname"} editable={!busy}
          value={draft.name} maxLength={30} onChangeText={name => setDraft({ ...draft, name })} style={inputStyle} />
        {draft.photoUri ? <Image testID="profile-photo-preview" source={{ uri: draft.photoUri }} style={{ width: 88, height: 88, borderRadius: 44 }} /> : (
          <Text style={{ color: C.textSecondary }}>{ko ? "사진 미지정" : "No photo selected"}</Text>
        )}
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          {button(ko ? "사진 선택" : "Choose photo", () => void pickPhoto(), "profile-photo")}
          {draft.photoUri && button(ko ? "사진 제거" : "Remove photo", () => setDraft({ ...draft, photoUri: undefined }), "profile-photo-remove")}
        </View>
        <Text style={{ color: C.text }}>{ko ? "주악기" : "Primary instrument"}</Text>
        <PrimaryInstrumentInput value={draft.primaryInstrumentId} disabled={busy}
          onChange={primaryInstrumentId => setDraft({ ...draft, primaryInstrumentId })} />
        <Text style={{ color: C.text }}>{ko ? "연습실" : "Practice rooms"}</Text>
        {draft.id === getActiveProfileId() && roomTrackingActive && <View style={{ gap: 8 }}>
          <Text style={{ color: C.accent }}>{trackingRoomName} · {ko ? "기록 중" : "Tracking"}</Text>
          {onStopRoomTracking && button(ko ? "위치 기록 중지" : "Stop room tracking", () => void run(async () => { await onStopRoomTracking(); }))}
        </View>}
        {(draft.rooms ?? []).map(room => <View key={room.id} style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Text style={{ flex: 1, color: C.text }}>{room.name}</Text>
          {!hasPracticeRoomLocation(room) && <Text style={{ color: C.textSecondary, fontSize: 12 }}>{ko ? "위치 미등록" : "Location not saved"}</Text>}
          {hasPracticeRoomLocation(room) && draft.id === getActiveProfileId() && !roomTrackingActive && onStartRoomTracking
            && profiles.find(profile => profile.id === draft.id)?.rooms?.some(saved => saved.id === room.id)
            && button(ko ? "기록" : "Track", () => void run(async () => { await onStartRoomTracking(room); }))}
          {button(ko ? "제외" : "Remove", () => setDraft({ ...draft, rooms: draft.rooms?.filter(r => r.id !== room.id) }))}
        </View>)}
        <TextInput accessibilityLabel={ko ? "새 연습실 이름" : "New practice room name"} editable={!busy} value={roomName} onChangeText={setRoomName}
          placeholder={ko ? "연습실 이름" : "Room name"} placeholderTextColor={C.textSecondary} maxLength={30} style={inputStyle} />
        {button(ko ? "연습실 추가" : "Add practice room", () => void addRoom(), "profile-room-add")}
        {error !== "" && <Text accessibilityRole="alert" testID="profile-room-error" style={{ color: C.danger }}>{error}</Text>}
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          {button(ko ? "저장" : "Save", () => void run(async () => {
            const input = { name: draft.name.trim(), photoUri: draft.photoUri, primaryInstrumentId: draft.primaryInstrumentId, rooms: draft.rooms };
            if (draft.id) await updateProfile(draft.id, input); else await createProfile(input);
            setDraft(null); await refresh();
          }), "profile-save")}
          {button(ko ? "취소" : "Cancel", () => { setDraft(null); setError(""); }, "profile-cancel")}
        </View>
        <Text style={{ color: C.textSecondary }}>{ko ? "이 프로필의 편집 내용은 다른 프로필에 영향을 주지 않아요." : "Other profiles are never changed by this draft."}</Text>
      </> : <>
        {active && profileCard(active, true)}
        {others.length > 0 && <View style={styles.section}>
          {sectionTitle(ko ? "다른 프로필" : "Other profiles")}
          {others.map(profile => profileCard(profile, false))}
          {caption(ko ? "사용 중인 프로필은 삭제할 수 없어요." : "The profile in use cannot be deleted.")}
        </View>}
        <View style={groupStyle}>
          {actionRow(ko ? "프로필 추가" : "Add profile", () => startEdit({ id: "", name: "", primaryInstrumentId: null, rooms: [] }), "profile-add", { accent: true, last: true })}
        </View>
        <View style={styles.section}>
          {sectionTitle(ko ? "백업" : "Backup")}
          <View style={groupStyle}>
            {active && actionRow(ko ? "이 프로필 백업" : "Back up this profile", () => backUp(active), `profile-export-${active.id}`)}
            {actionRow(ko ? "백업을 새 프로필로 불러오기" : "Import backup as new profile", () => void run(async () => {
          const result = await importBackup();
          if (!result.success) {
            if (result.errorCode) throw new Error(ko ? "백업 파일을 확인해 주세요." : "Please check the backup file.");
            return;
          }
          await refresh(); setNotice(ko ? "기존 프로필을 변경하지 않고 새 프로필로 추가했어요." : "Added a new profile without changing existing profiles.");
        }), "profile-import", { last: cleanupCount === 0 })}
            {cleanupCount > 0 && actionRow(ko ? `동일 원본 ${cleanupCount}개 정리…` : `Clean up ${cleanupCount} identical original${cleanupCount === 1 ? "" : "s"}…`, () => { setConfirmation({ kind: "cleanup" }); setError(""); }, "profile-cleanup", { last: true })}
          </View>
          {confirmation?.kind === "cleanup" && inlineConfirm(
            ko ? "보관된 원본만 정리할까요?" : "Remove retained originals?",
            ko ? "검증된 동일 원본만 삭제해요. 현재 프로필 데이터는 변경되지 않아요." : "This deletes only verified identical retained originals. Current profile data is not changed.",
            ko ? "원본 정리" : "Clean originals",
            () => void run(async () => {
              const cleaned = await cleanupLegacyOriginals();
              setConfirmation(null); await refresh();
              setNotice(ko ? `동일 원본 ${cleaned}개를 정리했어요.` : `Cleaned ${cleaned} identical original${cleaned === 1 ? "" : "s"}.`);
            }),
            "profile-cleanup",
          )}
          {caption(ko ? "프로필별 연습 데이터와 설정은 이 기기에 따로 저장돼요." : "Each profile keeps separate practice data and settings on this device.")}
        </View>
      </>}
      </ScrollView>}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: Spacing.sm },
  sectionTitle: { fontSize: FontSize.body, paddingHorizontal: Spacing.xs },
  caption: { fontSize: FontSize.small, lineHeight: 18, paddingHorizontal: Spacing.xs },
  group: { borderRadius: Radius.lg, overflow: "hidden" },
  row: { minHeight: 52, flexDirection: "row", alignItems: "center", gap: Spacing.md, paddingHorizontal: Spacing.lg, paddingVertical: Spacing.sm },
  rowLabel: { flex: 1, fontSize: FontSize.subtitle },
  card: { padding: Spacing.md, gap: Spacing.md },
  cardHead: { flexDirection: "row", alignItems: "center", gap: Spacing.md },
  cardName: { flex: 1, minWidth: 0 },
  name: { fontSize: FontSize.subtitle, fontWeight: "600" },
  avatar: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  buttonRow: { flexDirection: "row", flexWrap: "wrap", gap: Spacing.sm },
  smallButton: { minHeight: 44, minWidth: 44, alignItems: "center", justifyContent: "center", paddingHorizontal: Spacing.md, borderRadius: Radius.md },
});
