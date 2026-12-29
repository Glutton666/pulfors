import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  Platform,
  ScrollView,
  TextInput,
  ActivityIndicator,
  Image,
  useWindowDimensions,
} from "react-native";
import { Alert } from "@/lib/alert";
import { AnimatedModal } from "@/components/AnimatedModal";
import { logger } from "@/lib/logger";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import Svg, { Circle } from "react-native-svg";
import Colors from "@/constants/colors";
import { Radius, FontSize, Spacing } from "@/constants/tokens";
import { useTheme } from "@/contexts/ThemeContext";
import { onAccentColor } from "@/lib/color-contrast";
import * as Crypto from "expo-crypto";
import { captureRef } from "react-native-view-shot";
import * as Sharing from "expo-sharing";
import * as ImagePicker from "expo-image-picker";
import {
  clearActivityData,
  getPracticeSessionDuration,
  isPracticeSessionIncludedInActivityTotals,
  loadActivityLogs,
  loadGoals,
  saveGoals,
  type ActivityLog,
  type Goal,
  type PracticeSessionData,
  type PracticeRoomVisitData,
} from "@/lib/activity-log";
import { useLanguage } from "@/contexts/LanguageContext";
import { formatDurationLocalized } from "@/lib/i18n";

interface WorkUpOverviewModalProps {
  visible: boolean;
  onClose: () => void;
  loggingEnabled: boolean;
  roomTrackingActive: boolean;
  trackingRoomName: string | null;
  onStartRoomTracking: (room: { id: string; name: string }) => void;
  onStopRoomTracking: () => void;
  onActivityDataCleared: () => void;
  username?: string;
}

type GoalTypeValue = Goal["type"];
const GOAL_TYPES = [
  { value: "total_play_time", labelKey: "totalShort" },
  { value: "beat_mode_time", labelKey: "beatShort" },
  { value: "bar_mode_time", labelKey: "barShort" },
  { value: "room_time", labelKey: "roomShort" },
] as const satisfies readonly { value: GoalTypeValue; labelKey: string }[];

const ROOM_COLOR = "#A371F7";

