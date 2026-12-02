// ===== Wolf of de Heikantstraat – gedeelde logica =====
const KEY = 'wolf_beurs_v1';
const ch = window.BroadcastChannel ? new BroadcastChannel(KEY) : null;
const $ = (q, r = document) => r.querySelector(q);
const uid = () => Math.random().toString(36).slice(2, 8);
const r2 = n => Math.round(n * 100) / 100;
const eur = n => '€' + r2(n).toLocaleString('nl-BE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
const pick = a => a[Math.floor(Math.random() * a.length)];

const mkCo = (name, tag, price, vol, drift) => ({ id: uid(), name, tag, price, vol, drift, base: price, hist: [price] });


function seed() {
  const colors = ['#e63946', '#f4a261', '#2a9d8f', '#4cc9f0', '#b5179e', '#90be6d'];
  const companies = [
    mkCo('Heikant Bank', 'HKB', 100, 1.5, 0.1),
    mkCo('Frituur Frieten NV', 'FRI', 60, 2.5, 0.05),
    mkCo('Crypto Konijn', 'BNY', 40, 7, 0),
    mkCo('Scouts Energie', 'ZON', 80, 3, 0.1),
    mkCo('Fiets & Zo', 'FTS', 50, 2, 0.05),
    mkCo('Drankautomaat BV', 'DRK', 70, 4, 0),
  ];
  return {
    running: false, tickMs: 5000, last: Date.now(), endsAt: null, hideRanking: false,
    banner: null, news: [], log: [], companies,
    teams: colors.map((c, i) => ({ id: uid(), name: 'Team ' + (i + 1), color: c, cash: 0, shares: {}, assets: [] })),
    props: [
      { id: 'huis', name: 'Huis', price: 500, income: 5, fake: 0 },
      { id: 'auto', name: 'Auto', price: 250, income: 1, fake: 0 },
      { id: 'goud', name: 'Goud', price: 300, income: 0, fake: 0 },
      { id: 'kunst', name: 'Kunst', price: 200, income: 0, fake: 40 },
    ],
  };
}

function load() {
  try { const s = JSON.parse(localStorage.getItem(KEY)); if (s && s.companies) return s; } catch (e) {}
  return seed();
}
function save(s) {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) { console.error(e); }
  ch && ch.postMessage(1);
}
function listen(cb) {
  window.addEventListener('storage', e => e.key === KEY && cb());
  if (ch) ch.onmessage = () => cb();
}

// ----- berekeningen -----
const price = (s, id) => (s.companies.find(c => c.id === id) || {}).price || 0;
function capital(s, t) { // enkel aandelen + eigendommen; cash telt NIET mee
  const sh = Object.entries(t.shares).reduce((a, [id, n]) => a + n * price(s, id), 0);
  return r2(sh + t.assets.reduce((a, x) => a + x.val, 0));
}
const logit = (s, x) => { s.log.unshift({ t: Date.now(), x }); s.log.length = Math.min(s.log.length, 60); };
const idxVal = s => r2(s.companies.reduce((a, c) => a + c.price / (c.base || c.hist[0] || c.price), 0) / Math.max(1, s.companies.length) * 1000);
const pushIdx = s => { (s.idx = s.idx || []).push(idxVal(s)); if (s.idx.length > 120) s.idx.shift(); };
const pushHist = c => { c.hist.push(c.price); if (c.hist.length > 80) c.hist.shift(); };

// ----- koersmotor -----
function tick(s) {
  const k = s.chaos ?? 1; // willekeurfactor (admin)
  s.companies.forEach(c => {
    // slingerende trend: onthoudt de vorige richting, maar verandert willekeurig van koers
    c.trend = (c.trend || 0) * 0.85 + (Math.random() - 0.5) * c.vol * 0.9 * k;
    const g = (Math.random() + Math.random() + Math.random() - 1.5) * 2;
    let pct = c.drift / 100 + c.trend / 100 + (c.vol / 100) * g * k;
    if (Math.random() < 0.04 * k) pct += (Math.random() < 0.5 ? -1 : 1) * (c.vol / 100) * (2 + Math.random() * 3); // plotse sprong
    c.price = Math.max(1, r2(c.price * (1 + pct)));
    pushHist(c);
  });
  s.teams.forEach(t => t.assets.forEach(a => {
    const p = s.props.find(p => p.id === a.pid);
    if (p && a.val > 0) t.cash = r2(t.cash + p.income * s.tickMs / 60000);
  }));
  pushIdx(s);
}
function catchUp(s) { // haalt gemiste ticks in (browser throttle)
  if (!s.running) { s.last = Date.now(); return false; }
  let n = Math.min(20, Math.floor((Date.now() - s.last) / s.tickMs));
  if (n < 1) return false;
  s.last += n * s.tickMs;
  while (n--) tick(s);
  return true;
}

// ----- handmatige ingrepen -----
function shock(s, cid, pct, text, popup = true) {
  const c = s.companies.find(c => c.id === cid); if (!c) return;
  c.price = Math.max(1, r2(c.price * (1 + pct / 100))); pushHist(c);
  if (text) { s.news.unshift({ t: Date.now(), x: text }); s.news.length = Math.min(s.news.length, 15); }
  if (popup) s.banner = { ts: Date.now(), kind: pct >= 0 ? 'up' : 'down', x: text || `${c.name} ${pct > 0 ? '+' : ''}${pct}%`, tag: c.tag, pct };
  pushIdx(s);
  logit(s, `${c.tag} ${pct > 0 ? '+' : ''}${pct}%${text ? ' – ' + text : ''}`);
}
// beurscrash / beursstijging: avg = gemiddeld % (negatief = crash), variation = hoe verschillend de bedrijven reageren (0 = allemaal gelijk, 1 = erg uiteenlopend)
function marketMove(s, avg, variation, text, popup = true) {
  const v = Math.min(1, Math.max(0, variation));
  const parts = s.companies.map(c => {
    const f = Math.max(0.05, 1 + (Math.random() * 2 - 1) * v); // zelfde richting, andere kracht
    const pct = r2(avg * f);
    c.price = Math.max(1, r2(c.price * (1 + pct / 100))); pushHist(c);
    return `${c.tag} ${pct > 0 ? '+' : ''}${pct}%`;
  });
  const msg = text || (avg < 0 ? 'BEURSCRASH! De markt stort in.' : 'BEURSRALLY! De markt schiet omhoog.');
  s.news.unshift({ t: Date.now(), x: msg }); s.news.length = Math.min(s.news.length, 15);
  if (popup) s.banner = { ts: Date.now(), kind: avg >= 0 ? 'up' : 'down', x: msg, tag: 'BEURS', pct: avg };
  pushIdx(s);
  logit(s, `${avg < 0 ? 'CRASH' : 'STIJGING'} gem. ${avg}%: ${parts.join(', ')}`);
}