const KURO_BASE = 'https://www.kuroanime.net';
const KURO_API = `${KURO_BASE}/api`;
const KURO_ANILIST = 'https://graphql.anilist.co';
const KURO_APP_HEADER = 'kuro-app-2026';
const KURO_TAG_NOT_IN = ["Boys' Love", 'Yaoi', 'Yuri', 'Shoujo Ai', 'Shounen Ai', 'Erotica'];
const KURO_MEDIA_FIELDS = 'id idMal title { romaji english native } synonyms coverImage { large extraLarge } bannerImage description(asHtml: false) genres status season seasonYear episodes averageScore format duration startDate { year month day } studios(isMain: true) { nodes { name } } nextAiringEpisode { episode airingAt }';
const KURO_GENRES = ['Action', 'Adventure', 'Comedy', 'Drama', 'Fantasy', 'Horror', 'Mecha', 'Mystery', 'Psychological', 'Romance', 'Sci-Fi', 'Slice of Life', 'Sports', 'Supernatural', 'Thriller'];
const KURO_KINDS = [
  { id: 'trending', label: 'Trending', sort: 'TRENDING_DESC' },
  { id: 'popular', label: 'Populer', sort: 'POPULARITY_DESC' },
  { id: 'airing', label: 'Ongoing', status: 'RELEASING', sort: 'POPULARITY_DESC' },
  { id: 'completed', label: 'Tamat', status: 'FINISHED', sort: 'POPULARITY_DESC' },
  { id: 'top', label: 'Top Rated', sort: 'SCORE_DESC' },
  { id: 'movies', label: 'Movies', format: 'MOVIE', sort: 'POPULARITY_DESC' }
];

const kuroState = {
  hls: null,
  anime: null,
  episodes: [],
  ep: 1,
  streams: [],
  subtitles: [],
  pollAbort: 0
};

function kuroDestroyHls() {
  if (kuroState.hls) {
    try { kuroState.hls.destroy(); } catch {}
    kuroState.hls = null;
  }
}

function kuroCleanDesc(text) {
  return String(text || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

function kuroTitle(m) {
  return (m?.title?.english || m?.title?.romaji || m?.title?.native || 'Untitled').trim();
}

function kuroTitles(m) {
  const list = [m?.title?.english, m?.title?.romaji, m?.title?.native, ...(m?.synonyms || []).slice(0, 2)]
    .map(t => String(t || '').trim())
    .filter(Boolean);
  return [...new Set(list)];
}

function kuroFilter(items) {
  return (items || []).filter(m => {
    if (!m || m.format === 'MUSIC') return false;
    if (['SPECIAL', 'ONA', 'OVA'].includes(m.format) && (m.episodes || 1) <= 1 && (m.duration || 99) <= 3) return false;
    const t = `${m.title?.romaji || ''} ${m.title?.english || ''}`;
    return !/\b(PV|CM|promo|teaser|trailer|preview|commercial|recap)\b/i.test(t);
  });
}

async function kuroAnilist(query, variables = {}) {
  const r = await fetch(KURO_ANILIST, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ query, variables })
  });
  if (r.status === 403) {
    throw Error('AniList memblokir koneksi ini (403). Coba pakai jaringan lain atau VPN non-datacenter.');
  }
  if (!r.ok) throw Error(`AniList HTTP ${r.status}`);
  const d = await r.json();
  if (d.errors?.length) throw Error(d.errors[0].message || 'AniList query error');
  return d.data;
}

async function kuroFetchJson(path, opts = {}, retries = 2) {
  let lastErr;
  for (let i = 0; i <= retries; i++) {
    try {
      const r = await fetch(`${KURO_API}${path}`, {
        headers: { Accept: 'application/json', ...(opts.headers || {}) }
      });
      if ((r.status === 502 || r.status === 503 || r.status === 504) && i < retries) {
        await new Promise(res => setTimeout(res, 700 * (i + 1)));
        continue;
      }
      if (!r.ok) throw Error(`KuroAnime HTTP ${r.status}`);
      return await r.json();
    } catch (e) {
      lastErr = e;
      if (i < retries) await new Promise(res => setTimeout(res, 700 * (i + 1)));
    }
  }
  throw lastErr || Error('Gagal menghubungi KuroAnime');
}

