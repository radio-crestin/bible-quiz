/** Where a slide's picture or video is chosen, seen, replaced and taken out, in the editor. */
import { useEffect, useRef, useState } from "preact/hooks";
import type { MediaKind } from "../shared/media";
import type { Slide } from "../shared/quiz";
import { COMING, Upload, askStandings, standings, uploadOf } from "./uploads";
import { useStore } from "./store";
import { Icon } from "./ui";
import { t } from "./words";

type Kept = { id: string; kind: MediaKind };
const nothing = { value: null, watch: () => () => {} };

/** `put`: changes the slide. `done`: a file is whole, wherever its slide is by now. */
export function MediaBox({ slide, only, put, done }: { slide: Extract<Slide, { type: "question" | "video" }>; only?: MediaKind; put: (part: Partial<Slide>) => void; done: (upload: Upload, media: Kept) => void }) {
  const field = useRef<HTMLInputElement>(null);
  const [wrong, setWrong] = useState(""), [over, setOver] = useState(false);
  const { media } = slide, upload = uploadOf(slide);
  const sent = useStore<Upload["now"]["value"] | null>(upload?.now ?? nothing), standing = useStore(standings)[media?.id ?? ""];
  useEffect(() => {
    if (!media) return;
    const ask = () => void askStandings([media.id]);
    ask();
    const again = setInterval(ask, 1500);
    return () => clearInterval(again);
  }, [media?.id]);

  const take = async (file?: File) => {
    if (!file) return;
    setWrong("");
    const found = await Upload.look(file, only);
    if ("wrong" in found) return setWrong(found.wrong);
    upload?.stop();
    put({ [COMING]: new Upload(file, found.kind, done) } as Partial<Slide>);
  };
  const drop = () => {
    upload?.stop();
    setWrong("");
    // While another one is on its way, only that one goes: what was there before stays.
    put((upload ? { [COMING]: undefined } : { media: undefined }) as Partial<Slide>);
  };
  const pick = () => field.current!.click();
  const failed = standing?.state === "failed" && !upload;
  const says = wrong || sent?.wrong || (failed ? { kind: t.wrongFile, long: t.longFilm, lost: t.lostFile }[standing.why ?? "kind"] : "");
  const shown = standing?.shown, going = upload && !sent?.wrong;
  const part = going ? sent!.part : (standing?.done ?? 0), making = !upload && media && !shown && !failed;
  const words = going ? t.mediaSending : standing?.waits ? t.mediaQueue : t.mediaMaking;
  return (
    <div class={`media ${over ? "over" : ""}`} onDragOver={(e) => (e.preventDefault(), setOver(true))} onDragLeave={() => setOver(false)} onDrop={(e) => (e.preventDefault(), setOver(false), void take(e.dataTransfer?.files[0]))}>
      <input ref={field} type="file" hidden accept={only === "video" ? "video/*" : "image/*,video/*"} onChange={(e) => (void take(e.currentTarget.files?.[0]), (e.currentTarget.value = ""))} />
      {going || making ? (
        <div class="media-going">
          {upload?.preview && <img src={upload.preview} alt="" />}
          <div>
            <p role="status">{words}{!standing?.waits && ` · ${Math.floor(part * 100)}%`}</p>
            <div class="media-line" role="progressbar" aria-label={words} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.floor(part * 100)}><i style={{ "--part": part }} /></div>
            <small>{going ? (sent!.waits ? t.mediaWaits : upload.file.name) : t.mediaMakingHint}</small>
          </div>
        </div>
      ) : shown && !upload ? (
        shown.kind === "picture" ? <img class="media-shown" src={shown.small} alt={t.picture} width={shown.width} height={shown.height} />
          : <video class="media-shown" src={shown.small} poster={shown.poster} controls playsInline preload="none" width={shown.width} height={shown.height} />
      ) : null}
      {says && <p class="error" role="alert">{says}</p>}
      {going || media ? (
        <div class="row">
          {!going && <button type="button" class="btn small quiet" onClick={pick}><Icon name="swap" />{t.replaceMedia}</button>}
          <button type="button" class="btn small quiet" onClick={drop}><Icon name="trash" />{going ? t.cancel : t.removeMedia}</button>
        </div>
      ) : (
        <button type="button" class="media-add" onClick={pick}><Icon name={only === "video" ? "film" : "image"} /><span><b>{only === "video" ? t.addFilm : t.addMedia}</b><small>{t.mediaHint}</small></span></button>
      )}
    </div>
  );
}
