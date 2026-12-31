// bun trial/trial.ts <folder with src> <label> <tries> [effort places,fits] — real requests
import { SETTINGS } from "../src/settings";
const [dir, label, tries = "3", efforts, only] = process.argv.slice(2);
const { choose } = await import(`${dir}/src/worker/choose.ts`), { Database } = await import(`${dir}/src/host/db.ts`);
const WISHES = ["sfârșit de an", "sfarsit de an", "end of the year", "Anul Nou, pentru copii", "nuntă", "cum să treci peste frică", "recunoștință și mulțumire", "Tihic", "măslini", "5 despre Rut, 5 despre Estera și 5 despre Debora", "Moise, pentru copii", "20 de întrebări grele despre Pavel", "15 întrebări despre Moise", "Harvest and thanksgiving", "10 easy questions about animals", "Joseph forgives his brothers", "fotbal"].filter((w) => !only || new RegExp(only).test(w));
const { AsyncLocalStorage } = await import("node:async_hooks"); const here = new AsyncLocalStorage<any>();
const real = globalThis.fetch, [places, fits] = efforts?.split(",") ?? [];
globalThis.fetch = (async (url: any, init: any) => {
  const run = here.getStore(); if (!run) return real(url, init);
  const body = JSON.parse(init.body); const name = body.response_format.json_schema.name;
  if (efforts) body.reasoning = { ...body.reasoning, effort: name === "places" ? places : fits }; body.usage = { include: true };
  const t = performance.now(), answer = await real(url, { ...init, body: JSON.stringify(body) }), said: any = await answer.json();
  run.calls.push({ name, ms: Math.round(performance.now() - t), in: said.usage?.prompt_tokens, out: said.usage?.completion_tokens, thought: said.usage?.completion_tokens_details?.reasoning_tokens, cost: (said.usage?.prompt_tokens ?? 0) * 1e-7 + (said.usage?.completion_tokens ?? 0) * 5e-7, said: said.choices?.[0]?.message?.content, error: said.error });
  return Response.json(said, { status: answer.status });
}) as any;
const env = { ...SETTINGS, OPENROUTER_URL: process.env.OPENROUTER_URL ?? SETTINGS.OPENROUTER_URL, OPENROUTER_API_KEY: process.env.OPENROUTER_API_KEY, DB: new Database("postgres://postgres:local@127.0.0.1:20015/postgres"), BETTER_AUTH_SECRET: "x" };
const jobs = Array.from({ length: Number(tries) }, () => WISHES).flat(), runs: any[] = [];
await Promise.all(Array.from({ length: 5 }, async () => { for (let wish; (wish = jobs.shift()); ) { const run: any = { wish, calls: [], steps: [] }; const t = performance.now();
  await here.run(run, async () => { try { const c = await choose(env, wish, [], (s: string) => run.steps.push([s, Math.round(performance.now() - t)])); run.wanted = c.wanted; run.title = c.title.ro; run.questions = c.questions.map((q: any) => `${q.text.ro} [${q.options.filter((o: any) => o.correct).map((o: any) => o.text.ro).join(" | ")}] ${q.reference?.ro ?? ""}`); } catch (e: any) { run.failed = e.fault ?? e.message; } });
  run.ms = Math.round(performance.now() - t); runs.push(run); } }));
await Bun.write(`trial/out-${label}.json`, JSON.stringify(runs, null, 1));
const mid = (l: number[]) => l.toSorted((a, b) => a - b)[Math.floor(l.length / 2)] ?? 0, sum = (l: number[]) => l.reduce((a, b) => a + b, 0);
for (const wish of WISHES) { const r = runs.filter((x) => x.wish === wish), all = r.map((x) => [sum(x.calls.map((c: any) => c.in ?? 0)), sum(x.calls.map((c: any) => c.out ?? 0)), sum(x.calls.map((c: any) => c.cost ?? 0)) * 1e5]);
  const sent = mid(r.map((x) => x.calls.length)); void sent; console.log(`${wish.padEnd(50)} ms ${r.map((x) => x.ms).join("/")}  n ${r.map((x) => x.failed ?? x.questions.length).join("/")} of ${r[0]?.wanted}  in ${mid(all.map((a) => a[0]!))} out ${mid(all.map((a) => a[1]!))} cost ${(mid(all.map((a) => a[2]!)) / 1000).toFixed(3)}c`); }
console.log("median ms", mid(runs.map((r) => r.ms)), "slowest", Math.max(...runs.map((r) => r.ms)), "requests", sum(runs.map((r) => r.calls.length)), "cost $", sum(runs.flatMap((r) => r.calls.map((c: any) => c.cost ?? 0))).toFixed(4), "tokens in/out per run", Math.round(sum(runs.flatMap((r) => r.calls.map((c: any) => c.in ?? 0))) / runs.length), Math.round(sum(runs.flatMap((r) => r.calls.map((c: any) => c.out ?? 0))) / runs.length)); await env.DB.close();

const cut = (t: string, n: number) => (t.length > n ? `${t.slice(0, n)}…` : t);
if (process.argv.includes("print")) for (const r of runs.toSorted((a, b) => (a.wish < b.wish ? -1 : 1))) console.log(`\n## ${r.wish} | ${r.title} | ${r.ms} ms ${JSON.stringify(r.steps)}${r.failed ? ` FAILED ${r.failed}` : ""}\n${r.calls.map((c: any) => `${c.name} ${c.ms}ms in ${c.in} out ${c.out} thought ${c.thought} ${c.error ? JSON.stringify(c.error).slice(0, 300) : c.name === "fits" ? "" : cut(String(c.said).replace(/"/g, "").replace(/searches:|kind:any,?/g, ""), 420)}`).join("\n")}\n${(r.questions ?? []).map((q: string) => `- ${q.replace(/^(.{70}).*? \[/, "$1… [").replace(/\[(.{40}).*\]/, "[$1…]")}`).join("\n")}`);
process.exit(0);
