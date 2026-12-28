import React, { useState } from "react";
import { View } from "react-native";
import { fitBeatSlotDial, type BeatSlotSize } from "@/lib/beat-slot-layout";

interface Props {
  /** Height of the button row above the slot. */
  headerHeight: number;
  /** Width of the wider button group in that row. */
  headerSideWidth: number;
  children: (size: BeatSlotSize) => React.ReactNode;
}

/** The small media slot, holding the beat indicator while the video has the large area. */
export function LandscapeBeatSlot({ headerHeight, headerSideWidth, children }: Props) {
  const [slot, setSlot] = useState({ width: 0, height: 0 });
  const size = fitBeatSlotDial(slot.width, slot.height, headerHeight, headerSideWidth);
  return (
    <View
      testID="landscape-beat-slot"
      style={{ flex: 1, minHeight: 0 }}
      onLayout={({ nativeEvent: { layout } }) => setSlot({ width: layout.width, height: layout.height })}
    >
      {slot.height > 0 && (
        <View
          pointerEvents="box-none"
          style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: Math.max(size.dial, slot.height), alignItems: "center", justifyContent: "center" }}
        >
          {children(size)}
        </View>
      )}
    </View>
  );
}
