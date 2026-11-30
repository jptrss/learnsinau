// COSMIC core: Firebase, rotasi, jadwal, timer, jam server, audio
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import { getAuth, signInAnonymously, signInWithEmailAndPassword, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import { getFirestore, doc, getDoc, getDocFromServer, setDoc, onSnapshot, collection, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { getStorage, ref as sref, uploadBytesResumable, getDownloadURL } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-storage.js";
import { firebaseConfig, ADMIN_EMAIL } from "./firebase-config.js";

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app), db = getFirestore(app), storage = getStorage(app);
export { onAuthStateChanged, onSnapshot, collection, setDoc, serverTimestamp, sref, uploadBytesResumable, getDownloadURL };

/* ---------- Rotasi ---------- */
export const SUBJECTS = ["MTK SD", "MTK SMP", "IPA SD", "IPA SMP", "IPS SD", "IPS SMP"];
export const TRACK = ["P1","P2","P3","P4","P5","J1","P6","P7","P8","P9","P10","J2"];
export const ROTATIONS = 12;
export const GROUPS = [
  ["MTK SD","A","P1"],["MTK SMP","A","P2"],["IPA SD","A","P3"],["IPA SMP","A","P4"],["IPS SD","A","P5"],["IPS SMP","A","J1"],
  ["MTK SD","B","P6"],["MTK SMP","B","P7"],["IPA SD","B","P8"],["IPA SMP","B","P9"],["IPS SD","B","P10"],["IPS SMP","B","J2"],
].map(([subject, team, start]) => ({ id: `${subject} ${team}`, subject, team, start }));
const idx = (s) => TRACK.indexOf(s);
export const isRest = (s) => s === "J1" || s === "J2";
export const floorOf = (s) => (["J1","P1","P2","P3","P4","P5"].includes(s) ? 2 : 3);
export const postNo = (s) => (isRest(s) ? null : +s.slice(1));
export const stationName = (s) => s === "J1" ? "RUANG JEDA 1 (Tangga Selatan)" : s === "J2" ? "RUANG JEDA 2 (Tangga Utara)" : `POS ${postNo(s)}`;
export const groupLabel = (g) => `${g.subject} - GRUP ${g.team}`;
export const stationOf = (g, r) => TRACK[(idx(g.start) + r - 1) % 12];
export const groupAt = (s, r) => GROUPS.find((g) => stationOf(g, r) === s);
export function roomInfo(room, r) {
  const group = groupAt(room, r);
  const next = r >= ROTATIONS ? null : TRACK[(idx(room) + 1) % 12];
  const arriving = r >= ROTATIONS ? null : groupAt(TRACK[(idx(room) + 11) % 12], r);
  return { group, next, nextFloor: next ? floorOf(next) : null, arriving };
}
export const subjectKey = (s) => s.replace(" ", "_");
export const questionUrl = (q, subject, slot) => q?.[subjectKey(subject)]?.[slot] ?? null;

/* ---------- Jadwal ---------- */
export const DEFAULTS = { intro: 900, initialMove: 180, work: 240, move: 90, transition: 360, round2: 1800, closing: 600 };
export function buildSchedule(d = DEFAULTS) {
  const p = [
    { id: "intro", kind: "intro", label: "PENGARAHAN", durationSec: d.intro },
    { id: "initial-move", kind: "initialMove", label: "PINDAH POS AWAL", durationSec: d.initialMove },
  ];
  for (let r = 1; r <= ROTATIONS; r++) {
    p.push({ id: `r${r}-work`, kind: "work", label: `RONDE 1 • PUTARAN ${r}: PENGERJAAN SOAL`, durationSec: d.work, rotation: r });
    p.push({ id: `r${r}-move`, kind: "move", label: `RONDE 1 • PUTARAN ${r}: PINDAH POS`, durationSec: d.move, rotation: r });
  }
  p.push({ id: "transition", kind: "transition", label: "TRANSISI RONDE 2", durationSec: d.transition },
         { id: "round2", kind: "round2", label: "RONDE 2: SOAL URAIAN", durationSec: d.round2 },
         { id: "closing", kind: "closing", label: "PENUTUPAN", durationSec: d.closing });
  return p;
}
export const phaseRotation = (ph) => ph?.rotation ?? (ph?.kind === "initialMove" || ph?.kind === "intro" ? 1 : null);
export function stepIndex(P, from, dir) {
  for (let i = from + dir; i >= 0 && i < P.length; i += dir) if (!P[i].skipped) return i;
  return from;
}

/* ---------- Timer (semua waktu = ms waktu server) ---------- */
export const initialState = () => ({ status: "idle", phaseIndex: 0, phaseEndTime: null, remainingMs: null, autoAdvance: true });
export function remaining(s, P, now) {
  if (s.status === "running" && s.phaseEndTime != null) return Math.max(0, s.phaseEndTime - now);
  if (s.remainingMs != null) return Math.max(0, s.remainingMs);
  return (P[s.phaseIndex]?.durationSec ?? 0) * 1000;
}
export const begin = (s, P, i, now) => ({ ...s, status: "running", phaseIndex: i, phaseEndTime: now + P[i].durationSec * 1000, remainingMs: null });
export const start = (s, P, now) => begin(s, P, s.phaseIndex, now);
export const pause = (s, P, now) => s.status !== "running" ? s : { ...s, status: "paused", remainingMs: remaining(s, P, now), phaseEndTime: null };
export const freeze = (s, P, now) => s.status !== "running" ? s : { ...pause(s, P, now), status: "frozen" };
export const resume = (s, P, now) => s.status === "running" || s.remainingMs == null ? s : { ...s, status: "running", phaseEndTime: now + s.remainingMs, remainingMs: null };
const goto = (s, P, i, now) => s.status === "running" ? begin(s, P, i, now) : { ...s, phaseIndex: i, phaseEndTime: null, remainingMs: P[i].durationSec * 1000 };
export function next(s, P, now) {
  const i = stepIndex(P, s.phaseIndex, 1);
  return i === s.phaseIndex ? { ...s, status: "idle", phaseEndTime: null, remainingMs: 0 } : goto(s, P, i, now);
}
export const prev = (s, P, now) => goto(s, P, stepIndex(P, s.phaseIndex, -1), now);
export const jump = (s, P, i, now) => goto(s, P, i, now);
export function adjust(s, P, sec, now) {
  if (s.status === "running" && s.phaseEndTime != null) return { ...s, phaseEndTime: Math.max(now, s.phaseEndTime + sec * 1000) };
  return { ...s, remainingMs: Math.max(0, remaining(s, P, now) + sec * 1000) };
}
export const toneOf = (ms) => (ms <= 10000 ? "red" : ms <= 30000 ? "amber" : "green");
export const mmss = (ms) => { const s = Math.ceil(Math.max(0, ms) / 1000); return String(Math.floor(s / 60)).padStart(2, "0") + ":" + String(s % 60).padStart(2, "0"); };

/* ---------- Firestore ---------- */
export const refs = {
  state: () => doc(db, "event", "state"), schedule: () => doc(db, "event", "schedule"),
  settings: () => doc(db, "event", "settings"), audio: () => doc(db, "event", "audio"),
  questions: () => doc(db, "questions", "main"), room: (id) => doc(db, "rooms", id),
};
export async function ensureAuth() { return auth.currentUser || (await signInAnonymously(auth)).user; }
export const adminLogin = (pin) => signInWithEmailAndPassword(auth, ADMIN_EMAIL, pin);
export const isAdminUser = (u) => !!u?.providerData.some((p) => p.providerId === "password");
export const saveState = (s) => setDoc(refs.state(), { ...s, updatedAt: serverTimestamp() });
export const saveSchedule = (phases) => setDoc(refs.schedule(), { phases });
export const saveSettings = (s) => setDoc(refs.settings(), s);
export const sendCue = (type, prevSeq) => setDoc(refs.audio(), { seq: prevSeq + 1, type, at: Date.now() });
export async function seedEvent() {
  const put = async (ref, data) => { if (!(await getDoc(ref)).exists()) await setDoc(ref, data); };
  await put(refs.state(), initialState()); await put(refs.schedule(), { phases: buildSchedule() });
  await put(refs.settings(), { audioTarget: "both" }); await put(refs.audio(), { seq: 0, type: "start", at: 0 });
  await put(refs.questions(), {});
}
export function watchEvent(onChange) {
  const store = { state: null, phases: null, settings: null, audio: null, questions: null };
  const w = (key, ref, map = (v) => v) => onSnapshot(ref, (s) => { store[key] = map(s.exists() ? s.data() : null); onChange(key, store); }, (e) => console.error(key, e));
  w("state", refs.state()); w("phases", refs.schedule(), (v) => v?.phases ?? null);
  w("settings", refs.settings()); w("audio", refs.audio()); w("questions", refs.questions());
  return store;
}

/* ---------- Jam server ---------- */
export function startClock() {
  const c = { offset: 0, rtt: null, ready: false, now: () => Date.now() + c.offset };
  const measure = async () => {
    try {
      const u = await ensureAuth(); const ref = doc(db, "clock", u.uid); let best = null;
      for (let i = 0; i < 5; i++) {
        const t0 = Date.now(); await setDoc(ref, { t: serverTimestamp() }); const t1 = Date.now();
        const server = (await getDocFromServer(ref)).data().t.toMillis();
        const p = { off: server - (t0 + t1) / 2, rtt: t1 - t0 };
        if (!best || p.rtt < best.rtt) best = p;
      }
      c.offset = best.off; c.rtt = best.rtt; c.ready = true;
    } catch (e) { console.error("clock", e); }
  };
  measure(); setInterval(measure, 60000); return c;
}

/* ---------- Audio (Web Audio API) ---------- */
let ac;
export function unlockAudio() { ac ??= new (window.AudioContext || window.webkitAudioContext)(); ac.resume(); }
const tone = (f, t, d, v = 0.35, type = "sine") => {
  const o = ac.createOscillator(), g = ac.createGain(); o.type = type; o.frequency.value = f;
  g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.001, t + d);
  o.connect(g).connect(ac.destination); o.start(t); o.stop(t + d);
};
export function chime(type) {
  unlockAudio(); const t = ac.currentTime;
  if (type === "start") [523, 659, 784, 1047].forEach((f, i) => tone(f, t + i * 0.14, 0.5));
  else if (type === "warn30") { tone(880, t, 0.25, 0.4, "square"); tone(880, t + 0.35, 0.25, 0.4, "square"); }
  else if (type === "end") { tone(660, t, 1.6, 0.5, "triangle"); tone(990, t, 1.6, 0.3, "triangle"); tone(660, t + 0.9, 1.6, 0.5, "triangle"); }
  else for (let i = 0; i < 4; i++) tone(1200, t + i * 0.25, 0.15, 0.4, "square");
}
