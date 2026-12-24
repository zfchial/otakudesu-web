export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname.startsWith('/api/omnify/')) {
      if (request.method === 'OPTIONS') {
        return new Response(null, {
          status: 204,
          headers: {
            'Access-Control-Allow-Origin': '*',
            'Access-Control-Allow-Methods': 'GET, OPTIONS',
            'Access-Control-Allow-Headers': 'Content-Type'
          }
        });
      }

      if (request.method !== 'GET') {
        return Response.json({ success: false, error: 'Method not allowed' }, { status: 405 });
      }

      const apiKey = env.OMNIFY_API_KEY;
      if (!apiKey) {
        return Response.json(
          {
            success: false,
            error: {
              code: 'MISSING_API_KEY',
              message: 'OMNIFY_API_KEY belum diset di Environment Variables Cloudflare Worker.'
            }
          },
          { status: 503 }
        );
      }

      const segs = url.pathname.slice('/api/omnify/'.length);
      if (!/^(anime|comic)\//.test(segs)) {
        return Response.json(
          { success: false, error: { code: 'FORBIDDEN_PATH', message: 'Endpoint tidak diizinkan.' } },
          { status: 403 }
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
            'Accept': 'application/json'
          }
        });
        const body = await res.text();
        return new Response(body, {
          status: res.status,
          headers: {
            'Content-Type': res.headers.get('content-type') || 'application/json; charset=utf-8',
            'Cache-Control': res.ok ? 'public, max-age=120' : 'no-store',
            'Access-Control-Allow-Origin': '*'
          }
        });
      } catch (err) {
        return Response.json(
          { success: false, error: { code: 'UPSTREAM_ERROR', message: String(err?.message || err) } },
          { status: 502 }
        );
      }
    }

    return env.ASSETS.fetch(request);
  }
};
