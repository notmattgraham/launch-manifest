// Launch Manifest: upcoming SpaceX launches from The Space Devs' Launch Library 2 (free, CORS-enabled).
// The free API allows 15 requests an hour per IP, so the app fetches at most every 5 minutes, keeps the
// last good copy in localStorage (shown instantly and when offline), and backs off if it's rate limited.

const DEFAULT_API = 'https://ll.thespacedevs.com/2.3.0/launches/upcoming/?lsp__id=121&limit=100&mode=normal';
// ?src=dev/sample-upcoming.json loads saved data instead (for local testing without using up the API limit).
const API = new URLSearchParams(location.search).get('src') || DEFAULT_API;
const REFRESH_MS = 5 * 60_000;
const CHANGE_TTL = 48 * 3600_000; // how long "Moved" / "New" marks stay visible
const KEY = { data: 'lm.data.v1', changes: 'lm.changes.v1', backoff: 'lm.backoff', filter: 'lm.filter' };

const VEHICLES = ['Falcon 9', 'Falcon Heavy', 'Starship'];
const EXACT = new Set(['SEC', 'MIN', 'HR']);

// ---------- tiny helpers ----------
const $ = (s, el = document) => el.querySelector(s);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
class Raw { constructor(s) { this.s = s; } toString() { return this.s; } }
const raw = (s) => new Raw(s);
const h = (strings, ...vals) => raw(strings.reduce((out, s, i) => {
  const v = vals[i - 1];
  const part = v instanceof Raw ? v.s : Array.isArray(v) ? v.map((x) => (x instanceof Raw ? x.s : esc(x))).join('') : v === false || v == null ? '' : esc(v);
  return out + part + s;
}));
const read = (k, fallback = null) => { try { return JSON.parse(localStorage.getItem(k)) ?? fallback; } catch { return fallback; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode / full */ } };

// ---------- data shaping ----------
function vehicleOf(cfg = {}) {
  const n = `${cfg.name ?? ''} ${cfg.full_name ?? ''}`;
  if (/starship/i.test(n)) return 'Starship';
  if (/falcon heavy/i.test(n)) return 'Falcon Heavy';
  if (/falcon 9/i.test(n)) return 'Falcon 9';
  return cfg.name || 'Unknown';
}
const shortPad = (name = '') => name
  .replace(/^Space Launch Complex\s+/i, 'SLC-')
  .replace(/^Launch Complex\s+/i, 'LC-')
  .replace(/^Unknown Pad$/i, 'Pad TBD');
const shortSite = (loc = '') => loc.replace(/,\s*USA$/i, '');

function slim(l) {
  const cfg = l.rocket?.configuration ?? {};
  return {
    id: l.id,
    slug: l.slug,
    name: l.mission?.name || l.name.split('|').pop().trim(),
    vehicle: vehicleOf(cfg),
    variant: cfg.full_name || cfg.name || '',
    net: l.net,
    precision: l.net_precision?.abbrev || 'MIN',
    precisionName: l.net_precision?.name || '',
    windowStart: l.window_start,
    windowEnd: l.window_end,
    status: { id: l.status?.id, abbrev: l.status?.abbrev || 'TBD', name: l.status?.name || 'To Be Determined', description: l.status?.description || '' },
    pad: shortPad(l.pad?.name),
    padFull: l.pad?.name || '',
    site: shortSite(l.pad?.location?.name),
    mapUrl: l.pad?.map_url || null,
    image: l.image?.image_url || null,
    credit: l.image?.credit || null,
    missionType: l.mission?.type || null,
    description: l.mission?.description || '',
    orbit: l.mission?.orbit?.name || null,
    probability: l.probability,
    webcastLive: Boolean(l.webcast_live),
    updated: l.last_updated,
  };
}

// ---------- time formatting (device time zone) ----------
const fmt = (opts) => new Intl.DateTimeFormat(undefined, opts);
const tzName = (d) => fmt({ timeZoneName: 'short' }).formatToParts(d).find((p) => p.type === 'timeZoneName')?.value ?? '';
const timeOf = (d) => fmt({ hour: 'numeric', minute: '2-digit' }).format(d);
const isExact = (l) => EXACT.has(l.precision);
const isDay = (l) => l.precision === 'D' || l.precision === 'DAY';
const isPast = (l) => [3, 4, 7].includes(l.status.id); // success, failure, partial failure (still in "upcoming" briefly)
const utcYear = (d) => d.getUTCFullYear();

