// Cloudflare Worker: lets the board read public D&D Beyond characters.
// D&D Beyond sends no CORS header, so browsers on our site can't call it
// directly. This passes one character lookup through, unchanged, and adds
// the header for our own origins only. Spec §3.

const UPSTREAM = 'https://character-service.dndbeyond.com/character/v5/character/';
const ALLOWED_ORIGINS = ['https://kenkoshaw.github.io', 'http://localhost:8080'];

export default {
  async fetch(request) {
    const origin = request.headers.get('Origin');
    const headers = { Vary: 'Origin' };
    if (ALLOWED_ORIGINS.includes(origin)) headers['Access-Control-Allow-Origin'] = origin;

    const match = new URL(request.url).pathname.match(/^\/character\/(\d{1,12})$/);
    if (request.method !== 'GET' || !match) return new Response('Not found', { status: 404, headers });

    const upstream = await fetch(UPSTREAM + match[1], {
      cf: { cacheEverything: true, cacheTtlByStatus: { '200-299': 60, '400-599': 0 } },
    });
    return new Response(upstream.body, {
      status: upstream.status,
      headers: { ...headers, 'Content-Type': 'application/json; charset=utf-8' },
    });
  },
};
