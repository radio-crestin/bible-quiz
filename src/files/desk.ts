/**
 * Takes the pieces of the files that people send, makes each ready, one video and one picture at a time, and says where each one stands.
 * On its way a file is on the disk: `in` has those that are still coming, `jobs` the whole ones, `work` the one that is being made. The finished ones go to the bucket (store.ts).
 */
import { appendFile, mkdir, readdir, rename, rm, stat, statfs, utimes } from "node:fs/promises";
import { join } from "node:path";
import { KINDS, MEDIA_ID, PIECE, type MediaKind, type Wrong, kindOf } from "../shared/media";
import { type Facts, Unfit, canMake, halt, make } from "./make";
import { type Bucket, FACTS } from "./store";

/** What the site is told of a file. `gone`: it is not here, or was never whole. */
export type Stand = { state: "coming" | "gone" } | { state: "making"; kind: MediaKind; done: number; waits: boolean } | { state: "ready"; facts: Facts } | { state: "failed"; why: Wrong; kind: MediaKind };

const KEPT_MS = 24 * 3600_000; // one that never came whole
const FREE = 1024 ** 3; // so much of the disk stays free, for what is made of the files
const TRIES = 2; // one that stops the whole program twice is not tried again

export class Desk {
  private readonly busy = new Set<string>();
  private readonly out = new Map<string, number>(); // those taken out, and when: a piece still on its way does not bring them back
  private readonly now = new Map<string, number>(); // how far each one is that is being made
  private stopped = false;
  private readonly woken = new Set<() => void>();
  private working: Promise<unknown> = Promise.resolve();

  constructor(private readonly folder: string, private readonly store: Pick<Bucket, "put" | "facts" | "drop">, private readonly work = make) {}

  private at = (part: "in" | "jobs" | "work" | "tries", name = "") => join(this.folder, part, name);

  async start() {
    for (const part of ["in", "jobs", "tries"] as const) await mkdir(this.at(part), { recursive: true });
    await rm(this.at("work"), { recursive: true, force: true });
    // A picture takes a moment: it never waits behind a long video.
    this.working = Promise.all(KINDS.map((kind) => this.loop(kind)));
  }

  private wake() {
    for (const go of this.woken) go();
    this.woken.clear();
  }

  async stop() {
    this.stopped = true;
    this.wake();
    halt();
    await this.working; // the job is still there, for the next one
  }

  /** The next piece of a file, from byte `at` of it. `by`: whose it is, as a word that says nothing of them. It says how much has come, from where the next one goes on: also after one that came twice, or half. */
  async take(id: string, size: number, at: number, piece: Uint8Array, by = "nobody"): Promise<{ at: number } | { wrong: "kind" | "size" | "busy" | "room" }> {
    if (this.out.has(id)) return { wrong: "kind" };
    if (this.busy.has(id)) return { wrong: "busy" };
    this.busy.add(id);
    try {
      const file = this.at("in", id), here = await stat(file).then((s) => s.size, () => 0);
      // Whole already, on its way or finished: nothing ever takes its place, as somebody may have seen and approved it. The job goes only once the bucket has the file, so it is always in one of the two.
      if (!here && ((await this.job(id)) || (await this.store.facts(id)) !== null)) return { at: size };
      if (at !== here) return { at: here };
      if (!piece.length || piece.length > PIECE || here + piece.length > size) return { wrong: "size" };
      if (!here && !kindOf(piece)) return { wrong: "kind" };
      const { bavail, bsize } = await statfs(this.folder);
      if (bavail * bsize < FREE) return { wrong: "room" };
      await appendFile(file, piece);
      if (here + piece.length < size) return { at: here + piece.length };
      await rename(file, this.at("jobs", `${id}.${by}.${kindOf(new Uint8Array(await Bun.file(file).slice(0, 64).arrayBuffer()))!.kind}`));
      await utimes(this.at("jobs", (await this.job(id))!), new Date(), new Date());
      this.wake();
      return { at: size };
    } finally {
      this.busy.delete(id);
    }
  }

  /** The name of its job, while it waits or is being made. */
  private job = async (id: string) => (await readdir(this.at("jobs"))).find((name) => name.startsWith(`${id}.`));