async function kuroDiscover({ page = 1, perPage = 24, sort = 'TRENDING_DESC', status, format, genre, search } = {}) {
  const args = ['type: ANIME', 'isAdult: false', 'format_not_in: [MUSIC]', 'genre_not_in: $genreNotIn', 'tag_not_in: $tagNotIn'];
  const vars = { page, perPage, genreNotIn: ['Hentai'], tagNotIn: KURO_TAG_NOT_IN };
  const decl = ['$page: Int', '$perPage: Int', '$genreNotIn: [String]', '$tagNotIn: [String]'];
  if (search) { args.push('search: $search'); decl.push('$search: String'); vars.search = search; }
  if (genre) { args.push('genre_in: $genreIn'); decl.push('$genreIn: [String]'); vars.genreIn = [genre]; }
  if (status) { args.push('status: $status'); decl.push('$status: MediaStatus'); vars.status = status; }
  if (format) { args.push('format: $format'); decl.push('$format: MediaFormat'); vars.format = format; }
  args.push(`sort: ${sort}`);
  const data = await kuroAnilist(
    `query (${decl.join(', ')}) { Page(page: $page, perPage: $perPage) { pageInfo { hasNextPage } media(${args.join(', ')}) { ${KURO_MEDIA_FIELDS} } } }`,
    vars
  );
  return {
    items: kuroFilter(data?.Page?.media || []),
    hasNext: !!data?.Page?.pageInfo?.hasNextPage
  };
}

function kuroCard(m) {
  const title = kuroTitle(m);
  const cover = m?.coverImage?.extraLarge || m?.coverImage?.large || '';
  const scoreHtml = m?.averageScore ? `${starIconSvg} ${esc((m.averageScore / 10).toFixed(1))}` : '';
  const ep = m?.nextAiringEpisode
    ? `Ep ${Math.max(1, m.nextAiringEpisode.episode - 1)}`
    : m?.episodes ? `${m.episodes} Ep` : (m?.format || 'ANIME');
  return `<article class="nk-card" tabindex="0" role="button" aria-label="${esc(title)}" data-id="${esc(m.id)}" onclick="loadKuroDetail(Number(this.dataset.id))" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();loadKuroDetail(Number(this.dataset.id))}">
    <div class="nk-poster">
      ${cover ? `<img src="${esc(cover)}" alt="${esc(title)}" loading="lazy" decoding="async">` : '<div class="nk-noimg">No image</div>'}
      <span class="nk-badge">${esc(ep)}</span>
      <span class="nk-play">${playIconSvg}</span>
    </div>
    <div class="nk-card-body"><h3>${esc(title)}</h3><span>${[m?.seasonYear ? esc(m.seasonYear) : '', scoreHtml].filter(Boolean).join(' · ') || esc(m?.format || '')}</span></div>
  </article>`;
}

function kuroSearchBar(q = '', activeKind = 'trending') {
  const searchSvg = '<svg class="nk-search-ic" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>';
  return `<section class="nk-hero nk-hero-padded">
    <div class="nk-kicker">KUROANIME · ANILIST · EN / AR SUB</div>
    <h1>KuroAnime Streaming</h1>
    <p>Katalog AniList dengan stream HLS (SoftSub / HardSub / Dub) dari Miruro, HiAnime, ZokoAnime, dan ReAnime.</p>
    <div class="nk-search">
      ${searchSvg}
      <input id="kuroSearchInput" type="search" aria-label="Cari judul anime di KuroAnime" value="${esc(q)}" placeholder="Cari judul anime (English / Romaji)..." onkeydown="if(event.key==='Enter')kuroSearchGo()">
      <button class="btn btn-primary" onclick="kuroSearchGo()">Cari</button>
    </div>
    <div class="kuro-pills">
      ${KURO_KINDS.map(k => `<button class="kuro-pill ${activeKind === k.id ? 'active' : ''}" onclick="loadKuroBrowse('${k.id}',1)">${esc(k.label)}</button>`).join('')}
    </div>
  </section>`;
}

function kuroSearchGo() {
  const q = document.getElementById('kuroSearchInput')?.value.trim();
  if (q) loadKuroSearch(q, 1);
}

