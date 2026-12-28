import React from "react";
import { Text } from "react-native";

/** The running count-in beat, in place of a play button's icon. */
export function CountInNumber({ beat, size, color }: { beat: number; size: number; color: string }) {
  return (
    <Text
      testID="media-count-in"
      allowFontScaling={false}
      style={{ color, fontSize: size, lineHeight: size * 1.2, fontWeight: "700", textAlign: "center" }}
    >
      {beat > 0 ? beat : " "}
    </Text>
  );
}
