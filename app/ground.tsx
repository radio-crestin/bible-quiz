/** @jsxImportSource react */
import { View } from "react-native";
import Animated from "react-native-reanimated";
import Svg, { Defs, Path, RadialGradient, Stop } from "react-native-svg";
import type { Screen } from "./look";

const RAYS = 20, TURN = { to: { transform: [{ rotate: "360deg" }] } };
/** Light from below in rays that turn very slowly, as `body.stage::after` in base.css draws it: a phone has no rays of its own, so they are drawn once, and then only turned. */
export function Rays({ size }: { size: number }) {
  const r = size / 2, point = (deg: number) => `${r + r * Math.sin((deg * Math.PI) / 180)} ${r - r * Math.cos((deg * Math.PI) / 180)}`;
  const d = Array.from({ length: RAYS }, (_, i) => `M${r} ${r}L${point(i * 18)}A${r} ${r} 0 0 1 ${point(i * 18 + 9)}Z`).join("");
  return (
    <Animated.View style={{ width: size, height: size, animationName: TURN, animationDuration: 140_000, animationTimingFunction: "linear", animationIterationCount: "infinite" }}>
      <Svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <Defs><RadialGradient id="rays" cx="50%" cy="50%" r="50%"><Stop offset="0.12" stopColor="#fff" stopOpacity={0.09} /><Stop offset="0.62" stopColor="#fff" stopOpacity={0} /></RadialGradient></Defs>
        <Path d={d} fill="url(#rays)" />
      </Svg>
    </Animated.View>
  );
}

/** What is under every screen: the stage with its light, or a light page. */
export function Ground({ look, screen: { width, height } }: { look: string; screen: Screen }) {
  if (look !== "stage") return <View style={{ position: "absolute", inset: 0, backgroundColor: "#f1f4fc" }} />;
  const size = Math.max(width, height) * 1.5;
  return (
    <View style={{ position: "absolute", inset: 0, overflow: "hidden", backgroundColor: "#142aa7", experimental_backgroundImage: "radial-gradient(120% 100% at 50% 104%, #1f44eb 0%, #2231d3 42%, #1020a1 100%)" }} pointerEvents="none">
      <View style={{ position: "absolute", left: width / 2 - size / 2, top: height * 1.04 - size / 2 }}><Rays size={size} /></View>
    </View>
  );
}
