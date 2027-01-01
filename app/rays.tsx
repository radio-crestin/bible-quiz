/** @jsxImportSource react */
import { Image } from "react-native";
import { Moves } from "./moves";

/** Light from below in rays that turn very slowly, as `body.stage::after` in base.css draws it: a phone has no rays of its own. They are a picture, in few dots and made larger, as they are soft, and only turned. scripts/make/app-pictures.ts draws it. */
export const Rays = ({ size }: { size: number }) => (
  <Moves turn={360} ms={140_000} style={{ width: size, height: size }}>
    <Image source={require("./pictures/rays.png")} resizeMode="stretch" resizeMethod="none" fadeDuration={0} style={{ width: size, height: size }} />
  </Moves>
);
