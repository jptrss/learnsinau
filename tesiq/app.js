import { firebaseConfig, ADMIN_EMAIL, BASE, parseBank } from './config.js';
const USE_FB = true;
const folder = location.pathname.replace(/\/(index|[^\/]*\.html)?$/, '');
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
let packs = [], results = {}, banks = {}, openId = null, stops = [], user = null, exam = null, fb = null;

const store = {
  get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} }
};
let timer;
function toast(msg) {
  $('toast').textContent = msg; $('toast').hidden = false;
  clearTimeout(timer); timer = setTimeout(() => $('toast').hidden = true, 6000);
}
function ask(text, action) {
  $('dlgText').textContent = text;
  $('yes').onclick = () => { $('dlg').close(); action(); };
  $('dlg').showModal();
}
$('no').onclick = () => $('dlg').close();
function show(view) {
  for (const v of ['login','dash','exam']) $(v).hidden = v !== view;
  $('userbar').hidden = !user;
  scrollTo(0, 0);
}


const uniq = a => [...new Set(a)];
const cellKey = (p, s) => p + '|' + s;
const avg = v => v.length ? Math.round(v.reduce((a, b) => a + b, 0) / v.length) : 0;
const doc = (...p) => fb.fs.doc(fb.db, ...p), col = (...p) => fb.fs.collection(fb.db, ...p);

