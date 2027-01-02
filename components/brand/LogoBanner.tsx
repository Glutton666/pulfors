import React from "react";
import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { Image } from "expo-image";
import Svg, { Path } from "react-native-svg";
import type { LogoColors } from "@/lib/brand-theme";
import { LOGO_BANNER_MAX_RATIO, LOGO_BANNER_UNITS_HIGH } from "./logo-banner-layout";
import { LETTERS, LIT_SIDES, SHADED_LETTER_SIDES, SHADED_SIGNAL_SIDES, SIGNAL } from "./logo-banner-paths";

const SHADE = require("../../assets/images/brand/logo-banner-shade.webp");

/** The lettering on the left, its signal running on to the right edge. It has no background of its own. */
export function LogoBanner({ colors, height, style, testID }: {
  colors: LogoColors;
  height: number;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}) {
  return (
    <View
      testID={testID}
      accessible
      accessibilityRole="image"
      accessibilityLabel="PulFors"
      style={[styles.banner, { height }, style]}
    >
      <Image source={SHADE} contentFit="cover" contentPosition="left" style={[StyleSheet.absoluteFill, { opacity: colors.shadeOpacity }]} />
      <Svg style={StyleSheet.absoluteFill} width="100%" height="100%" viewBox={`0 0 ${LOGO_BANNER_UNITS_HIGH * LOGO_BANNER_MAX_RATIO} ${LOGO_BANNER_UNITS_HIGH}`} preserveAspectRatio="xMinYMid slice">
        <Path d={SIGNAL} fill={colors.signal} />
        <Path d={SHADED_SIGNAL_SIDES} fill={colors.shadedSignal} />
        <Path d={LETTERS} fill={colors.letters} />
        <Path d={SHADED_LETTER_SIDES} fill={colors.shadedLetters} />
        <Path d={LIT_SIDES} fill={colors.lit} />
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: { width: "100%", overflow: "hidden" },
});
