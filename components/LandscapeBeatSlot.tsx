import React, { useState } from "react";
import { View } from "react-native";
import type { BeatSlotSize } from "@/lib/beat-slot-layout";

/** The small slot on the right, holding the beat indicator while the media has the main area. */
export function LandscapeBeatSlot({ children }: { children: (size: BeatSlotSize) => React.ReactNode }) {
  const [slot, setSlot] = useState({ width: 0, height: 0 });
  return (
    <View
      testID="landscape-beat-slot"
      style={{ flex: 1, minHeight: 0, alignItems: "center", justifyContent: "center" }}
      onLayout={({ nativeEvent: { layout } }) => setSlot({ width: layout.width, height: layout.height })}
    >
      {slot.height > 0 && children({ ...slot, dial: Math.min(slot.width, slot.height) })}
    </View>
  );
}