async function loadKuroHome() {
  kuroDestroyHls();
  kuroState.pollAbort++;
  setActiveNav('kuroanime');
  const gen = view('loadKuroHome');
  setView(gen, typeof skeletonCards === 'function' ? `${kuroSearchBar('', 'trending')}<section class="nk-section">${skeletonCards(12, 'grid')}</section>` : '<div class="nk-empty">Memuat katalog KuroAnime...</div>');
  try {
    const [trending, airing, popular] = await Promise.all([
      kuroDiscover({ page: 1, perPage: 12, sort: 'TRENDING_DESC' }),
      kuroDiscover({ page: 1, perPage: 12, status: 'RELEASING', sort: 'UPDATED_AT_DESC' }),
      kuroDiscover({ page: 1, perPage: 12, sort: 'POPULARITY_DESC' })
    ]);
    if (stale(gen)) return;
    setView(gen, `
      ${kuroSearchBar('', 'trending')}
      <section class="nk-section">
        <div class="nk-section-head"><h2>Trending Sekarang</h2><a href="#" onclick="loadKuroBrowse('trending',1);return false">Lihat semua</a></div>
        <div class="nk-grid">${trending.items.map(kuroCard).join('')}</div>
      </section>
      <section class="nk-section">
        <div class="nk-section-head"><h2>Episode Terbaru</h2><a href="#" onclick="loadKuroBrowse('airing',1);return false">Lihat semua</a></div>
        <div class="nk-grid">${airing.items.map(kuroCard).join('')}</div>
      </section>
      <section class="nk-section">
        <div class="nk-section-head"><h2>Paling Populer</h2><a href="#" onclick="loadKuroBrowse('popular',1);return false">Lihat semua</a></div>
        <div class="nk-grid">${popular.items.map(kuroCard).join('')}</div>
      </section>
      <section class="nk-section">
        <div class="nk-section-head"><h2>Genre</h2></div>
        <div class="kuro-pills">${KURO_GENRES.map(g => `<button class="kuro-pill" onclick="loadKuroBrowse('genre:${esc(g)}',1)">${esc(g)}</button>`).join('')}</div>
      </section>
    `);
  } catch (e) {
    if (!stale(gen)) setView(gen, typeof errorStateHtml === 'function' ? `${kuroSearchBar('', 'trending')}${errorStateHtml(e.message || 'Gagal memuat KuroAnime', 'loadKuroHome()', true)}` : `<div class="nk-empty">${esc(e.message || 'Gagal memuat KuroAnime')}</div>`);
  }
}

async function loadKuroBrowse(kind = 'trending', page = 1) {
  kuroDestroyHls();
  kuroState.pollAbort++;
  setActiveNav('kuroanime');
  const gen = view('loadKuroBrowse', [kind, page]);
  setView(gen, typeof skeletonCards === 'function' ? `${kuroSearchBar('', kind)}<section class="nk-section">${skeletonCards(12, 'grid')}</section>` : '<div class="nk-empty">Memuat daftar anime...</div>');
  try {
    let filter = { page, perPage: 24 };
    let title = 'Anime';
    if (String(kind).startsWith('genre:')) {
      const g = String(kind).slice(6);
      filter.genre = g;
      filter.sort = 'POPULARITY_DESC';
      title = `Genre: ${g}`;
    } else {
      const preset = KURO_KINDS.find(k => k.id === kind) || KURO_KINDS[0];
      filter = { ...filter, sort: preset.sort, status: preset.status, format: preset.format };
      title = preset.label;
    }
    const { items, hasNext } = await kuroDiscover(filter);
    if (stale(gen)) return;
    setView(gen, `
      ${kuroSearchBar('', kind)}
      <section class="nk-section">
        <div class="nk-section-head"><h2>${esc(title)}</h2><span>Halaman ${page}</span></div>
        ${items.length ? `<div class="nk-grid">${items.map(kuroCard).join('')}</div>` : '<div class="nk-empty">Tidak ada anime ditemukan.</div>'}
      </section>
      <section class="nk-section">
        <div class="nk-pager">
          <button class="btn btn-secondary" ${page <= 1 ? 'disabled' : ''} onclick="loadKuroBrowse('${esc(kind)}',${Math.max(1, page - 1)})">&#8592; Sebelumnya</button>
          <span>${page}</span>
          <button class="btn btn-secondary" ${hasNext ? '' : 'disabled'} onclick="loadKuroBrowse('${esc(kind)}',${page + 1})">Berikutnya &#8594;</button>
        </div>
      </section>
    `);
    scrollTo(0, 0);
  } catch (e) {
    if (!stale(gen)) setView(gen, typeof errorStateHtml === 'function' ? `${kuroSearchBar('', kind)}${errorStateHtml(e.message || 'Gagal memuat daftar', `loadKuroBrowse('${esc(kind)}',${page})`, true)}` : `<div class="nk-empty">${esc(e.message || 'Gagal memuat daftar')}</div>`);
  }
}