async function loadBank(p) {
  if (banks[p.id]?.at === p.updatedAt) return;
  const snap = await fb.fs.getDocs(col('packages', p.id, 'chunks'));
  const qs = parseBank(snap.docs.sort((a, b) => a.id - b.id).map(d => d.data().text).join(''));
  banks[p.id] = { at: p.updatedAt, qs, phases: uniq(qs.map(q => q.phase)), sections: uniq(qs.map(q => q.section)), keys: uniq(qs.map(q => cellKey(q.phase, q.section))) };
  if (p.id === 'paket-1') await migrate(banks[p.id]);
}
// Nilai versi lama menjadi Percobaan 1 pada Paket 1
async function migrate(b) {
  const ref = doc('users', user.uid, 'results', 'paket-1');
  if ((await fb.fs.getDoc(ref)).exists()) return;
  const old = {};
  (await fb.fs.getDocs(col('users', user.uid, 'scores'))).forEach(d => {
    const [i, j] = d.id.split('_');
    old[cellKey(b.phases[i], b.sections[j])] = d.data().score;
  });
  if (Object.keys(old).length) await fb.fs.setDoc(ref, { attempts: { 1: old } });
}
function attempt(pid) {
  const all = results[pid]?.attempts || {}, keys = banks[pid].keys;
  let n = 1;
  while (keys.every(k => all[n]?.[k] != null)) n++;
  return { n, all, now: all[n] || {} };
}
function matrix(pid) {
  const b = banks[pid], { n, all, now } = attempt(pid);
  const filled = b.keys.filter(k => now[k] != null).length;
  const rows = b.phases.map(p => `<tr><th><button data-p="${esc(p)}">${esc(p)}</button></th>` + b.sections.map(s => {
    const k = cellKey(p, s), v = now[k];
    if (!b.keys.includes(k)) return '<td></td>';
    return `<td><button data-p="${esc(p)}" data-s="${esc(s)}" ${v != null ? 'disabled style="opacity:1"' : ''}>${v != null ? `<span class="stamp ${v >= 80 ? 'hi' : v >= 60 ? 'mid' : 'lo'}">${v}</span>` : '<span class="empty">Belum Diisi</span>'}</button></td>`;
  }).join('') + '</tr>').join('');
  const past = Array.from({ length: n - 1 }, (_, i) => `<li>Percobaan ${i + 1}: rata-rata <b>${avg(b.keys.map(k => all[i + 1][k]))}</b></li>`).join('');
  return `<h3>Percobaan ${n}</h3><p class="mono">${filled} / ${b.keys.length} kotak terisi, rata-rata ${filled ? avg(Object.values(now)) : '-'}</p>
    <div class="meter"><i style="width:${filled / b.keys.length * 100}%"></i></div>
    <div class="scroll"><table class="matrix"><tr><th>Fase</th>${b.sections.map(s => `<th>${esc(s)}</th>`).join('')}</tr>${rows}</table></div>
    ${past ? `<h3>Riwayat</h3><ul>${past}</ul>` : ''}`;
}
function renderDash() {
  if (!user) return;
  const hour = new Date().getHours();
  const greet = hour < 11 ? 'pagi' : hour < 15 ? 'siang' : hour < 18 ? 'sore' : 'malam';
  $('dash').innerHTML = `<section class="sheet hello"><h2>Selamat ${greet}, ${esc(user.label.split('@')[0])}!</h2><p>Kerjakan satu kotak demi satu kotak. Teliti dulu, baru kumpulkan.</p></section>` +
    (packs.map(p => `<section class="sheet ${p.unlocked ? '' : 'locked'}" data-id="${esc(p.id)}">
      <div class="row" style="justify-content:space-between"><h2>${esc(p.title)}</h2>
      ${p.unlocked ? `<button data-open>${openId === p.id ? 'Tutup' : 'Buka paket'}</button>` : '<span>🔒 Terkunci, menunggu admin</span>'}</div>
      ${p.unlocked && openId === p.id && banks[p.id] ? matrix(p.id) : ''}</section>`).join('') || '<section class="sheet">Belum ada paket soal.</section>');
}
async function refresh() {
  const p = packs.find(x => x.id === openId && x.unlocked);
  try { if (p) await loadBank(p); } catch (e) { toast('Paket gagal dimuat: ' + e.message); }
  if (!exam) renderDash();
}
$('dash').onclick = async e => {
  const b = e.target.closest('button');
  if (!b) return;
  const pid = b.closest('[data-id]').dataset.id;
  if ('open' in b.dataset) { openId = openId === pid ? null : pid; return refresh(); }
  const { p, s } = b.dataset, { n, now } = attempt(pid);
  const qs = banks[pid].qs.filter(q => q.phase === p && (!s || q.section === s) && now[cellKey(q.phase, q.section)] == null);
  if (!qs.length) return toast('Fase ini sudah selesai pada percobaan ini.');
  exam = { pid, n, title: `Percobaan ${n}, ${p}${s ? ', ' + s : ''}`, qs, ans: {}, i: 0, done: false };
  show('exam'); renderExam();
  report('Mulai ujian: ' + packs.find(x => x.id === pid).title + ', ' + exam.title);
};
// [[a b;c d]] digambar sebagai kotak berisi petak; titik (.) = petak kosong
const art = s => esc(s).replace(/\[\[(.*?)\]\]/g, (_, body) => {
  const rows = body.split(';').map(r => r.split(' '));
  return `<span class="art" style="--c:${rows[0].length}">${rows.flat().map(c => `<i>${c === '.' ? '&nbsp;' : c}</i>`).join('')}</span>`;
});
function question(q, n) {
  const a = exam.ans[q.id];
  return `<div class="mono">Soal ${n + 1} dari ${exam.qs.length} (${esc(q.section)})${exam.done && !a ? ' Tidak dijawab.' : ''}</div><div class="q">${art(q.question)}</div>` +
    q.opts.map(([k, t]) => {
      const cls = exam.done ? (k === q.ans ? 'right' : k === a ? 'wrong' : '') : k === a ? 'sel' : '';
      const note = !exam.done ? '' : k === q.ans ? (k === a ? ' (Jawaban Anda, benar)' : ' (Kunci jawaban)') : k === a ? ' (Jawaban Anda, salah)' : '';
      return `<button class="opt ${cls}" data-a="${k}" aria-pressed="${k === a}" ${exam.done ? 'disabled' : ''}><span class="bub">${k}</span><span>${art(t)}<b>${note}</b></span></button>`;
    }).join('') +
    (exam.done && q.explanation ? `<div class="explain"><b>Pembahasan</b>\n${art(q.explanation)}</div>` : '');
}
function renderExam() {
  const { qs, i, done, ans, title } = exam;
  let html = `<div class="row"><button id="back">Kembali ke Dasbor</button></div><h2 style="margin-top:16px">${esc(title)}</h2>`;
  if (done) {
    html += `<p>Nilai: <b class="mono">${exam.score}</b> (${exam.correct} benar dari ${qs.length} soal)</p>` +
      qs.map((q, n) => `<hr>${question(q, n)}`).join('');
  } else {
    html += question(qs[i], i) +
      `<div class="row"><button id="prev" ${i ? '' : 'disabled'}>Sebelumnya</button><button id="next" ${i < qs.length - 1 ? '' : 'disabled'}>Berikutnya</button></div>` +
      '<div class="nav">' + qs.map((q, n) => `<button data-n="${n}" class="${ans[q.id] ? 'done' : ''} ${n === i ? 'now' : ''}">${n + 1}</button>`).join('') + '</div>' +
      '<button class="primary" id="submit">Selesai &amp; Kumpulkan</button>';
  }
  $('exam').innerHTML = html;
}
$('exam').onclick = e => {
  const b = e.target.closest('button');
  if (!b || !exam) return;
  const leave = () => { exam = null; renderDash(); show('dash'); };
  if (b.id === 'back') {
    return exam.done || !Object.keys(exam.ans).length ? leave() : ask('Jawaban belum dikumpulkan dan akan hilang. Tetap keluar?', leave);
  }
  if (b.id === 'submit') {
    const empty = exam.qs.filter(q => !exam.ans[q.id]).length;
    return ask(empty ? `Masih ada ${empty} soal kosong. Kumpulkan sekarang? Setelah kamu mengumpulkan, kamu tidak bisa lagi mengerjakan soal ini kecuali menyelesaikan semua soal yang ada di paket ini.` : 'Kumpulkan jawaban sekarang? Setelah kamu mengumpulkan, kamu tidak bisa lagi mengerjakan soal ini kecuali menyelesaikan semua soal yang ada di paket ini.', submit);
  }
  if (b.dataset.a) exam.ans[exam.qs[exam.i].id] = b.dataset.a;
  if (b.dataset.n) exam.i = +b.dataset.n;
  if (b.id === 'prev') exam.i--;
  if (b.id === 'next') exam.i++;
  renderExam();
};
function submit() {
  const groups = {};
  exam.correct = 0;
  for (const q of exam.qs) {
    const g = groups[cellKey(q.phase, q.section)] ||= { ok: 0, n: 0 };
    const ok = exam.ans[q.id] === q.ans;
    g.n++; g.ok += ok; exam.correct += ok;
  }
  exam.score = Math.round(exam.correct / exam.qs.length * 100);
  exam.done = true;
  const fresh = Object.fromEntries(Object.entries(groups).map(([k, g]) => [k, Math.round(g.ok / g.n * 100)]));
  fb.fs.setDoc(doc('users', user.uid, 'results', exam.pid), { attempts: { [exam.n]: fresh } }, { merge: true })
    .catch(() => toast('Nilai gagal disimpan ke server.'));
  report(`Mengumpulkan ${exam.title}, nilai ${exam.score}`);
  renderExam(); scrollTo(0, 0);
}
addEventListener('beforeunload', e => { if (exam && !exam.done) e.preventDefault(); });

