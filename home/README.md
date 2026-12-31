# versete-biblice.ro

The page with the four apps: files only, no build, in Romanian and English. It takes just `versete-biblice.ro/` and `versete-biblice.ro/home/*`; every other address there is the API, whose code is [radio-crestin/versete-biblice.ro](https://github.com/radio-crestin/versete-biblice.ro).

```sh
bunx vite home/public          # on your machine; a change shows by itself
bunx wrangler dev --config home/wrangler.jsonc   # the same as Cloudflare serves it, with its headers
bun test home
bun home/deploy.ts            # online; it checks that the API answers as before
bun home/deploy.ts --remove   # the way back: the address opens the API's documentation again
```

**A limit:** Cloudflare's routes don't match a query, so `versete-biblice.ro/?fbclid=…` (a link opened from Facebook) still opens the API's documentation.

`home/inter.woff2` is [Inter](https://rsms.me/inter/) 4.1 (SIL Open Font License), cut down to Latin and Romanian letters. The pictures are the apps' own: `concurs-*.webp` a live game on concurs.versete-biblice.ro, `api.webp` the API's documentation, `capitol.webp` (and `icon.png`, the browser tab's) the cover of the WhatsApp group. The verse is one the daily verse group's source gave (28 December 2026). `og.png` is a picture of the page, for shared links. The user wants no crosses in any of them.
