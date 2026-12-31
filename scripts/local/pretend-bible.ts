/** Stands in for versete-biblice.ro in tests: as many verses as there are, 500 at once at most, with made-up words and none of the translation's. */
import { BOOKS, chaptersIn } from "../../src/shared/bible";
import { readEnglish } from "../../src/worker/chapters";

const slug = (name: string) => name.toLowerCase().replace("song of songs", "song of solomon").replaceAll(" ", "-");
export const pretendBible = (port = 0) => Bun.serve({
  port, hostname: "127.0.0.1",
  async fetch(request) {
    const asked = Object.fromEntries(new URL(request.url).searchParams) as Record<string, string>, book = BOOKS.findIndex(([, en]) => slug(en) === asked.book), from = Number(asked.chapter), to = Number(asked.endChapter ?? from);
    if (book < 0 || !from || to > chaptersIn(book)) return Response.json({ success: false }, { status: 404 });
    const all = await readEnglish(), verses = [];
    for (let chapter = from; chapter <= to; chapter++) for (let verse = 1; verse <= all.get(`${book + 1} ${chapter}`)!.length; verse++) verses.push({ chapter, verse, text: `Cuvintele versetului ${verse} din capitolul ${chapter}, cartea ${BOOKS[book]![0]}` });
    return Response.json({ success: true, verses: verses.slice(0, 500) });
  },
});
