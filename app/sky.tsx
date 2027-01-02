/** @jsxImportSource react */
/** Where fireworks and sparks fly over a screen: src/client/fireworks.native.ts throws them. Each is a view of its own that the phone's drawing thread moves, so nothing else waits for it. */
import { useContext, useImperativeHandle, useLayoutEffect, useRef, useState } from "react";
import { View } from "react-native";
import Animated from "react-native-reanimated";
import { Worlds } from "./elements";

/** One thing that flies: its frames, and when and for how long. */
export interface Flying { key: string; size: number; round: boolean; color: string; frames: Record<string, object>; ms: number; wait: number }
export interface SkyHandle { throws(all: Flying[]): void; clear(): void; clientWidth: number; clientHeight: number; getBoundingClientRect(): { x: number; y: number } }

export function Sky({ ref }: { ref?: any }) {
  const { screen } = useContext(Worlds), [all, setAll] = useState<Flying[]>([]), box = useRef<any>(null);
  useImperativeHandle(ref, (): SkyHandle => ({
    throws: (more) => {
      setAll((was) => [...was, ...more]);
      const last = Math.max(...more.map(({ ms, wait }) => ms + wait)), gone = new Set(more.map(({ key }) => key));
      setTimeout(() => setAll((was) => was.filter(({ key }) => !gone.has(key))), last + 100);
    },
    clear: () => setAll([]), clientWidth: screen.width, clientHeight: screen.height, getBoundingClientRect: () => box.current?.getBoundingClientRect?.() ?? { x: 0, y: 0 },
  }), [screen]);
  useLayoutEffect(() => () => setAll([]), []);
  return (
    <View ref={box} pointerEvents="none" style={{ position: "absolute", left: 0, top: 0, width: screen.width, height: screen.height, zIndex: 3 }}>
      {all.map(({ key, size, round, color, frames, ms, wait }) => <Animated.View key={key} style={{ position: "absolute", left: -size / 2, top: -size / 2, width: size, height: size, borderRadius: round ? size / 2 : size / 4, backgroundColor: color, opacity: 0, animationName: frames, animationDuration: ms, animationDelay: wait, animationTimingFunction: "linear", animationFillMode: "backwards" }} />)}
    </View>
  );
}
