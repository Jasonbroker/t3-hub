import Svg, { Circle, Defs, LinearGradient, Path, RadialGradient, Stop } from "react-native-svg";
import { StyleSheet, View } from "react-native";

// Static artwork. A device left on a desk should not render a frame loop.
export function Horizon({ color }: { readonly color: string }) {
  return (
    <View
      pointerEvents="none"
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      style={StyleSheet.absoluteFill}
    >
      <Svg width="100%" height="100%" viewBox="0 0 720 440" preserveAspectRatio="none">
        <Defs>
          <RadialGradient id="halo" cx="88%" cy="98%" rx="92%" ry="98%">
            <Stop offset="0" stopColor={color} stopOpacity={0.19} />
            <Stop offset="1" stopColor={color} stopOpacity={0} />
          </RadialGradient>
          <LinearGradient id="tide" x1="0%" y1="0%" x2="100%" y2="0%">
            <Stop offset="0" stopColor={color} stopOpacity={0} />
            <Stop offset="0.5" stopColor={color} stopOpacity={0.4} />
            <Stop offset="0.87" stopColor={color} stopOpacity={1} />
            <Stop offset="1" stopColor={color} stopOpacity={0.35} />
          </LinearGradient>
        </Defs>
        <Path d="M0 0H720V440H0Z" fill="url(#halo)" />
        {Array.from({ length: 12 }, (_, i) => (
          <Path
            key={i}
            d={`M-30 ${380 + i * 7} C160 ${342 + i * 10} 235 ${440 - i * 7} 396 ${385 + i * 4} S603 ${272 + i * 13} 770 ${341 + i * 3}`}
            fill="none"
            stroke="url(#tide)"
            strokeWidth={i === 0 ? 2.4 : 1.25}
            opacity={i === 0 ? 0.85 : 0.39 - i * 0.024}
          />
        ))}
        <Circle cx="612" cy="311" r="11" fill={color} opacity="0.09" />
        <Circle cx="612" cy="311" r="4" fill={color} opacity="0.96" />
      </Svg>
    </View>
  );
}
