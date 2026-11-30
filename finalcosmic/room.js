import * as C from "./core.js";
const $ = (id) => document.getElementById(id);
const KEY = "cosmic-room";
let room = JSON.parse(localStorage.getItem(KEY) || "null");
let store, clock, tab = 0, lastStage = "", lastSeq = null, ns = null;
const gl = C.groupLabel;

/* ---------- Mode preview dari admin: room.html#preview/MTK_SD/pos3 ---------- */
if (location.hash.startsWith("#preview/")) {
  const [, k, slot] = location.hash.split("/");
  $("picker").className = "h-full grid place-items-center bg-slate-200";
  $("picker").innerHTML = "<div class='text-slate-600 text-2xl'>Memuat…</div>";
  C.ensureAuth().then(() => C.onSnapshot(C.refs.questions(), (s) => {
    const u = s.data()?.[k]?.[slot];
    $("picker").innerHTML = u ? `<div class="h-full w-full p-4"><div class="h-full w-full bg-white rounded-2xl flex items-center justify-center p-2"><img src="${u}" class="max-h-full max-w-full object-contain"></div></div>` : "<div class='text-slate-600 text-2xl'>Soal belum diunggah</div>";
  }));
} else showPicker();

function showPicker(step = 0) {
  const btn = "rounded-2xl bg-slate-800 hover:bg-emerald-600 text-white font-extrabold text-3xl py-6 px-4";
  let h = "";
  if (step === 0 && room) {
    const name = room.type === "station" ? room.id : "BASECAMP " + room.subject;
    h = `<h1 class="text-3xl font-black">Ruangan tersimpan: ${name}</h1>
         <button id="resume" class="${btn} w-full mt-6 !bg-emerald-600">MASUK LAYAR: ${name}</button>
         <button id="change" class="mt-4 text-slate-400 underline">Ganti ruangan</button>`;
  } else if (step === 2) {
    h = `<h1 class="text-3xl font-black">Pilih Basecamp</h1><div class="grid grid-cols-2 gap-4 mt-6">${C.SUBJECTS.map((s) => `<button data-b="${s}" class="${btn}">${s}</button>`).join("")}</div>`;
  } else {
    h = `<h1 class="text-3xl font-black">Pilih Ruangan Ini</h1>
      <div class="grid grid-cols-4 gap-4 mt-6">${["P1","P2","P3","P4","P5","P6","P7","P8","P9","P10","J1","J2"].map((r) => `<button data-r="${r}" class="${btn}">${r}</button>`).join("")}
      <button data-bc="1" class="${btn} col-span-4 !bg-indigo-700">BASECAMP (Ronde 2)</button></div>`;
  }
  $("picker").innerHTML = `<div class="max-w-3xl w-full text-center">${h}</div>`;
  $("picker").onclick = (e) => {
    const t = e.target.closest("button"); if (!t) return;
    if (t.id === "resume") return enter(room);
    if (t.id === "change") return showPicker(1);
    if (t.dataset.r) return enter({ type: "station", id: t.dataset.r });
    if (t.dataset.bc) return showPicker(2);
    if (t.dataset.b) return enter({ type: "basecamp", subject: t.dataset.b });
  };
}

async function enter(r) {
  room = r; localStorage.setItem(KEY, JSON.stringify(r));
  C.unlockAudio(); try { await document.documentElement.requestFullscreen(); } catch {}
  $("picker").classList.add("hidden"); $("kiosk").classList.remove("hidden");
  let n = 0; $("unlock").onclick = () => { if (++n >= 3) { localStorage.removeItem(KEY); location.reload(); } setTimeout(() => (n = 0), 1500); };
  clock = C.startClock(); await C.ensureAuth();
  store = C.watchEvent(onChange); wake(); beat(); setInterval(beat, 5000); setInterval(tick, 200);
  document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && wake());
}