function getStartOfDay(date: Date): number {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function getStartOfWeek(date: Date): number {
  const d = new Date(date);
  const day = d.getDay();
  const diff = d.getDate() - day + (day === 0 ? -6 : 1);
  d.setDate(diff);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function getStartOfMonth(date: Date): number {
  const d = new Date(date);
  d.setDate(1);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function getStartOfYear(date: Date): number {
  const d = new Date(date);
  d.setMonth(0, 1);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

const PLAY_TIME_PERIODS = [
  { value: "today", labelKey: "today" },
  { value: "week", labelKey: "thisWeek" },
  { value: "month", labelKey: "thisMonth" },
] as const;
type PlayTimePeriod = (typeof PLAY_TIME_PERIODS)[number]["value"];

function formatMinutes(seconds: number): string {
  const mins = Math.round(seconds / 60);
  if (mins < 60) return `${mins}`;
  const hrs = Math.floor(mins / 60);
  const rem = mins % 60;
  return rem > 0 ? `${hrs}h ${rem}m` : `${hrs}h`;
}

function CircularProgress({
  size,
  strokeWidth,
  progress,
  color,
  bgColor,
  children,
}: {
  size: number;
  strokeWidth: number;
  progress: number;
  color: string;
  bgColor: string;
  children?: React.ReactNode;
}) {
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const clampedProgress = Math.min(1, Math.max(0, progress));
  const strokeDashoffset = circumference * (1 - clampedProgress);

  return (
    <View style={{ width: size, height: size, alignItems: "center", justifyContent: "center" }}>
      <Svg width={size} height={size} style={{ position: "absolute" }}>
        <Circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          stroke={bgColor}
          strokeWidth={strokeWidth}
          fill="none"
        />
        <Circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          stroke={color}
          strokeWidth={strokeWidth}
          fill="none"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={strokeDashoffset}
          rotation="-90"
          origin={`${size / 2}, ${size / 2}`}
        />
      </Svg>
      {children}
    </View>
  );
}

function DonutChart({
  size,
  strokeWidth,
  segments,
  bgColor,
  children,
}: {
  size: number;
  strokeWidth: number;
  segments: { value: number; color: string }[];
  bgColor: string;
  children?: React.ReactNode;
}) {
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const total = segments.reduce((s, seg) => s + seg.value, 0);

  let currentOffset = 0;
  return (
    <View style={{ width: size, height: size, alignItems: "center", justifyContent: "center" }}>
      <Svg width={size} height={size} style={{ position: "absolute" }}>
        <Circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          stroke={bgColor}
          strokeWidth={strokeWidth}
          fill="none"
        />
        {total > 0 && segments.map((seg, i) => {
          const pct = seg.value / total;
          const dash = circumference * pct;
          const gap = circumference - dash;
          const offset = -circumference * currentOffset;
          currentOffset += pct;
          return (
            <Circle
              key={i}
              cx={size / 2}
              cy={size / 2}
              r={radius}
              stroke={seg.color}
              strokeWidth={strokeWidth}
              fill="none"
              strokeLinecap="round"
              strokeDasharray={`${dash} ${gap}`}
              strokeDashoffset={offset}
              rotation="-90"
              origin={`${size / 2}, ${size / 2}`}
            />
          );
        })}
      </Svg>
      {children}
    </View>
  );
}

export function WorkUpOverviewModal({
  visible,
  onClose,
  loggingEnabled,
  roomTrackingActive,
  trackingRoomName,
  onStartRoomTracking,
  onStopRoomTracking,
  onActivityDataCleared,
  username,
}: WorkUpOverviewModalProps) {
  const { colors: C } = useTheme();
  const s = make_s(C);
  const shareStyles = make_shareStyles(C);
  const yearStyles = make_yearStyles(C);
  const { language, t } = useLanguage();
  const insets = useSafeAreaInsets();
  const webTopInset = Platform.OS === "web" ? 67 : 0;
  const { width: winW, height: winH } = useWindowDimensions();
  const isLandscape = winW > winH;
  const isTablet = Math.min(winW, winH) >= 600;
  const bottomSafe = insets.bottom || (Platform.OS === "web" ? 34 : 0);

  const [logs, setLogs] = useState<ActivityLog[]>([]);
  const [goals, setGoals] = useState<Goal[]>([]);
  const [showAddGoal, setShowAddGoal] = useState(false);
  const [newGoalType, setNewGoalType] = useState<Goal["type"]>("total_play_time");
  const [newGoalTarget, setNewGoalTarget] = useState("");
  const [showDetails, setShowDetails] = useState(false);
  const [editingGoalId, setEditingGoalId] = useState<string | null>(null);
  const [editGoalTarget, setEditGoalTarget] = useState("");

  const [playTimePeriod, setPlayTimePeriod] = useState<PlayTimePeriod>("today");
  const [showYearlySummary, setShowYearlySummary] = useState(false);
  const [showShareModal, setShowShareModal] = useState(false);
  const [shareBgUri, setShareBgUri] = useState<string | null>(null);
  const [shareCapturing, setShareCapturing] = useState(false);
  const shareRef = useRef<View>(null);

  const pickShareBg = useCallback(async () => {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      allowsEditing: true,
      aspect: [9, 16],
      quality: 0.8,
    });
    if (!result.canceled && result.assets?.[0]) {
      setShareBgUri(result.assets[0].uri);
    }
  }, []);

  const handleShare = useCallback(async () => {
    if (!shareRef.current) return;
    setShareCapturing(true);
    try {
      const uri = await captureRef(shareRef, {
        format: "png",
        quality: 1,
      });
      if (Platform.OS === "web") {
        const link = document.createElement("a");
        link.href = uri;
        link.download = "practice-summary.png";
        link.click();
      } else {
        const available = await Sharing.isAvailableAsync();
        if (available) {
          await Sharing.shareAsync(uri, { mimeType: "image/png", dialogTitle: t("workUp", "shareTitle") });
        } else {
          Alert.alert(t("workUp", "sharingNotAvailable"));
        }
      }
    } catch (e) {
      logger.warn("Share error:", e);
      Alert.alert(t("workUp", "error"), t("workUp", "shareError"));
    } finally {
      setShareCapturing(false);
    }
  }, []);

  useEffect(() => {
    if (visible && loggingEnabled) {
      loadActivityLogs().then(setLogs);
      loadGoals().then(setGoals);
    }
  }, [visible, loggingEnabled]);

  const todayStart = getStartOfDay(new Date());
  const weekStart = getStartOfWeek(new Date());

  const todayLogs = useMemo(() => logs.filter((l) => l.timestamp >= todayStart), [logs, todayStart]);
  const weekLogs = useMemo(() => logs.filter((l) => l.timestamp >= weekStart), [logs, weekStart]);

  const todaySessions = useMemo(() => todayLogs.filter((l) =>
    l.type === "practice_session"
    && isPracticeSessionIncludedInActivityTotals(l.data as PracticeSessionData)
  ), [todayLogs]);

  const todayTotalTime = useMemo(
    () => todaySessions.reduce((s, l) => s + getPracticeSessionDuration(l.data as PracticeSessionData), 0),
    [todaySessions]
  );
  const todayBeatTime = useMemo(
    () => todaySessions.filter(l => (l.data as PracticeSessionData).mode === "dial").reduce((s, l) => s + getPracticeSessionDuration(l.data as PracticeSessionData), 0),
    [todaySessions]
  );
  const todayBarTime = useMemo(
    () => todaySessions.filter(l => (l.data as PracticeSessionData).mode === "bar").reduce((s, l) => s + getPracticeSessionDuration(l.data as PracticeSessionData), 0),
    [todaySessions]
  );

  const weekSessions = useMemo(() => weekLogs.filter((l) =>
    l.type === "practice_session"
    && isPracticeSessionIncludedInActivityTotals(l.data as PracticeSessionData)
  ), [weekLogs]);
  const weekTotalTime = useMemo(
    () => weekSessions.reduce((s, l) => s + getPracticeSessionDuration(l.data as PracticeSessionData), 0),
    [weekSessions]
  );
  const weekBeatTime = useMemo(
    () => weekSessions.filter(l => (l.data as PracticeSessionData).mode === "dial").reduce((s, l) => s + getPracticeSessionDuration(l.data as PracticeSessionData), 0),
    [weekSessions]
  );
  const weekBarTime = useMemo(
    () => weekSessions.filter(l => (l.data as PracticeSessionData).mode === "bar").reduce((s, l) => s + getPracticeSessionDuration(l.data as PracticeSessionData), 0),
    [weekSessions]
  );

  const monthStart = getStartOfMonth(new Date());
  const monthLogs = useMemo(() => logs.filter((l) => l.timestamp >= monthStart), [logs, monthStart]);
  const monthSessions = useMemo(() => monthLogs.filter((l) =>
    l.type === "practice_session"
    && isPracticeSessionIncludedInActivityTotals(l.data as PracticeSessionData)
  ), [monthLogs]);
  const monthTotalTime = useMemo(
    () => monthSessions.reduce((s, l) => s + getPracticeSessionDuration(l.data as PracticeSessionData), 0),
    [monthSessions]
  );
  const monthBeatTime = useMemo(
    () => monthSessions.filter(l => (l.data as PracticeSessionData).mode === "dial").reduce((s, l) => s + getPracticeSessionDuration(l.data as PracticeSessionData), 0),
    [monthSessions]
  );
  const monthBarTime = useMemo(
    () => monthSessions.filter(l => (l.data as PracticeSessionData).mode === "bar").reduce((s, l) => s + getPracticeSessionDuration(l.data as PracticeSessionData), 0),
    [monthSessions]
  );

  const lastYearStart = getStartOfYear(new Date(new Date().getFullYear() - 1, 0, 1));
  const lastYearEnd = getStartOfYear(new Date());
  const lastYearLogs = useMemo(() => logs.filter((l) => l.timestamp >= lastYearStart && l.timestamp < lastYearEnd), [logs, lastYearStart, lastYearEnd]);
  const lastYearSessions = useMemo(() => lastYearLogs.filter((l) =>
    l.type === "practice_session"
    && isPracticeSessionIncludedInActivityTotals(l.data as PracticeSessionData)
  ), [lastYearLogs]);
  const lastYearTotalTime = useMemo(
    () => lastYearSessions.reduce((s, l) => s + getPracticeSessionDuration(l.data as PracticeSessionData), 0),
    [lastYearSessions]
  );
  const lastYearBeatTime = useMemo(
    () => lastYearSessions.filter(l => (l.data as PracticeSessionData).mode === "dial").reduce((s, l) => s + getPracticeSessionDuration(l.data as PracticeSessionData), 0),
    [lastYearSessions]
  );
  const lastYearBarTime = useMemo(
    () => lastYearSessions.filter(l => (l.data as PracticeSessionData).mode === "bar").reduce((s, l) => s + getPracticeSessionDuration(l.data as PracticeSessionData), 0),
    [lastYearSessions]
  );
  const lastYearSessionCount = lastYearSessions.length;
  const hasLastYearData = lastYearTotalTime > 0;

  const periodData = useMemo(() => {
    switch (playTimePeriod) {
      case "today": return { total: todayTotalTime, beat: todayBeatTime, bar: todayBarTime };
      case "week": return { total: weekTotalTime, beat: weekBeatTime, bar: weekBarTime };
      case "month": return { total: monthTotalTime, beat: monthBeatTime, bar: monthBarTime };
    }
  }, [playTimePeriod, todayTotalTime, todayBeatTime, todayBarTime, weekTotalTime, weekBeatTime, weekBarTime, monthTotalTime, monthBeatTime, monthBarTime]);

  const periodLabel = playTimePeriod === "today" ? t("workUp", "today") : playTimePeriod === "week" ? t("workUp", "thisWeek") : t("workUp", "thisMonth");

  const periodSessions = useMemo(() => {
    switch (playTimePeriod) {
      case "today": return todaySessions;
      case "week": return weekSessions;
      case "month": return monthSessions;
    }
  }, [playTimePeriod, todaySessions, weekSessions, monthSessions]);

  const beatSessionDetails = useMemo(() => {
    const byBpm: Record<number, { bpm: number; duration: number; count: number }> = {};
    periodSessions
      .filter(l => (l.data as PracticeSessionData).mode === "dial")
      .forEach(l => {
        const d = l.data as PracticeSessionData;
        if (!byBpm[d.bpm]) byBpm[d.bpm] = { bpm: d.bpm, duration: 0, count: 0 };
        byBpm[d.bpm].duration += getPracticeSessionDuration(d);
        byBpm[d.bpm].count += 1;
      });
    return Object.values(byBpm).sort((a, b) => b.duration - a.duration);
  }, [periodSessions]);

  const barSessionDetails = useMemo(() => {
    const configs: { label: string; sublabel?: string; duration: number; count: number; bpm: number; beats: number; subdivisions: number; practiceNoteId?: string; practiceNoteLabel?: string }[] = [];
    const configMap: Record<string, number> = {};
    periodSessions
      .filter(l => (l.data as PracticeSessionData).mode === "bar")
      .forEach(l => {
        const d = l.data as PracticeSessionData;
        const noteId = d.practiceNoteId;
        const noteLabel = d.practiceNoteLabel;
        const bc = d.barConfig as { beatsPerMeasure?: number; subdivisions?: number } | undefined;
        const key = noteId
          ? `note-${noteId}`
          : `${d.bpm}-${bc?.beatsPerMeasure || "?"}/${bc?.subdivisions || "?"}`;
        if (configMap[key] === undefined) {
          configMap[key] = configs.length;
          configs.push({
            label: noteLabel
              ? `\u266B ${noteLabel}`
              : `${d.bpm} BPM \u00B7 ${bc?.beatsPerMeasure || "?"}/${bc?.subdivisions || "?"}`,
            sublabel: noteLabel
              ? `${d.bpm} BPM \u00B7 ${bc?.beatsPerMeasure || "?"}/${bc?.subdivisions || "?"}`
              : undefined,
            duration: 0,
            count: 0,
            bpm: d.bpm,
            beats: bc?.beatsPerMeasure || 4,
            subdivisions: bc?.subdivisions || 1,
            practiceNoteId: noteId,
            practiceNoteLabel: noteLabel,
          });
        }
        configs[configMap[key]].duration += getPracticeSessionDuration(d);
        configs[configMap[key]].count += 1;
      });
    return configs.sort((a, b) => b.duration - a.duration);
  }, [periodSessions]);

  const todayRoomTime = useMemo(
    () => todayLogs.filter(l => l.type === "practice_room_visit").reduce((s, l) => s + ((l.data as PracticeRoomVisitData).duration || 0), 0),
    [todayLogs]
  );

  const getGoalProgress = useCallback(
    (goal: Goal): number => {
      switch (goal.type) {
        case "total_play_time": return todayTotalTime / 60;
        case "beat_mode_time": return todayBeatTime / 60;
        case "bar_mode_time": return todayBarTime / 60;
        case "room_time": return todayRoomTime / 60;
        case "session_goal": {
          const sessionTime = todaySessions
            .filter(l => {
              const d = l.data as PracticeSessionData;
              return d.mode === "bar" && d.practiceNoteId === goal.practiceNoteId;
            })
            .reduce((s, l) => s + getPracticeSessionDuration(l.data as PracticeSessionData), 0);
          return sessionTime / 60;
        }
        default: return 0;
      }
    },
    [todayTotalTime, todayBeatTime, todayBarTime, todayRoomTime, todaySessions]
  );

  const handleAddGoal = useCallback(async () => {
    const target = parseInt(newGoalTarget, 10);
    if (isNaN(target) || target <= 0) return;
    const goalLabelMap: Record<GoalTypeValue, string> = {
      total_play_time: t("workUp", "totalPlayTime"),
      beat_mode_time: t("workUp", "beatModeTime"),
      bar_mode_time: t("workUp", "barModeTime"),
      room_time: t("workUp", "roomTime"),
      session_goal: t("workUp", "sessionGoal"),
    };
    const label = goalLabelMap[newGoalType] || "";
    const newGoal: Goal = { id: Crypto.randomUUID(), type: newGoalType, target, label };
    const updated = [...goals, newGoal];
    setGoals(updated);
    await saveGoals(updated);
    setShowAddGoal(false);
    setNewGoalTarget("");
  }, [goals, newGoalType, newGoalTarget]);

  const handleDeleteGoal = useCallback(
    async (id: string) => {
      const updated = goals.filter((g) => g.id !== id);
      setGoals(updated);
      await saveGoals(updated);
      if (editingGoalId === id) setEditingGoalId(null);
    },
    [goals, editingGoalId]
  );

  const handleClearActivityData = useCallback(() => {
    Alert.alert(t("workUp", "clearActivityTitle"), t("workUp", "clearActivityConfirm"), [
      { text: t("settings", "cancel"), style: "cancel" },
      {
        text: t("workUp", "clearActivity"),
        style: "destructive",
        onPress: () => {
          // Fence in-memory writers before waiting for earlier storage writes.
          onActivityDataCleared();
          setLogs([]);
          setGoals([]);
          void clearActivityData();
        },
      },
    ]);
  }, [onActivityDataCleared, t]);

  const handleUpdateGoalTarget = useCallback(
    async () => {
      if (!editingGoalId) return;
      const target = parseInt(editGoalTarget, 10);
      if (isNaN(target) || target <= 0) {
        setEditingGoalId(null);
        return;
      }
      const updated = goals.map((g) => g.id === editingGoalId ? { ...g, target } : g);
      setGoals(updated);
      await saveGoals(updated);
      setEditingGoalId(null);
    },
    [goals, editingGoalId, editGoalTarget]
  );

  const BEAT_COLOR = "#58A6FF";
  const BAR_COLOR = "#F0883E";

  const goalColorFor = (goal: Goal): string => {
    if (goal.type === "beat_mode_time") return BEAT_COLOR;
    if (goal.type === "bar_mode_time" || goal.type === "session_goal") return BAR_COLOR;
    if (goal.type === "room_time") return ROOM_COLOR;
    return C.accent;
  };

  const renderSummary = () => {
    const showsHours = Math.round(periodData.total / 60) >= 60;
    return (
      <View style={s.section}>
        <View style={s.segment}>
          {PLAY_TIME_PERIODS.map(({ value, labelKey }) => {
            const selected = value === playTimePeriod;
            return (
              <Pressable
                key={value}
                testID={`work-up-period-${value}`}
                onPress={() => setPlayTimePeriod(value)}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                style={[s.segmentItem, selected && { backgroundColor: C.accent }]}
              >
                <Text numberOfLines={1} style={[s.segmentText, selected && { color: onAccentColor(C.accent), fontFamily: "SpaceGrotesk_700Bold" }]}>
                  {t("workUp", labelKey)}
                </Text>
              </Pressable>
            );
          })}
        </View>
        <View style={[s.group, s.summary]}>
          <DonutChart
            size={104}
            strokeWidth={10}
            segments={[{ value: periodData.beat, color: BEAT_COLOR }, { value: periodData.bar, color: BAR_COLOR }].filter((segment) => segment.value > 0)}
            bgColor={C.surfaceLight}
          >
            <Text style={[s.summaryValue, showsHours && { fontSize: 16 }]}>{formatMinutes(periodData.total)}</Text>
            {!showsHours && <Text style={s.summaryUnit}>{t("workUp", "goalUnit")}</Text>}
          </DonutChart>
          <View style={s.summaryText}>
            <Text style={s.summaryTitle}>{periodLabel}</Text>
            <Text style={s.summaryHint}>
              {periodData.total > 0 ? formatDurationLocalized(periodData.total, language) : t("workUp", "noPracticeYet")}
            </Text>
          </View>
        </View>
      </View>
    );
  };

  const renderSessionGroup = (
    title: string,
    color: string,
    sessions: { label: string; sublabel?: string; count: number; duration: number }[],
  ) => sessions.length > 0 && (
    <View style={s.detailSection}>
      <Text style={[s.detailSectionTitle, { color }]}>{title}</Text>
      {sessions.map((sess, i) => (
        <View key={i} style={s.detailRow}>
          <View style={s.detailInfo}>
            <Text style={s.detailMain}>{sess.label}</Text>
            <Text style={s.detailSub}>
              {[sess.sublabel, t("workUp", "sessionCount").replace("{0}", String(sess.count))].filter(Boolean).join(" \u00B7 ")}
            </Text>
          </View>
          <Text style={[s.detailTime, { color }]}>{formatDurationLocalized(sess.duration, language)}</Text>
        </View>
      ))}
    </View>
  );

  const renderModes = () => (
    <View style={s.section}>
      <Text style={s.sectionTitle}>{t("workUp", "byMode")}</Text>
      <View style={s.group}>
        {[
          { key: "beat", label: t("workUp", "beatMode"), color: BEAT_COLOR, duration: periodData.beat },
          { key: "bar", label: t("workUp", "barMode"), color: BAR_COLOR, duration: periodData.bar },
        ].map((mode) => (
          <View key={mode.key} style={s.row}>
            <View style={[s.dot, { backgroundColor: mode.color }]} />
            <Text style={s.rowLabel}>{mode.label}</Text>
            <Text style={s.rowValue}>{formatDurationLocalized(mode.duration, language)}</Text>
          </View>
        ))}
        <Pressable
          testID="work-up-session-details"
          style={[s.row, s.lastRow]}
          onPress={() => setShowDetails(!showDetails)}
          accessibilityRole="button"
          accessibilityState={{ expanded: showDetails }}
        >
          <Text style={s.rowLabel}>{t("workUp", "sessionDetails")}</Text>
          <Ionicons name={showDetails ? "chevron-up" : "chevron-down"} size={18} color={C.textSecondary} />
        </Pressable>
        {showDetails && (
          <View style={s.detailsWrap}>
            {renderSessionGroup(t("workUp", "beatModeSessions"), BEAT_COLOR, beatSessionDetails.map((sess) => ({ ...sess, label: `${sess.bpm} BPM` })))}
            {renderSessionGroup(t("workUp", "barModeSessions"), BAR_COLOR, barSessionDetails)}
            {beatSessionDetails.length === 0 && barSessionDetails.length === 0 && (
              <Text style={s.emptyHint}>{t("workUp", "noSessionsRecorded").replace("{0}", periodLabel.toLowerCase())}</Text>
            )}
          </View>
        )}
      </View>
    </View>
  );

  const renderGoals = () => (
    <View style={s.section}>
      <Text style={s.sectionTitle}>{t("workUp", "goals")}</Text>
      <View style={s.group}>
        {goals.map((goal) => {
          const progress = getGoalProgress(goal);
          const completed = progress >= goal.target;
          const goalColor = goalColorFor(goal);
          return (
            <Pressable key={goal.id} style={[s.row, s.goalRow]} onLongPress={() => { setEditingGoalId(goal.id); setEditGoalTarget(String(goal.target)); }} delayLongPress={500}>
              {completed ? (
                <View style={s.completedIcon} accessibilityLabel={t("workUp", "completedGoals")}>
                  <Ionicons name="checkmark-circle" size={28} color={C.success} />
                </View>
              ) : (
                <CircularProgress size={44} strokeWidth={4} progress={progress / goal.target} color={goalColor} bgColor={C.surfaceLight}>
                  <Text style={[s.goalPct, { color: goalColor }]}>{Math.round((progress / goal.target) * 100)}%</Text>
                </CircularProgress>
              )}
              <View style={s.goalInfo}>
                <Text style={s.goalLabel}>{goal.label}</Text>
                {editingGoalId === goal.id ? (
                  <View style={s.goalEditRow}>
                    <TextInput style={[s.goalEditInput, { borderColor: goalColor }]} value={editGoalTarget} onChangeText={setEditGoalTarget} keyboardType="numeric" autoFocus selectTextOnFocus onSubmitEditing={handleUpdateGoalTarget} />
                    <Text style={s.goalProgress}>{t("workUp", "goalUnit")}</Text>
                    <Pressable style={[s.goalEditButton, { backgroundColor: goalColor }]} onPress={handleUpdateGoalTarget} accessibilityRole="button" accessibilityLabel={t("workUp", "saveGoal")}><Ionicons name="checkmark" size={18} color={onAccentColor(goalColor)} /></Pressable>
                    <Pressable style={[s.goalEditButton, { backgroundColor: C.surfaceLight }]} onPress={() => setEditingGoalId(null)} accessibilityRole="button" accessibilityLabel={t("settings", "cancel")}><Ionicons name="close" size={18} color={C.textSecondary} /></Pressable>
                  </View>
                ) : (
                  <Text style={[s.goalProgress, completed && { color: C.success }]}>
                    {Math.round(progress)} / {goal.target}{t("workUp", "goalUnit")}{completed ? ` \u00B7 ${t("workUp", "goalDone")}` : ""}
                  </Text>
                )}
              </View>
              <Pressable style={s.iconButton} onPress={() => handleDeleteGoal(goal.id)} accessibilityRole="button" accessibilityLabel={t("workUp", "deleteGoal")}><Ionicons name="trash-outline" size={18} color={C.textSecondary} /></Pressable>
            </Pressable>
          );
        })}
        <Pressable
          testID="add-goal-btn"
          style={[s.row, s.lastRow]}
          onPress={() => setShowAddGoal(!showAddGoal)}
          accessibilityRole="button"
          accessibilityState={{ expanded: showAddGoal }}
        >
          <Text style={[s.rowLabel, { color: C.accent }]}>{showAddGoal ? t("settings", "cancel") : t("workUp", "addGoal")}</Text>
        </Pressable>
        {showAddGoal && (
          <View style={s.addForm}>
            <View style={s.goalTypeRow}>
              {GOAL_TYPES.map(({ value, labelKey }) => {
                const selected = newGoalType === value;
                return (
                  <Pressable key={value} style={[s.goalTypeChip, selected && { borderColor: C.accent, backgroundColor: C.accentDim }]} onPress={() => setNewGoalType(value)} accessibilityRole="button" accessibilityState={{ selected }}>
                    <Text style={[s.goalTypeChipText, selected && { color: C.accent }]} numberOfLines={1}>{t("workUp", labelKey)}</Text>
                  </Pressable>
                );
              })}
            </View>
            <View style={s.addFormRow}>
              <TextInput style={s.formInput} value={newGoalTarget} onChangeText={setNewGoalTarget} placeholder={t("workUp", "minutesPlaceholder")} placeholderTextColor={C.textSecondary} keyboardType="numeric" />
              <Pressable style={[s.formSaveBtn, { backgroundColor: C.accent }]} onPress={handleAddGoal} accessibilityRole="button" accessibilityLabel={t("workUp", "saveGoal")}>
                <Ionicons name="checkmark" size={20} color={onAccentColor(C.accent)} />
              </Pressable>
            </View>
          </View>
        )}
      </View>
    </View>
  );

  const renderManage = () => (
    <View style={s.section}>
      <Text style={s.sectionTitle}>{t("workUp", "manageRecords")}</Text>
      <View style={s.group}>
        {hasLastYearData && (
          <Pressable style={s.row} onPress={() => setShowYearlySummary(true)} accessibilityRole="button">
            <Text style={s.rowLabel}>{new Date().getFullYear() - 1} {t("workUp", "yearInReview")}</Text>
            <Ionicons name="chevron-forward" size={18} color={C.textSecondary} />
          </Pressable>
        )}
        <Pressable style={s.row} onPress={() => setShowShareModal(true)} accessibilityRole="button">
          <Text style={s.rowLabel}>{t("workUp", "shareSummary")}</Text>
          <Ionicons name="chevron-forward" size={18} color={C.textSecondary} />
        </Pressable>
        <Pressable style={[s.row, s.lastRow]} onPress={handleClearActivityData} accessibilityRole="button">
          <Text style={[s.rowLabel, { color: C.danger }]}>{t("workUp", "clearActivity")}</Text>
        </Pressable>
      </View>
    </View>
  );

  return (
    <AnimatedModal visible={visible} onRequestClose={() => {
      if (showShareModal) setShowShareModal(false);
      else if (showYearlySummary) setShowYearlySummary(false);
      else onClose();
    }} statusBarTranslucent>
      {!showShareModal && !showYearlySummary && (
      <View testID="work-up-screen" style={[s.overlay, { backgroundColor: C.background }]}>
        <ScrollView
          contentContainerStyle={[s.scrollContent, { paddingHorizontal: 0, paddingTop: insets.top || webTopInset, paddingBottom: bottomSafe }]}
          showsVerticalScrollIndicator={false}
          bounces={false}
        >
          <View style={[s.sheet, { paddingHorizontal: isTablet ? 24 : 16, maxWidth: isLandscape ? 1100 : 640 }]}>

            <View style={s.header}>
              <Pressable testID="work-up-close" style={s.iconButton} onPress={onClose} accessibilityRole="button" accessibilityLabel={t("a11y", "closeModal")}>
                <Ionicons name="chevron-back" size={24} color={C.textSecondary} />
              </Pressable>
              <Text style={s.title}>{t("workUp", "title")}</Text>
            </View>

            {!loggingEnabled ? (
              <View style={s.disabledWrap}>
                <MaterialCommunityIcons name="chart-line" size={48} color={C.textTertiary} />
                <Text style={s.disabledText}>{t("workUp", "enableLogging")}</Text>
              </View>
            ) : (
              <View style={isLandscape ? s.columns : s.column}>
                <View style={isLandscape ? [s.column, s.columnHalf] : s.column}>
                  {renderSummary()}
                  {renderModes()}
                </View>
                <View style={isLandscape ? [s.column, s.columnHalf] : s.column}>
                  {renderGoals()}
                  {renderManage()}
                </View>
              </View>
            )}
          </View>
        </ScrollView>
      </View>
      )}

      {/* ── Share Summary detail screen ── */}
      {showShareModal && (
        <View testID="work-up-share-screen" style={[shareStyles.overlay, { backgroundColor: C.background }]}>
          <View style={[shareStyles.container, { paddingTop: insets.top || webTopInset, paddingBottom: insets.bottom || (Platform.OS === "web" ? 34 : 0) }]}>
            <View style={shareStyles.topBar}>
              <Pressable onPress={() => setShowShareModal(false)} hitSlop={12} testID="work-up-share-back" accessibilityRole="button" accessibilityLabel={t("a11y", "closeModal")}>
                <Ionicons name="close" size={24} color={C.text} />
              </Pressable>
              <Text style={shareStyles.topTitle}>{t("workUp", "shareSummary")}</Text>
              <Pressable onPress={handleShare} disabled={shareCapturing} style={[shareStyles.shareBtn, { backgroundColor: C.accent }]}>
                {shareCapturing ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <Text style={[shareStyles.shareBtnText, { color: onAccentColor(C.accent) }]}>{t("workUp", "share")}</Text>
                )}
              </Pressable>
            </View>

            <ScrollView contentContainerStyle={shareStyles.scrollContent} showsVerticalScrollIndicator={false}>
              <View ref={shareRef} collapsable={false} style={shareStyles.cardOuter}>
                <View style={[shareStyles.card, { backgroundColor: shareBgUri ? "transparent" : C.background }]}>
                  {shareBgUri && (
                    <Image source={{ uri: shareBgUri }} style={shareStyles.bgImage} blurRadius={2} />
                  )}
                  {shareBgUri && (
                    <View style={shareStyles.bgOverlay} />
                  )}

                  <View style={shareStyles.cardContent}>
                    <View>
                      <View style={shareStyles.brandRow}>
                        <View style={shareStyles.brandBadge}>
                          <Text style={[shareStyles.brandTextMain, { color: C.accent }]}>Pul</Text>
                          <Text style={shareStyles.brandPlus}>+</Text>
                          <Text style={[shareStyles.brandTextSub, { color: "#fff" }]}>Fors</Text>
                        </View>
                        {username ? (
                          <View style={[shareStyles.userBadge, { borderColor: C.accent + "66" }]}>
                            <Text style={[shareStyles.usernameText, { color: C.accent }]}>{username}</Text>
                          </View>
                        ) : null}
                      </View>

                      <Text style={[shareStyles.dateText, { marginTop: 20 }]}>
                        {new Date().toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" })}
                      </Text>
                    </View>

                    <View style={{ gap: 20 }}>
                    <View style={shareStyles.comboSection}>
                      <View style={shareStyles.bigTimeWrap}>
                        <Text style={[shareStyles.bigTime, { color: "#fff" }]}>{formatMinutes(todayTotalTime)}</Text>
                        <Text style={shareStyles.bigTimeUnit}>{t("workUp", "goalUnit")}</Text>
                      </View>
                      <View style={shareStyles.barChart}>
                        <View style={shareStyles.barRow}>
                          <Text style={shareStyles.barLabel}>{t("workUp", "beatShort")}</Text>
                          <View style={shareStyles.barTrack}>
                            <View style={[shareStyles.barFill, {
                              backgroundColor: BEAT_COLOR,
                              width: todayTotalTime > 0 ? `${Math.max(5, (todayBeatTime / todayTotalTime) * 100)}%` : "5%"
                            }]} />
                          </View>
                          <Text style={[shareStyles.barValue, { color: BEAT_COLOR }]}>{formatDurationLocalized(todayBeatTime, language)}</Text>
                        </View>
                        <View style={shareStyles.barRow}>
                          <Text style={shareStyles.barLabel}>{t("workUp", "barShort")}</Text>
                          <View style={shareStyles.barTrack}>
                            <View style={[shareStyles.barFill, {
                              backgroundColor: BAR_COLOR,
                              width: todayTotalTime > 0 ? `${Math.max(5, (todayBarTime / todayTotalTime) * 100)}%` : "5%"
                            }]} />
                          </View>
                          <Text style={[shareStyles.barValue, { color: BAR_COLOR }]}>{formatDurationLocalized(todayBarTime, language)}</Text>
                        </View>
                      </View>
                    </View>

                    {goals.length > 0 && (
                      <View style={shareStyles.goalsSection}>
                        <Text style={shareStyles.sectionTitle}>{t("workUp", "goals")}</Text>
                        {[...goals].sort((a, b) => {
                          const aCompleted = getGoalProgress(a) >= a.target ? 1 : 0;
                          const bCompleted = getGoalProgress(b) >= b.target ? 1 : 0;
                          if (aCompleted !== bCompleted) return bCompleted - aCompleted;
                          return (getGoalProgress(b) / b.target) - (getGoalProgress(a) / a.target);
                        }).map((goal) => {
                          const progress = getGoalProgress(goal);
                          const pct = Math.min(1, progress / goal.target);
                          const goalColor = goal.type === "beat_mode_time" ? BEAT_COLOR : goal.type === "bar_mode_time" ? BAR_COLOR : goal.type === "room_time" ? ROOM_COLOR : C.accent;
                          const completed = pct >= 1;
                          return (
                            <View key={goal.id} style={shareStyles.goalItem}>
                              <View style={shareStyles.goalLeft}>
                                <Ionicons name={completed ? "checkmark-circle" : "ellipse-outline"} size={16} color={completed ? "#3fb950" : goalColor} />
                                <Text style={[shareStyles.goalText, completed && { color: "#3fb950" }]}>{goal.label}</Text>
                              </View>
                              <Text style={[shareStyles.goalProg, { color: completed ? "#3fb950" : goalColor }]}>
                                {Math.round(progress)}m / {goal.target}m{completed ? " ✓" : ""}
                              </Text>
                            </View>
                          );
                        })}
                      </View>
                    )}

                    {(beatSessionDetails.length > 0 || barSessionDetails.length > 0) && (
                      <View style={shareStyles.goalsSection}>
                        <Text style={shareStyles.sectionTitle}>{t("workUp", "sessionDetails")}</Text>
                        {beatSessionDetails.map((sess, i) => (
                          <View key={`b${i}`} style={shareStyles.goalItem}>
                            <View style={shareStyles.goalLeft}>
                              <View style={[shareStyles.shareDot, { backgroundColor: BEAT_COLOR }]} />
                              <Text style={shareStyles.goalText}>{sess.bpm} BPM</Text>
                            </View>
                            <Text style={[shareStyles.goalProg, { color: BEAT_COLOR }]}>
                              {formatDurationLocalized(sess.duration, language)}
                            </Text>
                          </View>
                        ))}
                        {barSessionDetails.map((sess, i) => (
                          <View key={`r${i}`} style={shareStyles.goalItem}>
                            <View style={shareStyles.goalLeft}>
                              <View style={[shareStyles.shareDot, { backgroundColor: BAR_COLOR }]} />
                              <Text style={shareStyles.goalText} numberOfLines={1}>{sess.label}</Text>
                            </View>
                            <Text style={[shareStyles.goalProg, { color: BAR_COLOR }]}>
                              {formatDurationLocalized(sess.duration, language)}
                            </Text>
                          </View>
                        ))}
                      </View>
                    )}
                    </View>
                  </View>
                </View>
              </View>

              {/* Background option */}
              <View style={shareStyles.bgOptions}>
                <Text style={shareStyles.bgTitle}>{t("workUp", "shareBackground")}</Text>
                <View style={shareStyles.bgRow}>
                  <Pressable
                    style={[shareStyles.bgChip, shareBgUri ? { borderColor: C.accent, backgroundColor: C.accentDim } : {}]}
                    onPress={pickShareBg}
                  >
                    {shareBgUri ? (
                      <Image source={{ uri: shareBgUri }} style={shareStyles.bgPreview} />
                    ) : (
                      <View style={[shareStyles.bgPreview, { backgroundColor: C.surfaceLight }]}>
                        <Ionicons name="image-outline" size={14} color={C.textTertiary} />
                      </View>
                    )}
                    <Text style={[shareStyles.bgChipText, shareBgUri ? { color: C.accent } : {}]}>{t("workUp", "shareCustomImage")}</Text>
                  </Pressable>
                  {shareBgUri && (
                    <Pressable
                      style={[shareStyles.bgChip, { borderColor: C.border }]}
                      onPress={() => setShareBgUri(null)}
                    >
                      <View style={[shareStyles.bgPreview, { backgroundColor: C.background }]} />
                      <Text style={shareStyles.bgChipText}>{t("workUp", "shareReset")}</Text>
                    </Pressable>
                  )}
                </View>
              </View>
            </ScrollView>
          </View>
        </View>
      )}

      {/* ── Yearly Summary detail screen ── */}
      {showYearlySummary && (
        <View testID="work-up-year-screen" style={[yearStyles.overlay, { backgroundColor: C.background, padding: 0, paddingTop: insets.top || webTopInset, paddingBottom: bottomSafe }]}>
          <View style={[yearStyles.card, { backgroundColor: C.background, borderRadius: 0, width: "100%", maxWidth: 900, flex: 1, alignSelf: "center" }]}>
            <View style={yearStyles.header}>
              <Ionicons name="trophy" size={28} color="#FFD700" />
              <Text style={yearStyles.title}>{new Date().getFullYear() - 1} {t("workUp", "yearInReview")}</Text>
              <Pressable onPress={() => setShowYearlySummary(false)} hitSlop={12} testID="work-up-year-back" accessibilityRole="button" accessibilityLabel={t("a11y", "closeModal")}>
                <Ionicons name="close" size={22} color={C.textSecondary} />
              </Pressable>
            </View>

            <ScrollView style={{ flex: 1, width: "100%" }} contentContainerStyle={{ alignItems: "center", gap: 20, paddingVertical: 20 }} showsVerticalScrollIndicator={false}>
            <View style={yearStyles.bigStat}>
              <Text style={[yearStyles.bigNum, { color: C.accent }]}>{formatMinutes(lastYearTotalTime)}</Text>
              <Text style={yearStyles.bigLabel}>{t("workUp", "minutesPracticed")}</Text>
            </View>

            <View style={yearStyles.statsGrid}>
              <View style={yearStyles.statItem}>
                <Text style={[yearStyles.statVal, { color: BEAT_COLOR }]}>{formatDurationLocalized(lastYearBeatTime, language)}</Text>
                <Text style={yearStyles.statLabel}>{t("workUp", "beatMode")}</Text>
              </View>
              <View style={yearStyles.statItem}>
                <Text style={[yearStyles.statVal, { color: BAR_COLOR }]}>{formatDurationLocalized(lastYearBarTime, language)}</Text>
                <Text style={yearStyles.statLabel}>{t("workUp", "barMode")}</Text>
              </View>
              <View style={yearStyles.statItem}>
                <Text style={[yearStyles.statVal, { color: C.accent }]}>{lastYearSessionCount}</Text>
                <Text style={yearStyles.statLabel}>{t("workUp", "sessions")}</Text>
              </View>
            </View>

            <Text style={yearStyles.footerText}>{t("workUp", "keepUp")}</Text>
            </ScrollView>
          </View>
        </View>
      )}
    </AnimatedModal>
  );
}

const make_s = (C: typeof Colors) => StyleSheet.create({
  overlay: { flex: 1 },
  scrollContent: { flexGrow: 1 },
  sheet: { width: "100%", alignSelf: "center", paddingBottom: 32 },
  header: { flexDirection: "row", alignItems: "center", height: 60, marginLeft: -12 },
  title: { fontFamily: "SpaceGrotesk_700Bold", fontSize: 20, color: C.text },
  iconButton: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  columns: { flexDirection: "row", gap: 20 },
  column: { gap: 20 },
  columnHalf: { flex: 1, minWidth: 0 },
  section: { gap: Spacing.sm },
  sectionTitle: { fontFamily: "SpaceGrotesk_500Medium", fontSize: 14, color: C.textSecondary, marginLeft: Spacing.xs },
  group: { backgroundColor: C.surface, borderRadius: Radius.lg, overflow: "hidden" },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 52,
    paddingLeft: 16,
    paddingRight: 16,
    borderBottomWidth: 1,
    borderBottomColor: C.border,
  },
  lastRow: { borderBottomWidth: 0 },
  rowLabel: { flex: 1, fontFamily: "SpaceGrotesk_500Medium", fontSize: 16, color: C.text },
  rowValue: { fontFamily: "SpaceGrotesk_500Medium", fontSize: 14, color: C.textSecondary },
  dot: { width: 10, height: 10, borderRadius: 5 },

  segment: { flexDirection: "row", padding: 3, borderRadius: Radius.lg, backgroundColor: C.surface },
  segmentItem: { flex: 1, minHeight: 44, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  segmentText: { fontFamily: "SpaceGrotesk_500Medium", fontSize: 14, color: C.text },
  summary: { flexDirection: "row", alignItems: "center", gap: 20, padding: 16 },
  summaryValue: { fontFamily: "SpaceGrotesk_700Bold", fontSize: 24, color: C.text },
  summaryUnit: { fontFamily: "SpaceGrotesk_400Regular", fontSize: 13, color: C.textSecondary },
  summaryText: { flex: 1, minWidth: 0, gap: Spacing.xs },
  summaryTitle: { fontFamily: "SpaceGrotesk_700Bold", fontSize: 16, color: C.text },
  summaryHint: { fontFamily: "SpaceGrotesk_400Regular", fontSize: 14, lineHeight: 20, color: C.textSecondary },

  detailsWrap: { gap: 16, paddingHorizontal: 16, paddingBottom: 16 },
  detailSection: { gap: Spacing.sm },
  detailSectionTitle: { fontFamily: "SpaceGrotesk_600SemiBold", fontSize: 14 },
  detailRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  detailInfo: { flex: 1, minWidth: 0 },
  detailMain: { fontFamily: "SpaceGrotesk_500Medium", fontSize: 14, color: C.text },
  detailSub: { fontFamily: "SpaceGrotesk_400Regular", fontSize: 13, color: C.textSecondary },
  detailTime: { fontFamily: "SpaceGrotesk_600SemiBold", fontSize: 14 },
  emptyHint: { fontFamily: "SpaceGrotesk_400Regular", fontSize: 14, color: C.textSecondary },

  goalRow: { minHeight: 68, paddingRight: Spacing.xs },
  goalPct: { fontFamily: "SpaceGrotesk_700Bold", fontSize: FontSize.micro },
  goalInfo: { flex: 1, minWidth: 0, gap: Spacing.xxs },
  goalLabel: { fontFamily: "SpaceGrotesk_500Medium", fontSize: 16, color: C.text },
  goalProgress: { fontFamily: "SpaceGrotesk_400Regular", fontSize: 14, color: C.textSecondary },
  completedIcon: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  goalEditRow: { flexDirection: "row", alignItems: "center", gap: Spacing.sm },
  goalEditInput: {
    width: 56,
    height: 36,
    borderWidth: 1,
    borderRadius: Radius.md,
    backgroundColor: C.background,
    color: C.text,
    fontFamily: "SpaceGrotesk_600SemiBold",
    fontSize: 16,
    textAlign: "center",
    paddingVertical: 0,
  },
  goalEditButton: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  addForm: { gap: 12, paddingHorizontal: 16, paddingBottom: 16 },
  goalTypeRow: { flexDirection: "row", gap: Spacing.sm },
  goalTypeChip: {
    flex: 1,
    minHeight: 44,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: C.border,
    alignItems: "center",
    justifyContent: "center",
  },
  goalTypeChipText: { fontFamily: "SpaceGrotesk_500Medium", fontSize: 14, color: C.text },
  addFormRow: { flexDirection: "row", gap: Spacing.sm },
  formInput: {
    flex: 1,
    minWidth: 0,
    height: 48,
    borderWidth: 1,
    borderRadius: Radius.lg,
    borderColor: C.border,
    backgroundColor: C.background,
    color: C.text,
    fontFamily: "SpaceGrotesk_500Medium",
    fontSize: 16,
    paddingHorizontal: 14,
  },
  formSaveBtn: { width: 48, height: 48, borderRadius: Radius.lg, alignItems: "center", justifyContent: "center" },

  disabledWrap: { alignItems: "center", justifyContent: "center", paddingVertical: 40, gap: 14 },
  disabledText: {
    fontFamily: "SpaceGrotesk_400Regular",
    fontSize: 14,
    color: C.textSecondary,
    textAlign: "center",
    lineHeight: 20,
    paddingHorizontal: 20,
  },
});

const make_shareStyles = (C: typeof Colors) => StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.85)",
  },
  container: {
    flex: 1,
    paddingHorizontal: 16,
  },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 16,
  },
  topTitle: {
    fontFamily: "SpaceGrotesk_600SemiBold",
    fontSize: 16,
    color: C.text,
  },
  shareBtn: {
    paddingHorizontal: 18,
    paddingVertical: Spacing.sm,
    borderRadius: 20,
    minWidth: 70,
    alignItems: "center",
  },
  shareBtnText: {
    fontFamily: "SpaceGrotesk_600SemiBold",
    fontSize: 14,
    color: "#fff",
  },
  scrollContent: {
    alignItems: "center",
    paddingBottom: 30,
  },
  cardOuter: {
    width: "100%",
    maxWidth: 360,
    borderRadius: 24,
    overflow: "hidden",
  },
  card: {
    borderRadius: 24,
    overflow: "hidden",
    minHeight: 320,
  },
  bgImage: {
    ...StyleSheet.absoluteFillObject,
    width: "100%",
    height: "100%",
    resizeMode: "cover" as any,
  },
  bgOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "rgba(0,0,0,0.55)",
  },
  cardContent: {
    flex: 1,
    padding: 28,
    justifyContent: "space-between" as const,
    gap: 20,
    zIndex: 1,
  },
  brandRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
  },
  brandBadge: {
    flexDirection: "row",
    alignItems: "baseline",
  },
  brandTextMain: {
    fontFamily: "SpaceGrotesk_700Bold",
    fontSize: 22,
    letterSpacing: 3,
    color: C.text,
  },
  brandPlus: {
    fontFamily: "SpaceGrotesk_700Bold",
    fontSize: 18,
    color: "#ffffffcc",
    marginHorizontal: 1,
  },
  brandTextSub: {
    fontFamily: "SpaceGrotesk_500Medium",
    fontSize: 22,
    letterSpacing: 1,
    color: C.text,
  },
  userBadge: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  usernameText: {
    fontFamily: "SpaceGrotesk_600SemiBold",
    fontSize: FontSize.small,
    letterSpacing: 0.5,
    color: C.text,
  },
  dateText: {
    fontFamily: "SpaceGrotesk_400Regular",
    fontSize: FontSize.small,
    color: "#ffffffaa",
    marginTop: -12,
  },
  comboSection: {
    flexDirection: "row",
    alignItems: "center",
    gap: 16,
  },
  bigTimeWrap: {
    alignItems: "center",
  },
  bigTime: {
    fontFamily: "SpaceGrotesk_700Bold",
    fontSize: 48,
    lineHeight: 54,
    color: C.text,
  },
  bigTimeUnit: {
    fontFamily: "SpaceGrotesk_400Regular",
    fontSize: FontSize.small,
    color: "#ffffff88",
    marginTop: Spacing.xxs,
  },
  barChart: {
    flex: 1,
    gap: 10,
  },
  barRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  barLabel: {
    fontFamily: "SpaceGrotesk_500Medium",
    fontSize: FontSize.small,
    color: "#ffffffbb",
    width: 36,
  },
  barTrack: {
    flex: 1,
    height: 10,
    borderRadius: 5,
    backgroundColor: "#ffffff15",
    overflow: "hidden",
  },
  barFill: {
    height: "100%",
    borderRadius: 5,
  },
  barValue: {
    fontFamily: "SpaceGrotesk_600SemiBold",
    fontSize: FontSize.small,
    width: 50,
    textAlign: "right",
    color: C.text,
  },
  goalsSection: {
    gap: Spacing.sm,
  },
  sectionTitle: {
    fontFamily: "SpaceGrotesk_600SemiBold",
    fontSize: 13,
    color: "#ffffffcc",
    letterSpacing: 0.5,
    textTransform: "uppercase",
  },
  goalItem: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  goalLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
    flex: 1,
  },
  goalText: {
    fontFamily: "SpaceGrotesk_500Medium",
    fontSize: 13,
    color: "#ffffffdd",
  },
  goalProg: {
    fontFamily: "SpaceGrotesk_600SemiBold",
    fontSize: FontSize.small,
    color: C.text,
  },
  shareDot: {
    width: 8,
    height: 8,
    borderRadius: Radius.xs,
  },
  weekSection: {
    gap: 10,
  },
  weekRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-around",
    backgroundColor: "#ffffff10",
    borderRadius: 14,
    paddingVertical: 14,
  },
  weekItem: {
    alignItems: "center",
    flex: 1,
  },
  weekVal: {
    fontFamily: "SpaceGrotesk_700Bold",
    fontSize: 15,
    color: C.text,
  },
  weekLbl: {
    fontFamily: "SpaceGrotesk_400Regular",
    fontSize: FontSize.caption,
    color: "#ffffff88",
    marginTop: Spacing.xxs,
  },
  weekDivider: {
    width: 1,
    height: 28,
  },
  bgOptions: {
    marginTop: 20,
    gap: 10,
    width: "100%",
    maxWidth: 360,
  },
  bgTitle: {
    fontFamily: "SpaceGrotesk_600SemiBold",
    fontSize: 13,
    color: C.textSecondary,
  },
  bgRow: {
    flexDirection: "row",
    gap: 12,
  },
  bgChip: {
    alignItems: "center",
    gap: 6,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 12,
    padding: 10,
    flex: 1,
  },
  bgPreview: {
    width: 50,
    height: 30,
    borderRadius: Radius.md,
    alignItems: "center",
    justifyContent: "center",
  },
  bgChipText: {
    fontFamily: "SpaceGrotesk_500Medium",
    fontSize: FontSize.caption,
    color: C.textSecondary,
  },
});

