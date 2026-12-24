export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname.startsWith('/api/omnify/')) {
      const cors = {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, X-Omnify-Key, X-API-Key'
      };

      if (request.method === 'OPTIONS') {
        return new Response(null, { status: 204, headers: cors });
      }

      if (request.method !== 'GET') {
        return Response.json({ success: false, error: 'Method not allowed' }, { status: 405, headers: cors });
      }

      const apiKey = (
        request.headers.get('X-Omnify-Key') ||
        request.headers.get('X-API-Key') ||
        url.searchParams.get('api_key') ||
        env.OMNIFY_API_KEY ||
        ''
      ).trim();

      if (!apiKey) {
        return Response.json(
          {
            success: false,
            error: {
              code: 'MISSING_API_KEY',
              message: 'API key OmnifyAnime belum diisi. Masukkan API key di kolom bawah atau set OMNIFY_API_KEY di Cloudflare Worker.'
            }
          },
          { status: 503, headers: cors }
        );
      }

      const segs = url.pathname.slice('/api/omnify/'.length);
      if (!/^(anime|comic)\//.test(segs)) {
        return Response.json(
          { success: false, error: { code: 'FORBIDDEN_PATH', message: 'Endpoint tidak diizinkan.' } },
          { status: 403, headers: cors }
        );
      }

      const target = new URL(`https://anime.omnifylabs.sbs/${segs}`);
      url.searchParams.forEach((v, k) => {
        if (k.toLowerCase() !== 'api_key') target.searchParams.append(k, v);
      });

      try {
        const res = await fetch(target.toString(), {
          method: 'GET',
          headers: {
            'X-API-Key': apiKey,
            'Accept': 'application/json',
            'User-Agent': 'Mozilla/5.0 (compatible; NanoStream/1.0)'
          }
        });
        const body = await res.text();
        return new Response(body, {
          status: res.status,
          headers: {
            ...cors,
            'Content-Type': res.headers.get('content-type') || 'application/json; charset=utf-8',
            'Cache-Control': res.ok ? 'public, max-age=120' : 'no-store'
          }
        });
      } catch (err) {
        return Response.json(
          { success: false, error: { code: 'UPSTREAM_ERROR', message: String(err?.message || err) } },
          { status: 502, headers: cors }
        );
      }
    }

    return env.ASSETS.fetch(request);
  }
};
