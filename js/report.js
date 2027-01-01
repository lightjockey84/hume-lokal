// Bericht: erst rechnen, was sich wirklich geändert hat, dann nur das erwähnen.
import { dayKey, mean, median, during, nights, sleepSessions } from './scores.js';
import { healthSleepBlocks, perDay, stepsPerDay } from './health.js';
import { confirmedWorkouts, workoutStats } from './activity.js';
import { bodyComposition } from './body.js';

const DAY = 86400000;
const f = (v, d = 0) => v.toLocaleString('de-DE', { minimumFractionDigits: d, maximumFractionDigits: d });

/** Tageswerte je Größe als Map(Tag → Wert); je Größe die Quelle mit mehr Tagen. */
export function dailyMetrics(data, now = new Date()) {
  const health = data.health || [];
  const bandNights = nights(sleepSessions(data.sleep || []));
  const healthNights = nights(sleepSessions(healthSleepBlocks(data.healthSleep || [])));
  const byWakeDay = (list) => new Map(list.map((n) => [dayKey(n.end), n]));
  const bed = (d) => (d.getHours() * 60 + d.getMinutes() + 720) % 1440;
  const fromNights = (map, fn) => new Map([...map].map(([k, n]) => [k, fn(n)]).filter(([, v]) => v !== null));
  const band = byWakeDay(bandNights), watch = byWakeDay(healthNights);
  // Je Größe nur EINE Quelle: Geräte messen verschieden, Mischen täuscht Veränderungen vor.
  const since = dayKey(new Date(+now - 35 * DAY));
  const recent = (map) => [...map.keys()].filter((k) => k >= since).length;
  const pick = (a, b) => (recent(a) >= recent(b) ? a : b);
  const night = pick(band, watch);
  return {
    night,
    sleep: fromNights(night, (n) => n.asleep / 60),
    bedtime: fromNights(night, (n) => bed(n.start)),
    rhr: pick(fromNights(band, (n) => median(during(data.hr || [], n))), perDay(health, 'rhr')),
    hrv: pick(fromNights(band, (n) => mean(during(data.hrv || [], n, 'hrv'))), perDay(health, 'hrv')),
    steps: stepsPerDay(data),
    temp: fromNights(band, (n) => median(during(data.temp || [], n))),
    spo2: fromNights(band, (n) => median(during(data.spo2 || [], n))),
    stress: stressPerDay(data.hrv || []),
    // Waagen: beide Quellen zusammen, der Pod gewinnt am selben Tag.
    weight: new Map([perDay(health, 'weight'), new Map((data.body || []).map((b) => [dayKey(b.time), b.weight]))].flatMap((m) => [...m])),
    // Nur aus Apple Health: die Formeln der Hume-App und dieser App weichen ab, also nicht mischen.
    fat: perDay(health, 'fat'),
    lean: perDay(health, 'lean'),
  };
}

function stressPerDay(records) {
  const days = new Map();
  for (const r of records) {
    if (!(r.stress > 0)) continue;
    const k = dayKey(r.time);
    if (!days.has(k)) days.set(k, []);
    days.get(k).push(r.stress);
  }
  return new Map([...days].map(([k, v]) => [k, mean(v)]));
}

/** Größen der Verlaufsansicht. `partial`: der laufende Tag ist noch unvollständig. */
export const TRENDS = [
  { key: 'sleep', label: 'Schlaf', unit: 'h', digits: 1 },
  { key: 'rhr', label: 'Ruhepuls', unit: 'bpm', digits: 0 },
  { key: 'hrv', label: 'HRV', unit: 'ms', digits: 0 },
  { key: 'steps', label: 'Schritte', unit: '', digits: 0, partial: true },
  { key: 'stress', label: 'Stress', unit: '', digits: 0, partial: true },
  { key: 'spo2', label: 'SpO₂ nachts', unit: '%', digits: 0 },
  { key: 'temp', label: 'Hauttemperatur nachts', unit: '°C', digits: 1 },
  { key: 'weight', label: 'Gewicht', unit: 'kg', digits: 1 },
  { key: 'fat', label: 'Körperfett', unit: '%', digits: 1 },
  { key: 'lean', label: 'Fettfreie Masse', unit: 'kg', digits: 1 },
];