const make_yearStyles = (C: typeof Colors) => StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.7)",
    justifyContent: "center",
    alignItems: "center",
    padding: 24,
  },
  card: {
    width: "100%",
    maxWidth: 340,
    borderRadius: 20,
    padding: 24,
    alignItems: "center",
    gap: 20,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    width: "100%",
    justifyContent: "center",
  },
  title: {
    fontFamily: "SpaceGrotesk_700Bold",
    fontSize: 18,
    color: C.text,
    flex: 1,
  },
  bigStat: {
    alignItems: "center",
    gap: Spacing.xs,
  },
  bigNum: {
    fontFamily: "SpaceGrotesk_700Bold",
    fontSize: 56,
    lineHeight: 62,
    color: C.text,
  },
  bigLabel: {
    fontFamily: "SpaceGrotesk_400Regular",
    fontSize: 14,
    color: C.textSecondary,
  },
  statsGrid: {
    flexDirection: "row",
    width: "100%",
    justifyContent: "space-around",
    backgroundColor: C.surfaceLight,
    borderRadius: 14,
    paddingVertical: 14,
  },
  statItem: {
    alignItems: "center",
    gap: Spacing.xs,
  },
  statVal: {
    fontFamily: "SpaceGrotesk_700Bold",
    fontSize: 16,
    color: C.text,
  },
  statLabel: {
    fontFamily: "SpaceGrotesk_400Regular",
    fontSize: FontSize.small,
    color: C.textSecondary,
  },
  footerText: {
    fontFamily: "SpaceGrotesk_500Medium",
    fontSize: 14,
    color: C.textSecondary,
    textAlign: "center",
  },
});