async function loadKuroSearch(q, page = 1) {
  kuroDestroyHls();
  kuroState.pollAbort++;
  setActiveNav('kuroanime');
  const gen = view('loadKuroSearch', [q, page]);
  setView(gen, typeof skeletonCards === 'function' ? `${kuroSearchBar(q, '')}<section class="nk-section">${skeletonCards(12, 'grid')}</section>` : '<div class="nk-empty">Mencari di AniList...</div>');
  try {
    const { items, hasNext } = await kuroDiscover({ search: q, sort: 'SEARCH_MATCH', page, perPage: 24 });
    if (stale(gen)) return;
    setView(gen, `
      ${kuroSearchBar(q, '')}
      <section class="nk-section">
        <div class="nk-section-head"><h2>Hasil: "${esc(q)}"</h2><span>${items.length} judul</span></div>
        ${items.length ? `<div class="nk-grid">${items.map(kuroCard).join('')}</div>` : '<div class="nk-empty">Tidak ada hasil yang cocok.</div>'}
      </section>
      <section class="nk-section">
        <div class="nk-pager">
          <button class="btn btn-secondary" ${page <= 1 ? 'disabled' : ''} onclick="loadKuroSearch('${esc(q)}',${Math.max(1, page - 1)})">&#8592; Sebelumnya</button>
          <span>${page}</span>
          <button class="btn btn-secondary" ${hasNext ? '' : 'disabled'} onclick="loadKuroSearch('${esc(q)}',${page + 1})">Berikutnya &#8594;</button>
        </div>
      </section>
    `);
  } catch (e) {
    if (!stale(gen)) setView(gen, typeof errorStateHtml === 'function' ? `${kuroSearchBar(q, '')}${errorStateHtml(e.message || 'Pencarian gagal', `loadKuroSearch(${JSON.stringify(q).replace(/"/g, '&quot;')},${page})`, true)}` : `<div class="nk-empty">${esc(e.message || 'Pencarian gagal')}</div>`);
  }
}

async function loadKuroDetail(id) {
  kuroDestroyHls();
  kuroState.pollAbort++;
  setActiveNav('kuroanime');
  const gen = view('loadKuroDetail', [id]);
  setView(gen, '<div class="nk-empty">Memuat detail anime...</div>');
  try {
    const data = await kuroAnilist(`query ($id: Int) { Media(id: $id, type: ANIME) { ${KURO_MEDIA_FIELDS} } }`, { id: Number(id) });
    const m = data?.Media;
    if (!m) throw Error('Anime tidak ditemukan');
    let epMeta = [];
    try {
      const q = m.idMal ? `?anilistId=${m.id}&malId=${m.idMal}` : `?anilistId=${m.id}`;
      const info = await kuroFetchJson(`/legacy/episode-info${q}`, {}, 1);
      epMeta = info?.episodes || [];
    } catch {}
    if (stale(gen)) return;

    const aired = m.nextAiringEpisode
      ? Math.max(0, m.nextAiringEpisode.episode - 1)
      : m.status === 'NOT_YET_RELEASED' ? 0 : (m.episodes || epMeta.length || 1);
    const totalEps = Math.max(aired, epMeta.length);
    const epList = totalEps > 0
      ? Array.from({ length: totalEps }, (_, i) => {
          const num = i + 1;
          const found = epMeta.find(x => Number(x.number) === num);
          return { number: num, title: found?.title || `Episode ${num}` };
        })
      : [];

    kuroState.anime = m;
    kuroState.episodes = epList;

    const title = kuroTitle(m);
    const cover = m.coverImage?.extraLarge || m.coverImage?.large || '';
    const desc = kuroCleanDesc(m.description);
    const studio = (m.studios?.nodes || []).map(n => n.name).join(', ');
    const metaParts = [m.format, m.status, m.seasonYear, studio].filter(Boolean).map(esc);
    if (m.averageScore) metaParts.push(`${starIconSvg} ${esc((m.averageScore / 10).toFixed(1))}`);
    const metaHtml = metaParts.join(' · ');

    setView(gen, `
      <div class="nk-crumb"><button onclick="loadKuroHome()">&#8592; KuroAnime</button><span>/</span><span>Detail</span></div>
      <section class="nk-detail">
        <div class="nk-cover">${cover ? `<img src="${esc(cover)}" alt="${esc(title)}">` : '<div class="nk-noimg">No image</div>'}</div>
        <div class="nk-detail-body">
          <span class="nk-kicker">${metaHtml || 'KUROANIME'}</span>
          <h1>${esc(title)}</h1>
          <div class="nk-tags">${(m.genres || []).slice(0, 6).map(g => `<span class="nk-tag">${esc(g)}</span>`).join('')}</div>
          <p class="ai-desc">${esc(desc || 'Sinopsis belum tersedia.')}</p>
          <div class="nk-row">
            ${epList.length ? `<button class="btn btn-primary" onclick="loadKuroWatch(${m.id},1)">${playIconSvg} Tonton Episode 1</button>` : '<button class="btn btn-secondary" disabled>Belum Tayang</button>'}
          </div>
        </div>
      </section>
      <section class="nk-section">
        <div class="nk-section-head"><h2>Daftar Episode</h2><span>${epList.length} episode</span></div>
        ${epList.length
          ? `${typeof episodeToolsHtml === 'function' ? episodeToolsHtml('detailEps', epList.length, 'asc') : ''}<div class="kuro-eps" id="detailEps"></div>`
          : '<div class="nk-empty">Belum ada episode tersedia.</div>'}
      </section>
    `);
    if (epList.length && typeof epRegister === 'function') {
      epRegister('detailEps', epList, ep => `<button type="button" class="kuro-ep" onclick="loadKuroWatch(${m.id},${ep.number})"><b>EP ${ep.number}</b><span>${esc(ep.title)}</span></button>`, 'asc');
    }
    scrollTo(0, 0);
  } catch (e) {
    if (!stale(gen)) setView(gen, `<div class="nk-empty">${esc(e.message || 'Gagal memuat detail')}</div>`);
  }
}

function kuroProxyUrl(stream) {
  if (!stream?.url) return '';
  const p = new URLSearchParams({ url: stream.url, pfx: '/api/proxy' });
  if (stream.headers?.Referer) p.set('referer', stream.headers.Referer);
  return `${KURO_API}/proxy?${p}`;
}

function kuroSubUrl(sub) {
  if (!sub?.url) return '';
  const kind = String(sub.format || 'vtt').toLowerCase() === 'ass' ? 'ass' : 'vtt';
  const p = new URLSearchParams({ src: sub.url });
  if (sub.referer) p.set('referer', sub.referer);
  return `${KURO_API}/subs/${kind}?${p}`;
}

async function loadKuroWatch(anilistId, ep = 1) {
  kuroDestroyHls();
  const pollId = ++kuroState.pollAbort;
  setActiveNav('kuroanime');
  const gen = view('loadKuroWatch', [anilistId, ep]);
  setView(gen, '<div class="nk-empty">Menyiapkan pemutar...</div>');

  try {
    let m = kuroState.anime && Number(kuroState.anime.id) === Number(anilistId) ? kuroState.anime : null;
    if (!m) {
      const data = await kuroAnilist(`query ($id: Int) { Media(id: $id, type: ANIME) { ${KURO_MEDIA_FIELDS} } }`, { id: Number(anilistId) });
      m = data?.Media;
      if (!m) throw Error('Anime tidak ditemukan');
      kuroState.anime = m;
    }
    if (stale(gen)) return;

    const title = kuroTitle(m);
    const totalEps = kuroState.episodes?.length || m.nextAiringEpisode?.episode - 1 || m.episodes || ep;
    kuroState.ep = Number(ep);
    kuroState.streams = [];
    kuroState.subtitles = [];

    const sideItems = (kuroState.episodes || []).map(x => ({ ...x, anilistId: m.id }));
    setView(gen, `
      <div class="nk-crumb">
        <button type="button" onclick="loadKuroDetail(${m.id})">&#8592; ${esc(title)}</button>
        <span>/</span>
        <span>Episode ${ep}</span>
      </div>
      <div class="${watchShellClass()}" tabindex="-1">
        <div class="watch-main">
          <div class="ai-stage kuro-stage" id="kuroStage">
            <video id="kuroVideo" controls playsinline crossorigin="anonymous" class="hidden"></video>
            <iframe id="kuroFrame" src="" allowfullscreen="true" frameborder="0" title="KuroAnime Player" class="hidden"></iframe>
            <div class="nk-idle" id="kuroIdle"><span>${playIconSvg}</span><p>Mengambil daftar server stream...</p></div>
          </div>
          ${watchToolbarHtml({
            title: `${title} (Ep ${ep})`,
            subtitle: 'KuroAnime',
            prevAttr: ep > 1 ? `onclick="loadKuroWatch(${m.id},${Math.max(1, ep - 1)})"` : '',
            nextAttr: (!totalEps || ep < totalEps) ? `onclick="loadKuroWatch(${m.id},${ep + 1})"` : '',
            backHtml: `<button type="button" class="btn btn-secondary watch-btn" onclick="loadKuroDetail(${m.id})">Detail</button>`
          })}
          <section class="watch-servers-panel">
            <div class="nk-section-head"><h2>Pilih Server</h2><span id="kuroStreamStatus">Mencari server stream...</span></div>
            <div class="nk-section-sub" id="kuroSubCount"></div>
            <div class="nk-servers" id="kuroServers"><div class="nk-empty">Memuat server...</div></div>
          </section>
        </div>
        ${watchSideHtml(sideItems, ep, 'kuro')}
      </div>
    `);
    if (sideItems.length && typeof epRegister === 'function') {
      epRegister('watchEpList', sideItems, (x, i) => watchEpItemSingle(x, i, ep, 'kuro'), 'asc');
    }
    scrollTo(0, 0);

    const titles = kuroTitles(m);
    const streamMap = new Map();
    const subMap = new Map();
    let have = 0;
    let partial = true;
    let polls = 0;
    let autoPlayed = false;

    while (partial && polls < 10 && pollId === kuroState.pollAbort && !stale(gen)) {
      const params = new URLSearchParams({
        ep: String(ep),
        titles: titles.join('||'),
        have: String(have),
        anilistId: String(m.id)
      });
      if (polls === 0) params.set('full', '1');
      let data;
      try {
        data = await kuroFetchJson(`/aggregate?${params}`, { headers: { 'x-kuro-app': KURO_APP_HEADER } }, 1);
      } catch (e) {
        if (polls === 0) throw e;
        break;
      }
      if (pollId !== kuroState.pollAbort || stale(gen)) return;
      polls++;
      for (const s of data.streams || []) {
        const key = `${s.source}|${s.type}|${s.lang || ''}|${s.embed || s.url || ''}`;
        streamMap.set(key, s);
      }
      for (const sub of data.subtitles || []) {
        const key = `${sub.lang}|${sub.format}|${sub.url}`;
        subMap.set(key, sub);
      }
      kuroState.streams = [...streamMap.values()];
      kuroState.subtitles = [...subMap.values()];
      kuroRenderServers();

      const statusEl = document.getElementById('kuroStreamStatus');
      if (statusEl) {
        statusEl.textContent = partial
          ? `${kuroState.streams.length} server ditemukan...`
          : `${kuroState.streams.length} server siap`;
      }
      const subEl = document.getElementById('kuroSubCount');
      if (subEl && kuroState.subtitles.length) {
        subEl.textContent = `${kuroState.subtitles.length} subtitle`;
      }

      if (!autoPlayed && kuroState.streams.length) {
        const bestIdx = kuroState.streams.findIndex(s => s.url && (s.type === 'softsub' || s.type === 'sub'));
        autoPlayed = true;
        kuroPlay(bestIdx >= 0 ? bestIdx : 0);
      }

      partial = Boolean(data.partial);
      if (data.settled !== undefined) have = data.settled;
      else break;
      if (partial) await new Promise(r => setTimeout(r, 900));
    }

    const statusEl = document.getElementById('kuroStreamStatus');
    if (statusEl) {
      statusEl.textContent = kuroState.streams.length
        ? `${kuroState.streams.length} server siap`
        : 'Tidak ada stream tersedia';
    }
    if (!kuroState.streams.length) {
      const box = document.getElementById('kuroServers');
      if (box) box.innerHTML = '<div class="nk-empty">Server tidak mengembalikan stream untuk episode ini.</div>';
      const idle = document.getElementById('kuroIdle');
      if (idle) idle.innerHTML = '<span>!</span><p>Stream tidak ditemukan untuk episode ini.</p>';
    }
  } catch (e) {
    if (!stale(gen)) setView(gen, `<div class="nk-empty">${esc(e.message || 'Gagal memutar episode')}</div>`);
  }
}

function kuroRenderServers() {
  const box = document.getElementById('kuroServers');
  if (!box) return;
  if (!kuroState.streams.length) return;
  box.innerHTML = kuroState.streams.map((s, i) => {
    const typeLabel = s.type === 'softsub' ? 'SoftSub' : s.type === 'sub' ? 'HardSub' : s.type === 'dub' ? 'Dub' : (s.type || '');
    const label = [s.sourceName || s.source || `Server ${i + 1}`, typeLabel, s.lang && s.lang !== 'en' ? s.lang.toUpperCase() : ''].filter(Boolean).join(' · ');
    return `<button type="button" class="nk-srv" aria-pressed="false" data-idx="${i}" onclick="kuroPlay(${i})">${esc(label)}</button>`;
  }).join('');
}

async function kuroPlay(idx) {
  const s = kuroState.streams[idx];
  if (!s) return;
  kuroDestroyHls();

  const video = document.getElementById('kuroVideo');
  const frame = document.getElementById('kuroFrame');
  const idle = document.getElementById('kuroIdle');
  const stage = document.getElementById('kuroStage');
  if (!video || !frame) return;

  document.querySelectorAll('#kuroServers .nk-srv').forEach((b, i) => { b.classList.toggle('active', i === idx); b.setAttribute('aria-pressed', String(i === idx)); });
  stage?.classList.add('playing');
  if (idle) idle.classList.add('hidden');

  if (s.url) {
    frame.src = '';
    frame.classList.add('hidden');
    video.classList.remove('hidden');
    video.innerHTML = '';

    const mergedSubs = [...(s.subtitles || []), ...kuroState.subtitles]
      .filter(sub => sub && sub.url && String(sub.format || 'vtt').toLowerCase() === 'vtt');
    const seenSub = new Set();
    let defaultAssigned = false;
    for (const sub of mergedSubs) {
      if (seenSub.has(sub.url)) continue;
      seenSub.add(sub.url);
      const track = document.createElement('track');
      track.kind = 'subtitles';
      track.label = sub.lang || 'Subtitle';
      track.srclang = /indo/i.test(sub.lang || '') ? 'id' : /arab/i.test(sub.lang || '') ? 'ar' : 'en';
      track.src = kuroSubUrl(sub);
      if (!defaultAssigned && /indo|english/i.test(sub.lang || '')) {
        track.default = true;
        defaultAssigned = true;
      }
      video.appendChild(track);
      if (seenSub.size >= 8) break;
    }

    const src = kuroProxyUrl(s);
    if (window.Hls && Hls.isSupported() && /\.m3u8|master|playlist/i.test(s.url + (s.kind || ''))) {
      const hls = new Hls({ enableWorker: true });
      kuroState.hls = hls;
      hls.loadSource(src);
      hls.attachMedia(video);
      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        video.play().catch(() => {});
      });
      hls.on(Hls.Events.ERROR, (_, data) => {
        if (data?.fatal) showToast?.('Stream error, coba server lain');
      });
    } else {
      video.src = src;
      video.play().catch(() => {});
    }
    showToast?.(`Memutar ${s.sourceName || 'server'}...`);
  } else if (s.embed) {
    try {
      const p = new URLSearchParams({ embed: s.embed, pfx: '/api' });
      const opened = await kuroFetchJson(`/flix/open?${p}`, {}, 1);
      if (opened?.master) {
        const master = opened.master.startsWith('http') ? opened.master : `${KURO_BASE}${opened.master}`;
        frame.src = '';
        frame.classList.add('hidden');
        video.classList.remove('hidden');
        if (window.Hls && Hls.isSupported()) {
          const hls = new Hls({ enableWorker: true });
          kuroState.hls = hls;
          hls.loadSource(master);
          hls.attachMedia(video);
          hls.on(Hls.Events.MANIFEST_PARSED, () => video.play().catch(() => {}));
        } else {
          video.src = master;
          video.play().catch(() => {});
        }
        return;
      }
    } catch {}
    video.pause();
    video.classList.add('hidden');
    frame.classList.remove('hidden');
    frame.src = s.embed;
    showToast?.('Membuka player embed...');
  }
}
