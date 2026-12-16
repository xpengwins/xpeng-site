/* Admin XPeng - berjalan 100% di browser HP. Data disimpan ke GitHub lewat API. */
(function () {
'use strict';
const $ = (s, r) => (r || document).querySelector(s), app = $('#app');
const E = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const S = { cfg: null, d: {}, sha: {}, tab: 'home', art: null, report: null };
const NAMES = ['site', 'models', 'upcoming', 'articles', 'keywords', 'backlinks', 'leasing', 'about', 'promo', 'profil', 'pengingat', 'bengkel', 'penawaran'];
const today = () => new Date().toISOString().slice(0, 10);
const rp = n => 'Rp' + Number(n || 0).toLocaleString('id-ID');
function toast(m, bad) { const t = document.createElement('div'); t.className = 'toast' + (bad ? ' bad' : ''); t.textContent = m; document.body.appendChild(t); setTimeout(() => t.remove(), bad ? 5000 : 2400); }

/* ---------- modal + konfirmasi sebelum aksi tombol ---------- */
function modal(html, mount) {
  const o = document.createElement('div'); o.className = 'mdl'; o.innerHTML = '<div class="mdlbox">' + html + '</div>'; document.body.appendChild(o);
  const close = () => o.remove(); o.addEventListener('click', e => { if (e.target === o) close(); });
  if (mount) mount(o.firstChild, close); return close;
}
function ask(msg, yes, danger) {
  modal('<h3>Konfirmasi</h3><p style="margin:8px 0 16px">' + E(msg) + '</p><div class="row"><button class="s" data-c="0">Batal</button><button data-c="1"' + (danger ? ' class="d"' : '') + '>Ya, lanjutkan</button></div>', (b, close) => {
    b.querySelector('[data-c="0"]').onclick = close; b.querySelector('[data-c="1"]').onclick = () => { close(); yes(); };
  });
}
/* Tombol aksi di halaman admin selalu minta konfirmasi. Dikecualikan: menu/navigasi, filter, halaman berikutnya, buka-tutup, tombol format teks, Kembali, Pratinjau, dan tombol di dalam jendela pilih (modal). */
const NOCONF = '.fl button,.pgr button,.cltool button,[data-go],[data-e],[data-cp],[data-ins],[data-lk],[data-idea],[data-noc],#tbl,#bk,#pv,#more,#new,#ideas,#bulksch,#upmain,#upbody,#vidb,#gu';
let cfOK = 0; const nativeConfirm = window.confirm.bind(window);
/* konfirmasi lama di dalam aksi yang baru saja disetujui tidak ditanyakan dua kali; peringatan penting (skor SEO, waktu lewat, tanda ⚠) tetap tampil */
window.confirm = m => (Date.now() - cfOK < 4000 && !/skor seo|waktu terbit sudah lewat|⚠/i.test(String(m))) ? true : nativeConfirm(m);
document.addEventListener('click', e => {
  const b = e.target.closest && e.target.closest('button'); if (!b || b.disabled || !b.closest('#v')) return;
  if (b.__ok) { b.__ok = false; cfOK = Date.now(); return; }
  if (b.matches(NOCONF)) return;
  e.preventDefault(); e.stopImmediatePropagation();
  const label = (b.textContent || '').replace(/\s+/g, ' ').trim() || 'aksi ini', bad = b.classList.contains('d');
  ask('Jalankan "' + label + '"?' + (bad ? ' Tindakan ini tidak bisa dibatalkan.' : ''), () => { b.__ok = true; b.click(); }, bad);
}, true);
const b64 = s => { const b = new TextEncoder().encode(s); let r = ''; b.forEach(x => r += String.fromCharCode(x)); return btoa(r); };
const unb64 = s => { const r = atob(s.replace(/\n/g, '')); const b = new Uint8Array(r.length); for (let i = 0; i < r.length; i++) b[i] = r.charCodeAt(i); return new TextDecoder().decode(b); };
const bufb64 = buf => { let r = '', b = new Uint8Array(buf); for (let i = 0; i < b.length; i += 0x8000) r += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); return btoa(r); };

/* ---------- penyimpanan token (opsional PIN, dienkripsi AES-GCM) ---------- */
const enc = new TextEncoder();
async function key(pin, salt) { const k = await crypto.subtle.importKey('raw', enc.encode(pin), 'PBKDF2', false, ['deriveKey']); return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 120000, hash: 'SHA-256' }, k, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']); }
async function seal(obj, pin) { const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12)); const c = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await key(pin, salt), enc.encode(JSON.stringify(obj))); return JSON.stringify({ s: bufb64(salt), i: bufb64(iv), c: bufb64(c) }); }
async function unseal(str, pin) { const o = JSON.parse(str), f = x => Uint8Array.from(atob(x), c => c.charCodeAt(0)); const p = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: f(o.i) }, await key(pin, f(o.s)), f(o.c)); return JSON.parse(new TextDecoder().decode(p)); }

/* ---------- GitHub API ---------- */
async function gh(path, opt = {}) {
  const c = S.cfg, r = await fetch('https://api.github.com/repos/' + c.owner + '/' + c.repo + (path ? '/' + path : ''), { ...opt, headers: { Authorization: 'Bearer ' + c.token, Accept: 'application/vnd.github+json', ...(opt.body ? { 'Content-Type': 'application/json' } : {}), ...(opt.headers || {}) } });
  if (!r.ok) { let m = ''; try { m = (await r.json()).message; } catch (e) {} const err = new Error('GitHub ' + r.status + ': ' + m); err.status = r.status; throw err; }
  return r.status === 204 ? null : r.json();
}
const enc2 = p => p.split('/').map(encodeURIComponent).join('/');
async function getFile(p) { const j = await gh('contents/' + enc2(p) + '?ref=' + S.cfg.branch); S.sha[p] = j.sha; return j; }
async function putFile(p, content64, msg, retry) {
  let sha = S.sha[p]; if (!sha) { try { sha = (await getFile(p)).sha; } catch (e) { if (e.status !== 404) throw e; } }
  try { const j = await gh('contents/' + enc2(p), { method: 'PUT', body: JSON.stringify({ message: msg || 'Update ' + p + ' via admin', content: content64, branch: S.cfg.branch, sha }) }); S.sha[p] = j.content.sha; return j; }
  catch (e) { if ((e.status === 409 || e.status === 422) && !retry) { delete S.sha[p]; return putFile(p, content64, msg, true); } throw e; }
}
async function delFile(p) { const j = await getFile(p); return gh('contents/' + enc2(p), { method: 'DELETE', body: JSON.stringify({ message: 'Hapus ' + p, sha: j.sha, branch: S.cfg.branch }) }); }
async function listDir(p) { try { return await gh('contents/' + enc2(p) + '?ref=' + S.cfg.branch); } catch (e) { if (e.status === 404) return []; throw e; } }
async function loadData(onStep) {
  let done = 0;
  await Promise.all(NAMES.map(async n => {
    try { const j = await getFile('data/' + n + '.json'); S.d[n] = JSON.parse(unb64(j.content)); }
    catch (e) { S.d[n] = (n === 'site' || n === 'about' || n === 'profil' || n === 'bengkel' || n === 'penawaran') ? {} : []; }
    done++; if (onStep) onStep(done, NAMES.length);
  }));
}
async function save(n, msg) { const btn = document.activeElement; try { await putFile('data/' + n + '.json', b64(JSON.stringify(S.d[n], null, 1)), msg || 'Update ' + n + ' via admin'); toast('Tersimpan. Website update otomatis ±1-2 menit.'); } catch (e) { toast('Gagal simpan: ' + e.message, true); throw e; } }

/* ---------- login ---------- */
async function boot() {
  const raw = localStorage.getItem('xp_cfg');
  if (!raw) return loginView();
  if (raw.charAt(0) === '{' && raw.indexOf('"c"') > 0) return pinView(raw);
  S.cfg = JSON.parse(raw); start();
}
function loginView(err, keep) {
  keep = keep || {};
  app.innerHTML = `<div id="login"><div class="card"><h2>Masuk Admin XPeng</h2><p class="muted">Data tersimpan di GitHub Anda. Token hanya disimpan di HP ini.</p>${err ? `<p class="pill bad">${E(err)}</p>` : ''}
<label>Username GitHub<input id="o" autocapitalize="none" placeholder="contoh: wins" value="${E(keep.owner || '')}"></label><label>Nama repository<input id="r" autocapitalize="none" placeholder="xpeng-site" value="${E(keep.repo || '')}"></label><label>Branch<input id="b" value="${E(keep.branch || 'main')}"></label>
<label>GitHub Token (fine-grained, izin Contents + Actions: Read and write)<input id="t" type="password" autocapitalize="none" autocomplete="off" value="${E(keep.token || '')}"></label><label>PIN pengaman (opsional, 4+ angka, token dienkripsi)<input id="p" type="password" inputmode="numeric"></label>
<button id="go" style="width:100%">Masuk</button><button id="dg" class="s" style="width:100%;margin-top:10px">Tes koneksi</button><pre id="dgo" class="muted" style="white-space:pre-wrap;margin-top:10px;font-size:.78rem"></pre></div></div>`;
  $('#dg').onclick = async () => {
    const clean = x => x.replace(/[^\x21-\x7E]/g, ''), tok = clean($('#t').value), o = clean($('#o').value), r = clean($('#r').value), out = $('#dgo'); out.textContent = 'Menguji…\n';
    const T = async (name, url, headers) => { try { const x = await fetch(url, { headers }); out.textContent += '✅ ' + name + ' → HTTP ' + x.status + '\n'; return x.status; } catch (e) { out.textContent += '❌ ' + name + ' → ' + e.name + ': ' + e.message + '\n'; return 0; } };
    out.textContent += 'Online: ' + navigator.onLine + ' | token ' + tok.length + ' karakter, awal "' + tok.slice(0, 11) + '"\n';
    await T('1. tanpa header', 'https://api.github.com/zen', {});
    await T('2. header Accept saja', 'https://api.github.com/zen', { Accept: 'application/vnd.github+json' });
    const a = await T('3. Authorization palsu (harus 401 jika preflight lolos)', 'https://api.github.com/user', { Authorization: 'Bearer test' });
    if (tok) { await T('4. token Anda → /user (Bearer)', 'https://api.github.com/user', { Authorization: 'Bearer ' + tok }); await T('5. token Anda → /user (token)', 'https://api.github.com/user', { Authorization: 'token ' + tok }); if (o && r) await T('6. token Anda → repo', 'https://api.github.com/repos/' + o + '/' + r, { Authorization: 'Bearer ' + tok, Accept: 'application/vnd.github+json' }); }
    out.textContent += a === 401 ? '\nKESIMPULAN: koneksi dan CORS normal.' : a === 0 ? '\nKESIMPULAN: permintaan dengan header Authorization diblokir di HP/jaringan ini (baris 3 gagal). Coba browser lain, jaringan lain, atau matikan VPN/pemblokir.' : '\nKode ' + a + ' tidak biasa, kirim hasil ini ke Claude.';
  };
  $('#go').onclick = async () => {
    const clean = x => x.replace(/[^\x21-\x7E]/g, '');
    const cfg = { owner: clean($('#o').value), repo: clean($('#r').value), branch: clean($('#b').value) || 'main', token: clean($('#t').value) }, pin = $('#p').value;
    if (!cfg.owner || !cfg.repo || !cfg.token) return loginView('Lengkapi semua kolom.', cfg);
    S.cfg = cfg;
    if (!navigator.onLine) return loginView('HP sedang offline.', cfg);
    try { await gh(''); }
    catch (e) {
      if (e.status === 401) return loginView('Token salah atau kedaluwarsa (401).', cfg);
      if (e.status === 404) return loginView('Repo tidak ditemukan (404). Cek username/nama repo, dan token harus punya akses ke repo ini.', cfg);
      if (e.status) return loginView('Gagal masuk: ' + e.message, cfg);
      let net = 'tidak bisa dihubungi';
      try { const r = await fetch('https://api.github.com/zen'); net = r.ok ? 'bisa dihubungi tanpa token (berarti ada yang memblokir header token: matikan ad-block/VPN/Data Saver)' : 'membalas ' + r.status; } catch (e2) { net = 'diblokir/tidak terjangkau. Matikan VPN, DNS pribadi, ad-block, atau coba pindah Wi-Fi/data seluler'; }
      return loginView('Gagal terhubung: api.github.com ' + net + '.', cfg);
    }
    localStorage.setItem('xp_cfg', pin.length >= 4 ? await seal(cfg, pin) : JSON.stringify(cfg)); start();
  };
}
function pinView(raw) {
  app.innerHTML = `<div id="login"><div class="card"><h2>Masukkan PIN</h2><input id="p" type="password" inputmode="numeric" autofocus><div class="row" style="margin-top:12px"><button id="ok">Buka</button><button class="s" id="rs">Reset login</button></div></div></div>`;
  $('#ok').onclick = async () => { try { S.cfg = await unseal(raw, $('#p').value); start(); } catch (e) { toast('PIN salah', true); } };
  $('#rs').onclick = () => { localStorage.removeItem('xp_cfg'); loginView(); };
}
const loaderHTML = txt => `<div class="ld"><div class="ldlogo"><i></i><img src="../assets/img/icon-white.svg" alt=""></div><b>XPENG ADMIN</b><p class="muted" id="ldtxt">${E(txt)}</p><div class="ldb"><i id="ldbar"></i></div></div>`;
async function start() {
  app.innerHTML = loaderHTML('Memuat data dari GitHub…');
  const t0 = Date.now();
  try { await loadData((d, n) => { const b = $('#ldbar'), t = $('#ldtxt'); if (b) b.style.width = Math.round(d / n * 100) + '%'; if (t) t.textContent = 'Memuat data ' + d + '/' + n + '…'; }); await new Promise(r => setTimeout(r, Math.max(0, 450 - (Date.now() - t0)))); } catch (e) { return loginView('Gagal memuat: ' + e.message, S.cfg); }
  shell(); go('home');
}

/* ---------- kerangka ---------- */
const TABS = [['home', '🏠', 'Beranda'], ['articles', '✍️', 'Artikel'], ['models', '🚗', 'Model'], ['seo', '📈', 'SEO'], ['more', '⋯', 'Lainnya']];
const MORE = [['upcoming', '🚀', 'Model Launching'], ['pages', '🧩', 'Halaman'], ['prices', '💰', 'Pricelist'], ['promo', '🎁', 'Promo'], ['profil', '🙋', 'Profil Saya'], ['penawaran', '📝', 'Penawaran'], ['stok', '📦', 'Laporan Stok'], ['bengkel', '🔧', 'Bengkel Rekanan'], ['leasing', '🏦', 'Leasing'], ['about', '🏢', 'Tentang & lokasi'], ['laporan', '📤', 'Export Laporan'], ['social', '📣', 'Sosmed'], ['ranking', '📊', 'Ranking Google'], ['keywords', '🔑', 'Keyword'], ['backlinks', '🔗', 'Backlink'], ['gallery', '🗂️', 'Galeri'], ['media', '🖼️', 'Media & Zip'], ['pengingat', '🔔', 'Pengingat'], ['backup', '💾', 'Backup'], ['settings', '⚙️', 'Pengaturan'], ['logout', '🚪', 'Keluar']];
function shell() {
  app.innerHTML = `<header><img src="../assets/img/icon-white.svg" alt=""><b>XPENG ADMIN</b><span class="muted" style="margin-left:auto">${E(S.cfg.owner)}/${E(S.cfg.repo)}</span></header><main id="v"></main>
<div class="menu" id="menu">${MORE.map(m => `<button data-t="${m[0]}"><span>${m[1]}</span>${m[2]}</button>`).join('')}</div>
<nav class="bot">${TABS.map(t => `<button data-t="${t[0]}"><span>${t[1]}</span>${t[2]}</button>`).join('')}</nav>`;
  app.querySelectorAll('[data-t]').forEach(b => b.onclick = () => { const t = b.dataset.t; if (t === 'more') return $('#menu').classList.toggle('open'); go(t); });
}
function go(t) {
  if (t === 'logout') { localStorage.removeItem('xp_cfg'); S.cfg = null; return loginView(); }
  S.tab = t; $('#menu').classList.remove('open'); app.querySelectorAll('nav.bot button').forEach(b => b.classList.toggle('on', b.dataset.t === t || (t !== 'home' && !TABS.some(x => x[0] === t) && b.dataset.t === 'more')));
  window.scrollTo(0, 0); const v = $('#v'); watch(); (VIEWS[t] || VIEWS.home)(v);
}
const sc = (n) => `<span class="score ${n >= 90 ? 'A' : n >= 80 ? 'B' : n >= 65 ? 'C' : 'D'}">${n}</span>`;
const checks = cs => cs.map(c => `<div class="chk"><i>${c.pass ? '✅' : '❌'}</i><div>${E(c.label)}${c.tip ? `<div class="t">${E(c.tip)}</div>` : ''}</div></div>`).join('');
async function build() { try { await gh('actions/workflows/build.yml/dispatches', { method: 'POST', body: JSON.stringify({ ref: S.cfg.branch }) }); toast('Build dijalankan. Tunggu ±1-2 menit lalu buka menu SEO.'); } catch (e) { toast('Gagal: ' + e.message + ' (pastikan token punya izin Actions)', true); } }
async function loadReport() { try { const j = await getFile('data/seo-report.json'); S.report = JSON.parse(unb64(j.content)); } catch (e) { S.report = null; } return S.report; }

/* ---------- VIEWS ---------- */

/* ---------- collapse otomatis + pagination otomatis ---------- */
S.cl = S.cl || {}; S.pg = S.pg || {};
const PER = 10;
function autoCollapse(v) {
  if (!v) return;
  v.querySelectorAll('.card').forEach(c => {
    if (c.tagName === 'DETAILS' || c.parentElement.closest('.card,details.cl')) return;
    const h = c.firstElementChild; if (!h || h.tagName !== 'H3') return;
    const len = c.textContent.length, hasTbl = !!c.querySelector('table'); if (len < 260 && !hasTbl && !c.querySelector('input,select,textarea,button')) return;
    const key = (S.tab || '') + '|' + h.textContent.trim().slice(0, 40);
    const d = document.createElement('details'); d.className = c.className + ' cl'; d.dataset.k = key; if (c.getAttribute('style')) d.setAttribute('style', c.getAttribute('style'));
    const sm = document.createElement('summary'), b = document.createElement('b'); b.textContent = h.textContent; sm.appendChild(b);
    const body = document.createElement('div'); body.className = 'clb'; h.remove(); while (c.firstChild) body.appendChild(c.firstChild);
    d.appendChild(sm); d.appendChild(body); d.open = S.cl[key] !== undefined ? S.cl[key] : (len < 1400 || !!body.querySelector('input,select,textarea'));
    d.addEventListener('toggle', () => { S.cl[key] = d.open; });
    c.replaceWith(d);
  });
  const ds = v.querySelectorAll('details.cl');
  if (ds.length >= 3 && !v.querySelector('.cltool')) { const t = document.createElement('div'); t.className = 'cltool'; t.innerHTML = '<button class="s sm" data-o="1">Buka semua</button><button class="s sm" data-o="0">Tutup semua</button>'; t.querySelectorAll('button').forEach(b => b.onclick = () => v.querySelectorAll('details.cl').forEach(d => { d.open = b.dataset.o === '1'; })); const h2 = v.querySelector('h2'); if (h2) h2.after(t); else v.prepend(t); }
}
function paginate(v) {
  if (!v) return; let n = 0;
  const targets = [...v.querySelectorAll('table')].filter(t => !t.closest('.prev')).map(t => ({ el: t, rows: () => [...(t.tBodies[0] ? t.tBodies[0].rows : [])], host: t.closest('.tw') || t }))
    .concat([...v.querySelectorAll('[data-pgl]')].map(el => ({ el, rows: () => [...el.children], host: el, per: +el.dataset.pgl || PER })));
  targets.forEach(t => {
    const key = (S.tab || '') + '#' + (n++), per = t.per || PER, rows = t.rows().filter(r => !r.dataset.hide), pages = Math.max(1, Math.ceil(rows.length / per));
    let bar = t.host.nextElementSibling && t.host.nextElementSibling.classList.contains('pgr') && t.host.nextElementSibling.dataset.k === key ? t.host.nextElementSibling : null;
    t.rows().forEach(r => { if (r.dataset.hide) r.style.display = 'none'; });
    if (rows.length <= per) { if (bar) bar.remove(); rows.forEach(r => { r.style.display = ''; }); return; }
    let p = Math.min(Math.max(S.pg[key] || 1, 1), pages); S.pg[key] = p;
    rows.forEach((r, i) => { r.style.display = i >= (p - 1) * per && i < p * per ? '' : 'none'; });
    if (!bar) { bar = document.createElement('div'); bar.className = 'pgr'; bar.dataset.k = key; bar.innerHTML = '<button class="s sm" data-d="-1">‹ Sebelumnya</button><span></span><button class="s sm" data-d="1">Berikutnya ›</button>'; bar.querySelectorAll('button').forEach(b => b.onclick = () => { S.pg[key] = (S.pg[key] || 1) + +b.dataset.d; paginate($('#v')); }); t.host.after(bar); }
    bar.querySelector('span').textContent = 'Hal ' + p + ' / ' + pages + ' • ' + rows.length + ' data';
    bar.querySelector('[data-d="-1"]').disabled = p <= 1; bar.querySelector('[data-d="1"]').disabled = p >= pages;
  });
}
function enhance() { const v = $('#v'); if (!v) return; if (S.obs) S.obs.disconnect(); try { autoCollapse(v); paginate(v); } catch (e) { console.error(e); } if (S.obs) S.obs.observe(v, { childList: true, subtree: true }); }
function watch() { if (S.obs) S.obs.disconnect(); S.obs = new MutationObserver(() => { clearTimeout(S.ot); S.ot = setTimeout(enhance, 40); }); S.obs.observe($('#v'), { childList: true, subtree: true }); setTimeout(enhance, 60); }
function copyText(t) { try { if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(t).then(() => toast('Link disalin'), () => fb()); } catch (e) {} return fb(); function fb() { const x = document.createElement('textarea'); x.value = t; x.style.position = 'fixed'; x.style.opacity = '0'; document.body.appendChild(x); x.select(); try { document.execCommand('copy'); toast('Link disalin'); } catch (e) { toast('Gagal menyalin. Salin manual: ' + t, true); } x.remove(); } }
const liveUrl = a => ((S.d.site.baseUrl || '').replace(/\/$/, '')) + '/artikel/' + a.slug + '/';

const VIEWS = {};
/* ---------- kartu Pengunjung (data dari Agent 8 / Google Analytics 4) ---------- */
const LEADN = { klik_whatsapp: 'Klik WhatsApp', kirim_form_test_drive: 'Form test drive', klik_booking_test_drive: 'Booking test drive', klik_telepon: 'Klik telepon', klik_email: 'Klik email', unduh_brosur: 'Unduh brosur' };
async function trafficBox(el) {
  let d = null; try { d = JSON.parse(unb64((await getFile('data/traffic.json')).content)); } catch (e) {}
  if (!d || !d.last30) { el.innerHTML = 'Belum aktif. Hubungkan Google Analytics dengan 3 langkah di <b>docs/panduan-traffic.md</b>, lalu jalankan Agent pantau sekali.'; return; }
  const n = x => Number(x || 0).toLocaleString('id-ID'), tile = (l, v) => `<div style="flex:1;min-width:64px"><b style="font-size:1.35rem">${n(v)}</b><div class="muted">${l}</div></div>`;
  const dl = d.daily || [], mx = Math.max(1, ...dl.map(x => x.users));
  const wow = d.prev30 && d.prev30.users ? Math.round((d.last30.users - d.prev30.users) / d.prev30.users * 100) : null;
  const leads = Object.keys(d.leads || {}).filter(k => d.leads[k]).map(k => `${E(LEADN[k] || k)} <b>${n(d.leads[k])}</b>`).join(' • ');
  el.innerHTML = `<div class="row" style="flex-wrap:nowrap;gap:6px">${tile('Hari ini', d.today.users)}${tile('Kemarin', d.yesterday.users)}${tile('7 hari', d.last7.users)}${tile('30 hari', d.last30.users)}</div>
<div style="display:flex;align-items:flex-end;gap:2px;height:56px;margin:12px 0 4px" aria-label="Grafik pengunjung 30 hari">${dl.map(x => `<i title="${E(x.date)}: ${x.users}" style="flex:1;background:var(--ac);opacity:.85;height:${Math.max(4, Math.round(x.users / mx * 100))}%;border-radius:2px"></i>`).join('')}</div>
<div class="muted">30 hari terakhir${wow != null ? ' • ' + (wow >= 0 ? '+' : '') + wow + '% dibanding 30 hari sebelumnya' : ''} • ${n(d.last30.views)} halaman dilihat</div>
${leads ? `<div style="margin-top:10px"><div class="muted">Klik penting (30 hari)</div>${leads}</div>` : ''}
${(d.pages || []).length ? `<div style="margin-top:10px"><div class="muted">Halaman terpopuler</div>${d.pages.slice(0, 5).map(p => `<div>${E(p.path)} <span class="muted">${n(p.views)}</span></div>`).join('')}</div>` : ''}
${(d.channels || []).length ? `<div style="margin-top:10px"><div class="muted">Sumber pengunjung</div>${d.channels.slice(0, 5).map(c => `<div>${E(c.k)} <span class="muted">${n(c.v)}</span></div>`).join('')}</div>` : ''}
<div class="muted" style="margin-top:10px">Diperbarui ${fmtDT(d.generated)}. Data dari Google Analytics 4, otomatis 2x sehari. Hari ini bisa naik beberapa jam ke depan.</div>`;
}
VIEWS.home = async v => {
  const a = S.d.articles, pub = a.filter(x => x.status === 'published').length, sch = a.filter(x => x.status === 'scheduled').length, rdy = a.filter(x => x.status === 'ready').length;
  v.innerHTML = `<h2>Beranda</h2><div class="grid"><div class="card"><div class="muted">Model</div><div class="score">${S.d.models.length}</div></div><div class="card"><div class="muted">Artikel terbit</div><div class="score">${pub}</div><div class="muted">${a.length - pub - sch - rdy} draft • ${rdy} siap • ${sch} terjadwal</div></div><div class="card"><div class="muted">Keyword</div><div class="score">${S.d.keywords.length}</div></div></div>
<div class="card"><h3>👥 Pengunjung website</h3><div id="trf" class="muted"><div class="sk"><i></i><i></i><i></i></div></div></div>
<div class="card"><h3>Skor SEO situs</h3><div id="hs" class="muted"><div class="sk"><i></i><i></i><i></i></div></div><div class="row" style="margin-top:12px"><button id="b1">Jalankan build & cek ulang</button><button class="s" data-go="seo">Lihat laporan</button></div></div>
<div class="card"><h3>Kabar ke Bing (IndexNow)</h3><div id="inx" class="muted"><div class="sk"><i></i><i></i><i></i></div></div></div>
<div class="card"><h3>Proses GitHub Actions</h3><div id="runbox"></div></div>
<div class="card"><h3>Mulai cepat</h3><div class="row"><button class="s" data-go="articles">Tulis artikel</button><button class="s" data-go="prices">Ubah harga</button><button class="s" data-go="media">Upload foto/zip</button><button class="s" data-go="backup">Backup</button></div></div>
<div class="card"><h3>Langkah awal wajib</h3><p class="muted">1) Pengaturan: isi nama dealer, nomor WhatsApp, alamat, dan baseUrl. 2) Upload foto asli di Media. 3) Cek skor SEO artikel sebelum terbit.</p></div>`;
  v.querySelectorAll('[data-go]').forEach(b => b.onclick = () => go(b.dataset.go)); $('#b1').onclick = build; runsWidget($('#runbox'));
  indexnowBox($('#inx')); trafficBox($('#trf'));
  const r = await loadReport(); $('#hs').innerHTML = r ? `<div class="row"><div>${sc(r.site.total)}<div class="muted">Total</div></div><div>${sc(r.site.pageScore)}<div class="muted">Halaman</div></div><div>${sc(r.site.articleScore)}<div class="muted">Artikel</div></div><div>${sc(r.site.techScore)}<div class="muted">Teknis</div></div></div>` : 'Belum ada laporan. Jalankan build.';
};


