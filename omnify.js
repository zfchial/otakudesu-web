const OMNIFY_PROXY = '/api/omnify';
const OMNIFY_KEY_STORE = 'nanostream-omnify-key';
const omnifyState = { hls: null, streams: [], detail: null, epId: '' };

function omGetKey() {
  try { return (localStorage.getItem(OMNIFY_KEY_STORE) || '').trim(); } catch { return ''; }
}

function omSaveKey(btnOrInput) {
  const wrap = btnOrInput?.closest?.('.nk-search');
  const inp = wrap?.querySelector('input') || document.querySelector('.om-key-input');
  const val = (inp?.value || '').trim();
  try {
    if (val) localStorage.setItem(OMNIFY_KEY_STORE, val);
    else localStorage.removeItem(OMNIFY_KEY_STORE);
  } catch {}
  showToast?.(val ? 'API key OmnifyAnime disimpan' : 'API key OmnifyAnime dihapus');
  loadOmnifyHome();
}

function omDestroyHls() {
  if (omnifyState.hls) {
    try { omnifyState.hls.destroy(); } catch {}
    omnifyState.hls = null;
  }
}

async function omFetch(path) {
  const key = omGetKey();
  const headers = { Accept: 'application/json' };
  if (key) headers['X-Omnify-Key'] = key;
  const r = await fetch(`${OMNIFY_PROXY}${path}`, { headers });
  const raw = await r.text();
  let d = null;
  try { d = JSON.parse(raw); } catch {}
  if (!d) {
    throw Error(`Respons bukan JSON (HTTP ${r.status}). Coba hard-refresh (Ctrl+Shift+R) atau reset cache PWA.`);
  }
  if (!r.ok || d?.success === false) {
    const msg = d?.error?.message || d?.error || d?.message || `HTTP ${r.status}`;
    const err = Error(msg);
    err.code = d?.error?.code || r.status;
    throw err;
  }
  return d;
}

function omList(d) {
  const root = d?.data ?? d;
  if (Array.isArray(root)) return root;
  for (const k of ['items', 'results', 'animes', 'anime', 'list', 'releases', 'data', 'ongoing', 'completed', 'latest', 'popular']) {
    if (Array.isArray(root?.[k])) return root[k];
  }
  if (root && typeof root === 'object') {
    for (const v of Object.values(root)) {
      if (Array.isArray(v) && v.length && typeof v[0] === 'object') return v;
    }
  }
  return [];
}

function omHasNext(d) {
  const p = d?.pagination || d?.meta || d?.data?.pagination || d?.data?.meta;
  if (typeof p?.has_next === 'boolean') return p.has_next;
  if (typeof p?.hasNextPage === 'boolean') return p.hasNextPage;
  if (p?.page && p?.total_pages) return Number(p.page) < Number(p.total_pages);
  if (p?.current_page && p?.last_page) return Number(p.current_page) < Number(p.last_page);
  return omList(d).length >= 16;
}

function omPick(obj, keys, fb = '') {
  for (const k of keys) {
    const v = obj?.[k];
    if (v !== undefined && v !== null && String(v).trim() !== '') return v;
  }
  return fb;
}

function omCard(item) {
  const id = String(omPick(item, ['id', 'slug', 'anime_id', 'url'])).trim();
  const title = String(omPick(item, ['title', 'name', 'judul'], 'Untitled')).trim();
  const img = String(omPick(item, ['poster', 'cover', 'image', 'thumbnail', 'thumb', 'banner'])).trim();
  const ep = String(omPick(item, ['episode', 'latest_episode', 'current_episode', 'total_episodes', 'status'])).trim();
  const score = omPick(item, ['score', 'rating', 'skor']);
  const subParts = [omPick(item, ['type', 'format', 'day', 'release_day'])].filter(Boolean).map(esc);
  if (score) subParts.push(`${starIconSvg} ${esc(score)}`);
  const subHtml = subParts.join(' · ');
  return `<article class="nk-card" tabindex="0" role="button" aria-label="${esc(title)}" data-id="${esc(id)}" onclick="loadOmnifyDetail(this.dataset.id)" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();loadOmnifyDetail(this.dataset.id)}">
    <div class="nk-poster">
      ${img ? `<img src="${esc(img)}" alt="${esc(title)}" loading="lazy" decoding="async">` : '<div class="nk-noimg">No image</div>'}
      ${ep ? `<span class="nk-badge">${esc(ep)}</span>` : ''}
      <span class="nk-play">${playIconSvg}</span>
    </div>
    <div class="nk-card-body"><h3>${esc(title)}</h3><span>${subHtml || 'Anime'}</span></div>
  </article>`;
}

