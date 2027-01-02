/** What JSX becomes in the app: a tag of the website is a part of the phone (app/elements.tsx), all else is as in React. app/metro.config.js leads here. */
import { Fragment, jsx as make, jsxs as makes } from "react/jsx-runtime";
import { PARTS, Part } from "../elements";

const TAGS = new Map<string, (props: any) => any>();
/** The names of tags are small letters; the phone's own parts begin with a large one. */
const partOf = (type: unknown) => {
  if (typeof type !== "string" || type[0] !== type[0]!.toLowerCase()) return type as any;
  let part = TAGS.get(type);
  if (!part) TAGS.set(type, (part = PARTS[type] ?? Part));
  return part;
};
export const jsx = (type: unknown, props: any, key?: string) => make(partOf(type), typeof type === "string" ? { ...props, tag: type } : props, key);
export const jsxs = (type: unknown, props: any, key?: string) => makes(partOf(type), typeof type === "string" ? { ...props, tag: type } : props, key);
export { Fragment };