/* ---------- upload foto di tempat (tanpa salin alamat) ---------- */
S.local = {};
async function uploadImg(f, max) {
  if (!S.media) { try { S.media = (await listDir('assets/img')).filter(x => x.type === 'file').map(x => x.name); } catch (e) { S.media = []; } }
  const svg = f.type === 'image/svg+xml' || /\.svg$/i.test(f.name), ext = svg ? '.svg' : '.webp';
  const blob = svg ? f : await toWebp(f, max || 1600); let name = slugName(f.name) + ext;
  if (S.media.includes(name)) name = slugName(f.name) + '-' + Date.now().toString(36).slice(-4) + ext;
  await putFile('assets/img/' + name, bufb64(await blob.arrayBuffer()), 'Upload foto ' + name);
  S.tree = null; S.media.push(name); S.local['assets/img/' + name] = URL.createObjectURL(blob); return 'assets/img/' + name;
}
function pickUp(multi, done, max) {
  const i = document.createElement('input'); i.type = 'file'; i.accept = 'image/*'; i.multiple = !!multi; i.style.display = 'none'; document.body.appendChild(i);
  i.onchange = async () => { const fs = [...i.files], out = []; let n = 0; i.remove();
    for (const f of fs) { toast('Mengunggah ' + (++n) + '/' + fs.length + ': ' + f.name); try { out.push(await uploadImg(f, max)); } catch (e) { toast(f.name + ': ' + e.message, true); } }
    if (out.length) { done(out); toast('✓ ' + out.length + ' foto terunggah. Tekan Simpan agar tampil di website.'); } };
  i.click();
}
const thumb = p => p ? `<img class="pv" alt="" src="${E(S.local[p] || '../' + p)}" onerror="this.style.display='none'">` : '';

