/** @jsxImportSource react */
import { PixelRatio, View } from "react-native";
import Animated from "react-native-reanimated";
import Svg, { Defs, Path, RadialGradient, Stop } from "react-native-svg";

const RAYS = 20, DOTS = 900, TURN = { to: { transform: [{ rotate: "360deg" }] } };
/** Light from below in rays that turn very slowly, as `body.stage::after` in base.css draws it: a phone has no rays of its own, so they are drawn once, in few dots and made larger, as they are soft, and then only turned. */
export function Rays({ size }: { size: number }) {
  const small = Math.min(size, DOTS / PixelRatio.get()), r = small / 2, point = (deg: number) => `${r + r * Math.sin((deg * Math.PI) / 180)} ${r - r * Math.cos((deg * Math.PI) / 180)}`;
  const d = Array.from({ length: RAYS }, (_, i) => `M${r} ${r}L${point(i * 18)}A${r} ${r} 0 0 1 ${point(i * 18 + 9)}Z`).join("");
  return (
    <Animated.View style={{ width: size, height: size, animationName: TURN, animationDuration: 140_000, animationTimingFunction: "linear", animationIterationCount: "infinite" }}>
      <View style={{ width: small, height: small, left: (size - small) / 2, top: (size - small) / 2, transform: [{ scale: size / small }] }}>
        <Svg width={small} height={small} viewBox={`0 0 ${small} ${small}`}>
          <Defs><RadialGradient id="rays" cx="50%" cy="50%" r="50%"><Stop offset="0.12" stopColor="#fff" stopOpacity={0.09} /><Stop offset="0.62" stopColor="#fff" stopOpacity={0} /></RadialGradient></Defs>
          <Path d={d} fill="url(#rays)" />
        </Svg>
      </View>
    </Animated.View>
  );
}

