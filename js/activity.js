// Sport erkennen: längere Phasen mit erhöhtem Puls, Art grob aus der Schrittfrequenz.
// Das sind Vorschläge; erst die Bestätigung macht daraus ein Training.
import { mean } from './scores.js';
const MIN = 60000;
export const SPORTS = ['Radfahren', 'Gehen', 'Wandern', 'Laufen', 'Schwimmen', 'Krafttraining', 'Yoga', 'Fußball', 'Tennis', 'Sonstiges'];
export const IGNORED = 'Kein Sport';

export const overlaps = (a, b) => a.time < b.end && b.time < a.end;
const clockDistance = (a, b) => {
  const d = Math.abs(a.getHours() * 60 + a.getMinutes() - b.getHours() * 60 - b.getMinutes());
  return Math.min(d, 1440 - d);
};

/** Schritte pro Minute im Zeitraum; die Band-Blöcke dauern bis zu 10 Minuten. */
function cadence(steps, time, end) {
  let sum = 0;
  for (const s of steps) {
    const part = Math.min(+end, +s.time + 10 * MIN) - Math.max(+time, +s.time);
    if (part > 0) sum += s.steps * (part / (10 * MIN));
  }
  return sum / ((end - time) / MIN);
}

export function detect(hr, steps, workouts, { age }, restingHr = 60) {
  const threshold = restingHr + 0.35 * (208 - 0.7 * age - restingHr);
  const samples = hr.filter((r) => r.value > 30).sort((a, b) => a.time - b.time);
  const runs = [];
  let run = null;
  for (const r of samples) {
    if (r.value < threshold) continue;
    // Bis 12 Minuten Lücke (Ampel, ausgelassene Messung) gehören noch zusammen.
    if (!run || r.time - run.at(-1).time > 12 * MIN) runs.push((run = []));
    run.push(r);
  }
  const confirmed = workouts.filter((w) => w.sport !== IGNORED);
  return runs.filter((x) => x.length >= 2 && x.at(-1).time - x[0].time >= 8 * MIN).map((x) => {
    const time = x[0].time, end = x.at(-1).time;
    const c = cadence(steps, time, end);
    const guess = c > 135 ? 'Laufen' : c >= 60 ? 'Gehen' : 'Radfahren';
    // Gelernt: Was du sonst um diese Uhrzeit gemacht hast, hat Vorrang.
    const habit = confirmed.filter((w) => clockDistance(w.time, time) <= 45).at(-1);
    return { time, end, sport: habit?.sport ?? guess, learned: !!habit };
  }).filter((s) => !workouts.some((w) => overlaps(s, w)));
}

export function workoutStats(w, hr) {
  const values = hr.filter((r) => r.time >= w.time && r.time <= w.end && r.value > 30);
  return { minutes: Math.round((w.end - w.time) / MIN), avg: mean(values.map((r) => r.value)), max: values.length ? Math.max(...values.map((r) => r.value)) : null, samples: values };
}

/** Gespeicherte Trainings ohne „Kein Sport“ und ohne Doppelte (Uhr + bestätigter Vorschlag). */
export function confirmedWorkouts(workouts) {
  const out = [];
  for (const w of [...workouts].sort((a, b) => (a.source === 'watch' ? -1 : 0) - (b.source === 'watch' ? -1 : 0))) {
    if (w.sport !== IGNORED && !out.some((o) => overlaps(o, w))) out.push(w);
  }
  return out.sort((a, b) => a.time - b.time);
}