function omKeyBox() {
  const saved = omGetKey();
  return `<div class="nk-search" style="max-width:520px;margin:14px auto 0">
    <input class="om-key-input" type="password" aria-label="API Key OmnifyAnime" value="${esc(saved)}" placeholder="Tempel API Key OmnifyAnime..." onkeydown="if(event.key==='Enter')omSaveKey(this)">
    <button class="btn btn-primary" onclick="omSaveKey(this)">Simpan Key</button>
  </div>`;
}

function omFallbackBar(msg = '', retryCode = '') {
  return `<div class="nk-empty" style="text-align:center">
    ${msg ? `<p style="margin:0 0 12px">${esc(msg)}</p>` : ''}
    ${retryCode ? `<div style="margin-bottom:12px"><button type="button" class="btn btn-primary" onclick="${retryCode}">Coba Lagi</button></div>` : ''}
    ${omKeyBox()}
    <p style="margin:18px 0 12px;color:var(--muted);font-size:12.5px">Atau beralih ke source cadangan:</p>
    <div class="kuro-pills" style="justify-content:center">
      <button type="button" class="kuro-pill" onclick="navClick('home',loadHome)">OtakuDesu</button>
      <button type="button" class="kuro-pill" onclick="navClick('samehadaku',loadSamehadakuHome)">Samehadaku</button>
      <button type="button" class="kuro-pill" onclick="navClick('kuroanime',loadKuroHome)">KuroAnime</button>
    </div>
  </div>`;
}

function omSearchBar(q = '', active = 'home') {
  const searchSvg = '<svg class="nk-search-ic" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>';
  return `<section class="nk-hero nk-hero-padded">
    <div class="nk-kicker">OMNIFYANIME · SOURCE UTAMA</div>
    <h1>Streaming Anime</h1>
    <p>Katalog utama dari OmnifyAnime. OtakuDesu, Samehadaku, dan KuroAnime tersedia sebagai cadangan.</p>
    <div class="nk-search">
      ${searchSvg}
      <input id="omSearchInput" type="search" aria-label="Cari judul anime di OmnifyAnime" value="${esc(q)}" placeholder="Cari judul anime..." onkeydown="if(event.key==='Enter')omSearchGo()">
      <button class="btn btn-primary" onclick="omSearchGo()">Cari</button>
    </div>
    <div class="kuro-pills">
      <button class="kuro-pill ${active === 'home' ? 'active' : ''}" onclick="loadOmnifyHome()">Beranda</button>
      <button class="kuro-pill ${active === 'ongoing' ? 'active' : ''}" onclick="loadOmnifyList('ongoing',1)">Ongoing</button>
      <button class="kuro-pill ${active === 'completed' ? 'active' : ''}" onclick="loadOmnifyList('completed',1)">Tamat</button>
      <button class="kuro-pill ${active === 'popular' ? 'active' : ''}" onclick="loadOmnifyList('popular',1)">Populer</button>
      <button class="kuro-pill ${active === 'latest' ? 'active' : ''}" onclick="loadOmnifyList('latest',1)">Terbaru</button>
      <button class="kuro-pill ${active === 'movies' ? 'active' : ''}" onclick="loadOmnifyList('movies',1)">Movies</button>
      <button class="kuro-pill ${active === 'genres' ? 'active' : ''}" onclick="loadOmnifyGenres()">Genres</button>
      <button class="kuro-pill" onclick="document.getElementById('omKeyModal')?.classList.toggle('hidden')">API Key</button>
    </div>
    <div id="omKeyModal" class="${omGetKey() ? 'hidden' : ''}" style="margin-top:12px">${omKeyBox()}</div>
  </section>`;
}

