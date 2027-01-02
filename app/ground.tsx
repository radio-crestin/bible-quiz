/** @jsxImportSource react */
import { View } from "react-native";
import type { Look } from "./look";
import { Rays } from "./rays";

/** What is under every screen, as the style sheets say of the page's own body: the stage with its light, or a light page. */
export function Ground({ look: { box, before, after } }: { look: Look }) {
  return (
    <View style={{ position: "absolute", inset: 0, overflow: "hidden", backgroundColor: before ? "#1020a1" : box.backgroundColor, experimental_backgroundImage: before?.box.experimental_backgroundImage }} pointerEvents="none">
      {after?.rays && <Rays size={after.rays} />}
    </View>
  );
}
