/** A copy of the site as it runs online, on this machine: the same image, PostgreSQL and limits (the servers' folder has them), all the ready quizzes, and nothing of the live site's data. It needs Docker. */
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

/** What our servers give the site and its database. */
export const LIMITS = { site: { cpus: 2, memory: "1536m" }, database: { cpus: 1, memory: "512m" } };
export const ORIGIN = "https://quiz.test"; // a name that leads nowhere: what asks for it goes to the copy, or fails
const POSTGRES = "postgres:18-alpine";
const NAME = `quiz-load-${process.pid}`, FILLED = "quiz-load-filled";
const [SITE, DATABASE, PREPARE] = [`${NAME}-site`, `${NAME}-database`, `${NAME}-prepare`];

async function docker(...args: string[]): Promise<string> {
  const run = Bun.spawn(["docker", ...args], { stdout: "pipe", stderr: "pipe" });
  const [out, wrong, code] = await Promise.all([new Response(run.stdout).text(), new Response(run.stderr).text(), run.exited]);
  if (code) throw new Error(`docker ${args.slice(0, 2).join(" ")}: ${wrong.trim() || out.trim()}`);
  return out.trim();
}

/** Docker without root has its containers' network out of this machine's reach: there it is through ports of 127.0.0.1. */
const rootless = async () => (await docker("info", "-f", "{{.SecurityOptions}}")).includes("rootless");
/** Ports that nobody has here. Such a Docker, asked to choose, may take one that another program has. */
const freePorts = (count: number) => {
  const all = Array.from({ length: count }, () => Bun.listen({ hostname: "127.0.0.1", port: 0, socket: { data() {} } }));
  return all.map((one) => (one.stop(true), one.port));
};
/** Where the kernel counts what a container uses. */
const counted = (id: string) => ["system.slice", `user.slice/user-${process.getuid!()}.slice/user@${process.getuid!()}.service/user.slice`].map((slice) => `/sys/fs/cgroup/${slice}/docker-${id}.scope`).find((folder) => existsSync(folder)) ?? "";

export interface Use { seconds: number; cpu: number; cpuMost: number; memoryMost: number; heldUp: number }

export class Copy {
  /** Where the site and its numbers are: containers on a network of their own, which only this machine reaches. */
  at = "";
  private numbersAt = "";
  private readonly folders = new Map<string, string>();
  private ports: number[] | null = null;

  /** `questions`: how many each game has, 0 for whole quizzes. `profile`: a folder for what the processor did, as Bun writes it when the site stops. */
  static async start(image?: string, questions = 0, profile?: string): Promise<Copy> {
    const copy = new Copy();
    if (await rootless()) copy.ports = freePorts(2);
    try {
      if (!image) {
        console.log("Building the site's image…");
        await docker("build", "-q", "-t", (image = "quiz-load"), `${import.meta.dir}/../..`);
      }
      await docker("network", "create", NAME);
      const settings = { DATABASE_URL: `postgres://postgres:local@${DATABASE}:5432/postgres`, BETTER_AUTH_SECRET: "only-for-the-load-test-0123456789abcdef", HOSTS: new URL(ORIGIN).host, BEHIND_PROXY: "1", PORT: "8080", METRICS_PORT: "9090", MAIL_FROM: "", SOURCE: "", MOVED_FROM: "" };
      const site = ["--network", NAME, "--read-only", "--tmpfs", "/tmp", ...Object.entries(settings).flatMap(([k, v]) => ["-e", `${k}=${v}`]), image];
      const kept = `${FILLED}:${questions}-${(await docker("inspect", "-f", "{{.Id}}", image)).replace("sha256:", "").slice(0, 12)}`;
      if (!(await docker("images", "-q", kept))) await copy.fill(kept, site, questions);
      await docker("run", "--rm", "-v", `${DATABASE}:/to`, kept, "cp", "-a", "/filled/.", "/to/");
      const limits = ({ cpus, memory }: { cpus: number; memory: string }) => ["--cpus", String(cpus), "--memory", memory, "--memory-swap", memory];
      await copy.database(["-v", `${DATABASE}:/var/lib/postgresql`, ...limits(LIMITS.database)]);
      await docker("run", "-d", "--name", SITE, ...(copy.ports ? ["-p", `127.0.0.1:${copy.ports[0]}:8080`, "-p", `127.0.0.1:${copy.ports[1]}:9090`] : []), ...limits(LIMITS.site), ...(profile ? ["-v", `${resolve(profile)}:/profile`, "--user", copy.ports ? "0" : `${process.getuid!()}`] : []), ...site, ...(profile ? ["--cpu-prof", "--cpu-prof-md", "--cpu-prof-dir=/profile", "src/server.ts"] : []));
      await copy.up();
      return copy;
    } catch (error) {
      await Copy.remove();
      throw error;
    }
  }