function omSearchGo() {
  const q = document.getElementById('omSearchInput')?.value.trim();
  if (q) loadOmnifySearch(q, 1);
}

async function loadOmnifyHome() {
  omDestroyHls();
  setActiveNav('omnify');
  const gen = view('loadOmnifyHome');
  setView(gen, typeof skeletonCards === 'function' ? `${omSearchBar('', 'home')}<section class="nk-section">${skeletonCards(12, 'grid')}</section>` : '<div class="nk-empty">Memuat katalog OmnifyAnime...</div>');
  try {
    const [ongoing, latest, popular, completed] = await Promise.all([
      omFetch('/anime/ongoing?page=1&per_page=12'),
      omFetch('/anime/latest?page=1&per_page=12'),
      omFetch('/anime/popular?period=all&page=1&per_page=12'),
      omFetch('/anime/completed?page=1&per_page=12')
    ]);
    if (stale(gen)) return;
    const sec = (title, items, more) => items.length
      ? `<section class="nk-section">
          <div class="nk-section-head"><h2>${esc(title)}</h2><a href="#" onclick="${more};return false">Lihat semua</a></div>
          <div class="nk-grid">${items.map(omCard).join('')}</div>
        </section>`
      : '';
    setView(gen, `
      ${omSearchBar('', 'home')}
      ${sec('Ongoing Terbaru', omList(ongoing), "loadOmnifyList('ongoing',1)")}
      ${sec('Update Episode', omList(latest), "loadOmnifyList('latest',1)")}
      ${sec('Paling Populer', omList(popular), "loadOmnifyList('popular',1)")}
      ${sec('Sudah Tamat', omList(completed), "loadOmnifyList('completed',1)")}
      <section class="nk-section">
        <div class="nk-section-head"><h2>Source Cadangan</h2></div>
        <div class="kuro-pills">
          <button class="kuro-pill" onclick="navClick('home',loadHome)">OtakuDesu</button>
          <button class="kuro-pill" onclick="navClick('samehadaku',loadSamehadakuHome)">Samehadaku</button>
          <button class="kuro-pill" onclick="navClick('kuroanime',loadKuroHome)">KuroAnime</button>
        </div>
      </section>
    `);
  } catch (e) {
    if (!stale(gen)) setView(gen, `${omSearchBar('', 'home')}${omFallbackBar(e.message || 'Gagal memuat OmnifyAnime', 'loadOmnifyHome()')}`);
  }
}

async function loadOmnifyList(kind = 'ongoing', page = 1) {
  omDestroyHls();
  setActiveNav('omnify');
  const gen = view('loadOmnifyList', [kind, page]);
  setView(gen, typeof skeletonCards === 'function' ? `${omSearchBar('', kind)}<section class="nk-section">${skeletonCards(12, 'grid')}</section>` : '<div class="nk-empty">Memuat daftar anime...</div>');
  try {
    const path = kind === 'popular'
      ? `/anime/popular?period=all&page=${page}&per_page=24`
      : `/anime/${encodeURIComponent(kind)}?page=${page}&per_page=24`;
    const d = await omFetch(path);
    if (stale(gen)) return;
    const items = omList(d);
    const hasNext = omHasNext(d);
    const titles = { ongoing: 'Ongoing Anime', completed: 'Anime Tamat', popular: 'Paling Populer', latest: 'Episode Terbaru', movies: 'Anime Movies' };
    setView(gen, `
      ${omSearchBar('', kind)}
      <section class="nk-section">
        <div class="nk-section-head"><h2>${esc(titles[kind] || kind)}</h2><span>Halaman ${page}</span></div>
        ${items.length ? `<div class="nk-grid">${items.map(omCard).join('')}</div>` : '<div class="nk-empty">Tidak ada anime ditemukan.</div>'}
      </section>
      <section class="nk-section">
        <div class="nk-pager">
          <button class="btn btn-secondary" ${page <= 1 ? 'disabled' : ''} onclick="loadOmnifyList('${esc(kind)}',${Math.max(1, page - 1)})">&#8592; Sebelumnya</button>
          <span>${page}</span>
          <button class="btn btn-secondary" ${hasNext ? '' : 'disabled'} onclick="loadOmnifyList('${esc(kind)}',${page + 1})">Berikutnya &#8594;</button>
        </div>
      </section>
    `);
    scrollTo(0, 0);
  } catch (e) {
    if (!stale(gen)) setView(gen, `${omSearchBar('', kind)}${omFallbackBar(e.message, `loadOmnifyList('${esc(kind)}',${page})`)}`);
  }
}

