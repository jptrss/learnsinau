export const firebaseConfig = {
  apiKey: "AIzaSyBS1ov6wCHZASCNbC0Mhextuorkew3NjyE",
  authDomain: "learnsinau.firebaseapp.com",
  projectId: "learnsinau",
  appId: "1:683638642858:web:02731f94ebcc73741c18d3"
};
export const ADMIN_EMAIL = 'jupiter@gmail.com';
export const BASE = 'https://www.gstatic.com/firebasejs/10.12.2/firebase-';
export function parseBank(text) {
  const data = JSON.parse(text), list = Array.isArray(data) ? data : data.questions;
  if (!list?.length) throw Error('Daftar soal kosong.');
  return list.map((q, i) => {
    const opts = Array.isArray(q.options) ? q.options.map((t, j) => [String.fromCharCode(65 + j), t])
      : Object.entries(q.options || {}).sort((a, b) => a[0].localeCompare(b[0]));
    const ans = String(q.correctAnswer || '').trim().toUpperCase();
    if (!q.section || !q.phase || !q.question || opts.length < 2 || !opts.some(o => o[0] === ans))
      throw Error(`Soal ke-${i + 1}: periksa section, phase, question, options, dan correctAnswer.`);
    return { ...q, id: i, opts, ans };
  });
}