/** Tageswerte der letzten `days` Tage (0 = alle) samt Mittel und Mittel des Zeitraums davor. */
export function trends(data, days, now = new Date()) {
  const m = dailyMetrics(data, now);
  const today = dayKey(now);
  const back = (n) => dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - n));
  // Schritte vor den ersten Banddaten stammen nur vom iPhone und sind nicht vergleichbar.
  const firstBand = (data.totals || []).filter((t) => t.steps > 0).map((t) => dayKey(t.time)).sort()[0] ?? '';
  return TRENDS.map((t) => {
    const all = [...m[t.key]]
      .filter(([k, v]) => v > 0 && k <= today && !(t.partial && k === today) && !(t.key === 'steps' && k < firstBand))
      .sort(([a], [b]) => a.localeCompare(b));
    const cur = days ? all.filter(([k]) => k > back(days)) : all;
    const prev = days ? all.filter(([k]) => k <= back(days) && k > back(2 * days)) : [];
    // Vergleich erst, wenn beide Zeiträume genug Tage haben.
    const enough = days && cur.length >= 3 && prev.length >= Math.max(3, Math.ceil(days * 0.4));
    return {
      ...t,
      points: cur.map(([k, value]) => ({ time: new Date(`${k}T00:00`), value })),
      avg: cur.length ? mean(cur.map(([, v]) => v)) : null,
      prev: enough ? mean(prev.map(([, v]) => v)) : null,
    };
  });
}

function split(map, now) {
  const key = (n) => dayKey(new Date(+now - n * DAY));
  const get = (from, to) => Array.from({ length: to - from }, (_, i) => map.get(key(from + i))).filter((v) => v !== undefined);
  // Index 0 ist heute und bleibt außen vor; Aufrufer verschieben `now` für Nachtwerte.
  return { cur: get(1, 8), prev: get(8, 36) };
}

