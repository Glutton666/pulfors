import { isEditableTarget, type NormalizedKeyEvent } from "@/lib/keyboard-bindings";
import { MODE_DIAL_SLOTS, type ModeSlot } from "@/lib/mode-dial-logic";

export function modeNavigationKey(e: NormalizedKeyEvent): "dial" | ModeSlot | null {
  if (isEditableTarget(e) || e.repeat || e.shiftKey || e.ctrlKey || e.metaKey) return null;
  if (e.code === "Home" && !e.altKey) return "dial";
  if (e.altKey && /^Digit[1-6]$/.test(e.code)) return MODE_DIAL_SLOTS[Number(e.code.slice(5)) - 1];
  return null;
}

export const modeNavigationHelp = {
  ko: "공통 · Home: 모드 다이얼 · Alt+1~6: 비트 / 바 / 오선노트 / 노트 / 연습장 / 메뉴",
  en: "Global · Home: mode dial · Alt+1–6: Beat / Bar / Staff notebook / Note / Practice book / Menu",
};
