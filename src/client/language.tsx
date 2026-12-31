import { useEffect, useRef, useState } from "preact/hooks";
import type { Lang } from "../shared/text";
import { LANGUAGES, matching } from "./languages";
import { Dialog, Icon } from "./ui";
import { chooseLang, lang, t } from "./words";

/** Says which language the page is in, and opens the window to choose another. */
export function LanguageButton() {
  const [open, setOpen] = useState(false);
  const now = LANGUAGES.find((l) => l.id === lang.value)!;
  return (
    <>
      <button type="button" class="round language" aria-haspopup="dialog" aria-label={`${t.language}: ${now.name}`} title={`${t.language}: ${now.name}`} onClick={() => setOpen(true)}><Icon name="globe" /><span>{now.id.toUpperCase()}</span></button>
      {open && <LanguageWindow onClose={() => setOpen(false)} />}
    </>
  );
}

function LanguageWindow({ onClose }: { onClose: () => void }) {
  const [typed, setTyped] = useState("");
  const mine = LANGUAGES.findIndex((l) => l.id === lang.value);
  const [at, setAt] = useState(mine); // the one that Enter takes: the page's own until something is typed
  const field = useRef<HTMLInputElement>(null);
  const some = matching(typed);
  // With a keyboard at hand people type at once. On a phone its keyboard would cover the list, so there it waits to be touched.
  useEffect(() => void (matchMedia("(hover: hover) and (pointer: fine)").matches && field.current?.focus()), []);
  const type = (what: string) => (setTyped(what), setAt(what.trim() ? 0 : mine));
  const choose = (id: Lang) => {
    chooseLang(id);
    field.current?.closest("dialog")?.close();
  };
  const press = (e: KeyboardEvent) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") setAt((at + (e.key === "ArrowDown" ? 1 : some.length - 1)) % Math.max(1, some.length));
    else if (e.key === "Enter" && some[at] && !e.isComposing) choose(some[at].id);
    else return;
    e.preventDefault();
  };
  return (
    <Dialog onClose={onClose} label={t.languageTitle}>
      <div class="languages">
        <h2>{t.languageTitle}</h2>
        <label class="find-box">
          <Icon name="search" />
          <input
            ref={field} type="text" value={typed} placeholder={t.languageSearch} maxLength={40} autoComplete="off" autoCapitalize="off" spellcheck={false} enterKeyHint="done"
            role="combobox" aria-label={t.languageSearch} aria-expanded="true" aria-autocomplete="list" aria-controls="languages" aria-activedescendant={some[at] ? `language-${some[at].id}` : undefined}
            onInput={(e) => type(e.currentTarget.value)} onKeyDown={press}
          />
          {typed && <button type="button" class="round tiny" aria-label={t.clear} onClick={() => (type(""), field.current?.focus())}><Icon name="close" /></button>}
        </label>
        <ul id="languages" role="listbox" aria-label={t.languageTitle}>
          {some.map(({ id, name }, i) => (
            <li key={id} id={`language-${id}`} role="option" aria-selected={id === lang.value} lang={id} class={i === at ? "next" : ""} onClick={() => choose(id)}>
              <strong>{name}</strong>{id === lang.value && <Icon name="check" />}
            </li>
          ))}
        </ul>
        <p class="fine" role="status">{some.length ? "" : t.languageNone}</p>
      </div>
    </Dialog>
  );
}