export function buildReport(data, profile, now = new Date()) {
  const m = dailyMetrics(data, now);
  const out = { changes: [], stable: [], missing: [], week: [] };
  const compare = (label, map, { unit, digits = 0, threshold, up, down, shift = true }) => {
    // Nachtwerte gehören zum Aufwachtag, heute zählt also mit.
    const { cur, prev } = split(map, shift ? new Date(+now + DAY) : now);
    if (cur.length < 3 || prev.length < 3) {
      // Noch kein Vergleich möglich: wenigstens die aktuelle Woche nennen.
      if (cur.length) out.week.push(`${label}: ${f(mean(cur), digits)}${unit} (Mittel aus ${cur.length} Tagen)`);
      return out.missing.push(label);
    }
    const a = mean(cur), b = mean(prev), d = a - b;
    const line = `${label}: ${f(a, digits)}${unit} (davor ${f(b, digits)}${unit})`;
    if (Math.abs(d) < threshold) return out.stable.push(line);
    out.changes.push({ text: line, tip: d > 0 ? up : down });
  };
  compare('Schlafdauer', m.sleep, { unit: ' h', digits: 1, threshold: 0.4, up: 'Du schläfst länger als zuvor. Behalte bei, was du geändert hast.', down: 'Du schläfst weniger. Versuche diese Woche, 30 Minuten früher ins Bett zu gehen.' });
  compare('Ruhepuls', m.rhr, { unit: ' bpm', threshold: 3, up: 'Ein höherer Ruhepuls passt zu wenig Erholung, Alkohol, spätem Essen, Stress oder einem beginnenden Infekt.', down: 'Ein sinkender Ruhepuls ist meist ein Zeichen für bessere Ausdauer oder Erholung.' });
  compare('HRV', m.hrv, { unit: ' ms', threshold: 5, up: 'Deine HRV ist gestiegen, das spricht für gute Erholung.', down: 'Deine HRV ist gesunken. Plane lockere Tage ein und achte auf Schlaf und Alkohol.' });
  // Tage vor den ersten Banddaten kennen nur das iPhone und würden „mehr Bewegung“ vortäuschen.
  const firstBand = (data.totals || []).filter((t) => t.steps > 0).map((t) => dayKey(t.time)).sort()[0] ?? '';
  compare('Schritte pro Tag', new Map([...m.steps].filter(([k]) => k >= firstBand)), { unit: '', threshold: 1000, shift: false, up: 'Du bewegst dich mehr als zuvor.', down: 'Du bewegst dich weniger. Ein Spaziergang von 15 Minuten bringt rund 1.500 Schritte.' });
  compare('Gewicht', m.weight, { unit: ' kg', digits: 1, threshold: 0.8, up: 'Gewicht gestiegen. Einzelne Tage schwanken durch Wasser, entscheidend ist der Trend.', down: 'Gewicht gesunken.' });
  if (m.fat.size) compare('Körperfett', m.fat, { unit: ' %', digits: 1, threshold: 1, up: 'Körperfett laut Waage gestiegen. Der Wert schwankt mit dem Wasserhaushalt, miss immer zur gleichen Zeit.', down: 'Körperfett laut Waage gesunken. Auch das schwankt mit dem Wasserhaushalt, entscheidend ist der Trend.' });
  compare('Hauttemperatur', m.temp, { unit: ' °C', digits: 1, threshold: 0.4, up: 'Nachts wärmer als üblich: möglich sind Raumtemperatur, Alkohol oder ein Infekt.', down: 'Nachts kühler als üblich.' });

  const last7 = split(m.bedtime, new Date(+now + DAY)).cur;
  if (last7.length >= 4) {
    const spread = Math.sqrt(mean(last7.map((v) => (v - mean(last7)) ** 2)));
    if (spread > 45) out.changes.push({ text: `Deine Einschlafzeit schwankt um etwa ${f(spread)} Minuten.`, tip: 'Eine feste Bettzeit, auch am Wochenende, verbessert den Schlaf oft spürbar.' });
  }
  const sport = confirmedWorkouts(data.workout || []).filter((w) => now - w.time <= 7 * DAY && w.time <= now);
  if (sport.length) {
    const minutes = sport.reduce((s, w) => s + (w.end - w.time) / 60000, 0);
    const line = `Sport: ${f(minutes)} Minuten in ${sport.length} Einheiten`;
    if (minutes < 150) out.changes.push({ text: line, tip: 'Empfohlen sind mindestens 150 Minuten moderate Bewegung pro Woche (WHO). Regelmäßige Radwege zählen mit.' });
    else out.stable.push(line);
  }
  const cuff = (data.cuff || []).filter((c) => now - c.time <= 30 * DAY);
  if (cuff.length >= 3) {
    const sys = median(cuff.map((c) => c.sys)), dia = median(cuff.map((c) => c.dia));
    const line = `Blutdruck (Manschette, 30 Tage): ${f(sys)}/${f(dia)} mmHg`;
    if (sys >= 135 || dia >= 85) out.changes.push({ text: line, tip: 'Das liegt über der üblichen Grenze für Heimmessungen (135/85). Besprich das mit deiner Ärztin oder deinem Arzt.' });
    else out.stable.push(line);
  }
  return out;
}

