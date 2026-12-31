/**
 * Stands in on this machine for Telnyx, which sends the site's emails: takes them, sends them nowhere and shows them, the newest first.
 * And for PostHog, which counts the steps people take on it: /steps shows what would be sent there.
 * `bun run dev` starts it, unless .local/secrets has a TELNYX_API_KEY; the tests read its /mails.
 */
export interface Taken { key: string; from: string; from_name: string; to: string[]; subject: string; text_body: string; html_body: string; at: number }

export interface Counted { event: string; distinct_id: string; timestamp: string; properties: Record<string, unknown> }

export function mailbox(port: number) {
  const steps: Counted[] = [];
  const mails: Taken[] = [];
  const safe = (text: string) => text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
  return Bun.serve({
    hostname: "127.0.0.1",
    port,
    routes: {
      "/email_messages": {
        POST: async (request) => {
          if (request.headers.get("authorization") !== "Bearer local") return Response.json({ errors: [{ code: "10009" }] }, { status: 401 });
          const key = request.headers.get("idempotency-key") ?? "";
          const mail = await request.json() as Omit<Taken, "key" | "at">;
          if (!mail.from || !mail.to?.length || !mail.subject || !mail.text_body) return Response.json({ errors: [{ code: "10015" }] }, { status: 422 });
          if (!mails.some((m) => m.key === key)) mails.unshift({ ...mail, key, at: Date.now() });
          return Response.json({ data: { id: key, status: "queued" } }, { status: 202 });
        },
      },
      "/mails": () => Response.json(mails),
      "/batch/": {
        POST: async (request) => {
          steps.push(...(await request.json() as { batch: Counted[] }).batch);
          return Response.json({ status: "Ok" });
        },
      },
      "/steps": () => Response.json(steps),
      "/": () => new Response(
        `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta http-equiv="refresh" content="5"><title>Emails</title>
<body style="max-width:640px;margin:0 auto;padding:16px;font:16px/1.5 system-ui"><h1 style="font-size:20px">Emails sent by this copy of the site</h1>${mails.length ? "" : "<p>None yet.</p>"}${mails
          .map((m) => `<details ${m === mails[0] ? "open" : ""} style="margin:16px 0"><summary><b>${safe(m.subject)}</b><br>${safe(m.from_name)} &lt;${safe(m.from)}&gt; → ${safe(m.to.join(", "))}</summary><iframe title="${safe(m.subject)}" srcdoc="${safe(m.html_body.replace("<head>", '<head><base target="_blank">'))}" style="width:100%;height:470px;border:1px solid #ccc;margin-top:8px"></iframe></details>`)
          .join("")}`,
        { headers: { "content-type": "text/html; charset=utf-8" } },
      ),
    },
  });
}
