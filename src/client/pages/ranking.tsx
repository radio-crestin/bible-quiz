import type { Rung } from "../../shared/rating";
import { useWho } from "../api";
import { ranking } from "../mine";
import { Row } from "../online";
import { Loading, Page, useTitle } from "../ui";
import { num, t, unit } from "../words";
import { useLoad } from "./results";

/** The best at playing online, in one list, and in it whoever looks at it, with an account or without: their own line stays in view, however far down they are. */
export function Ranking() {
  useTitle(t.tabTop);
  const who = useWho(), { got, failed, load } = useLoad<Rung[]>(ranking, who?.id);
  return (
    <Page title={t.tabTop} lead={got?.length === 1 && !got[0]!.name ? t.noRanking : t.rankingLead}>
      {failed && <p class="error" role="alert">{failed} <button type="button" class="link" onClick={load}>{t.again}</button></p>}
      {got ? (
        <ol class="rows ranking">
          {got.map(({ place, name, points, me }) => (
            <Row key={me ? "me" : `${place} ${name}`} place={place} name={name || t.you} me={me} note={!me ? undefined : name ? t.you : <>{t.rankOnlyYou} <a class="link" href="/account">{who ? t.change : t.signIn}</a></>}>
              {num(points)}<small>{unit(points, "point")}</small>
            </Row>
          ))}
        </ol>
      ) : !failed && <Loading />}
    </Page>
  );
}