/** Auftrag für das Sprachmodell; enthält nur Zusammenfassungen, keinen Namen. */
export function aiPrompt(report, profile) {
  const list = (title, items) => (items.length ? [title, ...items.map((s) => `- ${s}`)] : []);
  // Ohne Vergleichswerte darf das (kleine) Modell gar nicht erst von Veränderungen sprechen.
  const compared = report.stable.length > 0 || report.changes.some((c) => c.text.includes('(davor'));
  return [
    'Du bist ein nüchterner Gesundheits-Coach. Schreibe auf Deutsch und per Du höchstens 100 Wörter.',
    'Nutze nur die Angaben unten. Erfinde nichts, deute nichts hinein, stelle keine Diagnosen und keine Zusammenhänge zwischen den Werten her. Zähle nicht alle Zahlen auf.',
    'Gib höchstens zwei Tipps, und nur zu Punkten unter „Auffällig“. Gibt es keine, sag in einem Satz, dass nichts auffällt.',
    compared
      ? 'Verglichen werden die letzten 7 Tage mit den 4 Wochen davor.'
      : 'Es gibt noch KEINEN Vergleich mit früher. Schreibe deshalb nie „gestiegen“, „gesunken“, „verbessert“, „verschlechtert“ oder „unverändert“.',
    `Person: ${profile.age ?? '?'} Jahre, ${profile.sex === 'm' ? 'männlich' : 'weiblich'}.`,
    ...list('Auffällig:', report.changes.map((c) => `${c.text} Passender Tipp: ${c.tip}`)),
    ...list('Ohne nennenswerte Veränderung:', report.stable),
    ...list('Aktuelle Werte:', report.week),
  ].join('\n');
}

/**
 * Vorsichtige Hinweise auf auffällige Werte. Blutdruck nur aus Manschettenmessungen,
 * weil die Band-Schätzung dafür nicht taugt. Kein medizinischer Alarm.
 */
export function warnings(data, now = new Date()) {
  const m = dailyMetrics(data, now);
  const out = [];
  const series = (map) => [...map].filter(([k]) => k > dayKey(new Date(+now - 35 * DAY))).sort(([a], [b]) => a.localeCompare(b));
  // Die letzten beiden Nächte gegen die eigene Baseline, nur wenn die Daten aktuell sind.
  const shift = (map) => {
    const all = series(map);
    if (all.length < 7 || all.at(-1)[0] < dayKey(new Date(+now - 2 * DAY))) return null;
    return { last: all.slice(-2).map(([, v]) => v), base: median(all.slice(0, -2).map(([, v]) => v)) };
  };
  const hrv = shift(m.hrv), rhr = shift(m.rhr), temp = shift(m.temp);
  if (hrv && hrv.last.every((v) => v < hrv.base * 0.75)) out.push({ text: `HRV seit zwei Nächten deutlich unter deinem Normalwert (${f(mean(hrv.last))} statt ${f(hrv.base)} ms).`, tip: 'Häufige Gründe: Infekt, Alkohol, Überlastung, Stress. Heute locker machen.' });
  if (rhr && rhr.last.every((v) => v >= rhr.base + 7)) out.push({ text: `Ruhepuls seit zwei Nächten erhöht (${f(mean(rhr.last))} statt ${f(rhr.base)} bpm).`, tip: 'Kann auf einen Infekt oder fehlende Erholung hindeuten. Hält es an, ärztlich abklären.' });
  if (temp && temp.last.at(-1) >= temp.base + 0.8) out.push({ text: `Hauttemperatur letzte Nacht ${f(temp.last.at(-1) - temp.base, 1)} °C über üblich.`, tip: 'Miss bei Krankheitsgefühl mit einem Fieberthermometer.' });
  const night = nights(sleepSessions(data.sleep || [])).at(-1);
  const spo2 = night && now - night.end < 2 * DAY ? during(data.spo2 || [], night) : [];
  if (spo2.length >= 4 && median(spo2) < 92) out.push({ text: `Sauerstoffsättigung im Schlaf niedrig (Median ${f(median(spo2))} %).`, tip: 'Armbänder messen hier ungenau. Wiederholt es sich, ärztlich abklären.' });
  const cuff = (data.cuff || []).at(-1);
  if (cuff && now - cuff.time < 2 * DAY && (cuff.sys >= 180 || cuff.dia >= 110)) out.push({ urgent: true, text: `Manschettenwert sehr hoch: ${cuff.sys}/${cuff.dia} mmHg.`, tip: 'Nach 5 Minuten Ruhe erneut messen. Bleibt er so hoch, noch heute ärztlich abklären. Bei Brustschmerz, Atemnot, Sehstörung oder Lähmung sofort 112.' });
  return out;
}