  async stands(id: string): Promise<Stand> {
    if (!MEDIA_ID.test(id)) return { state: "gone" };
    const job = await this.job(id);
    if (job) return { state: "making", kind: job.split(".")[2] as MediaKind, done: this.now.get(id) ?? 0, waits: !canMake };
    if (await Bun.file(this.at("in", id)).exists()) return { state: "coming" };
    const facts = await this.store.facts(id);
    if (!facts) return { state: "gone" };
    const known = JSON.parse(facts) as Facts | { why: Wrong; kind: MediaKind };
    return "why" in known ? { state: "failed", why: known.why, kind: known.kind } : { state: "ready", facts: known };
  }

  async drop(id: string) {
    if (!MEDIA_ID.test(id)) return;
    this.out.set(id, Date.now());
    while (this.busy.has(id)) await Bun.sleep(10); // its last piece is just being written
    const job = await this.job(id);
    for (const file of [this.at("in", id), ...(job ? [this.at("jobs", job)] : [])]) await rm(file, { force: true });
    await this.store.drop(id);
  }

  private readonly served = new Map<string, number>();
  /** The one that waits the longest, of the person whose turn was the longest ago: with many files, or slow ones, nobody holds up the others for more than one. */
  private async next(kind: MediaKind): Promise<string | undefined> {
    const names = (await readdir(this.at("jobs"))).filter((name) => name.endsWith(`.${kind}`));
    const all = await Promise.all(names.map(async (name) => ({ name, at: await stat(this.at("jobs", name)).then((s) => s.mtimeMs, () => 0) })));
    return all.sort((a, b) => this.turn(a.name) - this.turn(b.name) || a.at - b.at)[0]?.name;
  }

  private turn = (job: string) => this.served.get(job.slice(job.indexOf(".") + 1)) ?? 0;

  private async loop(kind: MediaKind) {
    let swept = 0;
    while (!this.stopped) {
      const woken = new Promise<void>((ok) => this.woken.add(ok));
      try {
        if (kind === "picture" && Date.now() - swept > KEPT_MS / 24) (swept = Date.now()), await this.sweep();
        const job = canMake ? await this.next(kind) : undefined;
        if (job) { await this.one(job); continue; }
      } catch (error) {
        if (this.stopped) break;
        console.error("files:", error); // such as a bucket that does not answer: the job is still there
        await Promise.race([woken, Bun.sleep(5000)]);
        continue;
      }
      await Promise.race([woken, Bun.sleep(60_000)]);
    }
  }

  private async one(job: string) {
    const [id = ""] = job.split("."), file = this.at("jobs", job), folder = this.at("work", id), tries = this.at("tries", id);
    this.now.set(id, 0);
    this.served.set(job.slice(job.indexOf(".") + 1), Date.now());
    try {
      const before = Number(await Bun.file(tries).text().catch(() => 0));
      await Bun.write(tries, String(before + 1));
      const known: Facts | { why: Wrong } = before >= TRIES ? { why: "kind" } : await this.work(file, folder, (done) => void this.now.set(id, done)).catch((error) => {
        if (error instanceof Unfit && !this.stopped) return { why: error.why };
        throw error;
      });
      if (!(await Bun.file(file).exists())) return; // taken out meanwhile
      if ("why" in known) await rm(folder, { recursive: true, force: true }), await mkdir(folder, { recursive: true });
      await Bun.write(join(folder, FACTS), JSON.stringify("why" in known ? { ...known, kind: job.split(".")[2] } : known));
      await this.store.put(id, folder);
      if (!(await Bun.file(file).exists())) return await this.store.drop(id); // taken out while it was on its way there
      await rm(file, { force: true });
    } finally {
      this.now.delete(id);
      await rm(folder, { recursive: true, force: true });
      await rm(tries, { force: true });
    }
  }

  private async sweep() {
    for (const [id, at] of this.out) if (Date.now() - at > KEPT_MS) this.out.delete(id);
    for (const [who, at] of this.served) if (Date.now() - at > KEPT_MS) this.served.delete(who);
    for (const name of await readdir(this.at("in"))) if (Date.now() - (await stat(this.at("in", name))).mtimeMs > KEPT_MS) await rm(this.at("in", name), { force: true });
  }
}
