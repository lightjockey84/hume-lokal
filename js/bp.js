// Blutdruck: Die Band-Schätzung wird um die Abweichung zur Manschette verschoben.
import { median } from './scores.js';
const WINDOW = 60 * 60000;
export const MIN_PAIRS = 3;

export function calibration(cuff, band) {
  const pairs = [];
  for (const c of cuff) {
    let best = null;
    for (const b of band) {
      const d = Math.abs(b.time - c.time);
      if (b.systolic > 0 && b.diastolic > 0 && d <= WINDOW && (!best || d < best.d)) best = { b, d };
    }
    if (best) pairs.push({ sys: c.sys - best.b.systolic, dia: c.dia - best.b.diastolic });
  }
  if (pairs.length < MIN_PAIRS) return { pairs: pairs.length, offset: null };
  return { pairs: pairs.length, offset: { sys: median(pairs.map((p) => p.sys)), dia: median(pairs.map((p) => p.dia)) } };
}

/** Median der Band-Werte der letzten 24 h vor der jüngsten Messung, ggf. kalibriert. */
export function estimate(cuff, band) {
  const valid = band.filter((b) => b.systolic > 0 && b.diastolic > 0);
  if (!valid.length) return null;
  const last = valid.at(-1).time;
  const recent = valid.filter((b) => last - b.time <= 24 * 3600000);
  const cal = calibration(cuff, band);
  return {
    sys: Math.round(median(recent.map((b) => b.systolic)) + (cal.offset?.sys ?? 0)),
    dia: Math.round(median(recent.map((b) => b.diastolic)) + (cal.offset?.dia ?? 0)),
    calibrated: !!cal.offset,
    pairs: cal.pairs,
  };
}