/* ---------- Wake lock, heartbeat, audio, preload ---------- */
async function wake() {
  try { if ("wakeLock" in navigator) await navigator.wakeLock.request("screen"); } catch {}
  try { if (window.NoSleep) { ns ??= new NoSleep(); ns.enable(); } } catch {}
}
async function beat() {
  const id = room.type === "station" ? room.id : "B-" + C.subjectKey(room.subject);
  let battery = null, charging = null;
  try { const b = await navigator.getBattery(); battery = Math.round(b.level * 100); charging = b.charging; } catch {}
  const network = navigator.onLine ? (navigator.connection?.effectiveType || "online") : "offline";
  C.setDoc(C.refs.room(id), { lastSeen: C.serverTimestamp(), battery, charging, network }, { merge: true }).catch(() => {});
}
const cache = new Map();
function preload() {
  const q = store.questions; if (!q) return;
  const urls = room.type === "station"
    ? (C.isRest(room.id) ? [] : C.SUBJECTS.map((s) => C.questionUrl(q, s, "pos" + C.postNo(room.id))))
    : [1, 2, 3].map((n) => C.questionUrl(q, room.subject, "essay" + n));
  urls.filter(Boolean).forEach((u) => { if (!cache.has(u)) { const i = new Image(); i.src = u; i.decode?.().catch(() => {}); cache.set(u, i); } });
}
function onChange(key) {
  if (key === "questions") preload();
  if (key === "audio" && store.audio) {
    if (lastSeq === null) lastSeq = store.audio.seq;
    else if (store.audio.seq > lastSeq) { lastSeq = store.audio.seq; if ((store.settings?.audioTarget ?? "both") !== "master") C.chime(store.audio.type); }
  }
}
window.setTab = (i) => { tab = i; };

/* ---------- Tampilan ---------- */
const big = (icon, title, sub = "") => `<div class="m-auto text-center px-10"><div class="text-[9vw] leading-none">${icon}</div><div class="mt-4 text-[5.5vw] font-black leading-tight">${title}</div><div class="mt-4 text-[2.8vw] font-semibold opacity-90">${sub}</div></div>`;
const canvas = (inner) => `<div class="h-full w-full bg-white rounded-3xl shadow-inner flex items-center justify-center p-2 text-slate-800">${inner}</div>`;
const img = (u, alt) => u ? `<img src="${u}" class="max-h-full max-w-full object-contain">` : `<div class="text-[3vw] text-slate-500 text-center p-6">Soal belum diunggah<br>(${alt})</div>`;

