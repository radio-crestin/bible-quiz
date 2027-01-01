import { Children, Fragment, cloneElement, isValidElement, type ReactNode } from "react";

export const isWord = (one: ReactNode): one is string | number => typeof one === "string" || typeof one === "number";
/**
 * All that is really drawn, in one row, and words that stand side by side as one. What was written in a group ("<>…</>") has the group's key before its own:
 * each group counts from nought, and two parts of one key would be taken for the same.
 */
export function flat(children: ReactNode): ReactNode[] {
  const all: ReactNode[] = [];
  const add = (one: ReactNode, of: string) => {
    if (one === null || one === undefined || typeof one === "boolean" || one === "") return;
    if (Array.isArray(one)) return void Children.toArray(one).forEach((each) => add(each, of));
    if (isValidElement<{ children?: ReactNode }>(one) && one.type === Fragment) return void Children.toArray(one.props.children).forEach((each) => add(each, one.key === null ? of : `${of}${one.key}/`));
    if (isWord(one) && isWord(all.at(-1))) return void (all[all.length - 1] = `${all.at(-1)}${one}`);
    all.push(of && isValidElement(one) ? cloneElement(one, { key: of + one.key }) : one);
  };
  add(children, "");
  return all;
}
