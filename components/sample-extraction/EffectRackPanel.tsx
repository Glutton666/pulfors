import React, { useEffect, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { useTheme } from "@/contexts/ThemeContext";
import { useLanguage } from "@/contexts/LanguageContext";
import {
  createEffectNode,
  EFFECT_CATALOG,
  MAX_EFFECT_CHAIN_LENGTH,
  type ExtractionEffectCategory,
  type ExtractionEffectNode,
  type ExtractionEffectType,
} from "@/lib/sample-extraction-pure";
import { EffectControllerPanel } from "./EffectControllerPanel";

const MIN_TOUCH = 44;

export function EffectRackPanel({
  chain,
  onChangeChain,
  samplePcm,
  disabled = false,
}: {
  chain: ExtractionEffectNode[];
  onChangeChain: (next: ExtractionEffectNode[]) => void;
  samplePcm: Float32Array;
  disabled?: boolean;
}) {
  const { colors: C } = useTheme();
  const { t } = useLanguage();
  const copy = (key: string) => t("sampleExtraction", key as "title");

  const [selectedId, setSelectedId] = useState<string | null>(chain[0]?.id ?? null);
  const [pickerOpen, setPickerOpen] = useState(false);

  useEffect(() => {
    if (!chain.length) {
      setSelectedId(null);
      return;
    }
    if (!selectedId || !chain.some((item) => item.id === selectedId)) {
      setSelectedId(chain[0].id);
    }
  }, [chain, selectedId]);

  const activeIndex = chain.findIndex((item) => item.id === selectedId);
  const activeNode = activeIndex >= 0 ? chain[activeIndex] : null;
  const canAddMore = chain.length < MAX_EFFECT_CHAIN_LENGTH;

  const handleAdd = (type: ExtractionEffectType) => {
    if (disabled || !canAddMore) return;
    const node = createEffectNode(type);
    const next = [...chain, node];
    onChangeChain(next);
    setSelectedId(node.id);
    setPickerOpen(false);
  };

  const handleUpdateActive = (updated: ExtractionEffectNode) => {
    if (disabled) return;
    onChangeChain(chain.map((item) => (item.id === updated.id ? updated : item)));
  };

  const handleMove = (delta: -1 | 1) => {
    if (disabled || activeIndex < 0) return;
    const target = activeIndex + delta;
    if (target < 0 || target >= chain.length) return;
    const next = [...chain];
    const [moved] = next.splice(activeIndex, 1);
    next.splice(target, 0, moved);
    onChangeChain(next);
  };

  const handleRemove = () => {
    if (disabled || activeIndex < 0) return;
    const next = chain.filter((_, i) => i !== activeIndex);
    onChangeChain(next);
    setSelectedId(next[Math.max(0, activeIndex - 1)]?.id ?? null);
  };

  const categories: readonly ExtractionEffectCategory[] = ["dynamics", "tone", "space", "modulation", "creative"];

  return (
    <View testID="extraction-effect-rack" style={{ gap: 10 }}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ flexDirection: "row", alignItems: "center", gap: 6 }}
      >
        {chain.map((node, index) => {
          const isSelected = node.id === selectedId && !pickerOpen;
          return (
            <Pressable
              key={node.id}
              testID={`extraction-effect-tab-${index}`}
              accessibilityRole="tab"
              accessibilityState={{ selected: isSelected, disabled }}
              disabled={disabled}
              onPress={() => {
                setSelectedId(node.id);
                setPickerOpen(false);
              }}
              style={{
                minHeight: MIN_TOUCH,
                paddingHorizontal: 12,
                borderRadius: 10,
                borderWidth: 1,
                borderColor: isSelected ? C.accent : C.border,
                backgroundColor: isSelected ? C.accentDim : C.surface,
                flexDirection: "row",
                alignItems: "center",
                gap: 6,
                opacity: node.enabled ? 1 : 0.55,
              }}
            >
              <View
                style={{
                  width: 7,
                  height: 7,
                  borderRadius: 4,
                  backgroundColor: node.enabled ? C.accent : C.textSecondary,
                }}
              />
              <Text
                numberOfLines={1}
                style={{
                  color: isSelected ? C.accent : C.text,
                  fontSize: 13,
                  fontWeight: "600",
                }}
              >
                {copy(`effect_${node.type}`)}
              </Text>
            </Pressable>
          );
        })}

        <Pressable
          testID="extraction-effect-add"
          accessibilityRole="button"
          accessibilityLabel={copy("addEffect")}
          disabled={disabled || !canAddMore}
          onPress={() => setPickerOpen((open) => !open)}
          style={{
            minWidth: MIN_TOUCH,
            minHeight: MIN_TOUCH,
            paddingHorizontal: 12,
            borderRadius: 10,
            borderWidth: 1,
            borderColor: pickerOpen ? C.accent : C.border,
            backgroundColor: pickerOpen ? C.accentDim : C.surface,
            alignItems: "center",
            justifyContent: "center",
            opacity: disabled || !canAddMore ? 0.4 : 1,
          }}
        >
          <Text style={{ color: C.accent, fontSize: 18, fontWeight: "700" }}>+</Text>
        </Pressable>
      </ScrollView>

      {pickerOpen && (
        <View
          testID="extraction-effect-picker"
          style={{
            padding: 12,
            borderRadius: 12,
            borderWidth: 1,
            borderColor: C.accent,
            backgroundColor: C.surface,
            gap: 12,
          }}
        >
          {categories.map((cat) => (
            <View key={cat} style={{ gap: 6 }}>
              <Text style={{ color: C.textSecondary, fontSize: 12, fontWeight: "700" }}>
                {copy(`effectCategory_${cat}`)}
              </Text>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                {EFFECT_CATALOG.filter((item) => item.category === cat).map((item) => (
                  <Pressable
                    key={item.type}
                    testID={`extraction-effect-pick-${item.type}`}
                    accessibilityRole="button"
                    disabled={disabled}
                    onPress={() => handleAdd(item.type)}
                    style={{
                      minHeight: MIN_TOUCH,
                      paddingHorizontal: 12,
                      borderRadius: 10,
                      borderWidth: 1,
                      borderColor: C.border,
                      backgroundColor: C.surfaceLight,
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    <Text style={{ color: C.text, fontSize: 13, fontWeight: "600" }}>
                      {copy(`effect_${item.type}`)}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </View>
          ))}
        </View>
      )}

      {!pickerOpen && !activeNode && (
        <View
          testID="extraction-effect-empty"
          style={{
            padding: 14,
            borderRadius: 12,
            borderWidth: 1,
            borderColor: C.border,
            backgroundColor: C.surface,
          }}
        >
          <Text style={{ color: C.textSecondary, fontSize: 13 }}>{copy("noEffectsYet")}</Text>
        </View>
      )}

      {!pickerOpen && activeNode && (
        <View
          testID="extraction-effect-panel"
          style={{
            padding: 12,
            borderRadius: 12,
            borderWidth: 1,
            borderColor: C.border,
            backgroundColor: C.surface,
            gap: 12,
          }}
        >
          <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
            <Pressable
              testID="extraction-effect-bypass"
              accessibilityRole="button"
              disabled={disabled}
              onPress={() => handleUpdateActive({ ...activeNode, enabled: !activeNode.enabled })}
              style={{
                minHeight: MIN_TOUCH,
                paddingHorizontal: 12,
                borderRadius: 10,
                borderWidth: 1,
                borderColor: activeNode.enabled ? C.accent : C.border,
                backgroundColor: activeNode.enabled ? C.accentDim : C.surfaceLight,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Text style={{ color: activeNode.enabled ? C.accent : C.textSecondary, fontSize: 13, fontWeight: "600" }}>
                {copy(activeNode.enabled ? "effectOn" : "effectBypassed")}
              </Text>
            </Pressable>

            <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              <Pressable
                testID="extraction-effect-move-earlier"
                accessibilityRole="button"
                accessibilityLabel={copy("effectMoveEarlier")}
                disabled={disabled || activeIndex <= 0}
                onPress={() => handleMove(-1)}
                style={{
                  minWidth: MIN_TOUCH,
                  minHeight: MIN_TOUCH,
                  borderRadius: 10,
                  borderWidth: 1,
                  borderColor: C.border,
                  backgroundColor: C.surfaceLight,
                  alignItems: "center",
                  justifyContent: "center",
                  opacity: disabled || activeIndex <= 0 ? 0.35 : 1,
                }}
              >
                <Text style={{ color: C.text, fontSize: 16, fontWeight: "700" }}>‹</Text>
              </Pressable>
              <Pressable
                testID="extraction-effect-move-later"
                accessibilityRole="button"
                accessibilityLabel={copy("effectMoveLater")}
                disabled={disabled || activeIndex >= chain.length - 1}
                onPress={() => handleMove(1)}
                style={{
                  minWidth: MIN_TOUCH,
                  minHeight: MIN_TOUCH,
                  borderRadius: 10,
                  borderWidth: 1,
                  borderColor: C.border,
                  backgroundColor: C.surfaceLight,
                  alignItems: "center",
                  justifyContent: "center",
                  opacity: disabled || activeIndex >= chain.length - 1 ? 0.35 : 1,
                }}
              >
                <Text style={{ color: C.text, fontSize: 16, fontWeight: "700" }}>›</Text>
              </Pressable>
              <Pressable
                testID="extraction-effect-remove"
                accessibilityRole="button"
                disabled={disabled}
                onPress={handleRemove}
                style={{
                  minHeight: MIN_TOUCH,
                  paddingHorizontal: 12,
                  borderRadius: 10,
                  borderWidth: 1,
                  borderColor: C.danger,
                  backgroundColor: C.surfaceLight,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Text style={{ color: C.danger, fontSize: 13, fontWeight: "600" }}>
                  {copy("effectRemove")}
                </Text>
              </Pressable>
            </View>
          </View>

          <EffectControllerPanel
            node={activeNode}
            onChange={handleUpdateActive}
            samplePcm={samplePcm}
            disabled={disabled || !activeNode.enabled}
          />
        </View>
      )}
    </View>
  );
}