function view(s, P, ph) {
  const k = ph.kind, r = C.phaseRotation(ph), st = room.type === "station" ? room.id : null;
  const dark = "bg-slate-800 text-white", move = "bg-gradient-to-br from-indigo-700 to-blue-600 text-white";
  if (s.status === "idle" && s.phaseIndex === 0) return [dark, big("⏳", "MENUNGGU ACARA DIMULAI", "Mohon tunggu arahan panitia.")];
  if (k === "intro") return [dark, big("📣", "PENGARAHAN", "Dengarkan arahan dari panitia dengan baik.")];
  if (k === "closing") return [dark, big("🎉", "PENUTUPAN", "Terima kasih sudah berpartisipasi di COSMIC!")];
  if (k === "transition") return [move, big("🚶", "TRANSISI RONDE 2", st ? "Silakan menuju BASECAMP mata lomba masing-masing. Bawa semua perlengkapanmu." : `Peserta ${room.subject}, silakan masuk dan duduk dengan tenang.`)];
  if (k === "round2") {
    if (st) return [dark, big("📝", "RONDE 2 SEDANG BERLANGSUNG", "Soal uraian dikerjakan di Basecamp.")];
    const q = store.questions, u = [1, 2, 3].map((n) => C.questionUrl(q, room.subject, "essay" + n));
    const tabs = ["URAIAN 1", "URAIAN 2", "URAIAN 3", "SEMUA"].map((t, i) => `<button onclick="setTab(${i})" class="px-6 py-2 rounded-xl text-[2vw] font-extrabold ${tab === i ? "bg-sky-500 text-slate-950" : "bg-slate-700 text-white"}">${t}</button>`).join("");
    const body = tab < 3 ? canvas(img(u[tab], "Uraian " + (tab + 1))) : `<div class="h-full w-full grid grid-cols-3 gap-3">${u.map((x, i) => `<div class="bg-white rounded-2xl flex items-center justify-center p-1 min-h-0">${img(x, "Uraian " + (i + 1))}</div>`).join("")}</div>`;
    return ["bg-slate-200 p-4 flex-col gap-3", `<div class="flex gap-3 justify-center">${tabs}</div><div class="flex-1 min-h-0">${body}</div>`];
  }
  if (!st) return [dark, big("🏕️", "RONDE 1 SEDANG BERLANGSUNG", `Basecamp ${room.subject} dipakai pada Ronde 2.`)];
  if (k === "initialMove") { const g = C.groupAt(st, 1); return [move, big("🚶", "PINDAH POS AWAL", `${gl(g)}, silakan menuju ke ruangan ini: <b>${C.stationName(st)} (Lantai ${C.floorOf(st)})</b>`)]; }
  if (k === "work") {
    const g = C.groupAt(st, r);
    if (C.isRest(st)) return ["bg-gradient-to-br from-sky-300 to-teal-400 text-teal-950", big("🌿", "SESI JEDA", "Istirahat sejenak. Dilarang mendiskusikan soal.")];
    return ["bg-slate-200 p-4", canvas(img(C.questionUrl(store.questions, g.subject, "pos" + C.postNo(st)), `${g.subject} Pos ${C.postNo(st)}`))];
  }
  const i = C.roomInfo(st, r);
  const dest = i.next ? `${C.stationName(i.next)} (Lantai ${i.nextFloor})` : `BASECAMP ${i.group.subject}`;
  return [move, `<div class="m-auto text-center px-10">
    <div class="text-[5.5vw] font-black">WAKTUNYA PINDAH POS! <span class="arrow">➜</span></div>
    <div class="mt-6 text-[3vw] font-semibold">Silakan menuju ke:</div>
    <div class="text-[7vw] font-black leading-tight text-amber-300">${dest}</div>
    <div class="mt-8 text-[2.6vw] font-semibold bg-white/15 rounded-2xl px-6 py-3 inline-block">Grup Berikutnya yang Masuk: <b>${i.arriving ? gl(i.arriving) : "— (tidak ada)"}</b></div></div>`];
}

function tick() {
  const s = store.state, P = store.phases, el = $("stage");
  if (!s || !P) { el.innerHTML = big("🔌", "MENYAMBUNGKAN…"); return; }
  const ph = P[s.phaseIndex], rem = C.remaining(s, P, clock.now()), r = C.phaseRotation(ph);
  const st = room.type === "station" ? room.id : null;
  $("hTitle").textContent = st ? `${C.isRest(st) ? C.stationName(st).split(" (")[0] : C.stationName(st)} • LANTAI ${C.floorOf(st)}` : `BASECAMP ${room.subject}`;
  const g = st && r && (ph.kind === "work" || ph.kind === "move" || ph.kind === "initialMove") ? C.groupAt(st, r) : null;
  $("hGroup").textContent = g ? gl(g) : room.type === "basecamp" ? room.subject : ph.label.split(":")[0].replace(/RONDE 1 • PUTARAN \d+/, "RONDE 1");
  $("hRot").textContent = ph.rotation ? `Putaran ${ph.rotation} / ${C.ROTATIONS}` : "";
  const t = C.toneOf(rem), run = s.status === "running";
  $("hTimer").textContent = C.mmss(rem);
  $("hTimer").className = `text-[9vw] font-black tabular-nums leading-none ${t === "red" ? "text-red-500" : t === "amber" ? "text-amber-400" : "text-emerald-400"} ${t === "red" && run ? "animate-pulse" : ""}`;
  $("freeze").classList.toggle("hidden", s.status !== "frozen");
  const [cls, html] = view(s, P, ph), sig = cls + html;
  if (sig !== lastStage) { lastStage = sig; el.className = "flex-1 min-h-0 flex " + cls; el.innerHTML = html; }
}
