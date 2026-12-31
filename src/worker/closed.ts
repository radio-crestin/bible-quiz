const PAGE = `<!doctype html><html lang="ro"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta http-equiv="refresh" content="20"><meta name="robots" content="noindex"><title>Revenim în câteva minute</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#4925ac;color:#fff;font:500 20px/1.5 system-ui,sans-serif;text-align:center}main{padding:24px;max-width:480px}h1{font-size:34px;line-height:1.2;margin:0 0 12px}p{margin:0 0 28px;color:#dcd2ff}p:last-child{margin:0}</style></head>
<body><main><h1>Revenim în câteva minute</h1><p>Mutăm site-ul pe servere noi. Pagina se reîncarcă automat când terminăm.</p><h1 lang="en">Back in a few minutes</h1><p lang="en">We are moving the site to new servers. This page reloads automatically when we're done.</p></main></body></html>`;

/** While the site moves: nothing is read or written, and whoever is here comes back by themselves. */
export const closed = (request: Request): Response => {
  const headers = { "retry-after": "60", "cache-control": "no-store" };
  if (/^\/(api|-|mcp|\.well-known)(\/|$)/.test(new URL(request.url).pathname)) return Response.json({ error: "server" }, { status: 503, headers });
  return new Response(PAGE, { status: 503, headers: { ...headers, "content-type": "text/html; charset=utf-8" } });
};
