/** @jsxImportSource react */
import { media, canGoBack, ground, scrolls, windows } from "./browser";
import "./sound";
import { registerRootComponent } from "expo";
import { setOptions } from "expo-splash-screen";
import { type ComponentType, Fragment, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from "react";
import { BackHandler, Keyboard, PixelRatio, Platform, ScrollView, type ScrollViewInstance, StatusBar, View, experimental_LayoutConformance as AsInCSS, useWindowDimensions } from "react-native";
import { SafeAreaProvider, initialWindowMetrics, useSafeAreaInsets } from "react-native-safe-area-context";
import { loadMe } from "../src/client/api";
import { App } from "../src/client/app";
import type { Sheet } from "./css";
import { type Around, OverHost, Where, Worlds, boxOf, hasIn } from "./elements";
import { Ground } from "./ground";
import { Handle, type Made, page as drawn } from "./handle";
import { openedBy } from "./links";
import { nodeOf, worldOf } from "./look";
import { beside } from "./preact";
import { Safe, stands } from "./safe";

const sheet = require("./.made/sheet.json") as Sheet, Site = App as unknown as ComponentType;

/** What is drawn beside the page: src/client/code.tsx. */
function Beside() {
  const [, draw] = useReducer((n: number) => n + 1, 0);
  useLayoutEffect(() => { beside.news = draw; }, []);
  return [...beside.all].map(([place, what]) => <Fragment key={(place as Made).key}>{what}</Fragment>);
}

/** The website's screens, in place of a page: what is under them, they themselves, and what lies over them. */
function Screen() {
  const { width, height } = useWindowDimensions(), { top: edge, right, bottom, left } = useSafeAreaInsets(), [, draw] = useReducer((n: number) => n + 1, 0), page = useRef<ScrollViewInstance>(null), moved = useRef(0), [dark, setDark] = useState(false);
  const world = useMemo(() => worldOf(sheet, { width, height, top: edge, right, bottom, left, ...(Platform.OS === "android" && { dots: PixelRatio.get() }) }), [width, height, edge, right, bottom, left]);
  media.meets = world.meets;
  scrolls.to = (y) => page.current?.scrollTo({ y, animated: false });
  useLayoutEffect(() => (ground.addEventListener("look", draw), () => ground.removeEventListener("look", draw)), []);
  useEffect(() => BackHandler.addEventListener("hardwareBackPress", () => { if (!canGoBack()) return false; history.back(); return true; }).remove, []);
  // What a page has around all of it: rules ask what is in it, as in any other element.
  const top = useMemo(() => new Handle(null, draw), []), has = useRef(["", "", ""]), look = ground.look;
  const [html, body, app] = useMemo(() => { const [a, b, c] = has.current.map((one) => (one ? { ":has": one } : undefined)), html = nodeOf(null, world, "html", "", a), body = nodeOf(html, world, "body", look, b); return [html, body, nodeOf(body, world, "div", "", { id: "app", ...c })]; }, [world, look, ...has.current]);
  top.node = app;
  drawn.top = top;
  const soon = useRef(0);
  top.does.look = () => {
    const now = [html, body, app].map((node) => hasIn(top, node));
    if (now.join() !== has.current.join()) (has.current = now), draw();
    soon.current ||= requestAnimationFrame(() => ((soon.current = 0), drawn.news())); // another page, as high as the last one, may have no blue band
  };
  top.does.show = (one: Handle, block: string) => {
    const its = one.getBoundingClientRect(), over = { start: its.top - edge - 16, center: its.top + its.height / 2 - height / 2, end: its.bottom - height + bottom + 90 }[block] ?? (its.top < edge ? its.top - edge - 16 : Math.max(0, its.bottom - height + bottom + 90));
    page.current?.scrollTo({ y: Math.max(0, moved.current + over), animated: true });
  };
  // The phone's own line at the top is white over the blue band, and dark over the light page under it.
  const scrolled = (y: number) => { moved.current = y; Object.assign(globalThis, { scrollY: y }); const band = top.querySelector(".band"); setDark(look !== "stage" && (!band || band.getBoundingClientRect().bottom < edge / 2)); };
  drawn.news = () => scrolled(moved.current);
  useEffect(() => drawn.news(), [look]);
  useEffect(stands, []);
  // The keyboard lies over the page: under what is written there, the page has as much more room, and moves until that is in sight, with what comes after it.
  const [keys, setKeys] = useState(0);
  useEffect(() => { const all = [Keyboard.addListener("keyboardDidShow", (e) => setKeys(e.endCoordinates.height)), Keyboard.addListener("keyboardDidHide", () => setKeys(0))]; return () => all.forEach((one) => one.remove()); }, []);
  drawn.sees = () => {
    const one = drawn.near?.getBoundingClientRect(), form = drawn.near?.closest("form")?.getBoundingClientRect(), hidden = one && keys && !windows.open ? Math.min(one.bottom + 110, (form?.bottom || one.bottom) + 12) - (height - keys) : 0;
    if (hidden > 0) page.current?.scrollTo({ y: moved.current + Math.min(hidden, one!.top - edge - 16), animated: true });
  };
  useEffect(() => drawn.sees(), [keys]);
  const where = useMemo<Around>(() => ({ node: app, inWords: false, in: top }), [app]);
  return (
    <Worlds.Provider value={world}>
      <Where.Provider value={where}>
        <StatusBar barStyle={dark && look !== "stage" ? "dark-content" : "light-content"} />
        <Ground look={body.look} />
        <OverHost>
          <ScrollView ref={page} style={{ flex: 1 }} contentContainerStyle={{ minHeight: height, paddingBottom: keys }} bounces={look !== "stage"} overScrollMode="never" keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} onContentSizeChange={() => { drawn.moved.forEach((look) => look()); drawn.news(); }} onScroll={({ nativeEvent }) => { drawn.moved.forEach((look) => look()); scrolled(nativeEvent.contentOffset.y); }} scrollEventThrottle={16}>
            <View style={boxOf(app.look)}><Site /></View>
          </ScrollView>
          <Beside />
        </OverHost>
      </Where.Provider>
    </Worlds.Provider>
  );
}

setOptions({ duration: 120, fade: true }); // the sign over the first page goes at once, and not in nearly half a second
openedBy();
void loadMe();
// "strict": a part of the height is then a part of the same height as in a browser.
registerRootComponent(() => <AsInCSS mode="strict"><SafeAreaProvider initialMetrics={initialWindowMetrics}><Safe><Screen /></Safe></SafeAreaProvider></AsInCSS>);
