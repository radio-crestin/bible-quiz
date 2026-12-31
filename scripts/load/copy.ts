/** A copy of the site as it runs online, on this machine: the same image, PostgreSQL and limits (the servers' folder has them), all the ready quizzes, and nothing of the live site's data. It needs Docker. */
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

/** What our servers give the site and its database. */
export const LIMITS = { site: { cpus: 2, memory: "1536m" }, database: { cpus: 1, memory: "512m" }, redis: { cpus: 1, memory: "256m" } };
export const ORIGIN = "https://quiz.test"; // a name that leads nowhere: what asks for it goes to the copy, or fails
const POSTGRES = "postgres:18-alpine", REDIS_IMAGE = "redis:8-alpine";
/** As online: nothing on a disk, when it is full what nobody asked for the longest goes, and a copy that listens slowly is given time. */
const REDIS_SAYS = ["redis-server", "--save", "", "--maxmemory", "100mb", "--maxmemory-policy", "allkeys-lru", "--client-output-buffer-limit", "pubsub 64mb 32mb 60", "--tcp-keepalive", "10"];
const PROFILED = ["--cpu-prof", "--cpu-prof-md", "--cpu-prof-dir=/profile", "src/server.ts"];
const NAME = `quiz-load-${process.pid}`, FILLED = "quiz-load-filled";
const [DATABASE, PREPARE, REDIS] = [`${NAME}-database`, `${NAME}-prepare`, `${NAME}-redis`];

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

/** One copy of the site: its container, where it and its numbers are, and where the kernel counts what it uses. */
interface One { name: string; at: string; numbersAt: string; folder: string; ports: number[] | null }
export interface Use { seconds: number; cpu: number; cpuMost: number; memoryMost: number; heldUp: number }

export class Copy {
  /** The copies of the site that are there: containers on a network of their own, which only this machine reaches. */
  private sites: One[] = [];
  private readonly folders = new Map<string, string>();
  private rootless = false;
  private made = 0;
  private more: string[] = [];
  /** What stopped copies had written down as errors. */
  private said = "";

