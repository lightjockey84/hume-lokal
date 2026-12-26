// Eigene, nachvollziehbare Scores. Keine Kopie der (unveröffentlichten) Hume-Formeln.
const clamp = (x, a = 0, b = 100) => Math.max(a, Math.min(b, x));
const mean = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : null);
const median = (a) => {
  if (!a.length) return null;
  const s = [...a].sort((x, y) => x - y), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
export const dayKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const MIN = 60000;

/** Fügt die ≤120-Minuten-Blöcke des Bands zu Schlafphasen (Sessions) zusammen. */
export function sleepSessions(blocks) {
  const out = [];
  for (const b of [...blocks].sort((a, c) => a.time - c.time)) {
    if (!b.stages.length) continue;
    let s = out[out.length - 1];
    const gap = s ? Math.round((b.time - s.start) / MIN) - s.stages.length : Infinity;
    if (gap > 60) { s = { start: b.time, stages: [] }; out.push(s); }
    else if (gap > 0) for (let i = 0; i < gap; i++) s.stages.push({ stage: 'awake' });
    s.stages.push(...b.stages.slice(Math.max(0, -gap)));
  }
  return out.map((s) => {
    const count = (n) => s.stages.filter((x) => x.stage === n).length;
    const awake = count('awake'), total = s.stages.length;
    const end = new Date(+s.start + total * MIN);
    return { start: s.start, end, stages: s.stages, total, asleep: total - awake, awake, deep: count('deep'), rem: count('REM'), light: count('light') };
  });
}

/** Die Hauptnacht je Aufwachtag (längste Session, mind. 3 h). */
export function nights(sessions) {
  const m = new Map();
  for (const s of sessions) {
    if (s.asleep < 180) continue;
    const k = dayKey(s.end);
    if (!m.has(k) || m.get(k).asleep < s.asleep) m.set(k, s);
  }
  return [...m.values()].sort((a, b) => a.start - b.start);
}

export function sleepScore(night, previous, goalHours = 8) {
  const duration = clamp((night.asleep / (goalHours * 60)) * 100);
  const efficiency = clamp(((night.asleep / night.total) * 100 - 65) / 0.3);
  const restorative = clamp(((night.deep + night.rem) / night.asleep / 0.4) * 100);
  // Bettzeit als Minuten seit 12 Uhr, damit Mitternacht keinen Sprung macht.
  const bed = (d) => (d.getHours() * 60 + d.getMinutes() + 720) % 1440;
  const usual = median(previous.slice(-7).map((n) => bed(n.start)));
  const consistency = usual === null ? null : clamp(100 - Math.max(0, Math.abs(bed(night.start) - usual) - 20));
  const parts = [[duration, 0.5], [efficiency, 0.2], [restorative, 0.2], [consistency, 0.1]].filter(([v]) => v !== null);
  return Math.round(parts.reduce((s, [v, w]) => s + v * w, 0) / parts.reduce((s, [, w]) => s + w, 0));
}

/** Nachtwerte (während des Schlafs) eines Messwerts. */
export function during(records, night, field = 'value') {
  if (!night) return [];
  return records.filter((r) => r.time >= night.start && r.time <= night.end).map((r) => r[field]).filter((v) => v > 0);
}

/**
 * Erholung: HRV und Ruhepuls der letzten Nacht gegen die eigene Baseline, plus Schlaf.
 * Braucht mindestens 3 frühere Nächte, sonst null.
 */
export function recovery(allNights, hrv, hr, goalHours) {
  const night = allNights[allNights.length - 1];
  if (!night) return null;
  const prev = allNights.slice(-31, -1);
  const nightHrv = (n) => mean(during(hrv, n, 'hrv'));
  const nightHr = (n) => median(during(hr, n));
  const base = (f) => { const v = prev.map(f).filter((x) => x !== null); return v.length >= 3 ? mean(v) : null; };
  const h = nightHrv(night), hb = base(nightHrv), r = nightHr(night), rb = base(nightHr);
  if (h === null || hb === null || r === null || rb === null) return null;
  const hrvScore = clamp(65 + (h / hb - 1) * 150);
  const hrScore = clamp(65 - (r / rb - 1) * 300);
  const sleep = sleepScore(night, prev, goalHours);
  return { score: Math.round(hrvScore * 0.4 + hrScore * 0.3 + sleep * 0.3), hrv: h, hrvBase: hb, rhr: r, rhrBase: rb };
}

/** Belastung 0–21 aus Banister-TRIMP über die Puls-Aufzeichnung eines Tages. */
export function strain(hrToday, { age, sex }, restingHr = 60) {
  const max = 208 - 0.7 * age;
  const s = hrToday.filter((r) => r.value > 30).sort((a, b) => a.time - b.time);
  if (!s.length) return null;
  let trimp = 0;
  s.forEach((r, i) => {
    const next = s[i + 1];
    const minutes = Math.min(10, next ? (next.time - r.time) / MIN : 5);
    const x = clamp((r.value - restingHr) / (max - restingHr), 0, 1);
    if (x < 0.3) return; // Ruhe zählt nicht als Belastung
    trimp += minutes * x * (sex === 'm' ? 0.64 * Math.exp(1.92 * x) : 0.86 * Math.exp(1.67 * x));
  });
  return Math.round(21 * (1 - Math.exp(-trimp / 120)) * 10) / 10;
}

export { mean, median };