  private async database(more: string[]) {
    await docker("run", "-d", "--name", DATABASE, "--network", NAME, ...more, "-e", "POSTGRES_PASSWORD=local", "-e", "POSTGRES_INITDB_ARGS=--encoding=UTF8 --locale=C", POSTGRES);
    for (const end = Date.now() + 60_000; !(await docker("exec", DATABASE, "pg_isready", "-h", DATABASE, "-U", "postgres").then(() => true, () => false)); await Bun.sleep(200))
      if (Date.now() > end) throw new Error("PostgreSQL did not start");
  }

  /** The database with all the ready quizzes, made once for each version and kept as an image: that is the slow part, and not what is measured. The image is there only once it is whole. */
  private async fill(kept: string, site: string[], questions: number) {
    console.log("Filling the database, once for this version…");
    const old = (await docker("images", "--format", "{{.Repository}}:{{.Tag}}", FILLED)).split("\n").filter((name) => name.startsWith(`${FILLED}:${questions}-`));
    for (const name of old.slice(2)) await docker("rmi", name).catch(() => {}); // the newest come first
    await this.database(["-e", "PGDATA=/filled/18/docker"]);
    console.log(await docker("run", "--rm", "--name", PREPARE, ...site, "src/prepare.ts"));
    // Shorter ones beside the real ones, so that a game is over in a minute or so: src/worker/shelf.ts has the columns.
    if (questions) await this.sql(`INSERT INTO quiz (id, public, position, questions, data, created_at, updated_at)
      SELECT 'load-' || id, 1, 9000, ${questions}, (data::jsonb || jsonb_build_object('slides', (SELECT jsonb_agg(slide) FROM (SELECT slide FROM jsonb_array_elements(data::jsonb -> 'slides') slide WHERE slide ->> 'type' = 'question' LIMIT ${questions}) few)))::text, 1, 1
      FROM (SELECT * FROM quiz WHERE questions >= 10 ORDER BY position LIMIT 150) whole`);
    await this.sql("VACUUM ANALYZE"); // as a database that has been up for a while
    await docker("stop", "-t", "30", DATABASE);
    await docker("commit", DATABASE, kept);
    await docker("rm", "-v", DATABASE);
  }

  /** Until it answers. A container that starts again may have another address. */
  private async up() {
    for (const end = Date.now() + 60_000; ; await Bun.sleep(50)) {
      if (Date.now() > end) throw new Error(`The site did not start: ${await docker("logs", "--tail", "30", SITE)}`);
      const [ip, ...ids] = (await docker("inspect", "-f", `{{(index .NetworkSettings.Networks "${NAME}").IPAddress}} {{.Id}}`, SITE)).split(" ");
      if (!ip) continue;
      const [pages, numbers] = this.ports ? this.ports.map((port) => `127.0.0.1:${port}`) : [`${ip}:8080`, `${ip}:9090`];
      [this.at, this.numbersAt] = [`http://${pages}`, `http://${numbers}/metrics`];
      if (!(await fetch(`${this.at}/readyz`, { signal: AbortSignal.timeout(2000) }).then((r) => r.ok, () => false))) continue;
      this.folders.set("site", counted(ids[0]!));
      this.folders.set("database", counted(await docker("inspect", "-f", "{{.Id}}", DATABASE)));
      return;
    }
  }

