# D&D Beyond proxy setup (once)

The board reads D&D Beyond characters through a small Cloudflare Worker,
because D&D Beyond doesn't let other websites read its data from a browser.
The free Cloudflare plan is enough (100,000 requests a day).

1. Create a free account at https://dash.cloudflare.com/sign-up.
2. From the repo root, log in and deploy:

   ```bash
   npx wrangler login
   ```

   ```bash
   npx wrangler deploy --config workers/ddb-proxy/wrangler.toml
   ```

3. Wrangler prints a URL like `https://ddb-proxy.<your-account>.workers.dev`.
   Put it in `js/config.js` as `ddbProxyUrl`, commit and push.
4. Check it from a terminal (use a real public character id):

   ```bash
   curl -s -o /dev/null -w "%{http_code}\n" -H "Origin: https://kenkoshaw.github.io" https://ddb-proxy.<your-account>.workers.dev/character/<character-id>
   ```

   Expected: `200`.

If the site moves to a new address, add it to `ALLOWED_ORIGINS` in
`workers/ddb-proxy/worker.js` and deploy again.
