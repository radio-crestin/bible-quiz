/** @jsxImportSource react */
import { Image } from "react-native";

/** Light from below in rays, as `body.stage::after` in base.css draws it: a phone has no rays of its own. They are a picture, in few dots and made larger, as they are soft: its middle is in the middle of their place, a little under its lower edge. They stand still, as on the website, so they cost nothing while they are seen. scripts/make/app-pictures.ts draws it. */
export const Rays = ({ size }: { size: number }) => (
  <Image source={require("./pictures/rays.png")} resizeMode="stretch" resizeMethod="none" fadeDuration={0} style={{ position: "absolute", left: "50%", top: "104%", width: size, height: size, marginLeft: -size / 2, marginTop: -size / 2 }} />
);