async function loadOmnifyGenres() {
  omDestroyHls();
  setActiveNav('omnify');
  const gen = view('loadOmnifyGenres');
  setView(gen, '<div class="nk-empty">Memuat genre...</div>');
  try {
    const d = await omFetch('/anime/genres');
    if (stale(gen)) return;
    const list = omList(d);
    setView(gen, `
      ${omSearchBar('', 'genres')}
      <section class="nk-section">
        <div class="nk-section-head"><h2>Daftar Genre</h2><span>${list.length} genre</span></div>
        <div class="kuro-pills">
          ${list.map(g => {
            const name = typeof g === 'string' ? g : omPick(g, ['name', 'title', 'label', 'slug']);
            const slug = typeof g === 'string' ? g.toLowerCase().replace(/\s+/g, '-') : omPick(g, ['slug', 'id', 'name'], name);
            return `<button class="kuro-pill" data-slug="${esc(slug)}" onclick="loadOmnifyGenre(this.dataset.slug,1)">${esc(name)}</button>`;
          }).join('')}
        </div>
      </section>
    `);
  } catch (e) {
    if (!stale(gen)) setView(gen, `${omSearchBar('', 'genres')}${omFallbackBar(e.message)}`);
  }
}

async function loadOmnifyGenre(slug, page = 1) {
  omDestroyHls();
  setActiveNav('omnify');
  const gen = view('loadOmnifyGenre', [slug, page]);
  setView(gen, '<div class="nk-empty">Memuat anime...</div>');
  try {
    const d = await omFetch(`/anime/genre/${encodeURIComponent(slug)}?page=${page}&per_page=24`);
    if (stale(gen)) return;
    const items = omList(d);
    setView(gen, `
      ${omSearchBar('', 'genres')}
      <section class="nk-section">
        <div class="nk-section-head"><h2>Genre: ${esc(slug)}</h2><span>Halaman ${page}</span></div>
        ${items.length ? `<div class="nk-grid">${items.map(omCard).join('')}</div>` : '<div class="nk-empty">Tidak ada anime di genre ini.</div>'}
      </section>
      <section class="nk-section">
        <div class="nk-pager">
          <button class="btn btn-secondary" ${page <= 1 ? 'disabled' : ''} onclick="loadOmnifyGenre('${esc(slug)}',${Math.max(1, page - 1)})">&#8592; Sebelumnya</button>
          <span>${page}</span>
          <button class="btn btn-secondary" ${omHasNext(d) ? '' : 'disabled'} onclick="loadOmnifyGenre('${esc(slug)}',${page + 1})">Berikutnya &#8594;</button>
        </div>
      </section>
    `);
    scrollTo(0, 0);
  } catch (e) {
    if (!stale(gen)) setView(gen, `${omSearchBar('', 'genres')}${omFallbackBar(e.message)}`);
  }
}