function enter(u) {
  user = u; exam = null; unwatch();
  stops.forEach(f => f()); stops = []; packs = []; results = {}; banks = {}; openId = null;
  if (!u) return show('login');
  const admin = u.email === ADMIN_EMAIL;
  $('who').textContent = u.label;
  $('adminLink').hidden = !admin; $('focusBtn').hidden = admin;
  $('adminLink').href = folder + '/admin.html';
  renderDash(); show('dash');
  if (!admin) watch(u);
  const fail = () => toast('Data gagal dimuat. Periksa aturan Firestore.');
  stops = [
    fb.fs.onSnapshot(col('users', u.uid, 'results'), s => { results = Object.fromEntries(s.docs.map(d => [d.id, d.data()])); if (!exam) renderDash(); }, fail),
    fb.fs.onSnapshot(fb.fs.query(col('packages'), fb.fs.orderBy('order')), s => { packs = s.docs.map(d => ({ id: d.id, ...d.data() })); refresh(); }, fail)
  ];
}
$('logout').onclick = () => {
  const out = () => {
    $('kamus').hidden = true;
    if (fb) return fb.auth.signOut(fb.a);
    store.set('ljk:user', null); enter(null);
  };
  const go = () => exam && !exam.done ? ask('Ujian belum dikumpulkan. Tetap keluar?', out) : out();
  focus.on || focus.locked ? toast('Mode Fokus aktif. Minta admin mematikannya sebelum keluar.') : go();
};

