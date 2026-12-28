# versete-biblice.ro

The page with the four apps: files only, no build, in Romanian and English. It takes just `versete-biblice.ro/` and `versete-biblice.ro/home/*`; every other address there is the API, whose code is [radio-crestin/versete-biblice.ro](https://github.com/radio-crestin/versete-biblice.ro).

```sh
bunx wrangler dev --config home/wrangler.jsonc   # on your machine
bun test home
bun home/deploy.ts            # online; it checks that the API answers as before
bun home/deploy.ts --remove   # the way back: the address opens the API's documentation again
```

**A limit:** Cloudflare's routes don't match a query, so `versete-biblice.ro/?fbclid=…` (a link opened from Facebook) still opens the API's documentation.

`home/inter.woff2` is [Inter](https://rsms.me/inter/) 4.1 (SIL Open Font License), cut down to Latin and Romanian letters. The icons are pictures made with Codex as one set; the quiz's follows the app's own icon. `home/icon.png` is the browser tab's, `home/og.png` a picture of the page for shared links.