  /** As when a new version goes online: it saves, stops and starts again. Gives the seconds nobody was there. */
  async restart(): Promise<number> {
    const from = Date.now();
    await docker("restart", "-t", "30", SITE);
    await this.up();
    return (Date.now() - from) / 1000;
  }

  /** Stopped as Kubernetes does it. */
  async halt() {
    await docker("stop", "-t", "30", SITE);
  }

  async numbers(): Promise<Record<string, number>> {
    const text = await (await fetch(this.numbersAt)).text();
    return Object.fromEntries(text.split("\n").filter((l) => l && !l.startsWith("#")).map((l) => [l.slice(0, l.lastIndexOf(" ")), Number(l.slice(l.lastIndexOf(" ") + 1))]));
  }

  async stopped(): Promise<string | null> {
    const [state, killed] = (await docker("inspect", "-f", "{{.State.Status}} {{.State.OOMKilled}}", SITE)).split(" ");
    return state === "running" ? null : killed === "true" ? "out of memory" : state!;
  }

  /** What the two use from now on, looked at each second as the kernel counts it, until `end` is called. */
  watch(): { end(): Promise<Record<"site" | "database", Use> & { lag: number }> } {
    const read = (who: string) => {
      try {
        const folder = this.folders.get(who)!;
        const cpu = Object.fromEntries(readFileSync(`${folder}/cpu.stat`, "utf8").trim().split("\n").map((l) => l.split(" ")));
        // As Kubernetes counts it: without the files that the kernel may forget at any time.
        const files = Number(/^inactive_file (\d+)$/m.exec(readFileSync(`${folder}/memory.stat`, "utf8"))![1]);
        return { cpu: Number(cpu.usage_usec) / 1e6, heldUp: Number(cpu.throttled_usec ?? 0) / 1e6, memory: (Number(readFileSync(`${folder}/memory.current`, "utf8")) - files) / 1e6 };
      } catch {
        return null; // it is between two starts
      }
    };
    const both = (["site", "database"] as const).map((who) => ({ who, last: read(who), use: { seconds: 0, cpu: 0, cpuMost: 0, memoryMost: 0, heldUp: 0 } }));
    let at = performance.now(), lag = 0;
    const look = async () => {
      const now = performance.now(), seconds = (now - at) / 1000;
      at = now;
      for (const one of both) {
        const next = read(one.who), used = next && one.last && next.cpu >= one.last.cpu ? next.cpu - one.last.cpu : 0;
        if (next) {
          one.use.cpu += used;
          one.use.seconds += seconds;
          one.use.cpuMost = Math.max(one.use.cpuMost, used / seconds);
          one.use.memoryMost = Math.max(one.use.memoryMost, next.memory);
          if (one.last && next.heldUp > one.last.heldUp) one.use.heldUp += next.heldUp - one.last.heldUp;
        }
        one.last = next;
      }
      lag = Math.max(lag, (await this.numbers().catch(() => ({}) as Record<string, number>)).event_loop_lag_max_seconds ?? 0);
    };
    const timer = setInterval(() => void look(), 1000);
    return {
      end: async () => {
        clearInterval(timer);
        await look();
        return { ...(Object.fromEntries(both.map(({ who, use }) => [who, use])) as Record<"site" | "database", Use>), lag: Math.round(lag * 1000) };
      },
    };
  }

  async sql(query: string) {
    return docker("exec", DATABASE, "psql", "-U", "postgres", "-Atc", query);
  }

  async logs() {
    const run = Bun.spawn(["docker", "logs", SITE], { stdout: "pipe", stderr: "pipe" });
    return (await new Response(run.stderr).text()).trim();
  }

  /** All that this run started, however far it came. */
  static async remove() {
    await docker("rm", "-f", "-v", SITE, PREPARE, DATABASE).catch(() => {});
    await docker("volume", "rm", DATABASE).catch(() => {});
    await docker("network", "rm", NAME).catch(() => {});
  }
}
