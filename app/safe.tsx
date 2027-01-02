/** @jsxImportSource react */
/** What goes wrong in one place leaves the rest of the app as it is, as in a browser. */
import { Component, Fragment, type ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import { go } from "../src/client/route";
import { t } from "../src/client/words";

interface Errors { setGlobalHandler(hears: (error: unknown, fatal?: boolean) => void): void; reportFatalError(error: unknown): void }
const { ErrorUtils } = globalThis as unknown as { ErrorUtils: Errors };
/** Whether the first screen was there: a version of the app that cannot even draw that is given back to the phone, which opens the one before (app/update.ts). */
let stood = false;
/** From now on, a press or a timer that fails is only written down. */
export const stands = () => { if (!stood) (stood = true), ErrorUtils.setGlobalHandler((error) => console.error(error)); };

/** Draws the screen anew when it fails, from where the player is: a game is then asked for again. What fails again and again says so. */
export class Safe extends Component<{ children: ReactNode }, { fails: boolean; n: number }> {
  state = { fails: false, n: 0 };
  private times: number[] = [];
  static getDerivedStateFromError = () => ({ fails: true });
  componentDidCatch(error: Error) {
    console.error(error.stack ?? error);
    if (!stood) return ErrorUtils.reportFatalError(error);
    this.times = [...this.times.filter((at) => at > Date.now() - 10_000), Date.now()];
    if (this.times.length < 3) this.again();
  }
  private again = () => this.setState(({ n }) => ({ fails: false, n: n + 1 }));
  render() {
    if (!this.state.fails) return <Fragment key={this.state.n}>{this.props.children}</Fragment>;
    return (
      <View style={{ flex: 1, justifyContent: "center", alignItems: "center", gap: 20, padding: 24, backgroundColor: "#1020a1" }}>
        <Text role="alert" style={{ color: "#fff", fontFamily: "Calm", fontWeight: "700", fontSize: 20, lineHeight: 28, textAlign: "center" }}>{t.errServer}</Text>
        <Pressable role="button" onPress={() => { this.times = []; go("/"); this.again(); }} style={{ paddingVertical: 14, paddingHorizontal: 28, borderRadius: 16, backgroundColor: "#ffc21a" }}><Text style={{ color: "#121735", fontFamily: "Loud", fontWeight: "800", fontSize: 18 }}>{t.again}</Text></Pressable>
      </View>
    );
  }
}