  /** `questions`: how many each game has, 0 for whole quizzes. `profile`: a folder for what the processor did, as Bun writes it when the site stops. */
  static async start(image?: string, questions = 0, profile?: string, copies = 1): Promise<Copy> {
    const copy = new Copy();
    copy.rootless = await rootless();
    try {
      if (!image) {
        console.log("Building the site's image…");
        await docker("build", "-q", "-t", (image = "quiz-load"), `${import.meta.dir}/../..`);
      }
      await docker("network", "create", NAME);
      const settings = { DATABASE_URL: `postgres://postgres:local@${DATABASE}:5432/postgres`, BETTER_AUTH_SECRET: "only-for-the-load-test-0123456789abcdef", HOSTS: new URL(ORIGIN).host, BEHIND_PROXY: "1", PORT: "8080", METRICS_PORT: "9090", MAIL_FROM: "", SOURCE: "", MOVED_FROM: "", ...(copies > 1 && { REDIS_URL: `redis://${REDIS}:6379` }) };
      const site = ["--network", NAME, "--read-only", "--tmpfs", "/tmp", ...Object.entries(settings).flatMap(([k, v]) => ["-e", `${k}=${v}`]), image];
      const kept = `${FILLED}:${questions}-${(await docker("inspect", "-f", "{{.Id}}", image)).replace("sha256:", "").slice(0, 12)}`;
      if (!(await docker("images", "-q", kept))) await copy.fill(kept, site, questions);
      await docker("run", "--rm", "-v", `${DATABASE}:/to`, kept, "cp", "-a", "/filled/.", "/to/");
      const limits = ({ cpus, memory }: { cpus: number; memory: string }) => ["--cpus", String(cpus), "--memory", memory, "--memory-swap", memory];
      await copy.database(["-v", `${DATABASE}:/var/lib/postgresql`, ...limits(LIMITS.database)]);
      if (copies > 1) {
        await docker("run", "-d", "--name", REDIS, "--network", NAME, ...limits(LIMITS.redis), REDIS_IMAGE, ...REDIS_SAYS);
        copy.folders.set("redis", counted(await docker("inspect", "-f", "{{.Id}}", REDIS)));
      }
      copy.folders.set("database", counted(await docker("inspect", "-f", "{{.Id}}", DATABASE)));
      copy.more = [...limits(LIMITS.site), ...(profile ? ["-v", `${resolve(profile)}:/profile`, "--user", copy.rootless ? "0" : `${process.getuid!()}`] : []), ...site, ...(profile ? PROFILED : [])];
      for (let i = 0; i < copies; i++) await copy.another();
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

  /** One more copy of the site, once it answers. */
  private async another(): Promise<One> {
    const ports = this.rootless ? freePorts(2) : null, one: One = { name: `${NAME}-site-${++this.made}`, at: "", numbersAt: "", folder: "", ports };
    await docker("run", "-d", "--name", one.name, ...(ports ? ["-p", `127.0.0.1:${ports[0]}:8080`, "-p", `127.0.0.1:${ports[1]}:9090`] : []), ...this.more);
    await this.up(one);
    this.sites.push(one);
    return one;
  }

  /** Until it answers. A container that starts again may have another address. */
  private async up(one: One) {
    for (const end = Date.now() + 60_000; ; await Bun.sleep(50)) {
      if (Date.now() > end) throw new Error(`The site did not start: ${await docker("logs", "--tail", "30", one.name)}`);
      const [ip, ...ids] = (await docker("inspect", "-f", `{{(index .NetworkSettings.Networks "${NAME}").IPAddress}} {{.Id}}`, one.name)).split(" ");
      if (!ip) continue;
      const [pages, numbers] = one.ports ? one.ports.map((port) => `127.0.0.1:${port}`) : [`${ip}:8080`, `${ip}:9090`];
      [one.at, one.numbersAt] = [`http://${pages}`, `http://${numbers}/metrics`];
      if (!(await fetch(`${one.at}/readyz`, { signal: AbortSignal.timeout(2000) }).then((r) => r.ok, () => false))) continue;
      one.folder = counted(ids[0]!);
      return;
    }
  }

  /** Where the site is: whoever comes takes one of these. */
  get all() { return this.sites.map((one) => one.at); }
  get at() { return this.sites[0]!.at; }

  /** As when a new version goes online. The only copy saves, stops and starts again. Of several each is replaced: a new one comes, then an old one goes. `tell`: where the site is changed. Gives the seconds nobody was there. */
  async restart(tell: () => void): Promise<number> {
    if (this.sites.length > 1) {
      for (const old of [...this.sites]) {
        await this.another();
        this.sites = this.sites.filter((one) => one !== old);
        const stopping = docker("stop", "-t", "30", old.name);
        await Bun.sleep(500); // whoever leads people to the copies hears of it a moment later
        tell();
        await stopping;
        this.said += await this.errorsOf(old.name);
      }
      return 0;
    }
    const [one] = this.sites, from = Date.now();
    await docker("restart", "-t", "30", one!.name);
    await this.up(one!);
    tell();
    return (Date.now() - from) / 1000;
  }

  /** One copy is gone without a word, as when its server fails, and people are led to it for two seconds more. Another one comes in its place. */
  async kill(tell: () => void) {
    const [gone] = this.sites.splice(0, 1);
    await docker("kill", gone!.name);
    await Bun.sleep(2000);
    tell();
    this.said += await this.errorsOf(gone!.name);
    await this.another();
    tell();
  }

  /** Redis ends without a word, and comes back empty. */
  async redisGoes() { await docker("kill", REDIS); }
  async redisComes() { await docker("start", REDIS); }
  /** Fills Redis past what it may keep, with what nobody asks for. `policy`: what it then does. Gives what it says of itself. */
  async redisFull(policy: "allkeys-lru" | "noeviction") {
    const says = (...args: string[]) => docker("exec", REDIS, "redis-cli", ...args);
    await says("config", "set", "maxmemory-policy", policy);
    await says("eval", "local x = string.rep('x', 1000) for i = 1, 150000 do if type(redis.pcall('set', KEYS[1] .. i, x)) == 'table' and redis.pcall('exists', KEYS[1] .. i) == 0 then return i end end return 0", "1", `fill:${Date.now()}:`);
    const about = Object.fromEntries((await says("info", "all")).split(/\r?\n/).map((l) => l.split(":") as [string, string]));
    return `${policy}: ${Math.round(Number(about.used_memory) / 1e6)} MB of ${Math.round(Number(about.maxmemory) / 1e6)}, ${about.evicted_keys} keys thrown away, writes refused: ${/count=(\d+)/.exec(about.errorstat_OOM ?? "")?.[1] ?? 0}`;
  }

  /** Stopped as Kubernetes does it. */
  async halt() {
    await Promise.all(this.sites.map((one) => docker("stop", "-t", "30", one.name)));
  }

  /** Of every copy. */
  async numbers(): Promise<Record<string, number>[]> {
    return Promise.all(this.sites.map(async (one) => {
      const text = await (await fetch(one.numbersAt, { signal: AbortSignal.timeout(3000) })).text();
      return Object.fromEntries(text.split("\n").filter((l) => l && !l.startsWith("#")).map((l) => [l.slice(0, l.lastIndexOf(" ")), Number(l.slice(l.lastIndexOf(" ") + 1))]));
    }));
  }

  async stopped(): Promise<string | null> {
    for (const { name } of this.sites) {
      const [state, killed] = (await docker("inspect", "-f", "{{.State.Status}} {{.State.OOMKilled}}", name)).split(" ");
      if (state !== "running") return killed === "true" ? "out of memory" : state!;
    }
    return null;
  }

  /** What all of it takes of this machine's memory now, in MB. */
  memory(): number {
    return [...this.folders.values(), ...this.sites.map((one) => one.folder)].reduce((sum, folder) => { try { return sum + Number(readFileSync(`${folder}/memory.current`, "utf8")) / 1e6; } catch { return sum; } }, 0);
  }

  /** What each of them uses from now on, looked at each second as the kernel counts it, until `end` is called. A copy that comes in between is counted from then on. */
  watch(): { end(): Promise<{ use: Record<string, Use>; lag: number }> } {
    const read = (folder: string) => {
      try {
        const cpu = Object.fromEntries(readFileSync(`${folder}/cpu.stat`, "utf8").trim().split("\n").map((l) => l.split(" ")));
        // As Kubernetes counts it: without the files that the kernel may forget at any time.
        const files = Number(/^inactive_file (\d+)$/m.exec(readFileSync(`${folder}/memory.stat`, "utf8"))![1]);
        return { cpu: Number(cpu.usage_usec) / 1e6, heldUp: Number(cpu.throttled_usec ?? 0) / 1e6, memory: (Number(readFileSync(`${folder}/memory.current`, "utf8")) - files) / 1e6 };
      } catch {
        return null; // it is between two starts
      }
    };
    const seen = new Map<string, { last: ReturnType<typeof read>; use: Use }>();
    const every = () => [...this.sites.map((one): [string, string] => [one.name.slice(NAME.length + 1), one.folder]), ...this.folders].map(([who, folder]) => {
      if (!seen.has(who)) seen.set(who, { last: read(folder), use: { seconds: 0, cpu: 0, cpuMost: 0, memoryMost: 0, heldUp: 0 } });
      return { one: seen.get(who)!, folder };
    });
    every();
    let at = performance.now(), lag = 0;
    const look = async () => {
      const now = performance.now(), seconds = (now - at) / 1000;
      at = now;
      for (const { one, folder } of every()) {
        const next = read(folder), used = next && one.last && next.cpu >= one.last.cpu ? next.cpu - one.last.cpu : 0;
        if (next) {
          one.use.cpu += used;
          one.use.seconds += seconds;
          one.use.cpuMost = Math.max(one.use.cpuMost, used / seconds);
          one.use.memoryMost = Math.max(one.use.memoryMost, next.memory);
          if (one.last && next.heldUp > one.last.heldUp) one.use.heldUp += next.heldUp - one.last.heldUp;
        }
        one.last = next;
      }
      lag = Math.max(lag, ...(await this.numbers().catch(() => [])).map((one) => one.event_loop_lag_max_seconds ?? 0));
    };
    const timer = setInterval(() => void look(), 1000);
    return {
      end: async () => {
        clearInterval(timer);
        await look();
        return { use: Object.fromEntries([...seen].map(([who, { use }]) => [who, use])), lag: Math.round(lag * 1000) };
      },
    };
  }

  async sql(query: string) {
    return docker("exec", DATABASE, "psql", "-U", "postgres", "-Atc", query);
  }

  private async errorsOf(name: string) {
    const run = Bun.spawn(["docker", "logs", name], { stdout: "ignore", stderr: "pipe" });
    return (await new Response(run.stderr).text()).trim();
  }
  async logs() {
    return [this.said, ...(await Promise.all(this.sites.map((one) => this.errorsOf(one.name))))].filter(Boolean).join("\n");
  }

  /** All that this run started, however far it came. */
  static async remove() {
    const sites = (await docker("ps", "-aq", "--filter", `name=^${NAME}-site-`).catch(() => "")).split("\n").filter(Boolean);
    await docker("rm", "-f", "-v", ...sites, PREPARE, DATABASE, REDIS).catch(() => {});
    await docker("volume", "rm", DATABASE).catch(() => {});
    await docker("network", "rm", NAME).catch(() => {});
  }
}