function vagueLabel(l) {
  const d = new Date(l.net);
  const p = l.precision;
  if (p === 'M') return `${fmt({ month: 'long', timeZone: 'UTC' }).format(d)} ${utcYear(d)}`;
  if (/^Q[1-4]$/.test(p) || /^H[12]$/.test(p)) return `${p} ${utcYear(d)}`;
  if (p === 'W') return `Week of ${fmt({ month: 'short', day: 'numeric', timeZone: 'UTC' }).format(new Date(d.getTime() - 6 * 86400_000))}`;
  if (p === 'FY') return `FY ${utcYear(d)}`;
  if (p === 'Y') return `${utcYear(d)}`;
  if (p === 'DEC') return `${Math.floor(utcYear(d) / 10) * 10}s`;
  return l.precisionName || 'TBD';
}
function whenText(l) {
  const d = new Date(l.net);
  if (isExact(l)) {
    const t = l.precision === 'HR' ? `~${fmt({ hour: 'numeric' }).format(d)}` : timeOf(d);
    return `${fmt({ weekday: 'short', month: 'short', day: 'numeric' }).format(d)} · ${t} ${tzName(d)}`;
  }
  if (isDay(l)) return `${fmt({ weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' }).format(d)} · Time TBD`;
  return `NET ${vagueLabel(l)}`;
}
function groupOf(l) {
  if (isExact(l)) return fmt({ month: 'long', year: 'numeric' }).format(new Date(l.net));
  if (isDay(l) || l.precision === 'M' || l.precision === 'W') return fmt({ month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(l.net));
  return vagueLabel(l);
}
function dateBlock(l) {
  const d = new Date(l.net);
  if (isExact(l)) return h`<div class="date"><span class="m">${fmt({ month: 'short' }).format(d)}</span><span class="d">${d.getDate()}</span></div>`;
  if (isDay(l)) return h`<div class="date"><span class="m">${fmt({ month: 'short', timeZone: 'UTC' }).format(d)}</span><span class="d">${d.getUTCDate()}</span></div>`;
  const p = l.precision;
  const top = p === 'M' ? fmt({ month: 'short', timeZone: 'UTC' }).format(d) : 'NET';
  const bottom = p === 'M' ? 'TBD' : /^[QH][1-4]$/.test(p) ? p : p === 'W' ? 'WK' : `’${String(utcYear(d)).slice(-2)}`;
  return h`<div class="date vague"><span class="m">${top}</span><span class="d">${bottom}</span></div>`;
}
function statusChip(l) {
  const a = l.status.abbrev;
  if (l.webcastLive && !isPast(l)) return h`<span class="chip live" title="Webcast is live">Live</span>`;
  const cls = { Go: 'go', TBD: 'tbd', TBC: 'tbc', Hold: 'hold', 'In Flight': 'go', Success: 'go', Failure: 'bad', 'Partial Failure': 'bad' }[a] ?? 'tbd';
  const label = { Go: 'Go for launch', TBD: isExact(l) ? 'Time TBD' : 'Estimated', TBC: 'To be confirmed', Hold: 'Hold', 'In Flight': 'In flight', Success: 'Launched', Failure: 'Failure', 'Partial Failure': 'Partial failure' }[a] ?? l.status.name;
  return h`<span class="chip ${cls}" title="${l.status.description}">${label}</span>`;
}

// ---------- state ----------
const S = {
  data: read(KEY.data),          // { fetchedAt, launches: [...] }
  changes: read(KEY.changes, {}),// { [id]: { at, kind: 'moved'|'new'|'status', wasWhen?, wasStatus? } }
  filter: read(KEY.filter, 'All'),
  error: null,
  busy: false,
};

function recordChanges(prev, next) {
  if (!prev?.length) return;
  const old = new Map(prev.map((l) => [l.id, l]));
  const now = Date.now();
  for (const l of next) {
    const o = old.get(l.id);
    if (!o) { S.changes[l.id] = { at: now, kind: 'new' }; continue; }
    if (o.net !== l.net || o.precision !== l.precision) S.changes[l.id] = { at: now, kind: 'moved', wasWhen: whenText(o) };
    else if (o.status.abbrev !== l.status.abbrev) S.changes[l.id] = { at: now, kind: 'status', wasStatus: o.status.name };
  }
}
function pruneChanges() {
  const now = Date.now();
  const ids = new Set((S.data?.launches ?? []).map((l) => l.id));
  for (const [id, c] of Object.entries(S.changes)) if (now - c.at > CHANGE_TTL || !ids.has(id)) delete S.changes[id];
  write(KEY.changes, S.changes);
}

// ---------- fetching ----------
async function refresh({ force = false } = {}) {
  const age = S.data ? Date.now() - S.data.fetchedAt : Infinity;
  if (!force && age < REFRESH_MS) return;
  if (force && age < 30_000) return;                       // don't burn the hourly limit on repeat taps
  const backoff = read(KEY.backoff, 0);
  if (Date.now() < backoff) { S.error = `Data source busy. Retrying ${timeOf(new Date(backoff))}.`; return renderSync(); }
  S.busy = true; renderSync();
  try {
    const res = await fetch(API, { cache: 'no-store', headers: { Accept: 'application/json' } });
    if (res.status === 429) {
      const wait = Number(res.headers.get('Retry-After')) || 15 * 60;
      write(KEY.backoff, Date.now() + wait * 1000);
      throw new Error(`Data source busy. Retrying ${timeOf(new Date(Date.now() + wait * 1000))}.`);
    }
    if (!res.ok) throw new Error(`Couldn’t refresh (HTTP ${res.status}).`);
    const json = await res.json();
    const launches = (json.results ?? []).map(slim);
    recordChanges(S.data?.launches, launches);
    S.data = { fetchedAt: Date.now(), launches, total: json.count ?? launches.length };
    write(KEY.data, S.data);
    pruneChanges();
    S.error = null;
  } catch (e) {
    S.error = e.message && !/fetch|network|load failed/i.test(e.message) ? e.message : 'Offline. Showing saved launches.';
  } finally {
    S.busy = false;
    render();
  }
}

// ---------- rendering ----------
let heroLaunch = null;

function ago(ts) {
  const s = Math.round((Date.now() - ts) / 1000);
  if (s < 45) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const hr = Math.round(m / 60);
  return hr < 24 ? `${hr} hr ago` : fmt({ month: 'short', day: 'numeric' }).format(ts);
}
function renderSync() {
  const el = $('#sync');
  el.classList.toggle('busy', S.busy);
  el.classList.toggle('stale', Boolean(S.error) || (S.data && Date.now() - S.data.fetchedAt > 3 * REFRESH_MS));
  $('#sync-text').textContent = S.busy ? 'Updating' : S.error && !S.data ? 'Offline' : S.data ? `Updated ${ago(S.data.fetchedAt)}` : 'Loading';
  el.title = S.error ?? 'Tap to refresh';
}

function visible() {
  const all = S.data?.launches ?? [];
  return S.filter === 'All' ? all : all.filter((l) => l.vehicle === S.filter);
}

function renderHero() {
  const list = visible().filter((l) => !isPast(l));
  const l = list[0];
  heroLaunch = l ?? null;
  const hero = $('#hero');
  if (!l) {
    hero.style.backgroundImage = '';
    hero.innerHTML = String(h`<div class="hero-inner"><p class="eyebrow">Next launch</p><h1 class="loading-title">${S.data ? 'Nothing scheduled' : S.error ?? 'Loading manifest…'}</h1></div>`);
    return;
  }
  hero.style.backgroundImage = l.image ? `url("${l.image.replace(/"/g, '%22')}")` : '';
  const c = S.changes[l.id];
  hero.innerHTML = String(h`<div class="hero-inner">
    <p class="eyebrow">Next ${S.filter === 'All' ? '' : `${S.filter} `}launch</p>
    <h1>${l.name.replace(/-/g, '\u2011')}</h1>
    <div class="meta"><span><b>${l.vehicle}</b>${l.variant && l.variant !== l.vehicle ? ` · ${l.variant.replace(l.vehicle, '').trim()}` : ''}</span><span>${l.pad} · ${l.site}</span></div>
    ${isExact(l) || isDay(l) ? h`<p class="when">${whenText(l)}</p>` : ''}
    ${isExact(l) ? h`<div class="countdown" id="countdown" aria-label="Countdown"></div>` : h`<p class="target"><small>Target</small>${vagueLabel(l)}</p>`}
    <div class="chips" style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:22px">${statusChip(l)}${c ? changeChip(c) : ''}</div>
    <button class="btn" data-open="${l.id}">Mission details</button>
  </div>${l.image && l.credit ? h`<span class="credit">Photo: ${l.credit}</span>` : ''}`);
  tick();
}

function tick() {
  const el = $('#countdown');
  if (!el || !heroLaunch) return;
  const diff = new Date(heroLaunch.net).getTime() - Date.now();
  const t = Math.abs(diff);
  const parts = [[Math.floor(t / 86400_000), 'Days'], [Math.floor(t / 3600_000) % 24, 'Hrs'], [Math.floor(t / 60_000) % 60, 'Mins'], [Math.floor(t / 1000) % 60, 'Secs']];
  if (diff < 0 && heroLaunch.status.abbrev !== 'In Flight' && t > 3 * 3600_000) { el.innerHTML = '<p class="target"><small>Status</small>Awaiting update</p>'; return; }
  el.innerHTML = String(h`<span class="sign">T${diff < 0 ? '+' : '−'}</span>${parts.map(([n, lbl]) => h`<div class="unit"><span class="num">${String(n).padStart(2, '0')}</span><span class="lbl">${lbl}</span></div>`)}`);
}

function changeChip(c) {
  if (c.kind === 'new') return h`<span class="chip change">New</span>`;
  if (c.kind === 'moved') return h`<span class="chip change">Date changed</span>`;
  return h`<span class="chip change">Status changed</span>`;
}

function renderFilters() {
  const all = S.data?.launches ?? [];
  const count = (v) => (v === 'All' ? all.length : all.filter((l) => l.vehicle === v).length);
  const opts = ['All', ...VEHICLES];
  $('#filters').innerHTML = String(h`${opts.map((v) => h`<button type="button" data-filter="${v}" aria-pressed="${S.filter === v}">${v}${S.data ? h`<span>${count(v)}</span>` : ''}</button>`)}`);
}

function row(l) {
  const c = S.changes[l.id];
  return h`<button class="row ${isPast(l) ? 'past' : ''}" data-open="${l.id}">
    ${dateBlock(l)}
    <div class="main">
      <div class="name">${l.name}</div>
      <div class="vehicle"><b>${l.vehicle}</b>${l.missionType ? ` · ${l.missionType}` : ''}</div>
      <div class="where">${l.pad} · ${l.site}</div>
      <div class="time">${whenText(l)}</div>
      ${c?.kind === 'moved' ? h`<div class="was">Was ${c.wasWhen}</div>` : ''}
      ${c?.kind === 'status' ? h`<div class="was">Was “${c.wasStatus}”</div>` : ''}
      <div class="chips">${statusChip(l)}${c ? changeChip(c) : ''}</div>
    </div>
  </button>`;
}

function renderList() {
  const el = $('#list');
  if (!S.data) { el.innerHTML = String(h`<p class="empty">${S.error ?? 'Loading launches…'}</p>`); return; }
  const list = visible();
  if (!list.length) { el.innerHTML = String(h`<p class="empty">No upcoming ${S.filter} launches listed</p>`); return; }
  const groups = new Map();
  for (const l of list) { const k = groupOf(l); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(l); }
  const hidden = (S.data.total ?? 0) - S.data.launches.length;
  el.innerHTML = String(h`${[...groups].map(([k, ls]) => h`<div class="group"><h2>${k}</h2>${ls.map(row)}</div>`)}
    ${hidden > 0 && S.filter === 'All' ? h`<p class="more">+ ${hidden} more launches further out</p>` : ''}`);
}

function render() { renderSync(); renderFilters(); renderHero(); renderList(); }

// ---------- detail sheet ----------
function openDetail(id) {
  const l = S.data?.launches.find((x) => x.id === id);
  if (!l) return;
  const fact = (k, v) => (v ? h`<div><dt>${k}</dt><dd>${v}</dd></div>` : '');
  const win = l.windowStart && l.windowEnd && l.windowStart !== l.windowEnd && isExact(l)
    ? `${timeOf(new Date(l.windowStart))} – ${timeOf(new Date(l.windowEnd))} ${tzName(new Date(l.windowStart))}` : null;
  const c = S.changes[l.id];
  $('#sheet-root').innerHTML = String(h`<div class="backdrop" data-close></div>
    <div class="sheet" role="dialog" aria-modal="true" aria-label="${l.name}">
      <div class="media" style="${l.image ? `background-image:url('${l.image.replace(/'/g, '%27')}')` : ''}"><button class="close" data-close aria-label="Close">×</button></div>
      <div class="body">
        <p class="eyebrow">${l.vehicle} · ${l.pad}</p>
        <h3>${l.name}</h3>
        <div style="display:flex;gap:8px;flex-wrap:wrap">${statusChip(l)}${c ? changeChip(c) : ''}</div>
        ${l.description ? h`<p class="desc">${l.description}</p>` : ''}
        <dl class="facts">
          ${fact('Launch', whenText(l))}
          ${c?.kind === 'moved' ? fact('Previously', c.wasWhen) : ''}
          ${fact('Window', win)}
          ${fact('Vehicle', l.variant || l.vehicle)}
          ${fact('Launch site', h`${l.padFull}<br>${l.site}`)}
          ${fact('Orbit', l.orbit)}
          ${fact('Mission type', l.missionType)}
          ${fact('Weather', l.probability != null ? `${l.probability}% go` : null)}
          ${fact('Status', l.status.description || l.status.name)}
          ${fact('Data updated', l.updated ? `${fmt({ month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(l.updated))}` : null)}
        </dl>
        <div class="actions">
          ${l.mapUrl ? h`<a class="btn small" href="${l.mapUrl}" target="_blank" rel="noopener">Map of pad</a>` : ''}
          ${isExact(l) ? h`<button class="btn small" data-ics="${l.id}">Add to calendar</button>` : ''}
        </div>
      </div>
    </div>`);
  document.body.style.overflow = 'hidden';
}
function closeDetail() { $('#sheet-root').innerHTML = ''; document.body.style.overflow = ''; }

function downloadIcs(id) {
  const l = S.data?.launches.find((x) => x.id === id);
  if (!l) return;
  const stamp = (d) => new Date(d).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const end = l.windowEnd && l.windowEnd > l.net ? l.windowEnd : new Date(new Date(l.net).getTime() + 3600_000).toISOString();
  const text = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Launch Manifest//EN', 'BEGIN:VEVENT',
    `UID:${l.id}@launch-manifest`, `DTSTAMP:${stamp(Date.now())}`, `DTSTART:${stamp(l.net)}`, `DTEND:${stamp(end)}`,
    `SUMMARY:${l.vehicle} · ${l.name}`.replace(/[,;]/g, '\\$&'), `LOCATION:${`${l.padFull}, ${l.site}`.replace(/[,;]/g, '\\$&')}`,
    'DESCRIPTION:Launch times can change. Check Launch Manifest for the latest.', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'text/calendar' }));
  a.download = `${l.slug || 'launch'}.ics`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

// ---------- events ----------
document.addEventListener('click', (e) => {
  const t = e.target.closest('[data-open],[data-close],[data-filter],[data-ics],#sync');
  if (!t) return;
  if (t.id === 'sync') return refresh({ force: true });
  if (t.dataset.open) return openDetail(t.dataset.open);
  if ('close' in t.dataset) return closeDetail();
  if (t.dataset.ics) return downloadIcs(t.dataset.ics);
  if (t.dataset.filter) {
    S.filter = t.dataset.filter; write(KEY.filter, S.filter);
    renderFilters(); renderHero(); renderList();
  }
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeDetail(); });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { refresh(); render(); } });
setInterval(tick, 1000);
setInterval(() => { if (document.visibilityState === 'visible') { refresh(); renderSync(); } }, 60_000);

if (!VEHICLES.includes(S.filter) && S.filter !== 'All') S.filter = 'All';
pruneChanges();
render();
refresh();

if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