async function loadOmnifySearch(q, page = 1) {
  omDestroyHls();
  setActiveNav('omnify');
  const gen = view('loadOmnifySearch', [q, page]);
  setView(gen, typeof skeletonCards === 'function' ? `${omSearchBar(q, '')}<section class="nk-section">${skeletonCards(12, 'grid')}</section>` : '<div class="nk-empty">Mencari anime...</div>');
  try {
    const d = await omFetch(`/anime/search?q=${encodeURIComponent(q)}&page=${page}&per_page=24`);
    if (stale(gen)) return;
    const items = omList(d);
    setView(gen, `
      ${omSearchBar(q, '')}
      <section class="nk-section">
        <div class="nk-section-head"><h2>Hasil: "${esc(q)}"</h2><span>${items.length} judul</span></div>
        ${items.length ? `<div class="nk-grid">${items.map(omCard).join('')}</div>` : '<div class="nk-empty">Tidak ada judul yang cocok.</div>'}
      </section>
      <section class="nk-section">
        <div class="nk-pager">
          <button class="btn btn-secondary" ${page <= 1 ? 'disabled' : ''} onclick="loadOmnifySearch('${esc(q)}',${Math.max(1, page - 1)})">&#8592; Sebelumnya</button>
          <span>${page}</span>
          <button class="btn btn-secondary" ${omHasNext(d) ? '' : 'disabled'} onclick="loadOmnifySearch('${esc(q)}',${page + 1})">Berikutnya &#8594;</button>
        </div>
      </section>
    `);
  } catch (e) {
    if (!stale(gen)) setView(gen, `${omSearchBar(q, '')}${omFallbackBar(e.message, `loadOmnifySearch(${JSON.stringify(q).replace(/"/g, '&quot;')},${page})`)}`);
  }
}

async function loadOmnifyDetail(id) {
  omDestroyHls();
  setActiveNav('omnify');
  const gen = view('loadOmnifyDetail', [id]);
  setView(gen, '<div class="nk-empty">Memuat detail anime...</div>');
  try {
    const d = await omFetch(`/anime/detail?id=${encodeURIComponent(id)}`);
    if (stale(gen)) return;
    const info = d?.data?.anime || d?.data?.info || d?.data || d;
    const eps = Array.isArray(info?.episodes) ? info.episodes
      : Array.isArray(d?.data?.episodes) ? d.data.episodes
      : Array.isArray(d?.episodes) ? d.episodes : [];
    omnifyState.detail = { id, info, eps };

    const title = String(omPick(info, ['title', 'name', 'judul'], 'Untitled'));
    const cover = String(omPick(info, ['poster', 'cover', 'image', 'thumbnail', 'thumb']));
    const desc = String(omPick(info, ['synopsis', 'description', 'sinopsis', 'overview'], 'Sinopsis belum tersedia.'));
    const rawGenres = info?.genres || info?.genre || [];
    const genres = Array.isArray(rawGenres)
      ? rawGenres.map(g => typeof g === 'string' ? g : omPick(g, ['name', 'title', 'label'])).filter(Boolean)
      : String(rawGenres).split(',').map(x => x.trim()).filter(Boolean);
    const metaParts = [omPick(info, ['type', 'format']), omPick(info, ['status']), omPick(info, ['year', 'release_year'])].filter(Boolean).map(esc);
    const scoreVal = omPick(info, ['score', 'rating']);
    if (scoreVal) metaParts.push(`${starIconSvg} ${esc(scoreVal)}`);
    const metaHtml = metaParts.join(' · ');

    setView(gen, `
      <div class="nk-crumb"><button onclick="loadOmnifyHome()">&#8592; OmnifyAnime</button><span>/</span><span>Detail</span></div>
      <section class="nk-detail">
        <div class="nk-cover">${cover ? `<img src="${esc(cover)}" alt="${esc(title)}">` : '<div class="nk-noimg">No image</div>'}</div>
        <div class="nk-detail-body">
          <span class="nk-kicker">${metaHtml || 'OMNIFYANIME'}</span>
          <h1>${esc(title)}</h1>
          <div class="nk-tags">${genres.slice(0, 8).map(g => `<span class="nk-tag">${esc(g)}</span>`).join('')}</div>
          <p class="ai-desc">${esc(desc)}</p>
          ${eps.length ? `<div class="nk-row"><button class="btn btn-primary" data-ep="${esc(omPick(eps[0], ['id', 'slug', 'episode_id', 'url']))}" onclick="loadOmnifyWatch(this.dataset.ep)">${playIconSvg} Tonton Sekarang</button></div>` : ''}
        </div>
      </section>
      <section class="nk-section">
        <div class="nk-section-head"><h2>Daftar Episode</h2><span>${eps.length} episode</span></div>
        ${eps.length
          ? `${typeof episodeToolsHtml === 'function' ? episodeToolsHtml('detailEps', eps.length, 'asc') : ''}<div class="kuro-eps" id="detailEps"></div>`
          : '<div class="nk-empty">Belum ada episode tersedia.</div>'}
      </section>
    `);
    if (eps.length && typeof epRegister === 'function') {
      epRegister('detailEps', eps, (ep, idx) => {
        const epId = omPick(ep, ['id', 'slug', 'episode_id', 'url']);
        const num = omPick(ep, ['number', 'episode', 'ep'], idx + 1);
        const epTitle = omPick(ep, ['title', 'name'], `Episode ${num}`);
        return `<button type="button" class="kuro-ep" data-ep="${esc(epId)}" onclick="loadOmnifyWatch(this.dataset.ep)"><b>EP ${esc(num)}</b><span>${esc(epTitle)}</span></button>`;
      }, 'asc');
    }
    scrollTo(0, 0);
  } catch (e) {
    if (!stale(gen)) setView(gen, omFallbackBar(e.message));
  }
}

function omExtractStreams(d) {
  const root = d?.data ?? d;
  const out = [];
  const push = (obj, labelFallback) => {
    const url = omPick(obj, ['url', 'file', 'src', 'stream_url', 'embed', 'link', 'hls']);
    if (!url || typeof url !== 'string') return;
    const label = String(omPick(obj, ['name', 'server', 'label', 'quality', 'resolution', 'provider'], labelFallback));
    const quality = String(omPick(obj, ['quality', 'resolution']));
    const full = quality && !label.includes(quality) ? `${label} · ${quality}` : label;
    out.push({ label: full, url, type: String(omPick(obj, ['type', 'kind', 'format'])).toLowerCase() });
  };
  for (const key of ['streams', 'servers', 'sources', 'links', 'mirror', 'mirrors', 'embeds']) {
    const arr = root?.[key];
    if (Array.isArray(arr)) arr.forEach((x, i) => push(x, `Server ${i + 1}`));
  }
  if (!out.length) {
    const direct = omPick(root, ['stream_url', 'url', 'embed', 'hls', 'default_stream']);
    if (direct && typeof direct === 'string') out.push({ label: 'Server Utama', url: direct, type: '' });
  }
  return out;
}

async function loadOmnifyWatch(epId) {
  omDestroyHls();
  setActiveNav('omnify');
  const gen = view('loadOmnifyWatch', [epId]);
  setView(gen, '<div class="nk-empty">Memuat stream episode...</div>');
  try {
    const d = await omFetch(`/anime/episode?id=${encodeURIComponent(epId)}`);
    if (stale(gen)) return;
    const streams = omExtractStreams(d);
    omnifyState.streams = streams;
    omnifyState.epId = epId;
    const info = d?.data || d;
    const title = String(omPick(info, ['title', 'name', 'episode_title'], omnifyState.detail?.info?.title || epId));
    const backId = omnifyState.detail?.id || '';
    const sideEps = omnifyState.detail?.eps || [];
    const curIdx = sideEps.findIndex(x => String(omPick(x, ['id', 'slug', 'episode_id', 'url'])) === String(epId));
    const prevEp = curIdx > 0 ? omPick(sideEps[curIdx - 1], ['id', 'slug', 'episode_id', 'url']) : '';
    const nextEp = curIdx >= 0 && curIdx < sideEps.length - 1 ? omPick(sideEps[curIdx + 1], ['id', 'slug', 'episode_id', 'url']) : '';

    setView(gen, `
      <div class="nk-crumb">
        ${backId ? `<button type="button" data-id="${esc(backId)}" onclick="loadOmnifyDetail(this.dataset.id)">&#8592; Detail</button>` : '<button type="button" onclick="loadOmnifyHome()">&#8592; OmnifyAnime</button>'}
        <span>/</span>
        <span>Pemutar</span>
      </div>
      <div class="${watchShellClass()}" tabindex="-1">
        <div class="watch-main">
          <div class="ai-stage kuro-stage" id="omStage">
            <video id="omVideo" controls playsinline class="hidden"></video>
            <iframe id="omFrame" src="" allowfullscreen="true" frameborder="0" title="OmnifyAnime Player" class="hidden"></iframe>
            <div class="nk-idle" id="omIdle"><span>${playIconSvg}</span><p>Pilih server untuk memutar</p></div>
          </div>
          ${watchToolbarHtml({
            title,
            subtitle: `OmnifyAnime · ${streams.length} server`,
            prevAttr: prevEp ? `data-ep="${esc(prevEp)}" onclick="loadOmnifyWatch(this.dataset.ep)"` : '',
            nextAttr: nextEp ? `data-ep="${esc(nextEp)}" onclick="loadOmnifyWatch(this.dataset.ep)"` : '',
            backHtml: backId ? `<button type="button" class="btn btn-secondary watch-btn" data-id="${esc(backId)}" onclick="loadOmnifyDetail(this.dataset.id)">Detail</button>` : `<button type="button" class="btn btn-secondary watch-btn" onclick="loadOmnifyHome()">Katalog</button>`
          })}
          <section class="watch-servers-panel">
            <div class="nk-section-head"><h2>Pilih Server</h2><span>${streams.length} server</span></div>
            <div class="nk-servers" id="omServers">
              ${streams.length
                ? streams.map((s, i) => `<button type="button" class="nk-srv ${i === 0 ? 'active' : ''}" aria-pressed="${i === 0 ? 'true' : 'false'}" onclick="omPlay(${i})">${esc(s.label)}</button>`).join('')
                : '<div class="nk-empty">Tidak ada server stream untuk episode ini.</div>'}
            </div>
          </section>
        </div>
        ${watchSideHtml(sideEps, epId, 'omnify')}
      </div>
    `);
    if (sideEps.length && typeof epRegister === 'function') {
      epRegister('watchEpList', sideEps, (x, i) => watchEpItemSingle(x, i, epId, 'omnify'), 'asc');
    }
    scrollTo(0, 0);
    if (streams.length) omPlay(0);
  } catch (e) {
    if (!stale(gen)) setView(gen, omFallbackBar(e.message));
  }
}

function omPlay(idx) {
  const s = omnifyState.streams[idx];
  if (!s?.url) return;
  omDestroyHls();
  const video = document.getElementById('omVideo');
  const frame = document.getElementById('omFrame');
  const idle = document.getElementById('omIdle');
  const stage = document.getElementById('omStage');
  if (!video || !frame) return;

  document.querySelectorAll('#omServers .nk-srv').forEach((b, i) => { b.classList.toggle('active', i === idx); b.setAttribute('aria-pressed', String(i === idx)); });
  stage?.classList.add('playing');
  if (idle) idle.classList.add('hidden');

  const isHls = /\.m3u8(\?|$)/i.test(s.url) || s.type === 'hls';
  const isMp4 = /\.(mp4|webm)(\?|$)/i.test(s.url) || s.type === 'mp4';

  if (isHls) {
    frame.src = '';
    frame.classList.add('hidden');
    video.classList.remove('hidden');
    if (window.Hls && Hls.isSupported()) {
      const hls = new Hls({ enableWorker: true });
      omnifyState.hls = hls;
      hls.loadSource(s.url);
      hls.attachMedia(video);
      hls.on(Hls.Events.MANIFEST_PARSED, () => video.play().catch(() => {}));
      hls.on(Hls.Events.ERROR, (_, data) => {
        if (data?.fatal) showToast?.('Stream error, coba server lain');
      });
    } else {
      video.src = s.url;
      video.play().catch(() => {});
    }
  } else if (isMp4) {
    frame.src = '';
    frame.classList.add('hidden');
    video.classList.remove('hidden');
    video.src = s.url;
    video.play().catch(() => {});
  } else {
    video.pause();
    video.classList.add('hidden');
    frame.classList.remove('hidden');
    frame.src = s.url;
  }
  showToast?.(`Memutar ${s.label}...`);
}