async function init() {
  if (!USE_FB) {
    $('modeNote').textContent = 'Mode lokal: nilai hanya disimpan di peramban ini. Masukkan nama Anda.';
    for (const id of ['email','pass','signup','google']) $(id).hidden = true;
    $('loginForm').onsubmit = e => {
      e.preventDefault();
      const n = $('name').value.trim();
      if (!n) return toast('Isi nama peserta.');
      const u = { uid: 'local-' + n.toLowerCase(), label: n };
      store.set('ljk:user', u); enter(u);
    };
    return enter(store.get('ljk:user'));
  }
  $('name').hidden = true;
  $('modeNote').textContent = 'Masuk agar nilai tersinkron di semua perangkat.';
  $('loginForm').onsubmit = e => e.preventDefault();
  show('login');
  try {
    const base = BASE;
    const [app, auth, fs] = await Promise.all(['app','auth','firestore'].map(m => import(base + m + '.js')));
    const inst = app.initializeApp(firebaseConfig);
    fb = { auth, fs, a: auth.getAuth(inst), db: fs.getFirestore(inst) };
  } catch { return toast('Firebase gagal dimuat. Periksa koneksi dan konfigurasi, lalu muat ulang.'); }
  const run = p => p.catch(e => toast('Gagal masuk: ' + e.code));
  const withPass = fn => {
    const m = $('email').value.trim(), p = $('pass').value;
    if (!m || p.length < 6) return toast('Isi email dan kata sandi (min. 6 karakter).');
    run(fn(fb.a, m, p));
  };
  $('loginForm').onsubmit = e => { e.preventDefault(); withPass(fb.auth.signInWithEmailAndPassword); };
  $('signup').onclick = () => withPass(fb.auth.createUserWithEmailAndPassword);
  $('google').onclick = () => run(fb.auth.signInWithPopup(fb.a, new fb.auth.GoogleAuthProvider()));
  fb.auth.onAuthStateChanged(fb.a, u => enter(u && { uid: u.uid, label: u.displayName || u.email, email: u.email }));
}
/* ============ MODE FOKUS (kunci hanya bisa dibuka admin) ============ */
const focus = { on: false, locked: false, waiting: false, grace: 0, seq: 0 };
let unsub = null;
const userRef = () => fb.fs.doc(fb.db, 'users', user.uid);
const lockKey = () => 'ljk:lock:' + user.uid;
const goFull = () => {
  focus.grace = Date.now() + 1200;
  document.documentElement.requestFullscreen?.().catch(() => {});
};
function report(text, extra = {}) {
  if (!fb || !user || user.email === ADMIN_EMAIL) return;
  const at = Date.now();
  fb.fs.setDoc(userRef(), { email: user.email, name: user.label, activity: text, at, ...extra }, { merge: true })
    .catch(() => toast('Gagal mengirim aktivitas ke server.'));
  fb.fs.addDoc(fb.fs.collection(userRef(), 'activities'), { text, at }).catch(() => {});
}
function ui() {
  $('focusBtn').textContent = focus.on ? 'Mode Fokus Aktif' : 'Mode Fokus';
  $('focusBtn').disabled = focus.on;
  $('kTab').hidden = focus.on;
}
function dialog() {
  if (!focus.locked && !focus.waiting) return $('lock').close();
  $('lockTitle').textContent = focus.locked ? 'Layar Terblokir' : 'Kunci Dibuka';
  $('lockMsg').textContent = focus.locked ? 'Hubungi admin. Hanya admin yang dapat membuka kunci.' : 'Admin telah membuka layar Anda.';
  $('resume').hidden = focus.locked;
  if (!$('lock').open) $('lock').showModal();
}
function lockScreen(reason) {
  if (!focus.on || focus.locked || focus.waiting || Date.now() < focus.grace) return;
  focus.locked = true;
  store.set(lockKey(), { seq: focus.seq });
  dialog();
  report('Terkunci: ' + reason, { focus: true, locked: true });
}
function apply(d) {
  const was = focus.locked || focus.waiting;
  focus.seq = d.unlockSeq || 0;
  focus.on = !!d.focus;
  focus.locked = !!d.locked;
  focus.waiting = !d.locked && !!d.focus && was;
  store.set(lockKey(), d.locked ? { seq: focus.seq } : null);
  if (!focus.on && !focus.locked && document.fullscreenElement) document.exitFullscreen().catch(() => {});
  ui(); dialog();
}
function unwatch() {
  unsub?.(); unsub = null;
  Object.assign(focus, { on: false, locked: false, waiting: false, seq: 0 });
  ui(); dialog();
}
async function watch(u) {
  const local = store.get(lockKey());
  if (local) { focus.on = focus.locked = true; ui(); dialog(); }
  try {
    const d = (await fb.fs.getDoc(userRef())).data() || {};
    if (user !== u) return;
    const pending = local && !((d.unlockSeq || 0) > local.seq);
    const relock = !d.locked && (pending || (d.focus && !local));
    apply(d);
    report('Membuka aplikasi');
    unsub = fb.fs.onSnapshot(userRef(), s => apply(s.data() || {}));
    if (relock) { focus.on = true; focus.waiting = false; focus.grace = 0; lockScreen('halaman dimuat ulang saat Mode Fokus'); }
  } catch { toast('Status akun gagal dimuat. Periksa koneksi dan aturan Firestore, lalu muat ulang.'); }
}
$('resume').onclick = () => { goFull(); focus.waiting = false; dialog(); };
$('lock').oncancel = e => e.preventDefault();
$('lock').onclose = () => { if (focus.locked || focus.waiting) dialog(); };
$('focusBtn').onclick = () => ask('Aktifkan Mode Fokus? Hanya admin yang bisa mematikannya. Keluar dari layar penuh, ganti tab, atau ganti aplikasi akan memblokir layar.', () => {
  focus.on = true; goFull(); ui();
  report('Mode Fokus diaktifkan', { focus: true });
});
document.addEventListener('visibilitychange', () => { if (document.hidden) { focus.grace = 0; lockScreen('ganti tab atau aplikasi'); } });
document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement) { focus.grace = 0; lockScreen('keluar dari layar penuh'); } });
setInterval(() => { if (!document.hasFocus()) lockScreen('jendela tidak aktif'); }, 500);
addEventListener('beforeunload', e => { if (focus.on) e.preventDefault(); });

/* ============ KAMUS ============ */
$('kamusBtn').onclick = () => {
  if (!$('kFrame').src) $('kFrame').src = 'https://kbbi.web.id';
  $('kamus').hidden = !$('kamus').hidden;
};
$('kClose').onclick = () => $('kamus').hidden = true;
$('kBig').onclick = () => $('kBig').textContent = $('kamus').classList.toggle('big') ? 'Perkecil' : 'Perbesar';

init();
