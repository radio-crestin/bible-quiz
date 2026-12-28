import { expect, test } from "bun:test";

const html = await Bun.file(`${import.meta.dir}/public/index.html`).text();
const config = await Bun.file(`${import.meta.dir}/wrangler.jsonc`).text();

test("the four apps, in order, each with its picture, a name, a line and its own link", () => {
  const apps = [...html.matchAll(/<li\b[^>]*>[\s\S]*?<\/li>/g)].map(([app]) => app);
  expect(apps.map((app) => app.match(/<a href="([^"]+)"/)![1])).toEqual([
    "https://concurs.versete-biblice.ro/",
    "https://chat.whatsapp.com/BttyyX1UJtOAyPPzlaA2oz",
    "https://chat.whatsapp.com/H7p1WUxtWzT7mA7WUYeDal",
    "https://versete-biblice.ro/api/docs",
  ]);
  for (const app of apps) for (const part of ['class="shot ', "<h2>", "<p>", 'class="go"']) expect(app).toContain(part);
});

test("the page takes no address of the API", () => {
  expect([...config.matchAll(/"pattern": "([^"]+)"/g)].map((m) => m[1])).toEqual(["versete-biblice.ro/", "versete-biblice.ro/home/*"]);
});

test("every file it asks for is there, under /home/", async () => {
  const files = [...html.matchAll(/(?:src|href)="(?!https:)([^"]+)"|content="https:\/\/versete-biblice\.ro\/([^"]+)"/g)].map((m) => m[1] ?? m[2]!);
  expect(files.length).toBeGreaterThan(5);
  for (const file of files) {
    expect(file).toStartWith("home/");
    expect(await Bun.file(`${import.meta.dir}/public/${file}`).exists()).toBe(true);
  }
});

test("every Romanian text has its English one", () => {
  const count = (language: string) => html.match(new RegExp(`class="${language}"`, "g"))!.length;
  expect(count("ro")).toBe(count("en"));
});