/** Tageswerte der letzten 30 Tage als Tabelle zum Einfügen in einen Claude-Chat. Ohne Namen. */
export function claudeExport(data, profile, now = new Date()) {
  const m = dailyMetrics(data, now);
  const num = (v, d = 0) => (v === undefined || v === null ? '' : f(v, d));
  const time = (d) => d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  const onDay = (list, key, field = 'time') => (list || []).filter((r) => dayKey(r[field]) === key);
  const workouts = confirmedWorkouts(data.workout || []);
  const columns = ['Datum', 'Schlaf h', 'tief min', 'REM min', 'wach min', 'eingeschlafen', 'Ruhepuls', 'HRV ms', 'SpO2 Nacht %', 'Hauttemp C', 'Stress', 'Schritte', 'Gewicht kg', 'Körperfett %', 'Fettfreie Masse kg', 'Blutdruck Manschette', 'Sport'];
  // Schritte vor den ersten Banddaten stammen nur vom iPhone und sind nicht vergleichbar.
  const firstBand = (data.totals || []).filter((t) => t.steps > 0).map((t) => dayKey(t.time)).sort()[0] ?? '';
  const rows = [];
  for (let i = 29; i >= 0; i--) {
    const day = dayKey(new Date(+now - i * DAY));
    const night = m.night.get(day);
    const spo2 = night ? during(data.spo2 || [], night) : [];
    const stress = onDay(data.hrv, day).map((r) => r.stress).filter((v) => v > 0);
    const body = profile.height && profile.age ? onDay(data.body, day).map((b) => bodyComposition(b, profile)).filter((c) => c.fat !== undefined).at(-1) : null;
    const values = [
      num(m.sleep.get(day), 1), num(night?.deep), num(night?.rem), num(night?.awake), night ? time(night.start) : '',
      num(m.rhr.get(day)), num(m.hrv.get(day)), spo2.length ? num(median(spo2)) : '', num(m.temp.get(day), 1),
      stress.length ? num(mean(stress)) : '', num(day >= firstBand ? m.steps.get(day) : undefined), num(m.weight.get(day), 1), num(m.fat.size ? m.fat.get(day) : body?.fat, 1), num(m.lean.get(day), 1),
      onDay(data.cuff, day).map((c) => `${c.sys}/${c.dia}`).join(', '),
      onDay(workouts, day).map((w) => {
        const s = workoutStats(w, data.hr || []);
        return `${w.sport} ${s.minutes} min${s.avg ? ` (Puls ${f(s.avg)})` : ''}`;
      }).join(', '),
    ];
    if (values.some(Boolean)) rows.push([day, ...values].join(';'));
  }
  if (!rows.length) return null;
  return [
    'Hier sind meine Gesundheitsdaten der letzten 30 Tage. Bitte werte sie aus: Trends, Auffälligkeiten, mögliche Zusammenhänge (als Vermutung gekennzeichnet) und höchstens zwei Tipps.',
    'Erfinde nichts und sag offen, wenn die Datenmenge für eine Aussage nicht reicht.',
    `Person: ${profile.age ?? '?'} Jahre, ${profile.sex === 'm' ? 'männlich' : 'weiblich'}, ${profile.height ?? '?'} cm. Ziele: ${f(profile.sleepGoal, 1)} h Schlaf, ${f(profile.stepGoal)} Schritte.`,
    'Hinweise: Armband-Werte sind Schätzungen. Blutdruck steht nur drin, wenn mit der Manschette gemessen. Körperfett und fettfreie Masse kommen von der Waage (Bioimpedanz, schwankt mit dem Wasserhaushalt). Datum = Aufwachtag. Leeres Feld = nicht erfasst. Der heutige Tag ist noch unvollständig.',
    '',
    columns.join(';'),
    ...rows,
  ].join('\n');
}
