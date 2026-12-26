// Liest den Text, den der Kurzbefehl aus Apple Health in die Zwischenablage legt.
// Zeilenformat:  art;Start;Wert            (steps, rhr, hrv, sys, dia, weight)
//                sleep;Start;Ende;Phase
//                workout;Start;Ende;Sportart
import { dayKey } from './scores.js';

const KINDS = ['steps', 'rhr', 'hrv', 'sys', 'dia', 'weight'];
export function num(s) {
  let t = String(s).replace(/[^\d.,-]/g, '');
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, ''); // 8.432 Schritte
  return t ? Number(t) : NaN;
}
const stageOf = (s) => {
  const v = s.toLowerCase();
  if (/bett|in ?bed/.test(v)) return null;
  if (/wach|awake/.test(v)) return 'awake';
  if (/rem/.test(v)) return 'REM';
  if (/tief|deep/.test(v)) return 'deep';
  return 'light'; // Kern / Core / Schlafend
};

/** Apple-Health-Namen (deutsch/englisch) auf die Sportarten der App abbilden. */
function sportName(raw = '') {
  const v = raw.toLowerCase();
  const map = [[/rad|cycl|bik/, 'Radfahren'], [/wander|hik/, 'Wandern'], [/geh|walk|spazier/, 'Gehen'], [/lauf|run/, 'Laufen'], [/schwimm|swim/, 'Schwimmen'], [/kraft|strength/, 'Krafttraining'], [/yoga/, 'Yoga']];
  return map.find(([re]) => re.test(v))?.[1] ?? (raw || 'Sonstiges');
}

export function parseHealth(text) {
  const out = { values: [], sleep: [], cuff: [], workouts: [], skipped: 0 };
  const bp = new Map();
  for (const line of text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)) {
    const [kind, a, b, c] = line.split(';').map((x) => x.trim());
    const time = new Date(a);
    if (kind === 'workout') {
      const end = new Date(b);
      if (Number.isNaN(+time) || !(end > time)) out.skipped++;
      else out.workouts.push({ time, end, sport: sportName(c), source: 'watch' });
      continue;
    }
    if (kind === 'sleep') {
      const end = new Date(b), stage = c && stageOf(c);
      if (Number.isNaN(+time) || !(end > time)) out.skipped++;
      else if (stage) out.sleep.push({ time, end, stage });
      continue;
    }
    const value = num(b ?? '');
    if (!KINDS.includes(kind) || Number.isNaN(+time) || !(value > 0)) { out.skipped++; continue; }
    if (kind === 'sys' || kind === 'dia') {
      const k = Math.floor(+time / 60000);
      bp.set(k, { ...bp.get(k), time, [kind]: value });
    } else out.values.push({ time, kind, value });
  }
  out.cuff = [...bp.values()].filter((r) => r.sys && r.dia);
  // Schritte je Quelle einzeln abfragen (am besten stundenweise): je Zeitabschnitt zählt
  // der höchste Wert, nie die Summe der Geräte. Danach werden die Abschnitte je Tag addiert.
  const slots = new Map();
  for (const v of out.values) {
    if (v.kind === 'steps') slots.set(+v.time, Math.max(v.value, slots.get(+v.time) ?? 0));
  }
  const days = new Map();
  for (const [t, value] of slots) {
    const time = new Date(new Date(t).setHours(0, 0, 0, 0));
    days.set(+time, { time, kind: 'steps', value: value + (days.get(+time)?.value ?? 0) });
  }
  out.values = [...out.values.filter((v) => v.kind !== 'steps'), ...days.values()];
  return out;
}

/** Minutengenaue Nächte aus Apple-Health-Segmenten, im selben Format wie die Band-Blöcke. */
export function healthSleepBlocks(segments) {
  const blocks = [];
  let block = null, minutes = new Map();
  const flush = () => {
    if (!block) return;
    const last = Math.max(...minutes.keys());
    block.stages = Array.from({ length: last + 1 }, (_, i) => ({ stage: minutes.get(i) || 'awake' }));
    blocks.push(block);
  };
  let end = 0;
  for (const s of [...segments].sort((x, y) => x.time - y.time)) {
    if (!block || +s.time - end > 3600000) { flush(); block = { time: s.time, stages: [] }; minutes = new Map(); }
    const from = Math.round((s.time - block.time) / 60000), to = Math.round((s.end - block.time) / 60000);
    for (let i = from; i < to; i++) minutes.set(i, s.stage); // Überlappungen zählen nur einmal
    end = Math.max(end, +s.end);
  }
  flush();
  return blocks;
}

/** Wert einer Art je Tag (letzter Eintrag des Tages gewinnt). */
export function perDay(values, kind) {
  const m = new Map();
  for (const v of values) if (v.kind === kind) m.set(dayKey(v.time), v.value);
  return m;
}
