import { render } from "preact";
import { Dialog, Icon } from "./ui";
import { lang, t } from "./words";

/** Found when it is asked for: only Vite's build knows import.meta.glob. scripts/make/how-to-play.ts films them. */
const films = () => import.meta.glob<string>("./films/*.mp4", { eager: true, query: "?url", import: "default" });

/** Where somebody chooses a game: a small button, and behind it a short film of how each one goes. What it says is written in it, so it has no sound. Nothing of it is loaded before. */
export const HowTo = () => <button type="button" class="how-to" aria-haspopup="dialog" onClick={open}><Icon name="play" />{t.howTo}</button>;

/** On the page itself, not inside the window of a quiz, where that window's own looks would reach it. */
function open() {
  const place = document.body.appendChild(document.createElement("div")), still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  render(
    <Dialog label={t.howTo} onClose={() => (render(null, place), place.remove())}>
      <div class="how-film">
        <h2>{t.howTo}</h2>
        <video aria-label={t.howToSaid} src={films()[`./films/how-to-play.${lang.value}.mp4`]} width="720" height="1280" autoplay={!still} muted playsInline controls preload="auto" disablePictureInPicture />
      </div>
    </Dialog>,
    place,
  );
}
