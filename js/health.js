// Liest den Text, den der Kurzbefehl aus Apple Health in die Zwischenablage legt.
// Zeilenformat:  art;Start;Wert            (steps, rhr, hrv, sys, dia, weight, fat, lean)
//                sleep;Start;Ende;Phase
//                workout;Start;Ende;Sportart
import { dayKey } from './scores.js';

const KINDS = ['steps', 'rhr', 'hrv', 'sys', 'dia', 'weight', 'fat', 'lean'];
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
    const [name, a, b, c] = line.split(';').map((x) => x.trim());
    const kind = name.toLowerCase(); // das iPhone schreibt den Zeilenanfang gern groß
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
    let value = num(b ?? '');
    if (kind === 'fat' && value <= 1) value = Math.round(value * 1000) / 10; // Apple Health liefert Anteile teils als 0,22
    if (!KINDS.includes(kind) || Number.isNaN(+time) || !(value > 0)) { out.skipped++; continue; }
    if (kind === 'sys' || kind === 'dia') {
      const k = Math.floor(+time / 60000);
      bp.set(k, { ...bp.get(k), time, [kind]: value });
    } else out.values.push({ time, kind, value });
  }
  out.cuff = [...bp.values()].filter((r) => r.sys && r.dia);
  // Schritte bleiben stundenweise erhalten, damit die App sie mit dem Band abgleichen kann.
  // Gleiche Stunde aus zwei Quellen: höchster Wert, nie die Summe.
  const slots = new Map();
  for (const v of out.values) {
    if (v.kind === 'steps' && !(slots.get(+v.time)?.value >= v.value)) slots.set(+v.time, v);
  }
  out.values = [...out.values.filter((v) => v.kind !== 'steps'), ...slots.values()];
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

/**
 * Schritte je Tag: je Stunde zählt Band ODER iPhone (der höhere Wert), danach Summe.
 * So kommt nur dazu, was das iPhone zusätzlich mitbekommen hat.
 */
export function stepsPerDay(data) {
  const hours = new Map(); // Tag → Map(Stunde → { band, phone })
  const slot = (time) => {
    const day = dayKey(time);
    if (!hours.has(day)) hours.set(day, new Map());
    const h = time.getHours();
    if (!hours.get(day).has(h)) hours.get(day).set(h, { band: 0, phone: 0 });
    return hours.get(day).get(h);
  };
  for (const r of data.steps || []) slot(r.time).band += r.steps;
  // „stepsH“: stundenweiser Import. Ältere Tageswerte („steps“) waren doppelt gezählt und bleiben unbeachtet.
  for (const v of data.health || []) if (v.kind === 'stepsH') { const s = slot(v.time); s.phone = Math.max(s.phone, v.value); }
  const bandDay = new Map((data.totals || []).filter((t) => t.steps > 0).map((t) => [dayKey(t.time), t.steps]));
  const out = new Map(bandDay);
  for (const [day, slots] of hours) {
    const values = [...slots.values()];
    // Nur ein Eintrag um 0 Uhr heißt: versehentlich nach Tag gruppiert. Dann nicht addieren.
    const daily = slots.size === 1 && slots.has(0);
    const sum = daily ? Math.max(values[0].band, values[0].phone) : values.reduce((a, v) => a + Math.max(v.band, v.phone), 0);
    out.set(day, Math.round(Math.max(sum, bandDay.get(day) ?? 0)));
  }
  return out;
}
