/** @jsxImportSource react */
import { View } from "react-native";
import type { Look, Screen } from "./look";
import { Rays } from "./rays";

/** What is under every screen, as the style sheets say of the page's own body: the stage with its light, or a light page. */
export function Ground({ look: { box, before, after }, screen: { width, height } }: { look: Look; screen: Screen }) {
  const size = Math.max(width, height) * 2.6;
  return (
    <View style={{ position: "absolute", inset: 0, overflow: "hidden", backgroundColor: before ? "#1020a1" : box.backgroundColor, experimental_backgroundImage: before?.box.experimental_backgroundImage }} pointerEvents="none">
      {after && <View style={{ position: "absolute", left: width / 2 - size / 2, top: height * 1.04 - size / 2 }}><Rays size={size} /></View>}
    </View>
  );
}