/* ---------- ZIP ke root repo + status GitHub Actions ---------- */
async function zipNames(file) {
  const tail = await file.slice(Math.max(0, file.size - 70000)).arrayBuffer(), dv = new DataView(tail); let e = -1;
  for (let i = tail.byteLength - 22; i >= 0; i--) if (dv.getUint32(i, true) === 0x06054b50) { e = i; break; }
  if (e < 0) throw new Error('Bukan file ZIP yang valid');
  const size = dv.getUint32(e + 12, true), off = dv.getUint32(e + 16, true);
  if (off === 0xFFFFFFFF) return null;
  const cd = await file.slice(off, off + size).arrayBuffer(), cv = new DataView(cd), u8 = new Uint8Array(cd), names = []; let p = 0;
  while (p + 46 <= cd.byteLength && cv.getUint32(p, true) === 0x02014b50) { const nl = cv.getUint16(p + 28, true), el = cv.getUint16(p + 30, true), cl = cv.getUint16(p + 32, true); names.push(new TextDecoder().decode(u8.subarray(p + 46, p + 46 + nl))); p += 46 + nl + el + cl; }
  return names;
}
const KNOWN_DIRS = ['assets', 'data', 'admin', 'build', 'shared', 'docs', 'backup', 'upload', 'model', 'artikel', 'kontak', 'pricelist', 'tentang', 'promo'];
function zipReport(names) {
  const files = names.filter(n => !n.endsWith('/') && !/^__MACOSX\//.test(n) && !/\.DS_Store$/.test(n) && !/(^|\/)\.git(hub)?\//.test(n));
  const tops = {}; files.forEach(n => { const t = n.includes('/') ? n.split('/')[0] : '(root)'; tops[t] = (tops[t] || 0) + 1; });
  const keys = Object.keys(tops), warn = [];
  if (files.some(n => n.startsWith('/') || n.includes('..'))) warn.push('❌ ZIP berisi path tidak aman. Dibatalkan.');
  if (keys.length === 1 && keys[0] !== '(root)' && !KNOWN_DIRS.includes(keys[0])) warn.push('ℹ️ ZIP dibungkus folder "' + keys[0] + '/". Folder pembungkus akan dibuang otomatis (butuh build.yml terbaru).');
  if (files.some(n => /^data\//.test(n))) warn.push('⚠️ ZIP berisi folder data/ (artikel, model, harga, dll). Isinya akan MENIMPA data yang ada.');
  if (files.some(n => /^(admin|build|shared)\//.test(n))) warn.push('⚠️ ZIP berisi file sistem (admin/build/shared). Pastikan ini patch resmi.');
  return { count: files.length, tops, warn, bad: warn.some(w => w.startsWith('❌')) };
}
const RUN_ICON = r => r.status !== 'completed' ? '⏳' : ({ success: '✅', failure: '❌', cancelled: '⏹️', skipped: '⏭️' }[r.conclusion] || '❔');
const RUN_EVT = { push: 'otomatis (ada perubahan)', schedule: 'terjadwal (tiap jam)', workflow_dispatch: 'dijalankan manual' };
function runsWidget(box) {
  box.innerHTML = `<div class="row"><button id="runb">▶ Jalankan workflow sekarang</button><button class="s" id="runr">↻ Segarkan</button></div><div id="runl" class="muted" style="margin-top:10px">Memuat…</div>`;
  let timer = null;
  const load = async () => {
    clearTimeout(timer); const L = $('#runl'); if (!L || !document.body.contains(box)) return;
    try {
      const j = await gh('actions/runs?per_page=12'), all = j.workflow_runs || [], mine = all.filter(r => (r.path || '').endsWith('build.yml')), rs = (mine.length ? mine : all).slice(0, 5);
      L.innerHTML = rs.map(r => { const sec = r.status === 'completed' ? Math.max(0, Math.round((Date.parse(r.updated_at) - Date.parse(r.run_started_at || r.created_at)) / 1000)) : null; return `<div class="chk"><i>${RUN_ICON(r)}</i><div>${r.status === 'completed' ? (r.conclusion === 'success' ? 'Berhasil' : r.conclusion === 'failure' ? 'GAGAL' : r.conclusion) : (r.status === 'queued' ? 'Antre…' : 'Sedang berjalan…')} • ${RUN_EVT[r.event] || r.event}<div class="t">${fmtDT(r.created_at)}${sec != null ? ' • ' + sec + ' detik' : ''} • <a href="${E(r.html_url)}" target="_blank" rel="noopener" style="color:var(--ac)">Detail</a></div></div></div>`; }).join('') || 'Belum ada proses.';
      if (rs[0] && rs[0].status === 'completed' && rs[0].conclusion === 'failure') L.innerHTML += '<p class="muted">Proses terakhir gagal. Buka Detail, ketuk langkah bertanda merah, lalu kirim tangkapan layarnya.</p>';
      if (rs.some(r => r.status !== 'completed')) timer = setTimeout(load, 8000);
    } catch (e) { L.textContent = 'Gagal memuat status: ' + e.message + ' (token perlu izin Actions: Read and write)'; }
  };
  $('#runr').onclick = load;
  $('#runb').onclick = async () => { try { await gh('actions/workflows/build.yml/dispatches', { method: 'POST', body: JSON.stringify({ ref: S.cfg.branch }) }); toast('Workflow dijalankan. Status diperbarui otomatis.'); setTimeout(load, 2500); } catch (e) { toast('Gagal: ' + e.message + ' (token perlu izin Actions: Read and write)', true); } };
  load(); return load;
}

/* --- Artikel --- */
const ST = { draft: ['Draft', 'warn'], ready: ['Siap publish', 'rdy'], scheduled: ['Terjadwal', 'sch'], published: ['Terbit', 'ok'] };
const fmtDT = iso => { try { return new Date(iso).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) + ' WIB'; } catch (e) { return iso || ''; } };
let AF = 'all';
let AQ = '';
const dmy = d => { try { return new Date(String(d).length <= 10 ? d + 'T00:00:00+07:00' : d).toLocaleDateString('id-ID', { timeZone: 'Asia/Jakarta', day: 'numeric', month: 'short', year: 'numeric' }); } catch (e) { return d || '-'; } };
const tUpd = a => { const t = Date.parse(a.updated || (a.date ? a.date + 'T00:00:00+07:00' : '')); return isNaN(t) ? 0 : t; };
const blankArt = o => Object.assign({ title: '', slug: '', keyword: '', description: '', image: '', imageAlt: '', date: today(), status: 'draft', category: 'Tips EV', body: '**Jawaban singkat:** \n\n## \n\n## \n\n## Pertanyaan yang sering diajukan\n\n### \n\n### \n\n### \n' }, o || {});
VIEWS.articles = v => {
  const A = S.d.articles, cnt = k => k === 'all' ? A.length : A.filter(a => a.status === k).length;
  const sched = A.filter(a => a.status === 'scheduled' && a.publishAt).sort((x, y) => Date.parse(x.publishAt) - Date.parse(y.publishAt));
  const scores = A.map(a => SEO.scoreArticle(a, A));
  const when = a => a.status === 'published' ? '📅 Terbit ' + dmy(a.date) : a.status === 'scheduled' && a.publishAt ? '🕒 Terbit otomatis ' + fmtDT(a.publishAt) : '📝 Belum terbit';
  const rowsHTML = () => {
    const q = AQ.trim().toLowerCase();
    const rows = A.map((a, i) => ({ a, i })).filter(x => (AF === 'all' || x.a.status === AF) && (!q || [x.a.title, x.a.keyword, x.a.slug, x.a.category].join(' ').toLowerCase().indexOf(q) >= 0)).sort((x, y) => tUpd(y.a) - tUpd(x.a) || y.i - x.i);
    if ($('#acnt')) $('#acnt').textContent = rows.length + ' artikel' + (q ? ' cocok dengan pencarian' : '') + ' • diurutkan dari update terbaru';
    return rows.map(({ a, i }) => { const r = scores[i], st = ST[a.status] || [a.status, 'warn']; return `<tr><td>${E(a.title)}<div class="muted">${E(a.keyword || '-')} • <span class="pill ${st[1]}">${st[0]}</span></div><div class="muted">${when(a)}${a.updated ? ' • ✏️ Update ' + dmy(a.updated) : ''}</div></td><td>${sc(r.score)}</td><td><button class="sm s" data-e="${i}">Edit</button>${a.status === 'published' ? ` <button class="sm s" data-cp="${i}">Salin link</button>` : ''}${a.status === 'ready' ? ` <button class="sm" data-p="${i}">Terbitkan</button>` : ''}</td></tr>`; }).join('') || '<tr><td colspan=3>Tidak ada artikel yang cocok</td></tr>';
  };
  v.innerHTML = `<h2>Artikel</h2><div class="row"><button id="new">+ Artikel baru</button><button class="s" id="ideas">Ide artikel dari keyword</button><button class="s" id="bulksch">🗓️ Jadwalkan banyak</button><button class="s" data-go="laporan">Export Laporan</button></div>
<div class="fl" id="flt">${[['all', 'Semua'], ['draft', 'Draft'], ['ready', 'Siap publish'], ['scheduled', 'Terjadwal'], ['published', 'Terbit']].map(f => `<button class="s sm${AF === f[0] ? ' on' : ''}" data-f="${f[0]}">${f[1]} (${cnt(f[0])})</button>`).join('')}</div>
<input id="aq" type="search" placeholder="🔍 Cari judul, keyword, atau slug…" value="${E(AQ)}" autocomplete="off"><div class="muted" id="acnt" style="margin:6px 2px 10px"></div>
${sched.length ? `<div class="card"><h3>🕒 Jadwal publish</h3>${sched.map(a => `<div class="chk"><i>•</i><div>${E(a.title)}<div class="t">${fmtDT(a.publishAt)}</div></div></div>`).join('')}<p class="muted" style="margin-top:8px">Terbit otomatis pada build pertama setelah waktunya tiba.</p></div>` : ''}
<div id="ideaBox"></div><div class="card tw" style="margin-top:6px"><table><thead><tr><th>Judul dan tanggal</th><th>Skor</th><th></th></tr></thead><tbody id="atb">${rowsHTML()}</tbody></table></div>`;
  const bindRows = () => {
    v.querySelectorAll('#atb [data-cp]').forEach(b => b.onclick = () => copyText(liveUrl(A[+b.dataset.cp])));
    v.querySelectorAll('#atb [data-p]').forEach(b => b.onclick = async () => { const a = A[+b.dataset.p], r = SEO.scoreArticle(a, A); if (r.score < 80 && !confirm('Skor SEO ' + r.score + ' (di bawah 80). Tetap terbitkan?')) return; if (!confirm('Terbitkan "' + a.title + '" sekarang?')) return; a.status = 'published'; a.date = today(); a.updated = new Date().toISOString(); delete a.publishAt; await save('articles', 'Terbitkan: ' + a.title); VIEWS.articles(v); });
    v.querySelectorAll('#atb [data-e]').forEach(b => b.onclick = () => editArticle(v, JSON.parse(JSON.stringify(A[b.dataset.e])), +b.dataset.e));
  };
  bindRows();
  $('#aq').oninput = () => { AQ = $('#aq').value; S.pg['articles#0'] = 1; S.pg['articles#1'] = 1; $('#atb').innerHTML = rowsHTML(); bindRows(); };
  v.querySelectorAll('[data-f]').forEach(b => b.onclick = () => { AF = b.dataset.f; S.pg['articles#0'] = 1; VIEWS.articles(v); });
  v.querySelectorAll('[data-go]').forEach(b => b.onclick = () => go(b.dataset.go));
  $('#new').onclick = () => editArticle(v, blankArt(), -1);
  /* Jadwalkan banyak artikel sekaligus: centang artikel, atur tanggal, terapkan */
  $('#bulksch').onclick = () => {
    const cand = A.map((a, i) => ({ a, i })).filter(x => x.a.status !== 'published').sort((x, y) => ({ draft: 0, ready: 1, scheduled: 2 }[x.a.status] - { draft: 0, ready: 1, scheduled: 2 }[y.a.status]) || (Date.parse(x.a.publishAt || '') || 0) - (Date.parse(y.a.publishAt || '') || 0));
    if (!cand.length) return toast('Tidak ada artikel yang bisa dijadwalkan', true);
    const tmr = new Date(Date.now() + 864e5 + 252e5).toISOString().slice(0, 10);
    const list = cand.map(({ a, i }) => { const st = ST[a.status] || [a.status, 'warn']; return `<div class="chk" style="align-items:center;flex-wrap:wrap"><input type="checkbox" data-c="${i}" style="width:22px;height:22px;flex:none"><div style="flex:1;min-width:160px">${E(a.title)}<div class="t"><span class="pill ${st[1]}">${st[0]}</span> skor ${scores[i].score}${a.status === 'scheduled' && a.publishAt ? ' • ' + fmtDT(a.publishAt) : ''}</div></div><input type="datetime-local" data-d="${i}" value="${E(a.publishAt ? a.publishAt.slice(0, 16) : '')}" disabled style="flex:none;width:210px"></div>`; }).join('');
    modal(`<h3>🗓️ Jadwalkan banyak artikel</h3><p class="muted">1. Centang artikel. 2. Isi tanggal mulai lalu ketuk Isi otomatis (atau atur tanggal tiap artikel sendiri). 3. Ketuk Terapkan jadwal. Artikel terbit otomatis, bukan langsung.</p>
<div class="row" style="margin:10px 0"><button class="s sm" data-all>Pilih semua</button><button class="s sm" data-none>Kosongkan</button><span class="muted" data-n style="align-self:center">0 dipilih</span></div>
<div class="grid"><label>Tanggal mulai<input type="date" data-s value="${tmr}"></label><label>Jam (WIB)<input type="time" data-t value="08:00"></label><label>Jarak antar artikel (hari)<input type="number" data-g min="1" max="30" value="1"></label></div>
<button class="s" data-fill style="width:100%;margin:8px 0">Isi tanggal otomatis untuk yang dicentang</button>
<div style="max-height:46vh;overflow:auto">${list}</div>
<div class="row" style="margin-top:12px"><button class="s" data-x>Batal</button><button data-ok>Terapkan jadwal</button></div>`, (b, close) => {
      const cb = () => [...b.querySelectorAll('[data-c]')], dt = i => b.querySelector('[data-d="' + i + '"]');
      const sync = () => { cb().forEach(c => { dt(c.dataset.c).disabled = !c.checked; }); b.querySelector('[data-n]').textContent = cb().filter(c => c.checked).length + ' dipilih'; };
      cb().forEach(c => c.onchange = sync);
      b.querySelector('[data-all]').onclick = () => { cb().forEach(c => c.checked = true); sync(); };
      b.querySelector('[data-none]').onclick = () => { cb().forEach(c => c.checked = false); sync(); };
      b.querySelector('[data-x]').onclick = close;
      b.querySelector('[data-fill]').onclick = () => {
        const sel = cb().filter(c => c.checked), s0 = b.querySelector('[data-s]').value, t0 = b.querySelector('[data-t]').value || '08:00', g = Math.max(1, +b.querySelector('[data-g]').value || 1);
        if (!sel.length) return toast('Centang artikel dulu', true); if (!s0) return toast('Isi tanggal mulai', true);
        sel.forEach((c, n) => { const d = new Date(s0 + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n * g); dt(c.dataset.c).value = d.toISOString().slice(0, 10) + 'T' + t0; });
        toast('Tanggal terisi. Cek lalu ketuk Terapkan jadwal.');
      };
      b.querySelector('[data-ok]').onclick = async () => {
        const sel = cb().filter(c => c.checked); if (!sel.length) return toast('Centang artikel dulu', true);
        if (sel.some(c => !dt(c.dataset.c).value)) return toast('Ada artikel yang belum punya tanggal. Ketuk Isi tanggal otomatis.', true);
        const low = sel.filter(c => scores[+c.dataset.c].score < 80).length;
        if (low && !confirm(low + ' artikel skornya di bawah 80. Tetap jadwalkan?')) return;
        const past = sel.filter(c => Date.parse(dt(c.dataset.c).value + ':00+07:00') <= Date.now()).length;
        if (past && !confirm(past + ' artikel waktunya sudah lewat, akan langsung terbit pada build berikutnya. Lanjut?')) return;
        const now = new Date().toISOString();
        sel.forEach(c => { const a = A[+c.dataset.c]; a.status = 'scheduled'; a.publishAt = dt(c.dataset.c).value + ':00+07:00'; a.updated = now; });
        close(); await save('articles', 'Jadwalkan ' + sel.length + ' artikel'); VIEWS.articles(v);
      };
    });
  };
  $('#ideas').onclick = () => {
    const T = { hard: ['Panduan lengkap {k}: yang harus Anda tahu', '{k}: perbandingan dan rekomendasi {y}'], medium: ['{k}: harga, spesifikasi, dan pilihan varian', 'Kelebihan dan kekurangan {k} menurut pengguna'], low: ['Cara mudah {k} untuk pemula', '{k}: pertanyaan yang sering diajukan'] };
    const used = new Set(A.map(a => (a.keyword || '').toLowerCase())), IDEAS = [];
    const rows = S.d.keywords.filter(k => !used.has(k.kw.toLowerCase())).slice(0, 12).map(k => (T[k.tier] || T.low).map(t => t.replace('{k}', k.kw).replace('{y}', new Date().getFullYear())).map(t => { IDEAS.push({ title: t, kw: k.kw }); const n = IDEAS.length - 1; return `<tr><td><button class="s sm" data-idea="${n}" style="text-align:left;white-space:normal;height:auto">✍️ ${E(t)}</button></td><td><span class="pill">${k.tier}</span></td><td><button class="s sm" data-idea="${n}" style="white-space:normal;height:auto">${E(k.kw)}</button></td></tr>`; }).join('')).join('');
    S.cl['articles|' + 'Ide judul (keyword yang belum punya artikel)'.slice(0, 40)] = true;
    $('#ideaBox').innerHTML = `<div class="card tw"><h3>Ide judul (keyword yang belum punya artikel)</h3><p class="muted">Ketuk judul atau keyword untuk langsung membuat artikel baru dengan judul dan keyword itu.</p><table><thead><tr><th>Judul</th><th>Tier</th><th>Keyword</th></tr></thead><tbody>${rows || '<tr><td colspan=3>Semua keyword sudah punya artikel.</td></tr>'}</tbody></table><p class="muted">Sebelum menulis: riset 3-5 hasil teratas Google untuk keyword itu, catat pertanyaan yang belum terjawab, lalu tulis dengan kata-kata sendiri. Jangan menyalin.</p></div>`;
    $('#ideaBox').querySelectorAll('[data-idea]').forEach(b => b.onclick = () => { const it = IDEAS[+b.dataset.idea]; editArticle(v, blankArt({ title: it.title, keyword: it.kw, slug: MD.slug(it.title) }), -1); });
  };
};
function editArticle(v, a, idx) {
  const all = () => S.d.articles.filter((_, i) => i !== idx).concat([a]);
  const imgs = (S.media || []).map(m => `<option value="assets/img/${E(m)}">${E(m)}</option>`).join('');
  v.innerHTML = `<h2>${idx < 0 ? 'Artikel baru' : 'Edit artikel'}</h2>
<div class="card"><h3>Data dan isi artikel</h3><label>Judul (30-60 karakter)<input id="f_title" value="${E(a.title)}"></label><div class="muted" id="c_title"></div>
<div class="grid"><label>Keyword utama<input id="f_keyword" value="${E(a.keyword)}"></label><label>Slug URL<input id="f_slug" value="${E(a.slug)}"></label></div>
<label>Meta description (120-160 karakter)<textarea id="f_description" style="min-height:70px;font-family:inherit">${E(a.description)}</textarea></label><div class="muted" id="c_desc"></div>
<div class="grid"><label>Kategori<input id="f_category" value="${E(a.category || '')}"></label><label>Tanggal<input id="f_date" type="date" value="${E(a.date)}"></label><label>Tahap funnel<select id="f_funnel"><option value="">Otomatis (ditebak dari judul)</option><option value="tofu"${a.funnel === 'tofu' ? ' selected' : ''}>TOFU - kenalan, edukasi</option><option value="mofu"${a.funnel === 'mofu' ? ' selected' : ''}>MOFU - menimbang, perbandingan</option><option value="bofu"${a.funnel === 'bofu' ? ' selected' : ''}>BOFU - siap beli, harga dan promo</option></select></label><label>Status<select id="f_status"><option value="draft"${a.status === 'draft' ? ' selected' : ''}>Draft (belum selesai)</option><option value="ready"${a.status === 'ready' ? ' selected' : ''}>Siap publish (menunggu)</option><option value="scheduled"${a.status === 'scheduled' ? ' selected' : ''}>Terjadwal (terbit otomatis)</option><option value="published"${a.status === 'published' ? ' selected' : ''}>Terbit sekarang</option></select></label></div>
<div id="schedBox" style="display:none"><label>Tanggal dan jam terbit (WIB)<input id="f_publishAt" type="datetime-local" value="${E(a.publishAt ? a.publishAt.slice(0, 16) : '')}"></label><div class="muted" style="margin:-6px 0 12px">Artikel terbit otomatis oleh build berikutnya setelah waktu ini. Jam terbit tepat butuh build.yml terbaru (build tiap jam); tanpa itu terbit paling lambat 03:00 WIB.</div></div>
<div class="grid"><label>Gambar utama<input id="f_image" value="${E(a.image)}" list="imgl"></label><label>Teks alt gambar<input id="f_imageAlt" value="${E(a.imageAlt)}"></label></div><div class="row"><button class="s sm" id="upmain">📷 Pilih / unggah gambar utama</button></div><div id="pvmain">${thumb(a.image)}</div><datalist id="imgl">${imgs}</datalist>
<label>Isi artikel (Markdown). Awali dengan <b>**Jawaban singkat:**</b>, pakai ## untuk subjudul, ### untuk FAQ</label>
<div class="row" style="margin-bottom:8px"><button class="s sm" data-ins="## ">H2</button><button class="s sm" data-ins="### ">H3</button><button class="s sm" data-ins="**tebal**">Tebal</button><button class="s sm" data-ins="- ">Daftar</button><button class="s sm" data-ins="[teks](/model/xpeng-x9/)">Link</button><button class="s sm" id="upbody">📷 Foto</button><button class="s sm" id="vidb">🎬 Video</button><button class="s sm" id="tbl">Tabel</button></div>
<textarea id="f_body" style="min-height:340px">${E(a.body)}</textarea>
<div class="card" style="background:#0d0f13"><h3>Saran internal link</h3><div id="sug" class="row"></div></div>
<div class="row"><button id="sv">Simpan</button><button class="s" id="pv">Pratinjau</button><button class="s" id="bk">Kembali</button>${idx >= 0 ? '<button class="d" id="dl">Hapus</button>' : ''}</div></div>
<div class="card"><h3>Skor SEO / AEO / GEO</h3><div class="row"><div id="scr"></div><div style="flex:3" class="muted" id="sum"></div></div><div id="chk"></div></div><div id="pvbox"></div>`;
  const F = id => $('#f_' + id), ta = F('body');
  const read = () => { ['title', 'keyword', 'slug', 'description', 'category', 'date', 'status', 'image', 'imageAlt', 'body'].forEach(k => a[k] = F(k).value); { const fv = F('funnel').value; if (fv) a.funnel = fv; else delete a.funnel; } { const pv = F('publishAt').value; if (a.status === 'scheduled' && pv) a.publishAt = pv + ':00+07:00'; else delete a.publishAt; } a.slug = (a.slug || MD.slug(a.title)).toLowerCase().replace(/[^a-z0-9-]/g, '-').replace(/-+/g, '-'); };
  const upd = () => { read(); $('#schedBox').style.display = a.status === 'scheduled' ? '' : 'none'; const r = SEO.scoreArticle(a, all()); $('#scr').innerHTML = sc(r.score) + ` <b>${r.grade}</b>`; $('#sum').innerHTML = `${r.words} kata • kepadatan keyword ${r.density}% • internal link ${r.internal} • FAQ ${r.faq} • kemiripan ${r.overlap}%`; $('#chk').innerHTML = checks(r.checks);
    $('#c_title').textContent = a.title.length + ' karakter'; $('#c_desc').textContent = a.description.length + ' karakter';
    const t = [['/', 'Beranda'], ['/pricelist/', 'Pricelist'], ['/kontak/', 'Test Drive'], ...S.d.models.map(m => ['/model/' + m.slug + '/', m.name]), ...S.d.articles.filter(x => x.slug !== a.slug && x.status === 'published').map(x => ['/artikel/' + x.slug + '/', x.title])];
    $('#sug').innerHTML = t.filter(x => !a.body.includes('](' + x[0] + ')')).map(x => `<button class="s sm" data-lk="${E(x[0])}" data-tx="${E(x[1])}">+ ${E(x[1].slice(0, 28))}</button>`).join(''); v.querySelectorAll('[data-lk]').forEach(b => b.onclick = () => ins(`[${b.dataset.tx}](${b.dataset.lk})`)); };
  function ins(t) { const s = ta.selectionStart, e = ta.selectionEnd; ta.value = ta.value.slice(0, s) + t + ta.value.slice(e); ta.focus(); ta.selectionStart = ta.selectionEnd = s + t.length; upd(); }
  v.querySelectorAll('[data-ins]').forEach(b => b.onclick = () => ins(b.dataset.ins)); $('#tbl').onclick = () => ins('\n| Kolom 1 | Kolom 2 |\n|---|---|\n| isi | isi |\n');
  v.querySelectorAll('input,textarea,select').forEach(x => x.oninput = upd); upd();
  F('status').addEventListener('change', () => { if (F('status').value === 'scheduled' && !F('publishAt').value) { F('publishAt').value = new Date(Date.now() + 864e5 + 252e5).toISOString().slice(0, 10) + 'T08:00'; upd(); } });
  $('#upmain').onclick = () => pickMedia({ kind: 'image', multi: false, title: 'Pilih gambar utama' }, ps => { if (!ps.length) return; F('image').value = ps[0]; if (!F('imageAlt').value) F('imageAlt').value = F('keyword').value || F('title').value; $('#pvmain').innerHTML = thumb(ps[0]); upd(); });
  $('#upbody').onclick = () => pickMedia({ kind: 'image', multi: true, title: 'Sisipkan foto ke artikel' }, ps => { if (!ps.length) return; const alt = prompt('Teks alt (deskripsi singkat foto, untuk SEO):', F('keyword').value || ''); if (alt === null) return; ins(ps.map(p => '\n![' + alt + '](' + p + ')\n').join('')); });
  const ytId = s => { s = (s || '').trim(); let m = s.match(/^[A-Za-z0-9_-]{11}$/); if (m) return m[0]; m = s.match(/(?:youtu\.be\/|youtube(?:-nocookie)?\.com\/(?:watch\?(?:[^#]*&)?v=|embed\/|shorts\/|live\/|v\/))([A-Za-z0-9_-]{11})/); return m ? m[1] : ''; };
  $('#vidb').onclick = () => modal('<h3>🎬 Sisipkan video</h3><p class="muted">Video selalu diputar otomatis, tanpa suara, berulang, dan tidak bisa diklik pengunjung.</p><label style="margin-top:10px">Bentuk tampilan<select data-r><option value="16x9">Lebar 16:9 (YouTube, video landscape)</option><option value="9x16">Tegak 9:16 (video HP, Reels)</option><option value="1x1">Kotak 1:1</option><option value="4x5">Potret 4:5</option></select></label><h3>1. Link YouTube</h3><input data-y placeholder="https://www.youtube.com/watch?v=..."><button data-yb style="width:100%;margin-top:8px">Sisipkan video YouTube</button><h3>2. Unggah video dari HP</h3><p class="muted">Ukuran file bebas. Video besar dikecilkan dulu di browser (butuh waktu sepanjang durasinya), lalu dikompres lagi oleh GitHub (maks 720p, tanpa suara, maks 90 detik). Siap tayang ±2-4 menit setelah diunggah.</p><input data-f type="file" accept="video/*"><button data-fb style="width:100%;margin-top:8px">Unggah dan sisipkan</button><h3>3. Pilih dari galeri</h3><button class="s" data-gb style="width:100%">Buka galeri video</button><div class="row" style="margin-top:14px"><button class="s" data-x>Tutup</button></div>', (b, close) => {
    const R = () => b.querySelector('[data-r]').value, put = (tag, r) => ins('\n\n{{' + tag + (r && r !== '16x9' ? '|' + r : '') + '}}\n\n');
    b.querySelector('[data-x]').onclick = close;
    b.querySelector('[data-yb]').onclick = () => { const id = ytId(b.querySelector('[data-y]').value); if (!id) return toast('Link YouTube tidak dikenali. Tempel link lengkap dari YouTube.', true); put('youtube:' + id, R()); close(); toast('✓ Video YouTube disisipkan. Tekan Simpan.'); };
    b.querySelector('[data-fb]').onclick = async e => { const f = b.querySelector('[data-f]').files[0]; if (!f) return toast('Pilih file video dulu', true); const btn = e.currentTarget, r = R(); btn.disabled = true; toast('Mengunggah ' + f.name + '…'); try { const p = await uploadVideo(f); put('video:' + p, r); close(); toast('✓ Video terunggah. Dikompres otomatis, siap tayang ±2-4 menit. Tekan Simpan.'); } catch (err) { toast(err.message, true); btn.disabled = false; } };
    b.querySelector('[data-gb]').onclick = () => { const r = R(); close(); pickMedia({ kind: 'video', multi: false, title: 'Pilih video dari galeri' }, ps => { if (ps.length) { put('video:' + ps[0], r); toast('✓ Video disisipkan. Tekan Simpan.'); } }); };
  });
  F('image').addEventListener('input', () => { $('#pvmain').innerHTML = thumb(F('image').value); });
  $('#pv').onclick = () => { read(); $('#pvbox').innerHTML = `<div class="card"><h3>Pratinjau</h3><div class="prev"><h1 style="font-size:1.5rem">${E(a.title)}</h1>${MD.render(a.body).replace(/(src|poster)="assets\//g, '$1="../assets/')}</div></div>`; };
  $('#bk').onclick = () => go('articles');
  $('#sv').onclick = async () => { read(); if (!a.title) return toast('Judul wajib diisi', true); const r = SEO.scoreArticle(a, all()); if (a.status === 'scheduled') { if (!a.publishAt) return toast('Isi tanggal dan jam terbit', true); if (Date.parse(a.publishAt) <= Date.now() && !confirm('Waktu terbit sudah lewat. Artikel langsung terbit pada build berikutnya. Lanjut?')) return; }
    if (['ready', 'scheduled', 'published'].includes(a.status) && r.score < 80 && !confirm('Skor SEO ' + r.score + ' (di bawah 80). Tetap lanjut?')) return; a.updated = new Date().toISOString(); if (idx < 0) { S.d.articles.push(a); idx = S.d.articles.length - 1; } else S.d.articles[idx] = a; await save('articles', 'Artikel: ' + a.title); };
  if ($('#dl')) $('#dl').onclick = async () => { if (!confirm('Hapus artikel ini?')) return; S.d.articles.splice(idx, 1); await save('articles', 'Hapus artikel'); go('articles'); };
  if (!S.media) listDir('assets/img').then(l => { S.media = l.filter(x => x.type === 'file').map(x => x.name); const dl = $('#imgl'); if (dl) dl.innerHTML = S.media.map(m => `<option value="assets/img/${E(m)}">`).join(''); });
}

/* --- Model --- */
const lines = s => s.split('\n').map(x => x.trim()).filter(Boolean);
VIEWS.models = v => {
  v.innerHTML = `<h2>Model mobil</h2><div class="card"><b>🚀 Model akan launching</b><div class="muted">Tambah mobil yang belum launching. Otomatis tampil besar dan menonjol di Hero dan bagian Model.</div><div class="row" style="margin-top:8px"><button class="s sm" id="gup">Kelola Model Launching (${(S.d.upcoming || []).length})</button></div></div><h3>Model yang sudah launching</h3><button id="nm">+ Model baru</button><div style="margin-top:14px">${S.d.models.map((m, i) => `<div class="card"><b>${E(m.name)}</b><div class="muted">${E(m.type)} • ${m.variants.length} varian</div><div class="row" style="margin-top:8px"><button class="s sm" data-e="${i}">Edit</button><button class="d sm" data-d="${i}">Hapus</button></div></div>`).join('')}</div>`;
  v.querySelectorAll('[data-e]').forEach(b => b.onclick = () => editModel(v, +b.dataset.e));
  v.querySelectorAll('[data-d]').forEach(b => b.onclick = async () => { if (confirm('Hapus model ini?')) { S.d.models.splice(+b.dataset.d, 1); await save('models', 'Hapus model'); go('models'); } });
  $('#gup').onclick = () => go('upcoming');
  $('#nm').onclick = () => { S.d.models.push({ slug: 'model-baru', name: 'Model Baru', type: '', tagline: '', hero: 'assets/img/placeholder.svg', gallery: [], colors: [{ name: 'Putih', hex: '#f4f4f2', image: 'assets/img/placeholder.svg' }], variants: [{ name: 'Varian 1', price: 0 }], interior: [], highlights: [], specs: [], faq: [], metaTitle: '', metaDescription: '' }); editModel(v, S.d.models.length - 1); };
};
function editModel(v, i) {
  const m = S.d.models[i];
  v.innerHTML = `<h2>Edit ${E(m.name)}</h2><div class="card"><div class="grid"><label>Nama<input id="m_name" value="${E(m.name)}"></label><label>Slug URL<input id="m_slug" value="${E(m.slug)}"></label></div><label>Jenis<input id="m_type" value="${E(m.type)}"></label><label>Tagline<input id="m_tagline" value="${E(m.tagline)}"></label><label>Gambar hero<input id="m_hero" value="${E(m.hero)}"></label><div class="row"><button class="s sm" id="up_hero">📷 Upload foto hero</button></div><div id="pv_hero">${thumb(m.hero)}</div>
<label>Meta title (30-60)<input id="m_metaTitle" value="${E(m.metaTitle)}"></label><label>Meta description (120-160)<textarea id="m_metaDescription" style="min-height:70px;font-family:inherit">${E(m.metaDescription)}</textarea></label>
<label>Varian dan harga (format: Nama|harga angka, satu per baris)<textarea id="m_variants">${E(m.variants.map(x => x.name + '|' + x.price).join('\n'))}</textarea></label>
<h3>Warna mobil</h3><div id="cols"></div><button class="s sm" id="addcol">+ Tambah warna</button>
<h3 style="margin-top:16px">🪑 Foto interior (Atur mobil)</h3><p class="muted" style="font-size:13px">Tampil di bagian <b>Atur mobil</b>, tepat di bawah pilihan warna, sebagai slider foto kecil yang bisa digeser dan diperbesar. Keterangan boleh dikosongkan.</p>
<div class="row" style="margin-bottom:8px"><button class="s sm" id="up_int" data-noc>📷 Upload foto interior</button><button class="s sm" id="gal_int" data-noc>🗂️ Pilih dari galeri</button></div><div id="ints"></div>
<h3 style="margin-top:16px">Galeri foto</h3><div class="row"><button class="s sm" id="up_gal">📷 Upload foto galeri (bisa banyak)</button></div><div class="pvs" id="pv_gal"></div>
<label>Daftar path galeri (otomatis terisi, boleh diedit/urutkan)<textarea id="m_gallery">${E(m.gallery.join('\n'))}</textarea></label>
<label>Keunggulan (satu per baris)<textarea id="m_highlights" style="font-family:inherit">${E(m.highlights.join('\n'))}</textarea></label>
<label>Spesifikasi (Nama: nilai)<textarea id="m_specs" style="font-family:inherit">${E(m.specs.map(x => x.k + ': ' + x.v).join('\n'))}</textarea></label>
<h3 style="margin-top:16px">📋 Spesifikasi lengkap, perbedaan varian, brosur</h3><p class="muted" style="font-size:13px">Tampil di bagian <b>Spesifikasi</b> halaman model: tombol <b>Lihat detail</b> membuka tabel perbedaan antar varian (baris yang beda otomatis diberi tanda <b>Beda</b>) dan spesifikasi lengkap. Judul kelompok ditulis dengan <code>## Nama kelompok</code>.</p>
<label>Perbedaan varian (urutan nilai sama dengan urutan varian di atas)<textarea id="m_cmp" style="font-family:inherit;min-height:170px" placeholder="## Performa&#10;Tenaga: 218 kW | 358 kW&#10;Kursi pijat: — | ✓">${E(cmpToText(m.compare))}</textarea></label>
<p class="muted" style="font-size:12px;margin-top:-6px">Format per baris: <code>Nama fitur: nilai varian 1 | nilai varian 2</code>. Tulis <code>✓</code> untuk ada dan <code>—</code> untuk tidak ada. Baris harga dibuat otomatis.</p>
<label>Spesifikasi lengkap<textarea id="m_det" style="font-family:inherit;min-height:200px" placeholder="## Dimensi&#10;Panjang: 4.758 mm">${E(detToText(m.detail))}</textarea></label>
<label>Catatan di bawah spesifikasi (boleh kosong)<textarea id="m_snote" style="font-family:inherit">${E(m.specNote || '')}</textarea></label>
<label>Brosur PDF (path file)<input id="m_brosur" value="${E(m.brosur || '')}" placeholder="belum ada: tombol akan jadi Minta brosur via WhatsApp"></label>
<div class="row" style="margin-bottom:6px"><button class="s sm" id="up_bro" data-noc>📄 Upload brosur PDF</button><button class="d sm" id="x_bro" data-noc>Hapus brosur</button></div>
<label>FAQ (Pertanyaan?|Jawaban)<textarea id="m_faq" style="font-family:inherit">${E(m.faq.map(x => x.q + '|' + x.a).join('\n'))}</textarea></label>
<h3 style="margin-top:16px">🎬 Video model</h3><p class="muted" style="font-size:13px">Tampil di web tanpa border dan tanpa jarak kiri-kanan. Alt text wajib diisi. Video panjang sebaiknya lewat YouTube.</p><div id="vids"></div><div class="row"><button class="s sm" id="addyt">+ Video YouTube</button><button class="s sm" id="addmp">+ Upload video MP4</button></div>
<div class="row"><button id="sv">Simpan</button><button class="s" id="bk">Kembali</button></div></div>`;
  const cols = m.colors.map(c => ({ ...c }));
  const drawCols = () => { $('#cols').innerHTML = cols.map((c, k) => `<div class="crow"><div class="grid"><label>Nama warna<input data-c="${k}" data-f="name" value="${E(c.name)}"></label><label>Warna<input type="color" data-c="${k}" data-f="hex" value="${E(/^#[0-9a-f]{6}$/i.test(c.hex) ? c.hex : '#999999')}"></label></div><label>Foto untuk warna ini<input data-c="${k}" data-f="image" value="${E(c.image)}"></label><div class="row"><button class="s sm" data-cu="${k}">📷 Upload foto warna</button><button class="d sm" data-cx="${k}">Hapus</button></div>${thumb(c.image)}</div>`).join('');
    $('#cols').querySelectorAll('[data-c]').forEach(i => i.oninput = () => { cols[i.dataset.c][i.dataset.f] = i.value; });
    $('#cols').querySelectorAll('[data-cu]').forEach(b => b.onclick = () => pickUp(false, ps => { cols[b.dataset.cu].image = ps[0]; drawCols(); }));
    $('#cols').querySelectorAll('[data-cx]').forEach(b => b.onclick = () => { cols.splice(+b.dataset.cx, 1); drawCols(); }); };
  const ints = (m.interior || []).map(x => ({ src: x.src, alt: x.alt || '' }));
  const drawInts = () => { const box = $('#ints'); box.innerHTML = ints.map((x, k) => `<div style="display:flex;gap:10px;align-items:center;margin-bottom:8px"><img class="pv" style="width:84px;height:56px;margin:0;flex:none" alt="" src="${E(S.local[x.src] || '../' + x.src)}" onerror="this.style.display='none'"><div style="flex:1;min-width:0"><input data-ia="${k}" maxlength="40" value="${E(x.alt)}" placeholder="Keterangan, contoh: Dashboard" style="width:100%"><div style="display:flex;gap:4px;margin-top:4px"><button class="s sm" style="flex:1;padding:4px 0;min-height:0" data-il="${k}" data-noc aria-label="Geser ke kiri">←</button><button class="s sm" style="flex:1;padding:4px 0;min-height:0" data-ir="${k}" data-noc aria-label="Geser ke kanan">→</button><button class="d sm" style="flex:1;padding:4px 0;min-height:0" data-ix="${k}" data-noc aria-label="Hapus foto">✕</button></div></div></div>`).join('') || '<p class="muted">Belum ada foto interior.</p>';
    box.querySelectorAll('[data-ia]').forEach(i => i.oninput = () => { ints[+i.dataset.ia].alt = i.value; });
    const mvI = (k, d) => { const j = k + d; if (j >= 0 && j < ints.length) { [ints[k], ints[j]] = [ints[j], ints[k]]; drawInts(); } };
    box.querySelectorAll('[data-il]').forEach(b => b.onclick = () => mvI(+b.dataset.il, -1)); box.querySelectorAll('[data-ir]').forEach(b => b.onclick = () => mvI(+b.dataset.ir, 1));
    box.querySelectorAll('[data-ix]').forEach(b => b.onclick = () => { ints.splice(+b.dataset.ix, 1); drawInts(); }); };
  drawInts();
  $('#up_int').onclick = () => pickUp(true, ps => { ps.forEach(p => ints.push({ src: p, alt: '' })); drawInts(); });
  $('#gal_int').onclick = () => pickMedia({ multi: true, title: 'Pilih foto interior' }, ps => { ps.forEach(p => { if (!ints.some(x => x.src === p)) ints.push({ src: p, alt: '' }); }); drawInts(); });
  drawCols(); $('#addcol').onclick = () => { cols.push({ name: 'Warna baru', hex: '#999999', image: m.hero }); drawCols(); };
  const drawGal = () => { $('#pv_gal').innerHTML = lines($('#m_gallery').value).map(p => `<img alt="" src="${E(S.local[p] || '../' + p)}" onerror="this.style.display='none'">`).join(''); };
  $('#m_gallery').oninput = drawGal; drawGal();
  $('#up_gal').onclick = () => pickUp(true, ps => { const t = $('#m_gallery'); t.value = (t.value.trim() ? t.value.trim() + '\n' : '') + ps.join('\n'); drawGal(); });
  $('#up_hero').onclick = () => pickUp(false, ps => { $('#m_hero').value = ps[0]; $('#pv_hero').innerHTML = thumb(ps[0]); });
  $('#m_hero').oninput = () => { $('#pv_hero').innerHTML = thumb($('#m_hero').value); };
  const vids = (m.videos || []).map(x => ({ ...x }));
  const ytid = x => { const r = String(x || '').match(/(?:v=|youtu\.be\/|shorts\/|embed\/|live\/)([\w-]{11})/); return r ? r[1] : (/^[\w-]{11}$/.test(String(x || '').trim()) ? String(x).trim() : ''); };
  const drawVids = () => { $('#vids').innerHTML = vids.map((x, k) => `<div class="crow"><b>${x.type === 'youtube' ? '▶ YouTube' : '🎞 MP4'} #${k + 1}</b>${x.type === 'youtube' ? `<label>Link YouTube<input data-v="${k}" data-f="url" value="${E(x.url || (x.id ? 'https://youtu.be/' + x.id : ''))}" placeholder="https://youtu.be/xxxxxxxxxxx"></label>` : `<label>File<input data-v="${k}" data-f="src" value="${E(x.src)}"></label><div class="muted" style="font-size:12px">${x.pending ? 'Baru diupload. Setelah Simpan, GitHub mengompres video ±2-5 menit baru tampil di web.' : ''}</div>`}<label>Alt text video (wajib, jelaskan isi video)<input data-v="${k}" data-f="alt" value="${E(x.alt || '')}" placeholder="Contoh: Walkaround XPeng G6 warna putih di showroom"></label><label>Judul (opsional)<input data-v="${k}" data-f="title" value="${E(x.title || '')}"></label><div class="row"><button class="s sm" data-vu="${k}">↑</button><button class="s sm" data-vd="${k}">↓</button><button class="d sm" data-vx="${k}">Hapus</button></div></div>`).join('');
    $('#vids').querySelectorAll('[data-v]').forEach(i => i.oninput = () => { vids[i.dataset.v][i.dataset.f] = i.value; });
    $('#vids').querySelectorAll('[data-vx]').forEach(b => b.onclick = () => { vids.splice(+b.dataset.vx, 1); drawVids(); });
    $('#vids').querySelectorAll('[data-vu]').forEach(b => b.onclick = () => { const k = +b.dataset.vu; if (k > 0) { [vids[k - 1], vids[k]] = [vids[k], vids[k - 1]]; drawVids(); } });
    $('#vids').querySelectorAll('[data-vd]').forEach(b => b.onclick = () => { const k = +b.dataset.vd; if (k < vids.length - 1) { [vids[k + 1], vids[k]] = [vids[k], vids[k + 1]]; drawVids(); } }); };
  drawVids();
  $('#addyt').onclick = () => { vids.push({ type: 'youtube', url: '', alt: '', title: '' }); drawVids(); };
  $('#addmp').onclick = () => { const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'video/*,.mp4,.mov,.m4v,.webm'; inp.onchange = async () => { const f = inp.files[0]; if (!f) return; try { const src = await uploadVideo(f); vids.push({ type: 'mp4', src, alt: '', title: '', pending: true }); drawVids(); toast('Video terkirim. Isi alt text lalu klik Simpan.'); } catch (e) { toast(e.message, true); } }; inp.click(); };
  $('#up_bro').onclick = () => { const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'application/pdf,.pdf'; inp.onchange = async () => { const f = inp.files[0]; if (!f) return; if (!/\.pdf$/i.test(f.name)) return toast('Pilih file PDF', true); try { toast('Mengunggah brosur…'); const p = await uploadAny(f); $('#m_brosur').value = p; toast('✓ Brosur terunggah. Tekan Simpan agar tombol download aktif.'); } catch (e) { toast(e.message, true); } }; inp.click(); };
  $('#x_bro').onclick = () => { $('#m_brosur').value = ''; toast('Brosur dilepas. Tekan Simpan.'); };
  $('#bk').onclick = () => go('models');
  $('#sv').onclick = async () => { const g = id => $('#m_' + id).value; const bad = vids.findIndex(x => !(x.alt || '').trim() || (x.type === 'youtube' && !ytid(x.url))); if (bad >= 0) return toast('Video #' + (bad + 1) + ': alt text wajib diisi' + (vids[bad].type === 'youtube' ? ' dan link YouTube harus benar' : ''), true); m.interior = ints.filter(x => x.src).map(x => ({ src: x.src, alt: (x.alt || '').trim() })); m.videos = vids.map(x => x.type === 'youtube' ? { type: 'youtube', id: ytid(x.url), alt: x.alt.trim(), title: (x.title || '').trim() } : { type: 'mp4', src: x.src, alt: x.alt.trim(), title: (x.title || '').trim() }); Object.assign(m, { name: g('name'), slug: g('slug').toLowerCase().replace(/[^a-z0-9-]/g, '-'), type: g('type'), tagline: g('tagline'), hero: g('hero'), metaTitle: g('metaTitle'), metaDescription: g('metaDescription'),
    variants: lines(g('variants')).map(l => { const p = l.split('|'); return { name: p[0].trim(), price: parseInt(String(p[1] || '0').replace(/\D/g, '')) || 0 }; }), colors: cols.filter(c => c.name.trim()).map(c => ({ name: c.name.trim(), hex: c.hex || '#999999', image: c.image || g('hero') })),
    gallery: lines(g('gallery')), highlights: lines(g('highlights')), specs: lines(g('specs')).map(l => { const k = l.indexOf(':'); return { k: l.slice(0, k).trim(), v: l.slice(k + 1).trim() }; }), compare: textToCmp(g('cmp')), detail: textToDet(g('det')), specNote: g('snote').trim(), brosur: g('brosur').trim(), faq: lines(g('faq')).map(l => { const p = l.split('|'); return { q: p[0].trim(), a: (p[1] || '').trim() }; }) }); await save('models', 'Model: ' + m.name); };
}

/* --- format teks <-> data untuk spesifikasi lengkap dan perbedaan varian --- */
const cmpToText = a => (a || []).map(g => (g.g ? '## ' + g.g + '\n' : '') + (g.rows || []).map(r => r.k + ': ' + (r.vals || []).join(' | ')).join('\n')).join('\n');
const detToText = a => (a || []).map(g => (g.g ? '## ' + g.g + '\n' : '') + (g.rows || []).map(r => r.k + ': ' + r.v).join('\n')).join('\n');
function textToGroups(t, mk) { const out = []; let cur = null; String(t || '').split('\n').map(x => x.trim()).filter(Boolean).forEach(l => { if (l.startsWith('##')) { cur = { g: l.replace(/^#+\s*/, ''), rows: [] }; out.push(cur); return; } const i = l.indexOf(':'); if (i < 1) return; if (!cur) { cur = { g: '', rows: [] }; out.push(cur); } cur.rows.push(mk(l.slice(0, i).trim(), l.slice(i + 1).trim())); }); return out; }
const textToCmp = t => textToGroups(t, (k, v) => ({ k, vals: v.split('|').map(x => x.trim()) }));
const textToDet = t => textToGroups(t, (k, v) => ({ k, v }));

/* --- Model akan launching / belum launching --- */
VIEWS.upcoming = v => {
  const U = (S.d.upcoming || []).map(x => ({ ...x }));
  const F = [['name', 'Nama mobil', 'XPeng G9L'], ['type', 'Jenis', 'SUV Listrik Flagship'], ['tagline', 'Tagline', 'AI • Future • Mobility'], ['badge', 'Label (contoh: Segera Launching)', 'Segera Launching'], ['priceText', 'Harga (tampil sebagai Rp ...)', 'XXX'], ['cta', 'Tulisan tombol', 'OPEN PREBOOK SEKARANG!!!'], ['wa', 'Pesan WhatsApp saat tombol diklik', 'Halo, saya mau prebook ...']];
  const draw = () => {
    v.innerHTML = `<h2>Model Launching</h2><div class="card"><p class="muted">Status <b>Belum launching</b>: tampil sebagai slide Hero di Beranda, banner Prebook, dan kartu besar menonjol di bagian Model. Status <b>Baru launching</b>: sama menonjol, tetapi memakai harga dan tombol Booking (isi Harga dengan angka, mis. 1.289.000.000; foto banner opsional). Status <b>Sudah launching</b>: kartu ukuran biasa dan Hero tidak ditampilkan (nanti lengkapi lewat menu Model).</p><div class="row"><button id="add">+ Tambah mobil</button><button id="sv">Simpan</button></div></div>${U.map((x, k) => `<div class="card"><b>${E(x.name || 'Mobil baru')}</b><label>Status<select data-k="${k}" data-f="status"><option value="soon"${x.status === 'soon' || !x.status ? ' selected' : ''}>Belum launching (menonjol, Prebook)</option><option value="booking"${x.status === 'booking' ? ' selected' : ''}>Baru launching (menonjol, harga, Booking)</option><option value="launched"${x.status === 'launched' ? ' selected' : ''}>Sudah launching</option></select></label>${F.map(f => `<label>${f[1]}<input data-k="${k}" data-f="${f[0]}" value="${E(x[f[0]] || '')}" placeholder="${E(f[2])}"></label>`).join('')}<label>Deskripsi singkat<textarea data-k="${k}" data-f="text" style="min-height:70px;font-family:inherit">${E(x.text || '')}</textarea></label><label>Foto Hero (lebar, untuk slide)<input data-k="${k}" data-f="hero" value="${E(x.hero || '')}"></label><div class="row"><button class="s sm" data-uh="${k}">📷 Upload foto Hero</button></div>${thumb(x.hero)}<label>Foto banner lebar (opsional, tampil di bawah teks Booking)<input data-k="${k}" data-f="banner" value="${E(x.banner || '')}"></label><div class="row"><button class="s sm" data-ub="${k}">📷 Upload banner</button></div>${thumb(x.banner)}<label>Foto kartu (opsional, kosong = pakai foto Hero)<input data-k="${k}" data-f="card" value="${E(x.card || '')}"></label><div class="row"><button class="s sm" data-uc="${k}">📷 Upload foto kartu</button></div>${thumb(x.card)}<div class="row" style="margin-top:8px"><button class="s sm" data-up="${k}">↑</button><button class="s sm" data-dn="${k}">↓</button><button class="d sm" data-rm="${k}">Hapus</button></div></div>`).join('') || '<div class="card muted">Belum ada mobil. Klik + Tambah mobil.</div>'}`;
    v.querySelectorAll('[data-f]').forEach(i => i.oninput = () => { U[i.dataset.k][i.dataset.f] = i.value; });
    v.querySelectorAll('[data-uh]').forEach(b => b.onclick = () => pickUp(false, ps => { U[b.dataset.uh].hero = ps[0]; draw(); }));
    v.querySelectorAll('[data-ub]').forEach(b => b.onclick = () => pickUp(false, ps => { U[b.dataset.ub].banner = ps[0]; draw(); }));
    v.querySelectorAll('[data-uc]').forEach(b => b.onclick = () => pickUp(false, ps => { U[b.dataset.uc].card = ps[0]; draw(); }));
    v.querySelectorAll('[data-rm]').forEach(b => b.onclick = () => { if (confirm('Hapus mobil ini?')) { U.splice(+b.dataset.rm, 1); draw(); } });
    v.querySelectorAll('[data-up]').forEach(b => b.onclick = () => { const k = +b.dataset.up; if (k > 0) { [U[k - 1], U[k]] = [U[k], U[k - 1]]; draw(); } });
    v.querySelectorAll('[data-dn]').forEach(b => b.onclick = () => { const k = +b.dataset.dn; if (k < U.length - 1) { [U[k + 1], U[k]] = [U[k], U[k + 1]]; draw(); } });
    $('#add').onclick = () => { U.push({ status: 'soon', name: '', type: '', tagline: '', badge: 'Segera Launching', text: '', hero: '', card: '', priceText: 'XXX', cta: 'OPEN PREBOOK SEKARANG!!!', wa: '' }); draw(); };
    $('#sv').onclick = async () => { const bad = U.findIndex(x => !(x.name || '').trim() || !(x.hero || '').trim()); if (bad >= 0) return toast('Mobil #' + (bad + 1) + ': nama dan foto Hero wajib diisi', true); S.d.upcoming = U.map(x => ({ ...x, name: x.name.trim(), priceText: (x.priceText || 'XXX').trim(), wa: (x.wa || '').trim() || 'Halo, saya mau prebook ' + x.name.trim() })); await save('upcoming', 'Model launching'); };
  };
  draw();
};

/* --- Leasing (marquee logo) --- */
VIEWS.leasing = v => {
  const L = S.d.leasing;
  const draw = () => {
    v.innerHTML = `<h2>Partner leasing</h2><div class="card"><p class="muted">Logo tampil sebagai marquee berjalan di halaman Model, Pricelist, dan Beranda (bagian varian dan cicilan). Upload logo (PNG, JPG, WebP, atau SVG). Tanpa logo, nama tampil sebagai teks. Hanya isi leasing yang benar-benar bekerja sama dengan dealer.</p><div class="row"><button id="addl">+ Tambah leasing</button><button id="sv">Simpan</button></div></div>
${L.map((l, i) => `<div class="card"><label>Nama leasing<input data-i="${i}" data-f="name" value="${E(l.name || '')}"></label><label>Logo (path, terisi otomatis saat upload)<input data-i="${i}" data-f="logo" value="${E(l.logo || '')}"></label>${l.logo ? `<div style="background:#f2f4f7;border-radius:10px;padding:10px;display:inline-block;margin-bottom:10px"><img alt="" style="height:44px;width:auto;max-width:160px" src="${E(S.local[l.logo] || '../' + l.logo)}" onerror="this.style.display='none'"></div>` : ''}<div class="row"><button class="s sm" data-u="${i}">📷 Upload logo</button><button class="s sm" data-up="${i}">↑</button><button class="s sm" data-dn="${i}">↓</button><button class="d sm" data-x="${i}">Hapus</button></div></div>`).join('') || '<div class="card muted">Belum ada leasing. Tekan "+ Tambah leasing".</div>'}`;
    const sync = () => v.querySelectorAll('[data-f]').forEach(i => L[i.dataset.i][i.dataset.f] = i.value);
    $('#addl').onclick = () => { sync(); L.push({ name: 'Nama leasing', logo: '' }); draw(); };
    $('#sv').onclick = async () => { sync(); S.d.leasing = L.filter(x => (x.name || '').trim()); await save('leasing', 'Update partner leasing'); };
    v.querySelectorAll('[data-u]').forEach(b => b.onclick = () => { sync(); pickUp(false, ps => { L[+b.dataset.u].logo = ps[0]; draw(); }, 600); });
    v.querySelectorAll('[data-x]').forEach(b => b.onclick = () => { sync(); if (confirm('Hapus leasing ini?')) { L.splice(+b.dataset.x, 1); draw(); } });
    v.querySelectorAll('[data-up]').forEach(b => b.onclick = () => { sync(); const i = +b.dataset.up; if (i > 0) { [L[i - 1], L[i]] = [L[i], L[i - 1]]; draw(); } });
    v.querySelectorAll('[data-dn]').forEach(b => b.onclick = () => { sync(); const i = +b.dataset.dn; if (i < L.length - 1) { [L[i + 1], L[i]] = [L[i], L[i + 1]]; draw(); } });
  };
  draw();
};

/* --- Tentang & lokasi --- */
VIEWS.about = v => {
  const A = S.d.about = Object.assign({ intro: [], photos: [], services: [], history: [], hours: [], mapsQuery: '', mapsEmbed: '' }, S.d.about);
  const draw = () => {
    v.innerHTML = `<h2>Tentang & lokasi</h2><div class="card"><p class="muted">Isi halaman <b>Tentang</b> dan blok lokasi di halaman <b>Kontak</b>. Nomor WhatsApp, telepon, email, alamat, dan sosmed diubah di menu <b>Pengaturan</b>.</p></div>
<div class="card"><h3>Profil dealer</h3><label>Teks profil (pisahkan paragraf dengan baris kosong)<textarea id="a_intro" style="min-height:170px;font-family:inherit">${E(A.intro.join('\n\n'))}</textarea></label><label>Layanan (satu per baris)<textarea id="a_services" style="font-family:inherit">${E(A.services.join('\n'))}</textarea></label><label>Jam operasional (satu per baris, contoh: Senin - Sabtu: 09.00 - 18.00)<textarea id="a_hours" style="font-family:inherit">${E(A.hours.join('\n'))}</textarea></label></div>
<div class="card"><h3>Foto dealer</h3><p class="muted">Foto pertama menjadi latar halaman Tentang. Tulis teks alt singkat untuk SEO.</p><div class="row"><button class="s sm" id="a_up">📷 Upload foto dealer (bisa banyak)</button></div>
${A.photos.map((ph, i) => `<div class="card" style="margin-top:10px"><img alt="" class="pv" style="height:90px" src="${E(S.local[ph.src] || '../' + ph.src)}" onerror="this.style.display='none'"><label>Teks alt<input data-pi="${i}" value="${E(ph.alt || '')}"></label><div class="row"><button class="s sm" data-pu="${i}">↑</button><button class="s sm" data-pd="${i}">↓</button><button class="d sm" data-px="${i}">Hapus</button></div></div>`).join('')}</div>
<div class="card"><h3>Sejarah perusahaan</h3>${A.history.map((h, i) => `<div class="card"><div class="grid"><label>Tahun<input data-hi="${i}" data-hf="year" value="${E(h.year || '')}"></label><label>Judul<input data-hi="${i}" data-hf="title" value="${E(h.title || '')}"></label></div><label>Cerita<textarea data-hi="${i}" data-hf="text" style="font-family:inherit">${E(h.text || '')}</textarea></label><div class="row"><button class="s sm" data-hu="${i}">↑</button><button class="s sm" data-hd="${i}">↓</button><button class="d sm" data-hx="${i}">Hapus</button></div></div>`).join('')}<button class="s sm" id="a_hadd">+ Tambah tonggak sejarah</button></div>
<div class="card"><h3>Google Maps</h3><label>Lokasi untuk peta (kosongkan = pakai alamat di Pengaturan)<input id="a_mq" value="${E(A.mapsQuery || '')}" placeholder="Nama dealer, kota"></label><label>Embed Google Maps (opsional, tempel kode iframe atau link embed dari Google Maps > Bagikan > Sematkan peta)<textarea id="a_me" style="min-height:80px">${E(A.mapsEmbed || '')}</textarea></label></div>
<button id="a_sv" style="width:100%">Simpan Tentang & lokasi</button>`;
    const lines2 = t => t.split('\n').map(x => x.trim()).filter(Boolean);
    const sync = () => { A.intro = $('#a_intro').value.split(/\n\s*\n/).map(x => x.replace(/\n/g, ' ').trim()).filter(Boolean); A.services = lines2($('#a_services').value); A.hours = lines2($('#a_hours').value); A.mapsQuery = $('#a_mq').value.trim(); A.mapsEmbed = $('#a_me').value.trim();
      v.querySelectorAll('[data-pi]').forEach(i => A.photos[i.dataset.pi].alt = i.value); v.querySelectorAll('[data-hi]').forEach(i => A.history[i.dataset.hi][i.dataset.hf] = i.value); };
    const mv = (arr, i, d) => { const j = i + d; if (j >= 0 && j < arr.length) { [arr[i], arr[j]] = [arr[j], arr[i]]; } };
    $('#a_up').onclick = () => { sync(); pickUp(true, ps => { ps.forEach(p => A.photos.push({ src: p, alt: 'Showroom ' + (S.d.site.dealer || 'dealer XPeng') })); draw(); }); };
    v.querySelectorAll('[data-px]').forEach(b => b.onclick = () => { sync(); A.photos.splice(+b.dataset.px, 1); draw(); });
    v.querySelectorAll('[data-pu]').forEach(b => b.onclick = () => { sync(); mv(A.photos, +b.dataset.pu, -1); draw(); });
    v.querySelectorAll('[data-pd]').forEach(b => b.onclick = () => { sync(); mv(A.photos, +b.dataset.pd, 1); draw(); });
    $('#a_hadd').onclick = () => { sync(); A.history.push({ year: '', title: '', text: '' }); draw(); };
    v.querySelectorAll('[data-hx]').forEach(b => b.onclick = () => { sync(); A.history.splice(+b.dataset.hx, 1); draw(); });
    v.querySelectorAll('[data-hu]').forEach(b => b.onclick = () => { sync(); mv(A.history, +b.dataset.hu, -1); draw(); });
    v.querySelectorAll('[data-hd]').forEach(b => b.onclick = () => { sync(); mv(A.history, +b.dataset.hd, 1); draw(); });
    $('#a_sv').onclick = async () => { sync(); A.history = A.history.filter(h => (h.year || h.title || h.text)); await save('about', 'Update halaman Tentang'); };
  };
  draw();
};

/* --- Profil Saya (tampil di halaman Kontak) --- */
VIEWS.stok = v => {
  const show = (rows, info) => {
    const box = $('#st_out'); if (!rows.length) { box.innerHTML = '<p class="muted">Tidak ada data di blok ini.</p>'; return; }
    const h = rows[0], b = rows.slice(1);
    box.innerHTML = `<p class="muted">🟢 ${E(info)} · ${b.length} baris</p><div style="overflow:auto"><table style="width:100%;border-collapse:collapse"><thead><tr>${h.map(x => `<th style="text-align:left;padding:8px;border-bottom:2px solid var(--line,#ddd)">${E(x)}</th>`).join('')}</tr></thead><tbody>${b.map(r => `<tr>${h.map((_, i) => `<td style="padding:8px;border-bottom:1px solid var(--line,#ddd)">${E(r[i] || '')}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  };
  let last = '';
  const load = async (quiet, manual) => { try { await load0(quiet, manual); } finally { const b2 = $('#st_go'); if (manual && b2) { b2.disabled = false; b2.textContent = '🔄 Muat ulang'; } } };
  const load0 = async (quiet, manual) => {
    const box = $('#st_out'); if (!box) return;
    const btn = $('#st_go'); if (manual && btn) { btn.disabled = true; btn.textContent = '⏳ Mengambil…'; }
    if (!quiet || !box.firstChild) box.innerHTML = '<p class="muted">Mengambil data…</p>';
    try {
      const j = await gh('contents/stok/stok.json?ref=' + S.cfg.branch, { headers: { Accept: 'application/vnd.github.raw+json' } });
      const rows = (j.rows || []).filter(r => r.some(x => String(x).trim())); const sig = JSON.stringify(rows);
      const chk = $('#st_chk'); if (chk) chk.textContent = 'Terakhir dicek: ' + new Date().toLocaleTimeString('id-ID');
      if (manual) toast(sig === last ? '✅ Sudah data terbaru, tidak ada perubahan' : '✅ Data diperbarui');
      if (quiet && sig === last) return;
      if (!quiet && sig === last && box.querySelector('table')) return;
      last = sig; show(rows, 'Data sheet per ' + (j.updated ? new Date(j.updated).toLocaleString('id-ID') : '-'));
    } catch (e) {
      if (manual) toast('Gagal mengambil data', true);
      box.innerHTML = `<p class="muted" style="color:#c0392b">Gagal mengambil: ${E(e.message)}. ${e.status === 404 ? 'File stok belum ada: jalankan fungsi "pasang" di Apps Script sheet stok.' : ''}</p>`;
    }
  };
  v.innerHTML = `<h2>Laporan Stok</h2><div class="card"><p class="muted">Data dikirim otomatis dari Google Sheet stok setiap ada perubahan. Tabel di sini ikut berubah sendiri (dicek tiap 10 detik).</p>
<div class="row" style="margin:10px 0"><button class="p" id="st_go" data-noc>🔄 Muat ulang</button><span id="st_chk" class="muted" style="align-self:center;font-size:.85rem"></span></div>
<div id="st_out"></div></div>`;
  $('#st_go').onclick = () => load(false, true); load();
  const tick = async () => { if (!v.isConnected || !$('#st_out')) return; if (!document.hidden) await load(true); setTimeout(tick, 10000); };
  setTimeout(tick, 10000);
};
VIEWS.bengkel = v => {
  const B = S.d.bengkel = Object.assign({ intro: '', items: [] }, S.d.bengkel); B.items = (B.items || []).map(x => ({ prov: '', city: '', name: '', address: '', map: '', ...x }));
  const tc = s => String(s || '').toLowerCase().replace(/\b\w/g, c => c.toUpperCase()).replace(/\bDi\b/g, 'DI').replace(/^Kab\.? /, 'Kab. ');
  const draw = () => {
    v.innerHTML = `<h2>Bengkel Rekanan Luar Kota</h2><div class="card"><p class="muted">Tampil di halaman <b>Tentang › Bengkel Rekanan Luar Kota</b> (submenu Tentang). Ada kolom cari dan saring provinsi di halaman itu. Total <b>${B.items.length}</b> bengkel.</p>
<label>Kalimat pembuka halaman<textarea id="bk_intro" style="font-family:inherit">${E(B.intro || '')}</textarea></label>
<h3>Tambah banyak sekaligus dari Excel / Google Sheet</h3><p class="muted" style="font-size:13px">Salin baris dari sheet (kolom berurutan: Provinsi, Kota, Nama bengkel, Alamat, Link Maps), tempel di bawah. Baris judul dilewati otomatis, bengkel yang sudah ada tidak digandakan.</p>
<textarea id="bk_paste" style="min-height:110px;font-family:inherit" placeholder="Tempel di sini"></textarea><div class="row" style="margin:8px 0"><button class="s" id="bk_add" data-noc>+ Tambah dari tempelan</button><button class="s" id="bk_one" data-noc>+ Tambah satu bengkel</button></div>
<h3>Daftar bengkel</h3>${B.items.map((x, i) => `<details class="card" style="padding:0"><summary style="padding:14px;cursor:pointer;min-height:48px"><b>${E(x.name || '(tanpa nama)')}</b> <span class="muted">${E(x.city)}, ${E(x.prov)}</span></summary><div style="padding:0 14px 14px"><div class="grid"><label>Nama bengkel<input data-k="${i}" data-f="name" value="${E(x.name)}"></label><label>Provinsi<input data-k="${i}" data-f="prov" value="${E(x.prov)}"></label><label>Kota / Kabupaten<input data-k="${i}" data-f="city" value="${E(x.city)}"></label></div><label>Alamat lengkap<textarea data-k="${i}" data-f="address" style="font-family:inherit">${E(x.address)}</textarea></label><label>Link Google Maps<input data-k="${i}" data-f="map" value="${E(x.map)}" inputmode="url" autocapitalize="off"></label><button class="d sm" data-rm="${i}">Hapus bengkel ini</button></div></details>`).join('') || '<p class="muted">Belum ada bengkel.</p>'}
<div class="row" style="margin-top:14px"><button id="bk_sv">Simpan</button></div></div>`;
    v.querySelectorAll('[data-f]').forEach(i => i.oninput = () => { B.items[+i.dataset.k][i.dataset.f] = i.value; });
    v.querySelectorAll('[data-rm]').forEach(b => b.onclick = () => { B.items.splice(+b.dataset.rm, 1); draw(); toast('Dihapus. Tekan Simpan.'); });
    $('#bk_one').onclick = () => { B.intro = $('#bk_intro').value; B.items.unshift({ prov: '', city: '', name: 'Bengkel baru', address: '', map: '' }); draw(); const d = v.querySelector('details'); if (d) d.open = true; };
    $('#bk_add').onclick = () => {
      const rows = $('#bk_paste').value.split('\n').map(l => l.split('\t').map(x => x.trim())).filter(r => r.length >= 3 && r.some(Boolean));
      let n = 0, skip = 0; const key = x => (x.name + '|' + x.address).toLowerCase().replace(/\s+/g, ' ');
      const have = new Set(B.items.map(key));
      rows.forEach(r => { if (/^province$|^provinsi$/i.test(r[0])) return; const x = { prov: tc(r[0]), city: tc(r[1]), name: r[2], address: r[3] || '', map: (r[4] || '').trim() }; if (!x.name) return; if (have.has(key(x))) { skip++; return; } have.add(key(x)); B.items.push(x); n++; });
      B.intro = $('#bk_intro').value; draw(); toast(n ? n + ' bengkel ditambahkan' + (skip ? ', ' + skip + ' sudah ada' : '') + '. Tekan Simpan.' : 'Tidak ada baris baru (pastikan kolom dipisah tab seperti dari Sheet)', !n);
    };
    $('#bk_sv').onclick = async () => { B.intro = $('#bk_intro').value.trim(); B.items = B.items.map(x => ({ prov: x.prov.trim(), city: x.city.trim(), name: x.name.trim(), address: x.address.trim(), map: x.map.trim() })).filter(x => x.name); await save('bengkel', 'Bengkel rekanan: ' + B.items.length + ' bengkel'); };
  };
  draw();
};
VIEWS.profil = v => {
  const P = S.d.profil = Object.assign({ aktif: true, name: '', title: '', photo: '', bio: '', points: [], ctaText: '' }, S.d.profil);
  const draw = () => {
    v.innerHTML = `<h2>Profil Saya</h2><div class="card"><p class="muted">Tampil di halaman <b>Kontak</b> sebagai kartu perkenalan konsultan: foto bulat, nama, jabatan, perkenalan singkat, poin layanan, dan tombol WhatsApp. Tanpa foto, tampil huruf depan nama.</p>
<label style="display:flex;gap:8px;align-items:center;margin:8px 0 12px;color:var(--tx)"><input type="checkbox" id="pf_on" ${P.aktif === false ? '' : 'checked'} style="width:20px;min-height:20px;flex:none">Tampilkan di halaman Kontak</label>
<label>Nama<input id="pf_name" maxlength="40" value="${E(P.name || '')}" placeholder="contoh: Wins"></label>
<label>Jabatan<input id="pf_title" maxlength="60" value="${E(P.title || '')}" placeholder="contoh: Konsultan Penjualan XPeng"></label>
<label>Perkenalan singkat (maks 400 huruf)<textarea id="pf_bio" maxlength="400" style="min-height:130px;font-family:inherit">${E(P.bio || '')}</textarea></label>
<label>Poin layanan (satu per baris, maks 4)<textarea id="pf_pts" style="min-height:90px;font-family:inherit">${E((P.points || []).join('\n'))}</textarea></label>
<label>Teks tombol WhatsApp<input id="pf_cta" maxlength="40" value="${E(P.ctaText || '')}" placeholder="Chat Saya di WhatsApp"></label>
<h3>Foto profil</h3><p class="muted">Pakai foto wajah dengan latar rapi. Bentuk persegi paling bagus (otomatis dipotong bulat).</p>
<div class="row" style="margin-bottom:8px"><button class="s sm" id="pf_up" data-noc>📷 Upload foto</button><button class="s sm" id="pf_gal" data-noc>🗂️ Pilih dari galeri</button>${P.photo ? '<button class="d sm" id="pf_x" data-noc>Hapus foto</button>' : ''}</div>
${P.photo ? `<img class="pv" alt="" style="height:110px;width:110px;border-radius:50%" src="${E(S.local[P.photo] || '../' + P.photo)}" onerror="this.style.display='none'">` : '<p class="muted">Belum ada foto.</p>'}
<button id="pf_sv" style="width:100%;margin-top:16px">Simpan profil</button></div>`;
    const sync = () => { P.aktif = $('#pf_on').checked; P.name = $('#pf_name').value.trim(); P.title = $('#pf_title').value.trim(); P.bio = $('#pf_bio').value.trim(); P.points = $('#pf_pts').value.split('\n').map(x => x.trim()).filter(Boolean).slice(0, 4); P.ctaText = $('#pf_cta').value.trim(); };
    $('#pf_up').onclick = () => { sync(); pickUp(false, ps => { P.photo = ps[0]; draw(); }, 900); };
    $('#pf_gal').onclick = () => { sync(); pickMedia({ multi: false, title: 'Pilih foto profil' }, ps => { if (ps[0]) P.photo = ps[0]; draw(); }); };
    const x = $('#pf_x'); if (x) x.onclick = () => { sync(); P.photo = ''; draw(); };
    $('#pf_sv').onclick = async () => { sync(); if (P.aktif && !P.name) return toast('Isi nama dulu.', true); await save('profil', 'Update Profil Saya'); };
  };
  draw();
};

/* --- Promo --- */
VIEWS.promo = v => {
  const P = S.d.promo = Array.isArray(S.d.promo) ? S.d.promo : [];
  const mv = (arr, i, d) => { const j = i + d; if (j >= 0 && j < arr.length) { [arr[i], arr[j]] = [arr[j], arr[i]]; } };
  const draw = () => {
    v.innerHTML = `<h2>Promo</h2><div class="card"><p class="muted">Promo tampil di menu <b>Promo</b> di website. Isi judul, tulisan singkat, tombol ajakan (CTA), satu foto promo (besar), dan foto-foto mobil (slider kecil yang bisa digeser). Kolom link tombol dikosongkan = tombol langsung ke WhatsApp dengan pesan otomatis. Promo yang lewat tanggal berlakunya hilang sendiri dari website.</p><button class="s" id="p_add" data-noc>+ Tambah promo</button></div>
${P.map((p, i) => `<div class="card"><div class="row" style="margin-bottom:6px"><b style="flex:1">Promo ${i + 1}</b><button class="s sm" data-pmu="${i}" data-noc aria-label="Naik">↑</button><button class="s sm" data-pmd="${i}" data-noc aria-label="Turun">↓</button></div>
<label>Judul promo<input data-pi="${i}" data-pf="title" maxlength="80" value="${E(p.title || '')}" placeholder="contoh: Promo Akhir Tahun XPeng G6"></label>
<label>Label kecil di atas judul (boleh kosong)<input data-pi="${i}" data-pf="badge" maxlength="30" value="${E(p.badge || '')}" placeholder="contoh: Terbatas"></label>
<label>Tulisan singkat (maks 240 huruf)<textarea data-pi="${i}" data-pf="text" maxlength="240" style="min-height:90px;font-family:inherit" placeholder="contoh: Cashback, bunga ringan, dan bonus wall charger untuk pembelian bulan ini.">${E(p.text || '')}</textarea></label>
<div class="grid"><label>Teks tombol (CTA)<input data-pi="${i}" data-pf="ctaText" maxlength="40" value="${E(p.ctaText || '')}" placeholder="Tanya Promo via WhatsApp"></label><label>Berlaku sampai (boleh kosong)<input type="date" data-pi="${i}" data-pf="until" value="${E(p.until || '')}"></label></div>
<label>Judul tabel (boleh kosong)<input data-pi="${i}" data-pf="tableTitle" maxlength="80" value="${E(p.tableTitle || '')}" placeholder="contoh: Program yang berlaku bulan ini"></label>
<label>Tabel promo (baris pertama = judul kolom, pisahkan kolom dengan | )<textarea data-pi="${i}" data-pf="table" style="min-height:150px;font-family:inherit" placeholder="Pembayaran | Model | Program | Tenor&#10;Cash | G6 Pro | Free Insurance | 3 Tahun">${E(p.table || '')}</textarea></label>
<p class="muted" style="font-size:12px;margin-top:-6px">Kolom 1 dan 2 yang nilainya sama dengan baris di atasnya digabung otomatis. Di HP tabel tampil sebagai kartu per baris.</p>
<label>Syarat dan ketentuan (satu per baris; awali dengan - untuk poin di dalam poin)<textarea data-pi="${i}" data-pf="terms" style="min-height:170px;font-family:inherit" placeholder="Program berlaku untuk pembelian bulan ini.&#10;Leasing partner:&#10;- Maybank&#10;- MUF">${E(p.terms || '')}</textarea></label>
<label>Link tombol (kosong = WhatsApp otomatis)<input data-pi="${i}" data-pf="ctaUrl" inputmode="url" autocapitalize="off" value="${E(p.ctaUrl || '')}" placeholder="https://..."></label>
<h3>Foto promo (gambar utama)</h3><p class="muted">Poster atau banner promo. Tampil besar di atas.</p>
<div class="row" style="margin-bottom:8px"><button class="s sm" data-mup="${i}" data-noc>📷 Upload foto promo</button><button class="s sm" data-mgal="${i}" data-noc>🗂️ Pilih dari galeri</button>${p.image ? `<button class="d sm" data-mx="${i}" data-noc>Hapus</button>` : ''}</div>
${p.image ? `<div style="margin-bottom:8px">${thumb(p.image)}</div>` : '<p class="muted">Belum ada foto promo.</p>'}
<h3>Foto mobil (slider kecil)</h3><p class="muted">Foto-foto mobil tampil kecil dan bisa digeser, di bawah foto promo.</p>
<div class="row" style="margin-bottom:8px"><button class="s sm" data-pup="${i}" data-noc>📷 Upload foto mobil</button><button class="s sm" data-pgal="${i}" data-noc>🗂️ Pilih dari galeri</button></div>
<div style="display:flex;gap:8px;flex-wrap:wrap">${(p.images || []).map((im, k) => `<div style="width:84px;text-align:center"><img class="pv" style="width:84px;height:56px;margin:0" alt="" src="${E(S.local[im] || '../' + im)}" onerror="this.style.display='none'"><div style="display:flex;gap:3px;margin-top:4px"><button class="s sm" style="flex:1;padding:4px 0;min-height:0" data-fu="${i}:${k}" data-noc aria-label="Geser ke kiri">←</button><button class="s sm" style="flex:1;padding:4px 0;min-height:0" data-fd="${i}:${k}" data-noc aria-label="Geser ke kanan">→</button><button class="d sm" style="flex:1;padding:4px 0;min-height:0" data-fx="${i}:${k}" data-noc aria-label="Hapus foto">✕</button></div></div>`).join('') || '<p class="muted">Belum ada foto mobil.</p>'}</div>
<label style="display:flex;gap:8px;align-items:center;margin:12px 0;color:var(--tx)"><input type="checkbox" data-pi="${i}" data-pf="active" ${p.active === false ? '' : 'checked'} style="width:20px;min-height:20px;flex:none">Tampilkan di website</label>
<button class="d sm" data-px="${i}">Hapus promo ini</button></div>`).join('') || '<div class="card"><p class="muted">Belum ada promo. Tekan "+ Tambah promo".</p></div>'}
<button id="p_sv" style="width:100%">Simpan promo</button>`;
    const sync = () => v.querySelectorAll('[data-pi]').forEach(i => { const p = P[+i.dataset.pi], f = i.dataset.pf; p[f] = i.type === 'checkbox' ? i.checked : i.value; });
    const idx = s => s.split(':').map(Number);
    $('#p_add').onclick = () => { sync(); P.push({ id: 'p' + Date.now().toString(36), title: '', badge: '', text: '', ctaText: '', ctaUrl: '', until: '', image: '', images: [], active: true }); draw(); window.scrollTo(0, document.body.scrollHeight); };
    v.querySelectorAll('[data-pmu]').forEach(b => b.onclick = () => { sync(); mv(P, +b.dataset.pmu, -1); draw(); });
    v.querySelectorAll('[data-pmd]').forEach(b => b.onclick = () => { sync(); mv(P, +b.dataset.pmd, 1); draw(); });
    v.querySelectorAll('[data-px]').forEach(b => b.onclick = () => { sync(); P.splice(+b.dataset.px, 1); draw(); toast('Promo dihapus dari daftar. Tekan Simpan promo.'); });
    v.querySelectorAll('[data-mup]').forEach(b => b.onclick = () => { sync(); const p = P[+b.dataset.mup]; pickUp(false, ps => { p.image = ps[0]; draw(); }); });
    v.querySelectorAll('[data-mgal]').forEach(b => b.onclick = () => { sync(); const p = P[+b.dataset.mgal]; pickMedia({ multi: false, title: 'Pilih foto promo' }, ps => { if (ps[0]) p.image = ps[0]; draw(); }); });
    v.querySelectorAll('[data-mx]').forEach(b => b.onclick = () => { sync(); P[+b.dataset.mx].image = ''; draw(); });
    v.querySelectorAll('[data-pup]').forEach(b => b.onclick = () => { sync(); const p = P[+b.dataset.pup]; pickUp(true, ps => { p.images = (p.images || []).concat(ps); draw(); }); });
    v.querySelectorAll('[data-pgal]').forEach(b => b.onclick = () => { sync(); const p = P[+b.dataset.pgal]; pickMedia({ multi: true, title: 'Pilih foto untuk promo' }, ps => { p.images = (p.images || []).concat(ps.filter(x => (p.images || []).indexOf(x) < 0)); draw(); }); });
    v.querySelectorAll('[data-fu]').forEach(b => b.onclick = () => { sync(); const [a, k] = idx(b.dataset.fu); mv(P[a].images, k, -1); draw(); });
    v.querySelectorAll('[data-fd]').forEach(b => b.onclick = () => { sync(); const [a, k] = idx(b.dataset.fd); mv(P[a].images, k, 1); draw(); });
    v.querySelectorAll('[data-fx]').forEach(b => b.onclick = () => { sync(); const [a, k] = idx(b.dataset.fx); P[a].images.splice(k, 1); draw(); });
    $('#p_sv').onclick = async () => {
      sync(); const bad = P.findIndex(p => !(p.title || '').trim()); if (bad >= 0) return toast('Promo ' + (bad + 1) + ' belum ada judulnya.', true);
      P.forEach(p => { ['title', 'badge', 'text', 'ctaText', 'ctaUrl'].forEach(f => p[f] = (p[f] || '').trim()); if (/^(javascript|data|vbscript):/i.test(p.ctaUrl)) p.ctaUrl = ''; });
      await save('promo', 'Update promo');
    };
  };
  draw();
};

/* --- Pricelist --- */
VIEWS.prices = v => {
  v.innerHTML = `<h2>Pricelist</h2><div class="card"><label>Periode update (tampil di website)<input id="pu" value="${E(S.d.site.pricelistUpdate || '')}"></label>${S.d.models.map((m, mi) => `<h3>${E(m.name)}</h3>${m.variants.map((x, vi) => `<label>${E(x.name)}<input data-m="${mi}" data-v="${vi}" inputmode="numeric" value="${x.price}"></label>`).join('')}`).join('')}<button id="sv">Simpan pricelist</button><p class="muted">Isi angka tanpa titik, contoh 679000000.</p></div>`;
  $('#sv').onclick = async () => { v.querySelectorAll('[data-m]').forEach(i => S.d.models[i.dataset.m].variants[i.dataset.v].price = parseInt(i.value.replace(/\D/g, '')) || 0); S.d.site.pricelistUpdate = $('#pu').value; await save('models', 'Update pricelist'); await save('site', 'Periode pricelist'); };
};

/* --- Keyword & ranking --- */
VIEWS.keywords = v => {
  const K = S.d.keywords; const trend = k => { const h = k.history || []; if (h.length < 2) return ''; const d = h[h.length - 2].pos - h[h.length - 1].pos; return d > 0 ? ' ▲' + d : d < 0 ? ' ▼' + -d : ' ='; };
  v.innerHTML = `<h2>Keyword & ranking</h2><div class="card"><p class="muted">Ranking asli Google hanya bisa dilihat dari <b>Google Search Console</b> (gratis). Salin posisi rata-rata ke kolom Posisi di bawah, lalu tren tercatat otomatis.</p><a class="btn s" style="background:#262b34;color:#fff" target="_blank" rel="noopener" href="https://search.google.com/search-console">Buka Search Console</a></div>
<div class="card tw"><table><thead><tr><th>Keyword</th><th>Tier</th><th>Halaman</th><th>Posisi</th><th></th></tr></thead><tbody>${K.map((k, i) => `<tr><td><input data-i="${i}" data-f="kw" value="${E(k.kw)}"></td><td><select data-i="${i}" data-f="tier">${['hard', 'medium', 'low'].map(t => `<option${k.tier === t ? ' selected' : ''}>${t}</option>`).join('')}</select></td><td><input data-i="${i}" data-f="page" value="${E(k.page)}"></td><td><input style="width:70px" inputmode="decimal" data-i="${i}" data-f="position" value="${k.position == null ? '' : k.position}"><div class="muted">${trend(k)}</div></td><td><button class="d sm" data-x="${i}">✕</button></td></tr>`).join('')}</tbody></table></div>
<div class="row"><button class="s" id="add">+ Keyword</button><button id="sv">Simpan</button></div>
<div class="card"><h3>Panduan prioritas</h3><p class="muted"><b>Hard</b>: volume besar, saingan berat (target jangka panjang, butuh banyak artikel pendukung + backlink). <b>Medium</b>: halaman model dan harga. <b>Low</b>: pertanyaan spesifik, cepat naik, kerjakan duluan untuk membangun otoritas.</p></div>`;
  $('#add').onclick = () => { K.push({ kw: 'keyword baru', tier: 'low', page: '/', position: null }); VIEWS.keywords(v); };
  v.querySelectorAll('[data-x]').forEach(b => b.onclick = () => { K.splice(+b.dataset.x, 1); VIEWS.keywords(v); });
  $('#sv').onclick = async () => { v.querySelectorAll('[data-f]').forEach(i => { const k = K[i.dataset.i], f = i.dataset.f; if (f === 'position') { const p = i.value === '' ? null : parseFloat(i.value); if (p !== k.position && p != null) (k.history = k.history || []).push({ date: today(), pos: p }); k.position = p; } else k[f] = i.value; }); await save('keywords', 'Update keyword'); };
};


/* --- Export Laporan: sudah / belum publish --- */
let LF = 'all';
VIEWS.laporan = async v => {
  const A = S.d.articles, base = (S.d.site.baseUrl || '').replace(/\/$/, '');
  const grp = { published: [], scheduled: [], ready: [], draft: [] }; A.forEach(a => (grp[a.status] || grp.draft).push(a));
  const unp = A.filter(a => a.status !== 'published'), pub = grp.published;
  const rows = (LF === 'pub' ? pub : LF === 'unp' ? unp : A).map(a => ({ a, r: SEO.scoreArticle(a, A) }));
  let nt = null; try { nt = JSON.parse(unb64((await getFile('data/notified.json')).content)); } catch (e) {}
  const st = a => (ST[a.status] || [a.status])[0], when = a => a.status === 'scheduled' && a.publishAt ? fmtDT(a.publishAt) : (a.status === 'published' ? a.date : '-');
  v.innerHTML = `<h2>Export Laporan</h2><div class="grid"><div class="card"><div class="muted">Sudah publish</div><div class="score A">${pub.length}</div></div><div class="card"><div class="muted">Belum publish</div><div class="score C">${unp.length}</div><div class="muted">${grp.scheduled.length} terjadwal • ${grp.ready.length} siap • ${grp.draft.length} draft</div></div></div>
<div class="fl">${[['all', 'Semua (' + A.length + ')'], ['pub', 'Sudah publish (' + pub.length + ')'], ['unp', 'Belum publish (' + unp.length + ')']].map(f => `<button class="s sm${LF === f[0] ? ' on' : ''}" data-lf="${f[0]}">${f[1]}</button>`).join('')}</div>
<div class="row"><button id="csv">⬇ Export CSV</button><button class="s" id="cpall">Salin ringkasan teks</button></div>
<div class="card"><h3>Telegram dan Google Sheets (otomatis)</h3><p class="muted">Tiap artikel terbit, laporan dikirim ke Telegram dan dicatat di Google Sheets oleh GitHub Actions. ${nt && nt.lastSent ? 'Terakhir terkirim: <b>' + fmtDT(nt.lastSent) + '</b>.' : 'Belum ada kiriman tercatat.'} ${nt && nt.sheetUrl ? `<a href="${E(nt.sheetUrl)}" target="_blank" rel="noopener" style="color:var(--ac)">Buka Google Sheets</a>` : ''}</p><div class="row"><button class="s" id="sendrep">Kirim laporan lengkap sekarang</button></div><p class="muted" style="margin-top:8px">Butuh pengaturan sekali saja (lihat PANDUAN_TELEGRAM_SHEETS.md). Tombol ini menjalankan build, lalu laporan lengkap masuk ke Telegram dan Sheets dalam ±2 menit.</p></div>
<div class="card tw"><table><thead><tr><th>Artikel</th><th>Status</th><th>Skor</th><th></th></tr></thead><tbody>${rows.map(({ a, r }, i) => `<tr><td>${E(a.title)}<div class="muted">${E(a.keyword || '-')} • ${E(when(a))}</div></td><td><span class="pill ${(ST[a.status] || ['', 'warn'])[1]}">${st(a)}</span></td><td>${sc(r.score)}</td><td><button class="sm s" data-cl="${E(a.slug)}">Salin link</button></td></tr>`).join('') || '<tr><td colspan=4>Tidak ada data</td></tr>'}</tbody></table></div>`;
  v.querySelectorAll('[data-lf]').forEach(b => b.onclick = () => { LF = b.dataset.lf; S.pg[S.tab + '#0'] = 1; VIEWS.laporan(v); });
  v.querySelectorAll('[data-cl]').forEach(b => b.onclick = () => copyText(base + '/artikel/' + b.dataset.cl + '/'));
  const csvq = x => '"' + String(x == null ? '' : x).replace(/"/g, '""') + '"';
  $('#csv').onclick = () => { const head = ['Judul', 'Keyword', 'Status', 'Tanggal/Jadwal', 'Skor SEO', 'Link']; const lines = [head.map(csvq).join(',')].concat(rows.map(({ a, r }) => [a.title, a.keyword, st(a), when(a), r.score, base + '/artikel/' + a.slug + '/'].map(csvq).join(','))); const blob = new Blob(['﻿' + lines.join('\n')], { type: 'text/csv;charset=utf-8' }); const l = document.createElement('a'); l.href = URL.createObjectURL(blob); l.download = 'laporan-artikel-' + today() + (LF === 'pub' ? '-publish' : LF === 'unp' ? '-belum-publish' : '') + '.csv'; document.body.appendChild(l); l.click(); l.remove(); toast('CSV diunduh'); };
  $('#cpall').onclick = () => { const f = (t, a) => a.length ? t + ' (' + a.length + ')\n' + a.map((x, i) => (i + 1) + '. ' + x.title + (x.status === 'scheduled' && x.publishAt ? ' [' + fmtDT(x.publishAt) + ']' : '') + (x.status === 'published' ? '\n   ' + base + '/artikel/' + x.slug + '/' : '')).join('\n') + '\n\n' : ''; copyText('LAPORAN ARTIKEL XPENG ' + today() + '\n\n' + f('SUDAH PUBLISH', pub) + f('TERJADWAL', grp.scheduled) + f('SIAP PUBLISH', grp.ready) + f('DRAFT', grp.draft)); };
  $('#sendrep').onclick = async () => { try { await gh('actions/workflows/build.yml/dispatches', { method: 'POST', body: JSON.stringify({ ref: S.cfg.branch, inputs: { report: 'yes' } }) }); toast('Laporan dijalankan. Cek Telegram dalam ±2 menit.'); } catch (e) { toast('Gagal: ' + e.message + ' (pastikan build.yml terbaru sudah ditempel)', true); } };
};

/* --- Laporan SEO --- */
VIEWS.seo = async v => {
  v.innerHTML = '<h2>Laporan SEO</h2><p class="muted">Memuat…</p>'; const r = await loadReport(); let hist = []; try { hist = JSON.parse(unb64((await getFile('data/seo-history.json')).content)); } catch (e) {}
  if (!r || !r.generated) { v.innerHTML = '<h2>Laporan SEO</h2><div class="card"><p>Belum ada laporan.</p><button id="b">Jalankan build</button></div>'; $('#b').onclick = build; return; }
  const live = S.d.articles.map(a => ({ a, r: SEO.scoreArticle(a, S.d.articles) })).sort((x, y) => y.r.score - x.r.score);
  v.innerHTML = `<h2>Laporan SEO</h2><div class="card"><div class="row"><div>${sc(r.site.total)}<div class="muted">Skor total</div></div><div>${sc(r.site.pageScore)}<div class="muted">Halaman</div></div><div>${sc(r.site.articleScore)}<div class="muted">Artikel</div></div><div>${sc(r.site.techScore)}<div class="muted">Teknis</div></div></div><p class="muted">Dibuat ${new Date(r.generated).toLocaleString('id-ID')}</p><button id="b">Jalankan build & perbarui</button></div>
<div class="card"><h3>Peringkat artikel (skor SEO)</h3><div class="tw"><table><thead><tr><th>#</th><th>Artikel</th><th>Skor</th></tr></thead><tbody>${live.map((x, i) => `<tr><td>${i + 1}</td><td>${E(x.a.title)}<div class="muted">${x.r.words} kata • ${E(x.a.status)}</div><details><summary class="muted">Perbaikan</summary>${checks(x.r.checks.filter(c => !c.pass))}</details></td><td>${sc(x.r.score)}</td></tr>`).join('')}</tbody></table></div></div>
<div class="card"><h3>Cek teknis</h3>${checks(r.tech)}${r.broken.length ? `<p class="pill bad">Link rusak: ${r.broken.map(b => E(b.to)).join(', ')}</p>` : ''}</div>
<div class="card"><h3>Skor tiap halaman</h3><div class="tw"><table><tbody>${r.pages.sort((a, b) => a.score - b.score).map(p => `<tr><td>${E(p.url)}${p.score < 100 ? `<details><summary class="muted">Perbaikan</summary>${checks(p.checks.filter(c => !c.pass))}</details>` : ''}</td><td>${sc(p.score)}</td></tr>`).join('')}</tbody></table></div></div>
<div class="card"><h3>Keyword: on-page & ranking</h3><div class="tw"><table><thead><tr><th>Keyword</th><th>Judul</th><th>H1</th><th>Muncul</th><th>Posisi</th></tr></thead><tbody>${r.keywords.map(k => `<tr><td>${E(k.kw)}<div class="muted">${k.tier}</div></td><td>${k.onpage.inTitle ? '✅' : '❌'}</td><td>${k.onpage.inH1 ? '✅' : '❌'}</td><td>${k.onpage.count}x</td><td>${k.position == null ? '-' : k.position}</td></tr>`).join('')}</tbody></table></div></div>
<div class="card"><h3>Riwayat skor</h3>${hist.length ? hist.slice(-14).map(h => `<div class="row" style="margin-bottom:6px"><span class="muted" style="flex:0 0 84px">${h.date}</span><div class="bar" style="flex:4"><i style="width:${h.total}%"></i></div><b style="flex:0 0 30px">${h.total}</b></div>`).join('') : '<p class="muted">Belum ada riwayat.</p>'}</div>`;
  $('#b').onclick = build;
};


/* ---------- status IndexNow (Bing) ---------- */
async function indexnowBox(el) {
  let m = null; try { m = JSON.parse(unb64((await getFile('data/indexnow-sent.json')).content)); } catch (e) {}
  if (!m) { el.innerHTML = 'Belum aktif. Upload indexnow-setup.zip dan tempel build.yml baru.'; return; }
  const rows = Object.entries(m).sort((x, y) => y[1].localeCompare(x[1])), n = rows.length;
  el.innerHTML = n ? `<div class="row"><div><div class="score A">${n}</div><div class="muted">URL terkirim</div></div><div><b>${new Date(rows[0][1]).toLocaleString('id-ID')}</b><div class="muted">Terakhir dikirim</div></div></div><details style="margin-top:10px"><summary class="muted">5 URL terakhir</summary>${rows.slice(0, 5).map(r => `<div class="muted" style="word-break:break-all">${E(r[0])}</div>`).join('')}</details><div class="row" style="margin-top:12px"><button class="s" id="inr">Kirim ulang semua</button></div><p class="muted" style="margin-top:8px">Terkirim otomatis setelah tiap build. Bila 0, cek langkah IndexNow di tab Actions.</p>` : '<p>Belum ada URL terkirim. Akan terkirim otomatis setelah build berikutnya, jika domain sudah dealer.xpengerajaya.id.</p>';
  const b = el.querySelector('#inr'); if (b) b.onclick = async () => { if (!confirm('Kirim ulang semua URL sitemap ke Bing pada build berikutnya?')) return; try { await putFile('data/indexnow-sent.json', b64('{}'), 'IndexNow: reset daftar kirim'); toast('Daftar direset, menjalankan build…'); build(); } catch (e) { toast(e.message, true); } };
}


/* --- Ranking Google (Search Console otomatis) --- */
VIEWS.ranking = async v => {
  v.innerHTML = '<h2>Ranking Google</h2><p class="muted">Memuat…</p>'; let g = null;
  try { g = JSON.parse(unb64((await getFile('data/gsc.json')).content)); } catch (e) {}
  if (!g) { v.innerHTML = '<h2>Ranking Google</h2><div class="card"><p>Belum ada data. Data ditarik otomatis sekali sehari setelah kunci Search Console (GSC_KEY) dipasang dan situs mulai muncul di Google.</p><button id="b">Jalankan build sekarang</button></div>'; $('#b').onclick = build; return; }
  const by = {}; g.rows.forEach(r => { (by[r.q] = by[r.q] || []).push(r); });
  const L = Object.entries(by).map(([q, a]) => { const impr = a.reduce((s, x) => s + x.impr, 0), clicks = a.reduce((s, x) => s + x.clicks, 0), pos = a.reduce((s, x) => s + x.pos * x.impr, 0) / (impr || 1), top = a.slice().sort((x, y) => y.impr - x.impr)[0]; return { q, impr, clicks, pos: +pos.toFixed(1), p: top.p, pages: a.length }; }).sort((x, y) => y.impr - x.impr);
  const d = (n, p, lowGood) => { const x = +(n - p).toFixed(1); if (!x) return ''; const good = lowGood ? x < 0 : x > 0; return ` (${x > 0 ? '+' : ''}${x}, ${good ? 'membaik' : 'menurun'})`; };
  const t = g.totals, pt = g.prevTotals, badge = p => `<span class="pill ${p <= 10 ? 'ok' : p <= 20 ? 'warn' : 'bad'}" style="font-size:1rem;padding:6px 12px">${p}</span>`;
  const near = L.filter(x => x.pos > 10 && x.pos <= 20), low = L.filter(x => x.impr >= 20 && x.clicks / x.impr < 0.02), dup = L.filter(x => x.pages > 1);
  const blk = (title, a, none) => `<h3>${title}</h3>${a.length ? a.slice(0, 10).map(x => `<div class="chk"><div style="flex:1"><b>${E(x.q)}</b><div class="muted">${E(x.p)} | tayang ${x.impr}, klik ${x.clicks}</div></div>${badge(x.pos)}</div>`).join('') : `<p class="muted">${none}</p>`}`;
  const list = a => a.map(x => `<div class="chk" data-q="${E(x.q.toLowerCase())}"><div style="flex:1"><b>${E(x.q)}</b><div class="muted">${E(x.p)} | tayang ${x.impr}, klik ${x.clicks}</div></div>${badge(x.pos)}</div>`).join('');
  v.innerHTML = `<h2>Ranking Google</h2><div class="card"><p class="muted">Periode ${g.period[0]} s/d ${g.period[1]}, dibanding 28 hari sebelumnya. Data Google tertunda ±3 hari. Diperbarui ${new Date(g.generated).toLocaleString('id-ID')}.</p>
<div class="chk"><b>Klik dari Google: ${t.clicks}${d(t.clicks, pt.clicks)}</b></div><div class="chk"><b>Tayang di hasil pencarian: ${t.impr}${d(t.impr, pt.impr)}</b></div><div class="chk"><div><b>Posisi rata-rata: ${t.pos}${d(t.pos, pt.pos, true)}</b><div class="muted">Makin kecil makin bagus (1 = paling atas).</div></div></div>
${blk('Hampir halaman 1: perkuat halaman ini', near, 'Belum ada. Biasanya muncul setelah situs lebih lama dikenal Google.')}${blk('Sering muncul tapi jarang diklik: perbaiki judul dan deskripsi', low, 'Belum ada.')}${blk('Dua halaman bersaing untuk kata yang sama', dup, 'Tidak ada. Bagus.')}
<h3>Semua kata kunci dan peringkatnya (${L.length})</h3><p class="muted">Posisi 1-10 hijau (halaman 1 Google), 11-20 kuning (halaman 2), di atas 20 merah.</p><input id="gq" placeholder="Cari kata kunci..." style="margin:8px 0"><div id="gl" data-pgl="15">${list(L)}</div></div>`;
  $('#gq').oninput = e => { const q = e.target.value.toLowerCase(); v.querySelectorAll('#gl [data-q]').forEach(r => { if (r.dataset.q.includes(q)) delete r.dataset.hide; else r.dataset.hide = '1'; }); S.pg[S.tab + '#' + [...v.querySelectorAll('table,[data-pgl]')].indexOf($('#gl'))] = 1; enhance(); };
};

/* --- Backlink aman --- */
VIEWS.backlinks = v => {
  const B = S.d.backlinks, sites = (S.d.site.backlinkSites || []);
  const tot = B.length, exact = B.filter(b => b.type === 'exact').length, pe = tot ? Math.round(exact / tot * 100) : 0;
  const base = (S.d.site.baseUrl || '').replace(/\/$/, '');
  v.innerHTML = `<h2>Backlink aman</h2>
<div class="card"><h3>Situs milik Anda</h3>${sites.map(s => `<div class="chk"><i>🌐</i><div>${E(s.name)} <span class="pill ${s.url ? 'ok' : 'warn'}">${E(s.status)}</span><div class="t">${E(s.url || 'domain belum diisi (Pengaturan)')}</div></div></div>`).join('')}</div>
<div class="card"><h3>Aturan aman (hindari penalti Google)</h3><div class="chk"><i>1</i><div>Konten di situs Anda yang menaut ke XPeng harus <b>unik dan relevan</b> (otomotif/EV), bukan salinan.</div></div><div class="chk"><i>2</i><div>Variasikan anchor: 50% nama brand/URL polos, 30% frasa umum, maksimal 20% keyword persis.</div></div><div class="chk"><i>3</i><div>Maksimal 1 link per artikel per situs. Naikkan bertahap: 2-4 link baru per minggu.</div></div><div class="chk"><i>4</i><div>Jangan beli link, jangan tukar link massal, jangan jaringan situs kosong (PBN).</div></div><div class="chk"><i>5</i><div>Tambahkan sumber alami: Google Business Profile, profil sosial, direktori otomotif, YouTube, siaran pers, liputan media.</div></div></div>
<div class="card"><h3>Perencana backlink</h3><div class="grid"><label>Dari situs<select id="bs">${sites.map(s => `<option>${E(s.name)}</option>`).join('')}</select></label><label>Ke halaman<select id="bt"><option value="/">Beranda</option><option value="/pricelist/">Pricelist</option>${S.d.models.map(m => `<option value="/model/${E(m.slug)}/">${E(m.name)}</option>`).join('')}${S.d.articles.filter(a => a.status === 'published').map(a => `<option value="/artikel/${E(a.slug)}/">${E(a.title.slice(0, 40))}</option>`).join('')}</select></label><label>Jenis anchor<select id="ba"><option value="brand">Brand (XPeng Indonesia)</option><option value="url">URL polos</option><option value="generic">Umum (baca selengkapnya)</option><option value="partial">Sebagian keyword</option><option value="exact">Keyword persis</option></select></label></div>
<label>Teks anchor<input id="bx" placeholder="mis. pricelist XPeng terbaru"></label><div class="row"><button id="bg">Buat kode link</button><button class="s" id="bp">Catat rencana</button></div><textarea id="bc" readonly style="min-height:60px"></textarea></div>
<div class="card"><h3>Distribusi anchor (${tot} rencana)</h3><div class="bar"><i style="width:${pe}%;background:${pe > 20 ? '#ff6b6b' : '#2ee6b6'}"></i></div><p class="muted">Keyword persis: ${pe}% ${pe > 20 ? '— terlalu tinggi, ganti sebagian ke brand/umum.' : '— aman.'}</p>
<div class="tw"><table><tbody>${B.map((b, i) => `<tr><td>${E(b.site)} → ${E(b.target)}<div class="muted">${E(b.type)} • "${E(b.anchor)}" • ${E(b.date)}</div></td><td><select data-s="${i}">${['rencana', 'terbit', 'dicek'].map(s => `<option${b.status === s ? ' selected' : ''}>${s}</option>`).join('')}</select></td><td><button class="d sm" data-x="${i}">✕</button></td></tr>`).join('')}</tbody></table></div><button class="s" id="sv">Simpan status</button></div>`;
  const mk = () => { const t = $('#bt').value, ty = $('#ba').value; const url = base + t; const tx = $('#bx').value || (ty === 'url' ? url : 'XPeng Indonesia'); const code = `<a href="${url}" rel="noopener">${tx}</a>`; $('#bc').value = code; return { url, tx, ty }; };
  $('#bg').onclick = mk;
  $('#bp').onclick = async () => { const r = mk(); B.push({ site: $('#bs').value, target: $('#bt').value, anchor: r.tx, type: r.ty, date: today(), status: 'rencana' }); await save('backlinks', 'Rencana backlink'); VIEWS.backlinks(v); };
  v.querySelectorAll('[data-x]').forEach(b => b.onclick = async () => { B.splice(+b.dataset.x, 1); await save('backlinks'); VIEWS.backlinks(v); });
  $('#sv').onclick = async () => { v.querySelectorAll('[data-s]').forEach(s => B[s.dataset.s].status = s.value); await save('backlinks', 'Status backlink'); };
};

/* --- Penawaran: surat penawaran untuk perusahaan (data/penawaran.json). Logika surat ada di admin/penawaran.js --- */
VIEWS.penawaran = v => {
  if (!window.PN) { v.innerHTML = '<h2>Penawaran</h2><div class="card"><p class="muted">File admin/penawaran.js belum termuat. Muat ulang halaman admin.</p></div>'; return; }
  const D = S.d.penawaran = Object.assign({ counter: 0, items: [], template: null }, S.d.penawaran); if (!Array.isArray(D.items)) D.items = [];
  const st = S.pn = S.pn || { mode: 'list', open: {} }; st.open = st.open || {};
  const models = Array.isArray(S.d.models) ? S.d.models : [];
  const pad2 = n => String(n).padStart(2, '0'), nowD = () => { const d = new Date(); return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); };
  const noOf = o => PN.nomor(o.seq || (D.counter + 1), o.created);
  const tplOnly = o => ({ city: o.city, intro: o.intro, unitNote: o.unitNote, sections: o.sections, closing: o.closing, closing2: o.closing2, sign: o.sign });
  PN.injectCSS();

  /* ----- daftar ----- */
  function card(o) {
    return `<div class="card" data-id="${E(o.id)}"><b>${E(noOf(o))}</b><div>${E(o.perusahaan || '(tanpa nama)')}${o.pic ? ' • ' + E(o.pic) : ''}</div><div class="muted">${E(PN.dateText(o.created, ''))} • ${E(PN.mobil(o) || '-')}</div>
<div class="row" style="margin-top:10px"><button class="sm" data-open data-noc>Buka / Edit</button><button class="s sm" data-pdf data-noc>PDF</button><button class="s sm" data-doc data-noc>Word</button><button class="s sm" data-dup data-noc>Duplikat</button><button class="d sm" data-del>Hapus</button></div></div>`;
  }
  function listHTML() {
    const q = (st.q || '').toLowerCase(), items = D.items.slice().sort((a, b) => (b.seq || 0) - (a.seq || 0)).filter(o => !q || (noOf(o) + ' ' + (o.perusahaan || '') + ' ' + (o.pic || '')).toLowerCase().includes(q));
    return items.map(card).join('') || '<p class="muted">' + (D.items.length ? 'Tidak ada yang cocok.' : 'Belum ada penawaran. Tekan "Buat penawaran baru".') + '</p>';
  }
  function list() {
    st.mode = 'list'; st.cur = null;
    v.innerHTML = `<h2>📝 Penawaran</h2>
<div class="card"><p class="muted" style="margin-bottom:10px">Surat penawaran perusahaan dengan kop PT Era Dealer Otomotif. Nomor berikutnya: <b>${E(PN.nomor(D.counter + 1, nowD()))}</b></p>
<div class="row"><button id="pn_new" data-noc>+ Buat penawaran baru</button><button class="s" id="pn_tpl" data-noc>✏️ Edit isi default</button></div>
<label style="margin-top:14px">Nomor urut terakhir yang sudah terpakai<input id="pn_cnt" type="number" min="0" value="${D.counter}"></label><button class="s sm" id="pn_setcnt">Simpan nomor urut</button></div>
<input id="pn_q" placeholder="Cari nomor / nama perusahaan / PIC…" value="${E(st.q || '')}" style="margin-bottom:12px">
<div id="pn_list" data-pgl="8">${listHTML()}</div>
<p class="muted" style="font-size:12px">Catatan: data penawaran tersimpan di repo GitHub (data/penawaran.json) seperti data admin lainnya, sehingga bisa dibuka dari HP maupun komputer.</p>`;
    $('#pn_new').onclick = () => edit(PN.newOffer(D.template, nowD()), true, false);
    $('#pn_tpl').onclick = () => edit(Object.assign(PN.mergeTpl(D.template), { rows: [], created: nowD() }), false, true);
    $('#pn_setcnt').onclick = async () => { const n = Math.max(0, parseInt($('#pn_cnt').value, 10) || 0), old = D.counter; D.counter = n; try { await save('penawaran', 'Nomor urut penawaran: ' + n); list(); } catch (e) { D.counter = old; } };
    $('#pn_q').oninput = e => { st.q = e.target.value; $('#pn_list').innerHTML = listHTML(); };
    $('#pn_list').onclick = async e => {
      const b = e.target.closest('button'), c = b && b.closest('[data-id]'); if (!c) return; const o = D.items.find(x => x.id === c.dataset.id); if (!o) return;
      if (b.hasAttribute('data-open')) edit(PN.clone(o), false, false);
      else if (b.hasAttribute('data-dup')) { const n = PN.clone(o); Object.assign(n, { id: 'p' + Date.now().toString(36), seq: 0, created: nowD(), perusahaan: '', pic: '' }); edit(n, true, false); toast('Penawaran diduplikat. Isi nama perusahaan baru.'); }
      else if (b.hasAttribute('data-pdf')) PN.printPDF(o, noOf(o), PN.fname(o, noOf(o), 'x').replace(/\.x$/, ''));
      else if (b.hasAttribute('data-doc')) { toast('Menyiapkan file Word…'); try { await PN.exportWord(o, noOf(o)); } catch (er) { toast(er.message, true); } }
      else if (b.hasAttribute('data-del')) { const i = D.items.indexOf(o); D.items.splice(i, 1); try { await save('penawaran', 'Hapus penawaran ' + noOf(o)); list(); } catch (er) { D.items.splice(i, 0, o); } }
    };
  }

  /* ----- editor ----- */
  function edit(O, isNew, tpl) { st.mode = tpl ? 'tpl' : 'edit'; st.cur = O; st.isNew = isNew; st.dirty = false; draw(); window.scrollTo(0, 0); }
  const HINT = { bullets: 'satu baris = satu butir', cols: 'satu baris = satu butir, otomatis 2 kolom', numbered: 'satu baris = satu nomor', steps: 'satu baris = satu langkah', free: 'ketik paragraf biasa; awali baris dengan "- " untuk butir' };
  function actions() { const tpl = st.mode === 'tpl'; return `<div class="row act" style="margin:10px 0"><button data-act="save">💾 ${tpl ? 'Simpan template' : 'Simpan'}</button>${tpl ? '<button class="s" data-act="reset" data-noc>Kembalikan ke bawaan</button>' : '<button class="s" data-act="pdf" data-noc>📄 Export PDF</button><button class="s" data-act="doc" data-noc>📝 Export Word</button>'}<button class="s" data-act="back" data-noc>← Kembali</button></div>`; }
  function secHTML(s, i, n) {
    const hl = s.id === 'unggul' && st.mode !== 'tpl' ? '<button class="s sm" data-hl data-noc style="margin-bottom:10px">Isi dari keunggulan model terpilih</button>' : '';
    return `<details class="card" style="padding:0" data-si="${i}" data-sid="${E(s.id)}" ${st.open[s.id] ? 'open' : ''}><summary style="padding:12px;cursor:pointer;min-height:44px"><b>${E(s.title || '(sub judul kosong)')}</b> <span class="pill ${s.show === false ? '' : 'ok'}">${s.show === false ? 'disembunyikan' : (s.type === 'unit' ? 'otomatis' : (String(s.body || '').trim() ? 'tampil' : 'kosong, tidak dicetak'))}</span></summary><div style="padding:0 12px 12px">
<label style="display:flex;flex-direction:row;gap:8px;align-items:center"><input type="checkbox" data-sf="show" style="width:auto;min-height:0" ${s.show !== false ? 'checked' : ''}> Tampilkan di surat</label>
<label>Judul sub bagian (kosong = tanpa judul)<input data-sf="title" value="${E(s.title)}"></label>
${s.type === 'unit' ? '<p class="muted">Tabel diisi otomatis dari mobil yang dipilih di atas.</p>' : `${hl}<label>Isi (${HINT[s.type] || ''}; **teks** = tebal)<textarea data-sf="body" style="min-height:120px;font-family:inherit">${E(s.body)}</textarea></label>`}
<div class="row"><button class="s sm" data-mv="-1" data-noc ${i === 0 ? 'disabled' : ''}>↑ Naik</button><button class="s sm" data-mv="1" data-noc ${i === n - 1 ? 'disabled' : ''}>↓ Turun</button>${s.type !== 'unit' ? '<button class="d sm" data-rm>Hapus bagian</button>' : ''}</div></div></details>`;
  }
  function draw() {
    const O = st.cur, tpl = st.mode === 'tpl', y = window.scrollY;
    if (!tpl) { if (!Array.isArray(O.regions)) O.regions = []; if (!O.netBasis) O.netBasis = 'jkt'; }
    const C = PN.tblCols(O), CK = 'display:flex;flex-direction:row;gap:8px;align-items:center;color:var(--tx);font-size:.95rem;margin-bottom:6px', CKI = 'width:auto;min-height:0';
    const vars = models.map(m => `<div class="muted" style="margin:10px 0 4px"><b>${E(m.name)}</b></div>` + (m.variants || []).map(vr => { const key = m.slug + '|' + vr.name; return `<label style="display:flex;flex-direction:row;gap:8px;align-items:center;color:var(--tx);font-size:.95rem;margin-bottom:6px"><input type="checkbox" data-var="${E(key)}" style="width:auto;min-height:0" ${O.rows.some(r => r.key === key) ? 'checked' : ''}> ${E(vr.name)} <span class="muted">${vr.price ? PN.rpFmt(vr.price) : ''}</span></label>`; }).join('')).join('');
    const rows = O.rows.map((r, i) => `<div class="crow"><b>${E(r.type || 'Baris ' + (i + 1))}</b><div class="grid" style="margin-top:8px"><label>Type<input data-r="type" data-i="${i}" value="${E(r.type)}"></label><label>Exterior<input data-r="ext" data-i="${i}" value="${E(r.ext)}"></label><label>Interior<input data-r="int" data-i="${i}" value="${E(r.int)}" placeholder="mis. ROSE BROWN"></label><label>Harga OTR Jakarta<input data-r="harga" data-i="${i}" value="${E(r.harga)}"></label>${O.regions.map(g => `<label><span data-rgl="${E(g.id)}">Harga OTR ${E(g.nama || 'luar kota')}</span><input data-rg="${E(g.id)}" data-i="${i}" value="${E((r.reg || {})[g.id] || '')}" placeholder="mis. Rp 1.300.000.000"></label>`).join('')}${O.showNet ? `<label>Disc per unit (Rp atau %)<input data-r="disc" data-i="${i}" value="${E(r.disc || '')}" placeholder="mis. 50000000 atau 3%"></label><label>Qty<input data-r="qty" data-i="${i}" inputmode="numeric" value="${E(r.qty || '1')}"></label>` : ''}<label>Keterangan<input data-r="ket" data-i="${i}" value="${E(r.ket)}"></label></div>${O.showNet ? `<div class="muted" data-netp="${i}" style="margin:6px 0">${E(PN.netText(O, r))}</div>` : ''}<button class="d sm" data-rr="${i}" data-noc>Hapus baris</button></div>`).join('');
    const tblOpt = `<div class="card"><h3>Tabel harga di surat</h3>
<label style="${CK}"><input type="checkbox" data-of="showTable" style="${CKI}" ${O.showTable !== false ? 'checked' : ''}> Tampilkan tabel harga di surat</label>
<label style="${CK}"><input type="checkbox" data-of="showExt" style="${CKI}" ${O.showExt !== false ? 'checked' : ''}> Kolom Exterior</label>
<label style="${CK}"><input type="checkbox" data-of="showInt" style="${CKI}" ${O.showInt !== false ? 'checked' : ''}> Kolom Interior</label>
<label style="${CK}"><input type="checkbox" data-of="showJakarta" style="${CKI}" ${O.showJakarta !== false ? 'checked' : ''}> Kolom OTR Jakarta (bawaan)</label>
<p class="muted" style="margin:10px 0 6px">OTR luar kota / daerah. Boleh lebih dari satu; bisa tampil bersama OTR Jakarta atau sendiri.</p>
${(O.regions || []).map(g => `<div class="row" style="align-items:flex-end;margin-bottom:6px"><label style="flex:1;margin:0">Nama daerah<input data-rn="${E(g.id)}" value="${E(g.nama)}" placeholder="mis. Medan"></label><button class="d sm" data-rmreg="${E(g.id)}" data-noc>Hapus</button></div>`).join('')}
<button class="s sm" id="pn_addreg" data-noc style="margin:4px 0 12px">+ Tambah OTR luar kota</button>
<label style="${CK}"><input type="checkbox" data-of="showNet" style="${CKI}" ${O.showNet ? 'checked' : ''}> Tampilkan Disc, Qty &amp; Harga Net</label>
${O.showNet ? `<label>Harga Net dihitung dari<select data-nb>${C.opts.map(o => `<option value="${E(o.key)}" data-rgo="${E(o.key)}" ${o.key === C.basis ? 'selected' : ''}>${E(o.label)}</option>`).join('')}</select></label><p class="muted">Harga Net = (harga OTR terpilih − Disc) × Qty. Isi Disc dan Qty di tiap baris tabel di bawah. Disc bisa berupa angka rupiah per unit atau persen (mis. 3%).</p>` : ''}</div>`;
    v.innerHTML = `<div id="pn_root"><h2>${tpl ? '✏️ Edit isi default penawaran' : (st.isNew ? '📝 Penawaran baru' : '📝 Edit penawaran')}</h2>
<p class="muted">${tpl ? 'Isi ini dipakai sebagai awal setiap penawaran baru. Penawaran yang sudah dibuat tidak berubah.' : `Nomor: <b>${E(noOf(O))}</b>${st.isNew ? ' (terkunci saat disimpan)' : ''} • Tanggal: <b>${E(PN.dateText(O.created, O.city))}</b>`}</p>
${actions()}
${tpl ? '' : `<div class="card"><h3>Tujuan penawaran</h3><label>Nama perusahaan<input data-f="perusahaan" value="${E(O.perusahaan)}" placeholder="mis. PT Paramount Enterprise International"></label><label>PIC / Jabatan yang dituju<input data-f="pic" value="${E(O.pic)}" placeholder="mis. Ibu Ratna Purchasing"></label><label>Perihal (otomatis dari mobil, boleh diubah)<input data-f="perihal" id="pn_perihal" value="${E(O.perihal)}"></label></div>
<div class="card"><h3>Mobil XPENG yang ditawarkan</h3><p class="muted">Centang varian yang ingin ditawarkan. Harga diambil dari data model, lalu bisa diubah per baris.</p>${vars || '<p class="muted">Belum ada data model.</p>'}${rows ? '<h3>Baris tabel penawaran</h3>' + rows : ''}<button class="s sm" id="pn_addrow" data-noc style="margin-top:8px">+ Tambah baris manual</button></div>${tblOpt}`}
<div class="card"><h3>Isi surat</h3><label>Kota surat<input data-f="city" value="${E(O.city)}"></label><label>Paragraf pembuka (pakai {mobil} untuk nama mobil, **teks** untuk tebal)<textarea data-f="intro" style="min-height:130px;font-family:inherit">${E(O.intro)}</textarea></label><label>Catatan di bawah tabel<input data-f="unitNote" value="${E(O.unitNote)}"></label></div>
<h3>Sub bagian surat</h3><p class="muted" style="margin-bottom:8px">Bagian yang kosong tidak dicetak. Tiga sub judul kosong sudah disiapkan; isi judul dan teksnya bila perlu.</p>
${O.sections.map((s, i) => secHTML(s, i, O.sections.length)).join('')}
<button class="s" id="pn_addsec" data-noc style="margin-bottom:14px">+ Tambah sub judul</button>
<div class="card"><h3>Penutup &amp; penandatangan</h3><label>Paragraf kontak ({kontak} dan {jabatan} diisi dari data di bawah)<textarea data-f="closing" style="min-height:80px;font-family:inherit">${E(O.closing)}</textarea></label><label>Kalimat penutup<textarea data-f="closing2" style="min-height:70px;font-family:inherit">${E(O.closing2)}</textarea></label>
<div class="grid"><label>Nama<input data-sg="name" value="${E(O.sign.name)}"></label><label>Jabatan<input data-sg="role" value="${E(O.sign.role)}"></label><label>No. HP<input data-sg="hp" value="${E(O.sign.hp)}"></label><label>Email<input data-sg="email" value="${E(O.sign.email)}"></label></div><label>Nama perusahaan di tanda tangan<input data-sg="company" value="${E(O.sign.company)}"></label></div>
<h3>Pratinjau</h3><div id="pn_pvw" style="overflow:hidden;border-radius:10px"><div id="pn_pv"></div></div>
${actions()}</div>`;
    bind(); pv(); window.scrollTo(0, y);
  }
  function pv() { const el = $('#pn_pv'); if (!el) return; el.innerHTML = PN.sheetHTML(st.cur, noOf(st.cur)); const w = $('#pn_pvw').clientWidth || 794, z = Math.min(1, w / 794); el.style.zoom = z; }
  let pvT; const pvLater = () => { clearTimeout(pvT); pvT = setTimeout(pv, 120); };
  const syncPerihal = () => { const O = st.cur; if (!O.perihalManual) { O.perihal = PN.autoPerihal(O); const i = $('#pn_perihal'); if (i) i.value = O.perihal; } };
  function bind() {
    const O = st.cur, R = $('#pn_root');
    R.oninput = e => {
      const t = e.target; st.dirty = true;
      if (t.dataset.f) { O[t.dataset.f] = t.value; if (t.dataset.f === 'perihal') { O.perihalManual = !!t.value.trim(); if (!O.perihalManual) syncPerihal(); } }
      else if (t.dataset.sg) O.sign[t.dataset.sg] = t.value;
      else if (t.dataset.r) O.rows[+t.dataset.i][t.dataset.r] = t.value;
      else if (t.dataset.rg) { const r = O.rows[+t.dataset.i]; r.reg = r.reg || {}; r.reg[t.dataset.rg] = t.value; }
      else if (t.dataset.rn) { const g = O.regions.find(x => x.id === t.dataset.rn); if (g) { g.nama = t.value; document.querySelectorAll('[data-rgl]').forEach(el => { if (el.dataset.rgl === g.id) el.textContent = 'Harga OTR ' + (g.nama.trim() || 'luar kota'); }); document.querySelectorAll('[data-rgo]').forEach(el => { if (el.dataset.rgo === g.id) el.textContent = 'OTR ' + (g.nama.trim() || 'luar kota'); }); } }
      else if (t.dataset.sf && t.closest('[data-si]')) { const s = O.sections[+t.closest('[data-si]').dataset.si]; s[t.dataset.sf] = t.type === 'checkbox' ? t.checked : t.value; }
      if (t.dataset.i !== undefined && O.showNet) { const el = $('[data-netp="' + t.dataset.i + '"]'); if (el && O.rows[+t.dataset.i]) el.textContent = PN.netText(O, O.rows[+t.dataset.i]); }
      pvLater();
    };
    R.onchange = e => {
      const t = e.target;
      if (t.dataset.var) {
        const key = t.dataset.var; st.dirty = true;
        if (t.checked) { for (const m of models) for (const vr of (m.variants || [])) if (m.slug + '|' + vr.name === key) O.rows.push(PN.rowFrom(m, vr)); }
        else O.rows = O.rows.filter(r => r.key !== key);
        syncPerihal(); draw();
      } else if (t.dataset.of) { O[t.dataset.of] = t.checked; st.dirty = true; draw(); }
      else if (t.dataset.nb !== undefined) { O.netBasis = t.value; st.dirty = true; draw(); }
      else if (t.dataset.sf === 'show') { st.dirty = true; draw(); }
    };
    R.addEventListener('toggle', e => { const d = e.target; if (d && d.dataset && d.dataset.sid) st.open[d.dataset.sid] = d.open; }, true);
    R.onclick = async e => {
      const b = e.target.closest('button'); if (!b) return;
      const sec = b.closest('[data-si]'), i = sec ? +sec.dataset.si : -1;
      if (b.dataset.act) return act(b.dataset.act);
      if (b.id === 'pn_addreg') { const g = { id: 'g' + Date.now().toString(36), nama: '' }; O.regions.push(g); st.dirty = true; draw(); setTimeout(() => { const i = $('[data-rn="' + g.id + '"]'); if (i) i.focus(); }, 50); return; }
      if (b.dataset.rmreg) { const id = b.dataset.rmreg; O.regions = O.regions.filter(x => x.id !== id); O.rows.forEach(r => { if (r.reg) delete r.reg[id]; }); if (O.netBasis === id) O.netBasis = 'jkt'; st.dirty = true; return draw(); }
      if (b.hasAttribute('data-rr')) { O.rows.splice(+b.dataset.rr, 1); st.dirty = true; syncPerihal(); return draw(); }
      if (b.id === 'pn_addrow') { O.rows.push({ key: 'manual' + Date.now(), mname: '', type: '', ext: '', int: '', harga: '', ket: 'SESUAI STOK', qty: '1', disc: '', reg: {} }); st.dirty = true; return draw(); }
      if (b.id === 'pn_addsec') { const s = { id: 'f' + Date.now(), type: 'free', title: '', show: true, body: '' }; O.sections.push(s); st.open[s.id] = true; st.dirty = true; return draw(); }
      if (b.dataset.mv && i >= 0) { const j = i + +b.dataset.mv; if (j >= 0 && j < O.sections.length) { const t = O.sections[i]; O.sections[i] = O.sections[j]; O.sections[j] = t; st.dirty = true; draw(); } return; }
      if (b.hasAttribute('data-rm') && i >= 0) { O.sections.splice(i, 1); st.dirty = true; return draw(); }
      if (b.hasAttribute('data-hl') && i >= 0) {
        const L = []; const slugs = []; O.rows.forEach(r => { const k = String(r.key || '').split('|')[0]; if (slugs.indexOf(k) < 0) slugs.push(k); });
        slugs.forEach(sl => { const m = models.find(x => x.slug === sl); (m && m.highlights || []).forEach(h => { if (L.indexOf(h) < 0) L.push(h); }); });
        if (!L.length) return toast('Pilih mobil dari data model dulu', true); O.sections[i].body = L.join('\n'); st.dirty = true; return draw();
      }
    };
  }
  async function doSave() {
    const O = st.cur, tpl = st.mode === 'tpl';
    if (tpl) { const old = D.template; D.template = PN.clone(tplOnly(O)); try { await save('penawaran', 'Template penawaran'); st.dirty = false; return true; } catch (e) { D.template = old; return false; } }
    if (!String(O.perusahaan || '').trim()) { toast('Isi nama perusahaan dulu', true); return false; }
    const copy = PN.clone(O), wasNew = st.isNew, prev = D.counter, idx = D.items.findIndex(x => x.id === O.id), old = idx >= 0 ? D.items[idx] : null;
    if (wasNew) { copy.seq = D.counter + 1; D.counter = copy.seq; D.items.push(copy); } else if (idx >= 0) D.items[idx] = copy; else D.items.push(copy);
    try { await save('penawaran', 'Penawaran ' + PN.nomor(copy.seq, copy.created) + ' ' + copy.perusahaan); }
    catch (e) { if (wasNew) { D.counter = prev; D.items = D.items.filter(x => x !== copy); } else if (old) D.items[idx] = old; return false; }
    st.cur = PN.clone(copy); st.isNew = false; st.dirty = false; return true;
  }
  async function act(a) {
    const O = st.cur, tpl = st.mode === 'tpl';
    if (a === 'back') { if (st.dirty && !nativeConfirm('Perubahan belum disimpan. Tetap keluar?')) return; return list(); }
    if (a === 'reset') { if (!nativeConfirm('Kembalikan isi default ke bawaan awal? (belum tersimpan sampai Anda tekan Simpan)')) return; st.cur = Object.assign(PN.defaults(), { rows: [], created: nowD() }); st.dirty = true; return draw(); }
    if (a === 'save') { if (await doSave()) draw(); return; }
    if (a === 'pdf' || a === 'doc') {
      if (!String(O.perusahaan || '').trim()) return toast('Isi nama perusahaan dulu', true);
      const w = a === 'pdf' ? PN.openWin() : null; /* jendela dibuka sekarang supaya tidak diblokir browser */
      const wasNew = st.isNew; if (wasNew && !(await doSave())) { if (w) w.close(); return; }
      if (wasNew) draw(); const X = st.cur, no = noOf(X);
      if (a === 'pdf') PN.printPDF(X, no, PN.fname(X, no, 'x').replace(/\.x$/, ''), w);
      else { toast('Menyiapkan file Word…'); try { await PN.exportWord(X, no); toast('File Word diunduh'); } catch (e) { toast(e.message, true); } }
    }
  }
  if (st.mode !== 'list' && st.cur) draw(); else list();
};

/* --- Pengingat: daftar tugas perbarui artikel/konten (data/pengingat.json) --- */
VIEWS.pengingat = v => {
  const R = S.d.pengingat = Array.isArray(S.d.pengingat) ? S.d.pengingat : [];
  const base = (S.d.site.baseUrl || '').replace(/\/$/, '');
  const open = R.filter(r => r.status !== 'selesai').length;
  const late = r => r.status !== 'selesai' && r.tenggat && r.tenggat < today();
  const order = [...R.keys()].sort((a, b) => (R[a].status === 'selesai') - (R[b].status === 'selesai') || String(R[a].tenggat || '9999').localeCompare(String(R[b].tenggat || '9999')));
  v.innerHTML = `<h2>Pengingat</h2><div class="card"><p class="muted">Tugas yang perlu dikerjakan di website. Centang bila sudah selesai. <b>${open}</b> belum selesai dari ${R.length}.</p></div>
<div class="card"><h3>Daftar pengingat</h3>${R.length ? order.map(i => { const r = R[i]; return `<div class="chk" style="align-items:flex-start"><input type="checkbox" data-c="${i}" ${r.status === 'selesai' ? 'checked' : ''} style="width:auto;min-height:0;margin-top:4px"><div style="flex:1;${r.status === 'selesai' ? 'opacity:.55;text-decoration:line-through' : ''}"><b>${E(r.judul)}</b>${late(r) ? ' <span class="pill bad">lewat tenggat</span>' : ''}${r.pemicu ? `<div class="t">Kapan: ${E(r.pemicu)}</div>` : ''}${r.detail ? `<div class="t">${E(r.detail)}</div>` : ''}${(r.artikel || []).length ? `<div class="t">Artikel: ${r.artikel.map(s => `<a href="${base}/artikel/${E(s)}/" target="_blank" rel="noopener">${E(s)}</a>`).join(', ')}</div>` : ''}${r.tenggat ? `<div class="t">Tenggat: ${E(r.tenggat)}</div>` : ''}</div><button class="d sm" data-x="${i}">✕</button></div>`; }).join('') : '<p class="muted">Belum ada pengingat.</p>'}</div>
<div class="card"><h3>Tambah pengingat</h3><label>Judul<input id="rj" placeholder="mis. Perbarui harga di artikel X"></label><label>Catatan<textarea id="rd" style="min-height:70px"></textarea></label><label>Slug artikel terkait (pisahkan koma)<input id="ra" autocapitalize="none" placeholder="harga-xpeng-g9l, prebook-xpeng-g9l"></label><label>Kapan dikerjakan<input id="rp" placeholder="mis. setelah XPeng umumkan harga"></label><label>Tenggat (opsional)<input id="rt" type="date"></label><div class="row"><button id="rb">Tambah</button></div></div>`;
  v.querySelectorAll('[data-c]').forEach(c => c.onchange = async () => { const r = R[c.dataset.c]; r.status = c.checked ? 'selesai' : 'buka'; if (c.checked) r.selesai = today(); else delete r.selesai; await save('pengingat', 'Pengingat: ' + r.judul); VIEWS.pengingat(v); });
  v.querySelectorAll('[data-x]').forEach(b => b.onclick = async () => { if (!confirm('Hapus pengingat ini?')) return; R.splice(+b.dataset.x, 1); await save('pengingat', 'Hapus pengingat'); VIEWS.pengingat(v); });
  $('#rb').onclick = async () => { const j = $('#rj').value.trim(); if (!j) return toast('Judul wajib diisi', true); R.push({ id: 'r' + Date.now(), judul: j, detail: $('#rd').value.trim(), artikel: $('#ra').value.split(',').map(s => s.trim()).filter(Boolean), pemicu: $('#rp').value.trim(), tenggat: $('#rt').value || '', status: 'buka', dibuat: today() }); await save('pengingat', 'Tambah pengingat'); VIEWS.pengingat(v); };
};

/* --- Media & Zip --- */
async function toWebp(file, max = 1600, q = .78) {
  const bmp = await createImageBitmap(file), sc = Math.min(1, max / bmp.width), c = document.createElement('canvas'); c.width = Math.round(bmp.width * sc); c.height = Math.round(bmp.height * sc); c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  const blob = await new Promise(r => c.toBlob(r, 'image/webp', q)); return blob;
}
const slugName = n => n.replace(/\.[^.]+$/, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'foto';
VIEWS.media = async v => {
  v.innerHTML = `<h2>Media & upload ke GitHub</h2>
<div class="card"><h3>📦 Upload ZIP ke repo (diekstrak otomatis)</h3><p class="muted">ZIP dikirim ke bagian depan (root) repo, lalu GitHub Actions mengekstraknya ke dalam repo dengan susunan folder yang sama seperti di dalam ZIP, misalnya <b>assets/img/foto.webp</b>. File bernama sama akan ditimpa. Gambar JPG/PNG otomatis dikecilkan ke WebP. Video (mp4, mov, dll.) yang ada di <b>assets/video/</b> juga otomatis dikompres.</p><input type="file" id="rzf" accept=".zip"><div id="rzp" class="muted" style="margin:8px 0"></div><button id="rzu">Upload ZIP dan ekstrak</button><div id="rzs" class="muted"></div></div>
<div class="card"><h3>⚙️ Proses GitHub Actions (build.yml)</h3><div id="runbox2"></div></div>
<div class="card"><h3>Upload foto (otomatis dikecilkan ke WebP)</h3><input type="file" id="fi" accept="image/*" multiple><label style="margin-top:10px">Lebar maksimal (px)<select id="mx"><option>1200</option><option selected>1600</option><option>1920</option></select></label><button id="up">Upload foto</button><div id="st" class="muted"></div></div>
<div class="card"><h3>ZIP ke folder tertentu (lanjutan)</h3><p class="muted">ZIP akan diekstrak otomatis oleh GitHub (menu Actions), gambar otomatis dikecilkan, video di <b>assets/video/</b> otomatis dikompres. Pilihan lokasi di dalam ZIP: <b>assets/img/</b> bila ZIP berisi foto, <b>assets/video/</b> bila berisi video.</p><label>Lokasi tujuan ekstrak<input id="zd" value="assets/img"></label><input type="file" id="zf" accept=".zip"><div class="row" style="margin-top:10px"><button id="zu">Upload ZIP (ekstrak oleh GitHub)</button></div><div id="zs" class="muted"></div></div>
<div class="card"><h3>Upload file apa saja ke repo</h3><label>Folder tujuan<input id="pd" value="assets/files"></label><input type="file" id="pf" multiple><button id="pu" style="margin-top:10px">Upload</button></div>
<div class="card"><h3>Galeri (<span id="cnt">0</span>)</h3><div class="thumbs" id="th" data-pgl="12"></div></div>`;
  const runs = runsWidget($('#runbox2')); let zrep = null;
  $('#rzf').onchange = async () => { const f = $('#rzf').files[0], P = $('#rzp'); zrep = null; P.innerHTML = ''; if (!f) return; try { const names = await zipNames(f); if (!names) { P.textContent = 'ZIP besar: daftar isi tidak bisa ditampilkan, tetap bisa diupload.'; return; } zrep = zipReport(names); P.innerHTML = `<b>${zrep.count} file</b> • folder: ${E(Object.entries(zrep.tops).map(([k, n]) => k + ' (' + n + ')').join(', '))}${zrep.warn.map(w => `<div>${E(w)}</div>`).join('')}`; } catch (e) { P.textContent = e.message; } };
  $('#rzu').onclick = async () => { const f = $('#rzf').files[0]; if (!f) return toast('Pilih file ZIP dulu', true); if (f.size > 70 * 1024 * 1024) return toast('ZIP maksimal ±70MB. Pecah jadi beberapa ZIP.', true);
    if (zrep && zrep.bad) return toast('ZIP tidak aman, dibatalkan', true);
    if (zrep && zrep.warn.some(w => w.startsWith('⚠️')) && !confirm(zrep.warn.filter(w => w.startsWith('⚠️')).join('\n\n') + '\n\nLanjut upload?')) return;
    const stamp = new Date().toISOString().replace(/\D/g, '').slice(0, 14), name = slugName(f.name) + '-' + stamp + '.zip', btn = $('#rzu'); btn.disabled = true;
    try { $('#rzs').textContent = 'Mengunggah ' + Math.round(f.size / 1024) + ' KB…'; await putFile(name, bufb64(await f.arrayBuffer()), 'Upload ZIP ' + f.name); $('#rzs').textContent = '✓ ZIP terkirim ke root repo. GitHub sedang mengekstrak (±1-2 menit). Pantau di kartu Proses GitHub Actions di atas.'; toast('ZIP terkirim'); setTimeout(runs, 3000); }
    catch (e) { toast(e.message, true); $('#rzs').textContent = 'Gagal: ' + e.message; } btn.disabled = false; };
  const up = $('#up'); up.onclick = async () => { const fs = [...$('#fi').files]; if (!fs.length) return toast('Pilih foto dulu', true); up.disabled = true; let n = 0;
    for (const f of fs) { try { $('#st').textContent = `Proses ${++n}/${fs.length}: ${f.name}`; const blob = await toWebp(f, +$('#mx').value), name = slugName(f.name) + '.webp'; await putFile('assets/img/' + name, bufb64(await blob.arrayBuffer()), 'Upload foto ' + name); $('#st').textContent = `✓ ${name} (${Math.round(blob.size / 1024)}KB dari ${Math.round(f.size / 1024)}KB)`; } catch (e) { toast(f.name + ': ' + e.message, true); } }
    up.disabled = false; S.media = null; VIEWS.media(v); toast('Upload selesai'); };
  $('#zu').onclick = async () => { const f = $('#zf').files[0]; if (!f) return toast('Pilih file ZIP', true); if (f.size > 70 * 1024 * 1024) return toast('ZIP maksimal ±70MB. Pecah jadi beberapa ZIP.', true);
    try { $('#zs').textContent = 'Mengunggah…'; const dest = $('#zd').value.replace(/^\/|\/$/g, ''); await putFile('upload/' + dest.replace(/\//g, '__') + '--' + f.name.replace(/[^\w.-]/g, '_'), bufb64(await f.arrayBuffer()), 'Upload ZIP ' + f.name); $('#zs').textContent = '✓ ZIP terkirim. GitHub Actions akan mengekstrak ke ' + dest + ' dalam ±1-2 menit lalu menghapus ZIP-nya.'; } catch (e) { toast(e.message, true); } };
  $('#pu').onclick = async () => { const d = $('#pd').value.replace(/^\/|\/$/g, ''); for (const f of [...$('#pf').files]) { try { await putFile(d + '/' + f.name.replace(/[^\w.-]/g, '_'), bufb64(await f.arrayBuffer()), 'Upload ' + f.name); toast('✓ ' + f.name); } catch (e) { toast(e.message, true); } } };
  const l = await listDir('assets/img'); const imgs = l.filter(x => x.type === 'file' && /\.(webp|jpe?g|png|svg)$/i.test(x.name)); S.media = imgs.map(x => x.name); $('#cnt').textContent = imgs.length;
  $('#th').innerHTML = imgs.map(x => `<figure><img loading="lazy" src="${E(x.download_url)}" alt=""><figcaption>${E(x.name)} • ${Math.round(x.size / 1024)}KB<br><button class="d sm" data-x="${E(x.path)}">hapus</button></figcaption></figure>`).join('');
  v.querySelectorAll('[data-x]').forEach(b => b.onclick = async () => { if (confirm('Hapus ' + b.dataset.x + '?')) { try { await delFile(b.dataset.x); VIEWS.media(v); } catch (e) { toast(e.message, true); } } });
};

/* ---------- Galeri: semua file tersimpan + pemilih gambar/video ---------- */
const IMGX = /\.(webp|jpe?g|png|gif|svg|avif)$/i, VIDUP = /\.(mp4|mov|m4v|webm|mkv|avi|3gp)$/i;
const rawUrl = p => 'https://raw.githubusercontent.com/' + S.cfg.owner + '/' + S.cfg.repo + '/' + S.cfg.branch + '/' + enc2(p);
const fmtSize = n => n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';
async function loadTree(force) {
  if (S.tree && !force) return S.tree;
  const j = await gh('git/trees/' + encodeURIComponent(S.cfg.branch) + '?recursive=1');
  S.tree = (j.tree || []).filter(x => x.type === 'blob').map(x => {
    const p = x.path; let kind = '';
    if (/^assets\/img\//.test(p) && IMGX.test(p)) kind = 'image';
    else if (/^assets\/video\//.test(p) && /\.(mp4|webm)$/i.test(p)) kind = 'video';
    else if (/^upload\/video\//.test(p) && VIDUP.test(p)) kind = 'video';
    else if (/^assets\/files\//.test(p)) kind = 'file';
    return { path: p, name: p.split('/').pop(), size: x.size || 0, kind, pending: p.indexOf('upload/') === 0 };
  }).filter(x => x.kind);
  S.media = S.tree.filter(x => x.kind === 'image').map(x => x.name);
  return S.tree;
}
/* ---------- kompres video DI BROWSER sebelum diunggah ----------
   Video di atas ±20MB diputar tanpa suara, digambar ulang ke ukuran maksimal 1280px, lalu direkam dengan bitrate rendah.
   Prosesnya selama durasi video (maks 25 detik). Hasilnya kecil dan itulah yang diunggah; GitHub lalu menyelesaikan jadi mp4 final. */
const VID_BROWSER_MIN = 20 * 1024 * 1024, VID_MAX_UPLOAD = 40 * 1024 * 1024, VID_MAX_SEC = 25;
function vidProgress() {
  const el = document.createElement('div'); el.className = 'toast'; el.style.cssText = 'top:auto;bottom:90px;z-index:9999;text-align:center;border-radius:16px;pointer-events:none'; document.body.appendChild(el);
  return { set: t => { el.textContent = t; }, end: () => el.remove() };
}
async function compressVideoInBrowser(f, onProg) {
  if (!window.MediaRecorder || !HTMLCanvasElement.prototype.captureStream) throw new Error('browser ini belum mendukung kompres video');
  const url = URL.createObjectURL(f), v = document.createElement('video');
  v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = url;
  try {
    await new Promise((ok, no) => { v.onloadedmetadata = ok; v.onerror = () => no(new Error('browser tidak bisa membaca video ini')); });
    const W0 = v.videoWidth, H0 = v.videoHeight; if (!W0 || !H0) throw new Error('ukuran video tidak terbaca');
    const sc = Math.min(1, 1280 / Math.max(W0, H0)), W = Math.max(2, Math.round(W0 * sc / 2) * 2), H = Math.max(2, Math.round(H0 * sc / 2) * 2);
    const dur = Math.min(isFinite(v.duration) && v.duration > 0 ? v.duration : VID_MAX_SEC, VID_MAX_SEC);
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const cx = cv.getContext('2d', { alpha: false });
    const stream = cv.captureStream(30);
    const mime = ['video/mp4;codecs=avc1.42E01E', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].find(t => MediaRecorder.isTypeSupported(t));
    if (!mime) throw new Error('format rekam video tidak tersedia');
    const bps = Math.max(600000, Math.min(3000000, Math.floor(28 * 1024 * 1024 * 8 / dur)));
    const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: bps });
    const chunks = []; rec.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };
    const stopped = new Promise(ok => { rec.onstop = ok; });
    rec.start(1000); cx.drawImage(v, 0, 0, W, H);
    await v.play();
    await new Promise(ok => {
      let fin = false, t;
      const end = () => { if (fin) return; fin = true; clearInterval(t); ok(); };
      t = setInterval(() => { cx.drawImage(v, 0, 0, W, H); onProg(Math.min(99, Math.round(v.currentTime / dur * 100))); if (v.ended || v.currentTime >= dur) end(); }, 33);
      v.onended = end; v.onerror = end;
    });
    v.pause(); rec.stop(); await stopped; stream.getTracks().forEach(x => x.stop());
    const blob = new Blob(chunks, { type: mime.split(';')[0] });
    if (blob.size < 5000) throw new Error('hasil kompres kosong');
    return { blob, ext: mime.indexOf('video/mp4') === 0 ? '.mp4' : '.webm' };
  } finally { URL.revokeObjectURL(url); v.removeAttribute('src'); v.load(); }
}
/* video: (besar: dikecilkan di browser dulu) -> unggah ke upload/video -> GitHub mengompres (720p, tanpa suara) -> assets/video/NAMA.mp4 */
async function uploadVideo(f) {
  if (!VIDUP.test(f.name) && !/^video\//.test(f.type)) throw new Error(f.name + ': bukan file video');
  let data = f, ext = ((f.name.match(/\.[a-z0-9]+$/i) || ['.mp4'])[0]).toLowerCase();
  if (f.size > VID_BROWSER_MIN) {
    const pg = vidProgress(), msg = p => 'Mengecilkan video di browser… ' + p + '%\nJangan tutup atau pindah tab sampai selesai.';
    try { pg.set(msg(0)); const r = await compressVideoInBrowser(f, p => pg.set(msg(p))); data = r.blob; ext = r.ext; pg.set('✓ Video dikecilkan: ' + Math.round(f.size / 1048576) + 'MB → ' + (data.size / 1048576).toFixed(1) + 'MB. Mengunggah…'); }
    catch (e) {
      pg.end();
      if (f.size > VID_MAX_UPLOAD) throw new Error(f.name + ': tidak bisa dikecilkan di browser (' + e.message + '). Coba pakai Chrome terbaru di laptop, atau potong video jadi klip pendek, atau pakai link YouTube.');
      toast('Kecilkan di browser gagal (' + e.message + '). Mengunggah file asli…', true);
    }
    try {
      if (data.size > VID_MAX_UPLOAD) throw new Error(f.name + ': hasil kompres masih ' + Math.round(data.size / 1048576) + 'MB (batas 40MB). Potong video jadi lebih pendek.');
      return await sendVideo(f, data, ext);
    } finally { pg.end(); }
  }
  if (f.size > VID_MAX_UPLOAD) throw new Error(f.name + ': lebih dari 40MB.');
  return sendVideo(f, data, ext);
}
async function sendVideo(f, data, ext) {
  const tree = await loadTree(); let name = slugName(f.name); const base = name;
  if (tree.some(x => x.kind === 'video' && x.name.replace(/\.[^.]+$/, '') === name)) name = base + '-' + Date.now().toString(36).slice(-4);
  await putFile('upload/video/' + name + ext, bufb64(await data.arrayBuffer()), 'Upload video ' + name);
  S.tree = null; return 'assets/video/' + name + '.mp4';
}
async function uploadAny(f) {
  if (/^image\//.test(f.type) || IMGX.test(f.name)) return uploadImg(f, 1600);
  if (/^video\//.test(f.type) || VIDUP.test(f.name)) return uploadVideo(f);
  if (f.size > 25 * 1024 * 1024) throw new Error(f.name + ': maksimal 25MB');
  const name = f.name.replace(/[^\w.-]/g, '_'); await putFile('assets/files/' + name, bufb64(await f.arrayBuffer()), 'Upload ' + name); S.tree = null; return 'assets/files/' + name;
}
function figHTML(x, o) {
  o = o || {}; const ico = x.kind === 'video' ? (x.pending ? '⏳' : '🎬') : x.kind === 'file' ? '📄' : '🖼️';
  const src = x.kind === 'image' ? (S.local[x.path] || rawUrl(x.path)) : (x.kind === 'video' && !x.pending ? rawUrl(x.path.replace(/\.[^.]+$/, '.jpg')) : '');
  return '<figure data-p="' + E(x.path) + '"' + (o.sel && o.sel.has(x.path) ? ' class="on"' : '') + '><div class="mth"><span>' + ico + '</span>' + (src ? '<img loading="lazy" alt="" src="' + E(src) + '" onerror="this.style.display=\'none\'">' : '') + '</div><figcaption>' + E(x.name) + '<br>' + fmtSize(x.size) + (x.pending ? ' • menunggu kompresi' : '') + (o.extra ? o.extra(x) : '') + '</figcaption></figure>';
}
/* jendela pilih dari galeri: kind 'image' atau 'video'; done(array path) */
function pickMedia(opt, done) {
  const kind = opt.kind || 'image', label = kind === 'video' ? 'video' : 'gambar'; let all = [], q = '', lim = 24; const sel = new Set();
  modal('<h3>' + E(opt.title || 'Pilih dari galeri') + '</h3><div class="row" style="margin-bottom:10px"><input data-q placeholder="Cari nama file…"><button class="s sm" data-up style="flex:0 0 auto">⬆️ Unggah baru</button></div><input data-f type="file" accept="' + kind + '/*"' + (opt.multi ? ' multiple' : '') + ' style="display:none"><div class="thumbs gal" data-g>Memuat…</div><div data-m></div><div class="row" style="margin-top:12px"><button class="s" data-x>Tutup</button><button data-ok disabled>Pilih</button></div>', (b, close) => {
    const g = b.querySelector('[data-g]'), ok = b.querySelector('[data-ok]'), fi = b.querySelector('[data-f]');
    const draw = () => {
      const list = all.filter(x => x.kind === kind && !x.pending && (!q || x.name.toLowerCase().indexOf(q) >= 0));
      g.innerHTML = list.slice(0, lim).map(x => figHTML(x, { sel })).join('') || '<p class="muted">Belum ada ' + label + '. Ketuk "Unggah baru".</p>';
      b.querySelector('[data-m]').innerHTML = list.length > lim ? '<button class="s" data-more style="width:100%;margin-top:10px">Tampilkan lebih banyak (' + (list.length - lim) + ')</button>' : '';
      const mb = b.querySelector('[data-more]'); if (mb) mb.onclick = () => { lim += 24; draw(); };
      g.querySelectorAll('figure').forEach(f => f.onclick = () => { const p = f.dataset.p; if (!opt.multi && !sel.has(p)) sel.clear(); if (sel.has(p)) sel.delete(p); else sel.add(p); draw(); });
      ok.disabled = !sel.size; ok.textContent = sel.size ? 'Pilih (' + sel.size + ')' : 'Pilih';
    };
    b.querySelector('[data-q]').oninput = e => { q = e.target.value.trim().toLowerCase(); lim = 24; draw(); };
    b.querySelector('[data-x]').onclick = close; ok.onclick = () => { const out = [...sel]; close(); done(out); };
    b.querySelector('[data-up]').onclick = () => fi.click();
    fi.onchange = async () => {
      const fs = [...fi.files]; fi.value = ''; let n = 0;
      for (const f of fs) { toast('Mengunggah ' + (++n) + '/' + fs.length + ': ' + f.name); try { const p = kind === 'video' ? await uploadVideo(f) : await uploadImg(f, 1600); if (kind === 'video') { close(); toast('✓ Video terunggah. Dikompres otomatis, siap tayang ±2-4 menit.'); return done([p]); } sel.add(p); if (!opt.multi && sel.size > 1) { sel.clear(); sel.add(p); } } catch (e) { toast(e.message, true); } }
      try { all = await loadTree(true); } catch (e) { /* abaikan */ } if (S.tree && kind === 'image') sel.forEach(p => { if (!all.some(x => x.path === p)) all.push({ path: p, name: p.split('/').pop(), size: 0, kind: 'image' }); }); draw();
    };
    loadTree().then(t => { all = t; draw(); }).catch(e => { g.innerHTML = '<p class="muted">Gagal memuat galeri: ' + E(e.message) + '</p>'; });
  });
}
let GK = 'all', GQ = '';
VIEWS.gallery = async v => {
  v.innerHTML = '<h2>Galeri</h2><div class="card"><p class="muted">Semua gambar, video, dan file yang tersimpan di website. Foto otomatis dikecilkan ke WebP. Video besar dikecilkan dulu di browser (jangan pindah tab, butuh waktu sepanjang durasinya, maks 90 detik), lalu dikompres oleh GitHub dan siap tayang ±2-4 menit setelah diunggah.</p><div class="row"><button id="gu">⬆️ Unggah file</button></div><input id="gf" type="file" multiple style="display:none"><div id="gs" class="muted" style="margin-top:8px"></div></div><div class="fl" id="gk"></div><input id="gq" type="search" placeholder="🔍 Cari nama file…" value="' + E(GQ) + '"><div class="thumbs gal" id="gg" data-pgl="24" style="margin-top:12px">Memuat…</div>';
  let all = []; try { all = await loadTree(true); } catch (e) { $('#gg').innerHTML = '<p class="muted">Gagal memuat galeri: ' + E(e.message) + '</p>'; return; }
  const USED = JSON.stringify(S.d), CH = [['all', 'Semua'], ['image', 'Gambar'], ['video', 'Video'], ['file', 'File']];
  const extra = x => '<div style="margin-top:6px;display:flex;gap:4px;flex-wrap:wrap"><button class="s sm" data-noc data-copy="' + E(x.path) + '">Salin</button><button class="d sm" data-del="' + E(x.path) + '">Hapus</button></div>' + (USED.indexOf(x.path) >= 0 ? '<span class="pill ok" style="margin-top:4px">dipakai</span>' : '');
  const draw = () => {
    const q = GQ.trim().toLowerCase(), list = all.filter(x => (GK === 'all' || x.kind === GK) && (!q || x.name.toLowerCase().indexOf(q) >= 0)).sort((a, b) => (b.pending - a.pending) || a.path.localeCompare(b.path));
    $('#gk').innerHTML = CH.map(c => '<button class="s sm' + (GK === c[0] ? ' on' : '') + '" data-k="' + c[0] + '">' + c[1] + ' (' + all.filter(x => c[0] === 'all' || x.kind === c[0]).length + ')</button>').join('');
    $('#gg').innerHTML = list.map(x => figHTML(x, { extra })).join('') || '<p class="muted">Tidak ada file.</p>';
    v.querySelectorAll('[data-k]').forEach(bt => bt.onclick = () => { GK = bt.dataset.k; S.pg['gallery#0'] = 1; draw(); });
    v.querySelectorAll('[data-copy]').forEach(bt => bt.onclick = e => { e.stopPropagation(); copyText(bt.dataset.copy); });
    v.querySelectorAll('[data-del]').forEach(bt => bt.onclick = async e => {
      e.stopPropagation(); const p = bt.dataset.del;
      if (USED.indexOf(p) >= 0 && !confirm('⚠️ File ini masih dipakai di artikel atau halaman:\n' + p + '\n\nJika dihapus, gambar atau video di sana akan rusak. Tetap hapus?')) return;
      bt.disabled = true;
      try { await delFile(p); const x = all.find(a => a.path === p); if (x && x.kind === 'video' && !x.pending) { try { await delFile(p.replace(/\.[^.]+$/, '.jpg')); } catch (e2) { /* tanpa poster */ } } S.tree = null; toast('Terhapus.'); VIEWS.gallery(v); }
      catch (err) { toast('Gagal hapus: ' + err.message, true); bt.disabled = false; }
    });
  };
  $('#gq').oninput = e => { GQ = e.target.value; S.pg['gallery#0'] = 1; draw(); };
  $('#gu').onclick = () => $('#gf').click();
  $('#gf').onchange = async () => {
    const fs = [...$('#gf').files]; $('#gf').value = ''; let n = 0, ok = 0;
    for (const f of fs) { $('#gs').textContent = 'Mengunggah ' + (++n) + '/' + fs.length + ': ' + f.name; try { await uploadAny(f); ok++; } catch (e) { toast(e.message, true); } }
    $('#gs').textContent = ok ? '✓ ' + ok + ' file terunggah.' + (fs.some(f => VIDUP.test(f.name)) ? ' Video sedang dikompres otomatis (±2-4 menit).' : '') : ''; if (ok) VIEWS.gallery(v);
  };
  draw();
};

/* --- Backup --- */
VIEWS.backup = async v => {
  v.innerHTML = `<h2>Backup data</h2><div class="card"><p class="muted">Backup otomatis berjalan tiap malam di GitHub (folder backup/). Anda juga bisa membuat dan memulihkan secara manual di sini.</p><div class="row"><button id="dl">Unduh backup (JSON)</button><button class="s" id="gh">Simpan salinan ke GitHub</button></div></div>
<div class="card"><h3>Pulihkan dari file backup</h3><input type="file" id="rf" accept=".json"><button class="d" id="rs" style="margin-top:10px">Pulihkan</button><p class="muted">Menimpa semua data (model, artikel, keyword, pengaturan).</p></div><div class="card"><h3>Salinan di GitHub</h3><div id="bl" class="muted">Memuat…</div></div>`;
  const bundle = () => JSON.stringify({ app: 'xpeng-site', date: new Date().toISOString(), data: S.d }, null, 1);
  $('#dl').onclick = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([bundle()], { type: 'application/json' })); a.download = 'backup-xpeng-' + today() + '.json'; a.click(); };
  $('#gh').onclick = async () => { try { await putFile('backup/manual-' + today() + '.json', b64(bundle()), 'Backup manual ' + today()); toast('Backup tersimpan di GitHub'); VIEWS.backup(v); } catch (e) { toast(e.message, true); } };
  $('#rs').onclick = async () => { const f = $('#rf').files[0]; if (!f) return toast('Pilih file', true); if (!confirm('Timpa semua data dengan file ini?')) return; try { const j = JSON.parse(await f.text()); if (j.app !== 'xpeng-site') throw new Error('Bukan file backup XPeng'); for (const n of NAMES) if (j.data[n] !== undefined) { S.d[n] = j.data[n]; await save(n, 'Pulihkan backup'); } toast('Data dipulihkan'); } catch (e) { toast(e.message, true); } };
  const l = await listDir('backup'); $('#bl').innerHTML = l.filter(x => x.type === 'file').reverse().slice(0, 15).map(x => `<div class="chk"><i>💾</i><div>${E(x.name)}<div class="t">${Math.round(x.size / 1024)}KB</div></div></div>`).join('') || 'Belum ada.';
};

/* --- Pengaturan --- */
/* ---------- Halaman: edit teks dan foto, atur urutan, tampil/sembunyi bagian ---------- */
let PG = '/';
VIEWS.pages = async v => {
  v.innerHTML = '<h2>Halaman</h2><p class="muted">Memuat…</p>';
  let idx = {}, all = {};
  try { idx = JSON.parse(unb64((await getFile('data/page-index.json')).content)); } catch (e) {}
  try { all = JSON.parse(unb64((await getFile('data/pages.json')).content)) || {}; } catch (e) { all = {}; }
  if (!S.media) { try { S.media = (await listDir('assets/img')).filter(x => x.type === 'file').map(x => x.name); } catch (e) { S.media = []; } }
  const paths = Object.keys(idx);
  if (!paths.length) { v.innerHTML = '<h2>Halaman</h2><div class="card"><p>Daftar bagian halaman belum tersedia. Buka Beranda, ketuk "Jalankan build & cek ulang", tunggu 2 menit, lalu buka menu ini lagi.</p></div>'; return; }
  if (!idx[PG]) PG = paths[0];
  let origin = ''; try { origin = new URL((S.d.site && S.d.site.baseUrl) || '').origin; } catch (e) {}
  let W, opened = new Set();
  const load = () => { const c = all[PG] || {}; W = { order: (c.order || []).slice(), hidden: (c.hidden || []).slice(), text: JSON.parse(JSON.stringify(c.text || {})), img: JSON.parse(JSON.stringify(c.img || {})) }; };
  const secs = () => { const by = {}; idx[PG].sections.forEach(x => by[x.key] = x); const ks = []; W.order.forEach(k => by[k] && !ks.includes(k) && ks.push(k)); idx[PG].sections.forEach(x => ks.includes(x.key) || ks.push(x.key)); return ks.map(k => by[k]); };
  const pv = src => !src ? '' : /^https?:/.test(src) ? src : origin + (src.startsWith('/') ? '' : '/') + src;
  const tag = t => ({ h1: 'Judul utama', h2: 'Judul', h3: 'Sub judul', p: 'Paragraf', li: 'Daftar', a: 'Tautan/tombol', button: 'Tombol', summary: 'Pertanyaan', label: 'Label', span: 'Teks', b: 'Teks tebal', strong: 'Teks tebal', em: 'Teks miring', small: 'Teks kecil' }[t] || 'Teks');
  const draw = () => {
    const list = secs();
    $('#pgl').innerHTML = list.map((s, i) => {
      const hid = W.hidden.includes(s.key), op = opened.has(s.key);
      const ed = op ? `<div class="pgedit">${s.texts.length ? s.texts.map((t, ti) => { const cur = (W.text[s.key] || {})[t.t]; const val = cur == null ? t.t : cur; return `<label>${tag(t.tag)}<textarea style="min-height:46px" rows="${Math.min(6, Math.max(1, Math.ceil(val.length / 38)))}" data-s="${E(s.key)}" data-ti="${ti}">${E(val)}</textarea></label>`; }).join('') : '<p class="muted">Tidak ada teks yang bisa diedit di bagian ini.</p>'}
${s.imgs.map((im, n) => { const o = (W.img[s.key] || {})[n] || {}, cur = o.src || ''; return `<div class="pgimg"><img src="${E(pv(cur || im.src))}" alt="" style="height:70px;border-radius:8px;border:1px solid var(--line)"><label>Foto ${n + 1}<select data-is="${E(s.key)}" data-in="${n}"><option value="">(foto saat ini)</option>${(S.media || []).map(m => `<option value="assets/img/${E(m)}"${cur === 'assets/img/' + m ? ' selected' : ''}>${E(m)}</option>`).join('')}</select></label><label>Teks alternatif foto<input data-as="${E(s.key)}" data-an="${n}" value="${E(o.alt != null ? o.alt : im.alt)}"></label></div>`; }).join('')}</div>` : '';
      return `<div class="card" ${hid ? 'style="opacity:.6"' : ''}><b>${E(s.title)}</b><div class="muted">${hid ? '🙈 Disembunyikan • ' : ''}${s.texts.length} teks • ${s.imgs.length} foto${s.hasH1 ? ' • memuat judul utama' : ''}</div>
<div class="row" style="margin-top:10px;flex-wrap:nowrap"><button class="s sm" style="flex:1;padding:8px 4px" data-noc data-up="${E(s.key)}" ${i === 0 ? 'disabled' : ''} aria-label="Naikkan">▲</button><button class="s sm" style="flex:1;padding:8px 4px" data-noc data-dn="${E(s.key)}" ${i === list.length - 1 ? 'disabled' : ''} aria-label="Turunkan">▼</button><button class="s sm" style="flex:2;padding:8px 4px" data-noc data-ed="${E(s.key)}">${op ? 'Tutup' : '✏️ Edit isi'}</button><button class="s sm" style="flex:2;padding:8px 4px" data-noc data-hd="${E(s.key)}" ${s.hasH1 ? 'disabled title="Memuat judul utama, tidak boleh disembunyikan"' : ''}>${hid ? '👁 Tampilkan' : '🙈 Sembunyi'}</button></div>${ed}</div>`;
    }).join('');
    const L = $('#pgl');
    L.querySelectorAll('[data-up]').forEach(b => b.onclick = () => { const k = secs().map(x => x.key), i = k.indexOf(b.dataset.up); [k[i - 1], k[i]] = [k[i], k[i - 1]]; W.order = k; draw(); });
    L.querySelectorAll('[data-dn]').forEach(b => b.onclick = () => { const k = secs().map(x => x.key), i = k.indexOf(b.dataset.dn); [k[i + 1], k[i]] = [k[i], k[i + 1]]; W.order = k; draw(); });
    L.querySelectorAll('[data-hd]').forEach(b => b.onclick = () => { const k = b.dataset.hd, i = W.hidden.indexOf(k); if (i >= 0) W.hidden.splice(i, 1); else W.hidden.push(k); draw(); });
    L.querySelectorAll('[data-ed]').forEach(b => b.onclick = () => { const k = b.dataset.ed; opened.has(k) ? opened.delete(k) : opened.add(k); draw(); });
    const sec = k => idx[PG].sections.find(x => x.key === k);
    L.querySelectorAll('textarea[data-s]').forEach(t => t.oninput = () => { const s = sec(t.dataset.s), o = s.texts[+t.dataset.ti].t; (W.text[s.key] = W.text[s.key] || {})[o] = t.value; });
    L.querySelectorAll('select[data-is]').forEach(t => t.onchange = () => { const k = t.dataset.is, n = t.dataset.in; ((W.img[k] = W.img[k] || {})[n] = W.img[k][n] || {}).src = t.value; draw(); });
    L.querySelectorAll('input[data-as]').forEach(t => t.oninput = () => { const k = t.dataset.as, n = t.dataset.an; ((W.img[k] = W.img[k] || {})[n] = W.img[k][n] || {}).alt = t.value; });
  };
  const clean = () => {
    const out = {}; if (W.order.length) out.order = W.order; if (W.hidden.length) out.hidden = W.hidden;
    const tx = {}; Object.keys(W.text).forEach(k => { Object.keys(W.text[k]).forEach(o => { const n = W.text[k][o]; if (n != null && n.trim() && n.trim() !== o) (tx[k] = tx[k] || {})[o] = n.trim(); }); }); if (Object.keys(tx).length) out.text = tx;
    const im = {}; Object.keys(W.img).forEach(k => { const s = idx[PG].sections.find(x => x.key === k); Object.keys(W.img[k]).forEach(n => { const o = W.img[k][n], orig = s && s.imgs[n] ? s.imgs[n] : { alt: '' }, r = {}; if (o.src) r.src = o.src; if (o.alt != null && o.alt.trim() && o.alt.trim() !== orig.alt) r.alt = o.alt.trim(); if (Object.keys(r).length) (im[k] = im[k] || {})[n] = r; }); }); if (Object.keys(im).length) out.img = im;
    return out;
  };
  v.innerHTML = `<h2>Halaman</h2><p class="muted">Atur isi dan susunan halaman website. Ketuk ▲ ▼ untuk memindah bagian, Sembunyikan untuk menyembunyikan, Edit isi untuk mengganti teks dan foto. Ketuk Simpan, lalu situs diperbarui otomatis ±2 menit.</p>
<div class="card"><label>Halaman<select id="pgs">${paths.map(p => `<option value="${E(p)}"${p === PG ? ' selected' : ''}>${E(idx[p].label.split('|')[0].trim())} (${E(p)})</option>`).join('')}</select></label>
<div class="row" style="margin-top:10px"><button id="pgsv">Simpan halaman ini</button><a class="btn s" id="pgvw" target="_blank" rel="noopener" style="text-decoration:none">Lihat halaman</a><button class="s d" id="pgrs">Kembalikan ke awal</button></div></div>
<div id="pgl"></div><div class="row" style="margin:12px 0 80px"><button id="pgsv2">Simpan halaman ini</button></div>`;
  const view = () => { $('#pgvw').href = origin + PG; };
  $('#pgs').onchange = () => { PG = $('#pgs').value; opened = new Set(); load(); view(); draw(); };
  const doSave = async () => { const c = clean(); if (Object.keys(c).length) all[PG] = c; else delete all[PG]; S.d.pages = all; await save('pages', 'Atur halaman ' + PG); };
  $('#pgsv').onclick = doSave; $('#pgsv2').onclick = doSave;
  $('#pgrs').onclick = async () => { delete all[PG]; S.d.pages = all; load(); await save('pages', 'Kembalikan halaman ' + PG); draw(); };
  load(); view(); draw();
};
VIEWS.settings = v => {
  const s = S.d.site; const F = [['name', 'Nama website'], ['dealer', 'Nama dealer'], ['whatsapp', 'WhatsApp (format 62812...)'], ['ga4', 'ID Google Analytics 4 (contoh G-ABC123XYZ, boleh kosong)'], ['phone', 'Telepon tampil'], ['address', 'Alamat showroom'], ['email', 'Email'], ['baseUrl', 'URL website (https://...)'], ['tagline', 'Tagline'], ['heroVideo', 'Video beranda: link YouTube atau assets/video/nama.mp4 (kosong = tidak tampil)'], ['heroVideoJudul', 'Judul di atas video beranda (boleh kosong)'], ['heroVideoTeks', 'Teks pendek di bawah judul video (boleh kosong)'], ['description', 'Deskripsi website (120-160 karakter)'], ['instagram', 'URL Instagram'], ['tiktok', 'URL TikTok'], ['youtube', 'URL YouTube'], ['facebook', 'URL Facebook'], ['chatSalam', 'Chat WhatsApp: salam otomatis (muncul sebelum pengunjung mengetik)'], ['chatHook', 'Chat WhatsApp: URL Apps Script untuk notifikasi Telegram + Google Sheet (kosong = tanpa notifikasi)']];
  v.innerHTML = `<h2>Pengaturan</h2><div class="card">${F.map(f => `<label>${f[1]}<input data-k="${f[0]}" value="${E(s[f[0]] || '')}"></label>`).join('')}<h3>Link lainnya</h3><p class="muted">Contoh: Lynk.id, Linktree, katalog, grup WhatsApp. Tampil di footer dan halaman Kontak. Ada link baru? Tempel di kolom bawah lalu tekan Tambah.</p><div id="lnk"></div><label>Tempel link baru di sini<input id="lnew" placeholder="https://..." inputmode="url" autocapitalize="off"></label><button class="s" id="ladd" data-noc style="margin-top:8px">+ Tambah link</button><h3>Situs backlink milik Anda (Nama|URL|status, per baris)</h3><textarea id="bls">${E((s.backlinkSites || []).map(x => [x.name, x.url, x.status].join('|')).join('\n'))}</textarea><button id="sv" style="margin-top:12px">Simpan pengaturan</button></div>`;
  let L = (s.links || []).map(x => ({ name: x.name || '', url: x.url || '' }));
  const hostOf = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch (e) { return ''; } };
  const drawL = () => { const box = $('#lnk'); box.innerHTML = L.map((x, i) => `<div class="row" style="align-items:flex-end;gap:8px;margin-bottom:8px"><label style="flex:1">Nama<input data-ln="${i}" value="${E(x.name)}"></label><label style="flex:2">Link<input data-lu="${i}" value="${E(x.url)}" inputmode="url" autocapitalize="off"></label><button class="s sm" data-ld="${i}" data-noc aria-label="Hapus link">✕</button></div>`).join('') || '<p class="muted">Belum ada link.</p>'; box.querySelectorAll('[data-ln]').forEach(i => i.oninput = () => { L[+i.dataset.ln].name = i.value; }); box.querySelectorAll('[data-lu]').forEach(i => i.oninput = () => { L[+i.dataset.lu].url = i.value; }); box.querySelectorAll('[data-ld]').forEach(b => b.onclick = () => { L.splice(+b.dataset.ld, 1); drawL(); toast('Link dihapus. Tekan Simpan pengaturan.'); }); };
  $('#ladd').onclick = () => { let t = $('#lnew').value.trim(); if (!t) return toast('Tempel link dulu', true); if (!/^https?:\/\//i.test(t)) t = 'https://' + t; if (!hostOf(t) || hostOf(t).indexOf('.') < 0) return toast('Link tidak valid', true); const nk = u => u.replace(/\/+$/, '').toLowerCase(); if (L.some(x => nk(x.url) === nk(t))) return toast('Link ini sudah ada', true); L.push({ name: hostOf(t), url: t }); $('#lnew').value = ''; drawL(); toast('Link ditambahkan. Tekan Simpan pengaturan.'); };
  drawL();
  $('#sv').onclick = async () => { v.querySelectorAll('[data-k]').forEach(i => s[i.dataset.k] = i.value.trim()); s.links = L.map(x => ({ name: (x.name || '').trim() || hostOf(x.url.trim()), url: x.url.trim() })).filter(x => /^https?:\/\//i.test(x.url)); s.whatsapp = s.whatsapp.replace(/\D/g, ''); s.backlinkSites = lines($('#bls').value).map(l => { const p = l.split('|'); return { name: p[0], url: p[1] || '', status: p[2] || 'aktif' }; }); s.github = { owner: S.cfg.owner, repo: S.cfg.repo, branch: S.cfg.branch }; await save('site', 'Pengaturan'); };
};

/* --- Sosmed: posting otomatis dan manual ke Facebook, Instagram, Threads, Telegram --- */
const SOC = { facebook: ['Facebook', '📘'], instagram: ['Instagram', '📸'], threads: ['Threads', '🧵'], telegram: ['Telegram', '✈️'] };
async function rj(n, d) { try { const j = await getFile('data/' + n + '.json'); return JSON.parse(unb64(j.content)); } catch (e) { return d; } }
VIEWS.social = async v => {
  v.innerHTML = '<h2>Sosmed</h2><p class="muted">Memuat…</p>';
  const [c0, posted, log, status, queue] = await Promise.all([rj('social', {}), rj('social-posted', {}), rj('social-log', []), rj('social-status', {}), rj('social-queue', [])]);
  const cfg = { auto: false, maxAgeDays: 3, maxPerRun: 2, hashtags: '#XPeng #MobilListrik #XPengIndonesia', ...c0 }; cfg.platforms = { facebook: true, instagram: true, threads: true, ...(c0.platforms || {}) };
  const ready = status.ready || null, ttl = s => { const a = (S.d.articles || []).find(x => x.slug === s); return a ? a.title : s; };
  const thLeft = Math.ceil((Date.parse(cfg.threadsTokenDate) + 60 * 864e5 - Date.now()) / 864e5);
  const pub = (S.d.articles || []).filter(a => a.status === 'published').sort((x, y) => (x.date < y.date ? 1 : -1));
  const guide = 'https://github.com/' + S.cfg.owner + '/' + S.cfg.repo + '/blob/' + S.cfg.branch + '/docs/panduan-posting-sosmed.md';
  const cb = (id, label, on, extra) => `<label style="display:flex;gap:8px;align-items:center;margin:0 0 6px;color:var(--tx)"><input type="checkbox" ${id} ${on ? 'checked' : ''} style="width:20px;min-height:20px;flex:none">${label}${extra || ''}</label>`;
  const row = a => { const r = posted[a.slug] || {}; return `<div class="chk" style="align-items:center"><div style="flex:1"><b style="font-weight:500">${E(a.title)}</b><div class="t">${Object.keys(SOC).map(p => r[p] ? `<span class="pill ok" title="${E(fmtDT(r[p].at))}">${SOC[p][1]} ✓</span>` : `<span class="pill">${SOC[p][1]} –</span>`).join(' ')}</div></div><button class="sm" data-post="${E(a.slug)}">📣 Posting</button></div>`; };
  let lim = 10;
  const draw = () => {
    v.innerHTML = `<h2>Sosmed</h2>
<div class="card"><h3>Status koneksi</h3>${ready ? Object.keys(SOC).map(p => { const inf = (status.info || {})[p], er = (status.err || {})[p]; return `<div class="chk"><i>${SOC[p][1]}</i><div>${SOC[p][0]} <span class="pill ${er ? 'bad' : inf ? 'ok' : ready[p] ? 'warn' : ''}">${er ? 'Token bermasalah' : inf ? 'Terhubung' : ready[p] ? 'Diisi, belum dites' : 'Belum diisi'}</span><div class="t">${E(er || (inf ? 'Akun: ' + inf : ready[p] ? 'Tekan Tes koneksi.' : 'Token belum dipasang di GitHub Secrets.'))}</div></div></div>`; }).join('') : '<p class="muted">Belum dicek. Tekan Tes koneksi di bawah.</p>'}
${status.at ? `<p class="muted">Dicek terakhir: ${E(fmtDT(status.at))}</p>` : ''}<button class="s sm" id="sc-test">🔍 Tes koneksi sekarang</button>
<p class="muted" style="margin-top:10px">Telegram: pengumuman artikel baru sudah otomatis lewat laporan. Tombol di bawah hanya untuk kirim ulang.</p><a class="btn s sm" href="${E(guide)}" target="_blank" rel="noopener" style="margin-top:6px">📖 Panduan memasang token</a></div>
<div class="card"><h3>Posting otomatis</h3><label>Saat artikel baru terbit<select id="sc-auto"><option value="0"${cfg.auto ? '' : ' selected'}>Mati (hanya manual)</option><option value="1"${cfg.auto ? ' selected' : ''}>Aktif (posting otomatis)</option></select></label>
${['facebook', 'instagram', 'threads'].map(p => cb('data-ap="' + p + '"', SOC[p][1] + ' ' + SOC[p][0], cfg.platforms[p])).join('')}
<div class="grid" style="margin-top:10px"><label>Hanya artikel terbit dalam (hari)<input id="sc-age" type="number" min="1" max="14" value="${cfg.maxAgeDays}"></label><label>Maks. artikel per jam<input id="sc-max" type="number" min="1" max="5" value="${cfg.maxPerRun}"></label></div>
<label>Hashtag<input id="sc-tags" value="${E(cfg.hashtags)}"></label>
<label>Tanggal token Threads dibuat/diperpanjang (token berlaku 60 hari)<input id="sc-thd" type="date" value="${E(cfg.threadsTokenDate || '')}"></label>${cfg.threadsTokenDate && isFinite(thLeft) ? `<p class="pill ${thLeft <= 10 ? 'bad' : 'ok'}" style="margin:-6px 0 12px">Token Threads: ${thLeft > 0 ? 'sisa ' + thLeft + ' hari' : 'SUDAH KEDALUWARSA'}</p>` : ''}<button id="sc-save">Simpan pengaturan</button><p class="muted" style="margin-top:8px">Platform yang tokennya belum diisi dilewati otomatis. Artikel lama tidak ikut diposting (hanya yang terbit dalam batas hari di atas).</p></div>
<div class="card"><h3>Posting manual</h3><p class="muted">Pilih platform, lalu ketuk Posting pada artikel. Hasil muncul di Riwayat ±3–8 menit.</p>
<div style="margin:8px 0 12px">${Object.keys(SOC).map(p => cb('data-p="' + p + '"', SOC[p][1] + ' ' + SOC[p][0], p !== 'telegram')).join('')}</div>
${queue.length ? `<p class="pill warn">Antrean: ${queue.length} artikel menunggu workflow</p>` : ''}
${pub.slice(0, lim).map(row).join('') || '<p class="muted">Belum ada artikel terbit.</p>'}${pub.length > lim ? '<button class="s" id="more" style="width:100%;margin-top:10px">Tampilkan lebih banyak</button>' : ''}</div>
<div class="card"><h3>Proses workflow</h3><div id="runbox"></div></div>
<div class="card"><h3>Riwayat posting</h3>${log.length ? log.slice(0, 15).map(l => `<div class="chk"><i>${l.ok ? '✅' : '❌'}</i><div>${E((SOC[l.platform] || [l.platform])[0])} • ${E(ttl(l.slug))}<div class="t">${E(fmtDT(l.at))}${l.msg ? ' • ' + E(l.msg) : ''}</div></div></div>`).join('') : '<p class="muted">Belum ada riwayat.</p>'}</div>`;
    runsWidget($('#runbox'));
    $('#sc-test').onclick = async () => { try { await gh('actions/workflows/build.yml/dispatches', { method: 'POST', body: JSON.stringify({ ref: S.cfg.branch, inputs: { cek_sosmed: 'yes' } }) }); toast('Tes dijalankan. Buka ulang halaman ini ±3 menit lagi.'); } catch (e) { toast('Gagal: ' + e.message + ' (token perlu izin Actions: Read and write)', true); } };
    $('#sc-save').onclick = async () => {
      const c = { auto: $('#sc-auto').value === '1', platforms: {}, maxAgeDays: Math.max(1, Math.min(14, +$('#sc-age').value || 3)), maxPerRun: Math.max(1, Math.min(5, +$('#sc-max').value || 2)), hashtags: $('#sc-tags').value.trim(), threadsTokenDate: $('#sc-thd').value || '' };
      v.querySelectorAll('[data-ap]').forEach(i => c.platforms[i.dataset.ap] = i.checked);
      try { await putFile('data/social.json', b64(JSON.stringify(c, null, 1)), 'Pengaturan sosmed via admin'); Object.assign(cfg, c); toast('Pengaturan tersimpan.'); } catch (e) { toast('Gagal simpan: ' + e.message, true); }
    };
    if ($('#more')) $('#more').onclick = () => { lim += 10; draw(); };
    v.querySelectorAll('[data-post]').forEach(b => b.onclick = async () => {
      const slug = b.dataset.post, plats = [...v.querySelectorAll('[data-p]:checked')].map(i => i.dataset.p);
      if (!plats.length) return toast('Pilih minimal satu platform.', true);
      const done = plats.filter(p => posted[slug] && posted[slug][p]);
      if (done.length && !confirm('Sudah pernah diposting ke ' + done.map(p => SOC[p][0]).join(', ') + '. Posting ulang?')) return;
      b.disabled = true;
      try {
        const q = await rj('social-queue', []); q.push({ slug, platforms: plats, force: done.length > 0, at: new Date().toISOString() });
        await putFile('data/social-queue.json', b64(JSON.stringify(q, null, 1)), 'Antrean posting sosmed: ' + slug);
        toast('Masuk antrean. Workflow berjalan otomatis, cek Riwayat ±3–8 menit.'); queue.push({ slug }); draw(); return;
      } catch (e) { toast('Gagal: ' + e.message + ' (token perlu izin Contents: Read and write)', true); }
      b.disabled = false;
    });
  };
  draw();
};

boot();
})();
