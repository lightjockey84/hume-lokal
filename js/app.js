import { BleManager } from './ble.js';
import * as P from './protocol.js';
import { downloadHistory, recordsToCsv, RECORD_TYPES } from './history.js';
import { lineChart, barChart, hypnogram } from './charts.js';
import * as store from './store.js';
import { weigh, SEGMENTS } from './pod.js';
import { bodyComposition } from './body.js';
import * as S from './scores.js';
import { parseHealth, perDay, num } from './health.js';
import * as BP from './bp.js';
import { SPORTS, IGNORED, detect, workoutStats, confirmedWorkouts } from './activity.js';
import { buildReport, aiPrompt, dailyMetrics, warnings, claudeExport, trends } from './report.js';

const $ = (id) => document.getElementById(id);
const fmt = (v, d = 0, unit = '') => (v === null || v === undefined || Number.isNaN(v) ? '–' : v.toLocaleString('de-DE', { minimumFractionDigits: d, maximumFractionDigits: d }) + unit);
const hm = (min) => `${Math.floor(min / 60)} h ${String(Math.round(min % 60)).padStart(2, '0')}`;
const date = (d) => d.toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'numeric' });
const clock = (d) => d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });

const DEFAULTS = { age: null, sex: 'm', height: null, activity: 1, sleepGoal: 8, stepGoal: 10000, fatOffset: 0 };
let profile = { ...DEFAULTS, ...JSON.parse(localStorage.getItem('profile') || '{}') };
let data = {};
let band = null;
let live = [];

const status = (text, error = false) => { $('status').textContent = text; $('status').classList.toggle('error', error); };
// Jeden Fehler anzeigen; Bluetooth-Browser werfen teils Texte statt Error-Objekte.
const fail = (e) => {
  console.error(e);
  const detail = [e?.name, e?.message].filter(Boolean).join(': ') || String(e);
  status(e?.name === 'NotFoundError' ? `Kein Gerät gewählt oder gefunden (${detail}).` : `Fehler: ${detail}`, true);
};
const card = (label, value, sub = '') => `<div class="card"><span>${label}</span><strong>${value}</strong><small>${sub}</small></div>`;

// ---------- Ansichten ----------

function renderToday() {
  const nights = S.nights(S.sleepSessions(data.sleep || []));
  const night = nights.at(-1);
  const hr = data.hr || [], hrv = data.hrv || [];
  const today = S.dayKey(new Date());
  const isToday = (r) => S.dayKey(r.time) === today;
  const rec = S.recovery(nights, hrv, hr, profile.sleepGoal);
  const rhr = S.median(S.during(hr, night));
  const load = profile.age ? S.strain(hr.filter(isToday), profile, rhr ?? 60) : null;
  const steps = dailyMetrics(data).steps.get(today);
  const stress = S.mean(hrv.filter(isToday).map((r) => r.stress).filter((v) => v > 0));
  const spo2 = S.mean(S.during(data.spo2 || [], night));
  const temps = nights.map((n) => S.median(S.during(data.temp || [], n)));
  const temp = temps.at(-1) ?? null;
  const tempBase = S.mean(temps.slice(-31, -1).filter((v) => v !== null));
  const last = hrv.at(-1);
  const pressure = BP.estimate(data.cuff || [], hrv);
  const cuff = (data.cuff || []).at(-1);
  const nightNote = night ? `Nacht zum ${date(night.end)}` : 'noch keine Nacht erfasst';

  $('today').innerHTML =
    card('Erholung', fmt(rec?.score, 0, ' %'), rec ? nightNote : 'braucht 4 Nächte Daten') +
    card('Schlaf', fmt(night ? S.sleepScore(night, nights.slice(0, -1), profile.sleepGoal) : null), night ? `${hm(night.asleep)} · ${nightNote}` : nightNote) +
    card('Belastung', fmt(load, 1), profile.age ? 'heute, Skala 0–21' : 'Alter unter „Mehr“ eintragen') +
    card('Schritte', fmt(steps), `Ziel ${fmt(profile.stepGoal)}`) +
    card('Ruhepuls', fmt(rhr, 0, ' bpm'), rec ? `üblich ${fmt(rec.rhrBase)}` : 'im Schlaf') +
    card('HRV', fmt(S.mean(S.during(hrv, night, 'hrv')), 0, ' ms'), rec ? `üblich ${fmt(rec.hrvBase)}` : 'im Schlaf') +
    card('Stress', fmt(stress), 'heute, Wert des Bands') +
    card('SpO₂', fmt(spo2, 0, ' %'), 'Ø im Schlaf') +
    card('Hauttemperatur', fmt(temp, 1, ' °C'), temp !== null && tempBase !== null ? `${temp >= tempBase ? '+' : ''}${fmt(temp - tempBase, 1)} zu üblich` : 'im Schlaf') +
    card('Blutdruck*', pressure ? `${pressure.sys}/${pressure.dia}` : '–', !pressure ? 'Schätzung des Bands' : pressure.calibrated ? `Schätzung, auf Manschette abgeglichen` : `unkalibriert (${pressure.pairs}/${BP.MIN_PAIRS} Vergleiche)`) +
    card('Manschette', cuff ? `${cuff.sys}/${cuff.dia}` : '–', cuff ? date(cuff.time) : 'unter „Körper“ eintragen') +
    card('Gefäßalter*', fmt(last?.vascularAge || null), 'Wert des Bands');
  renderWarnings();
  renderHealth();
  renderReport();
}

function renderWarnings() {
  $('warnings').innerHTML = warnings(data).map((w) => `<div class="card warn${w.urgent ? ' urgent' : ''}"><b>${w.text}</b><small>${w.tip}</small></div>`).join('');
}

function renderHealth() {
  const m = dailyMetrics({ health: data.health, healthSleep: data.healthSleep });
  const latest = (map) => [...map].sort(([a], [b]) => a.localeCompare(b)).at(-1);
  const item = (label, map, d, unit) => {
    const e = latest(map);
    return e ? card(label, fmt(e[1], d, unit), date(new Date(`${e[0]}T12:00`))) : '';
  };
  const html = item('Schlaf', m.sleep, 1, ' h') +
    item('Ruhepuls', m.rhr, 0, ' bpm') + item('HRV', m.hrv, 0, ' ms') +
    item('Gewicht', m.weight, 1, ' kg') + item('Körperfett', m.fat, 1, ' %') + item('Fettfreie Masse', m.lean, 1, ' kg');
  $('health').innerHTML = html ? `<h2>Aus Apple Health</h2><div class="grid">${html}</div>` : '';
}

function renderReport() {
  const r = buildReport(data, profile);
  $('report').innerHTML = '<h2>Dein Wochenbericht</h2>' +
    (r.changes.length
      ? r.changes.map((c) => `<div class="card"><b>${c.text}</b><small>${c.tip}</small></div>`).join('')
      : `<p>${r.stable.length ? 'Alles im üblichen Rahmen.' : 'Noch zu wenig Daten: Der Bericht braucht je drei Tage aus dieser und aus früheren Wochen.'}</p>`) +
    (r.stable.length ? `<p class="note">Unverändert: ${r.stable.join(' · ')}</p>` : '');
}

function renderSleep() {
  const nights = S.nights(S.sleepSessions(data.sleep || []));
  const sel = $('night');
  const previous = sel.value;
  sel.innerHTML = nights.map((n) => `<option value="${+n.start}">${date(n.end)}</option>`).reverse().join('');
  if (nights.some((n) => String(+n.start) === previous)) sel.value = previous;
  const i = nights.findIndex((n) => String(+n.start) === sel.value);
  const n = nights[i];
  $('sleepStats').innerHTML = n
    ? card('Score', fmt(S.sleepScore(n, nights.slice(0, i), profile.sleepGoal))) +
      card('Geschlafen', hm(n.asleep), `${clock(n.start)} – ${clock(n.end)}`) +
      card('Effizienz', fmt((n.asleep / n.total) * 100, 0, ' %')) +
      card('Tief', hm(n.deep)) + card('REM', hm(n.rem)) + card('Leicht', hm(n.light)) + card('Wach', hm(n.awake))
    : '<p>Noch keine Schlafdaten. Trage das Band über Nacht und synchronisiere morgens.</p>';
  hypnogram($('hypno'), n?.stages || []);
  barChart($('sleepBars'), nights.slice(-7).map((x) => ({ label: `${x.end.getDate()}.${x.end.getMonth() + 1}.`, value: x.asleep / 60 })), { yMax: profile.sleepGoal });
}

function renderTrends() {
  const days = Number($('range').value);
  const list = trends(data, days).filter((t) => t.points.length);
  $('daily').innerHTML = list.map((t) => {
    const unit = t.unit ? ` ${t.unit}` : '';
    const before = t.prev === null ? (days ? 'noch kein Vergleich' : `${t.points.length} Tage`) : `davor ${fmt(t.prev, t.digits, unit)}`;
    return `<h3>${t.label}</h3><p class="note">Ø ${fmt(t.avg, t.digits, unit)} · ${before}</p><canvas id="d_${t.key}"></canvas>`;
  }).join('') || '<p>Noch keine Tageswerte in diesem Zeitraum.</p>';
  for (const t of list) lineChart($(`d_${t.key}`), t.points, { unit: t.unit, height: 150, dateOnly: true });
  const from = days ? Date.now() - days * 86400000 : 0;
  const pts = (type, field = 'value') => (data[type] || []).filter((r) => r.time >= from && r[field] > 0).map((r) => ({ time: r.time, value: r[field] }));
  lineChart($('cHr'), pts('hr'), { unit: 'bpm' });
  lineChart($('cHrv'), pts('hrv', 'hrv'), { unit: 'ms', color: '#a855f7' });
  lineChart($('cSpo2'), pts('spo2'), { unit: '%', color: '#22c55e' });
  lineChart($('cTemp'), pts('temp'), { unit: '°C', color: '#f59e0b' });
}

function renderBody() {
  const list = data.body || [];
  const ready = profile.age && profile.height;
  $('weigh').disabled = !ready || !BleManager.supported;
  if (!ready) { $('bodyStats').innerHTML = '<p>Trage zuerst unter „Mehr“ Alter, Größe und Geschlecht ein.</p>'; return; }
  const comps = list.map((m) => ({ time: m.time, ...bodyComposition(m, profile) }));
  const c = comps.at(-1), prev = comps.at(-2), m = list.at(-1);
  const delta = (k, d, unit) => (prev && c[k] !== undefined && prev[k] !== undefined ? `${c[k] >= prev[k] ? '+' : ''}${fmt(c[k] - prev[k], d, unit)}` : '');
  $('bodyStats').innerHTML = c
    ? card('Gewicht', fmt(c.weight, 1, ' kg'), delta('weight', 1, ' kg')) + card('BMI', fmt(c.bmi, 1)) +
      card('Körperfett', fmt(c.fat, 1, ' %'), delta('fat', 1, ' %')) + card('Fettmasse', fmt(c.fatMass, 1, ' kg')) +
      card('Fettfreie Masse', fmt(c.leanMass, 1, ' kg'), delta('leanMass', 1, ' kg')) + card('Skelettmuskel', fmt(c.muscle, 1, ' kg'), delta('muscle', 1, ' kg')) +
      card('Körperwasser', fmt(c.water, 1, ' %')) + card('Grundumsatz', fmt(c.bmr, 0, ' kcal'))
    : '<p>Noch keine Messung.</p>';
  $('segments').innerHTML = m?.low && m?.high
    ? '<tr><th>Segment</th><th>niedrige Frequenz</th><th>hohe Frequenz</th></tr>' + SEGMENTS.map((s, i) => `<tr><td>${s}</td><td>${fmt(m.low[i], 1, ' Ω')}</td><td>${fmt(m.high[i], 1, ' Ω')}</td></tr>`).join('')
    : '';
  const pts = (k) => comps.filter((x) => x[k] !== undefined).map((x) => ({ time: x.time, value: x[k] }));
  lineChart($('cWeight'), pts('weight'), { unit: 'kg' });
  lineChart($('cFat'), pts('fat'), { unit: '%', color: '#f59e0b' });
}

const VIEWS = { heute: renderToday, schlaf: renderSleep, verlauf: renderTrends, koerper: renderBody, sport: renderSport, live: () => lineChart($('cLive'), live, { unit: 'bpm' }), mehr: renderReach };

// Was das Band bei der letzten Synchronisierung geliefert hat.
function renderReach() {
  const last = JSON.parse(localStorage.getItem('reach') || 'null');
  $('reach').textContent = last
    ? [`Stand ${date(new Date(last.time))}, ${clock(new Date(last.time))}`, ...last.reach].join('\n')
    : 'Erscheint nach der nächsten Synchronisierung.';
}

function show(name) {
  for (const s of document.querySelectorAll('main > section')) s.hidden = s.id !== `view-${name}`;
  for (const b of document.querySelectorAll('nav button')) b.classList.toggle('active', b.dataset.view === name);
  VIEWS[name]();
}
const current = () => document.querySelector('nav button.active').dataset.view;
async function refresh() { data = await store.all(); show(current()); }

// ---------- Band ----------

async function connectBand() {
  if (band?.connected) return band;
  const b = new BleManager();
  status('Suche Band … Wähle in der Liste „Hume Band“.');
  await b.connect();
  b.on('disconnect', () => { if (band === b) { band = null; status('Band getrennt.'); setButtons(); } });
  band = b;
  setButtons();
  return b;
}

function setButtons() {
  $('disconnect').hidden = !band;
}

let busy = false;
async function exclusive(fn) {
  if (busy) return;
  busy = true;
  document.body.classList.add('busy');
  try { await fn(); } catch (e) { fail(e); } finally { busy = false; document.body.classList.remove('busy'); }
}

async function sync() {
  const b = await connectBand();
  const battery = await b.request(P.OP.BATTERY).then((x) => P.decodeBattery(x).percent).catch(() => null);
  const failed = [];
  const reach = [];
  for (const [key, def] of Object.entries(RECORD_TYPES)) {
    status(`Lade ${def.label} …`);
    try {
      let complete = true;
      const records = await downloadHistory(b, key, { onEnd: (ok) => { complete = ok; } });
      await store.put(key, records);
      const times = records.map((r) => +r.time).sort((x, y) => x - y);
      reach.push(`${def.label}: ${records.length ? `${records.length} Einträge, ${date(new Date(times[0]))} bis ${date(new Date(times.at(-1)))}` : 'keine'}${complete ? '' : ' (Zeit abgelaufen, unvollständig)'}`);
    }
    catch (e) { console.error(e); failed.push(def.label); }
  }
  localStorage.setItem('reach', JSON.stringify({ time: Date.now(), reach }));
  const drift = await b.request(P.OP.TIME).then((x) => (P.decodeTime(x).time - Date.now()) / 60000).catch(() => 0);
  await refresh();
  status([
    failed.length ? `Nicht geladen: ${failed.join(', ')}.` : 'Synchronisiert.',
    battery !== null ? `Akku ${battery} %.` : '',
    Math.abs(drift) > 2 ? `Die Uhr des Bands geht ${fmt(Math.abs(drift))} min ${drift > 0 ? 'vor' : 'nach'} – unter „Mehr“ stellen.` : '',
  ].join(' '), failed.length > 0);
}

async function toggleLive() {
  const btn = $('liveBtn');
  if (btn.dataset.on) return stopLive();
  const b = await connectBand();
  live = [];
  const onNotify = (x) => {
    if (x[0] !== P.OP.MEASURE || x.length < 10) return;
    const m = P.decodeMeasurement(x);
    $('liveStats').innerHTML = card('Puls', m.hr ? `${m.hr} bpm` : '–', m.hr ? '' : 'Sensor sucht (ca. 10 s)') + card('SpO₂', m.spo2 ? `${m.spo2} %` : '–') + card('HRV', m.hrv ? `${m.hrv} ms` : '–') + card('Temperatur', fmt(m.tempC, 1, ' °C'));
    if (m.hr) { live.push({ time: new Date(), value: m.hr }); live = live.slice(-300); if (current() === 'live') VIEWS.live(); }
  };
  b.on('notify', onNotify);
  const type = Number($('liveType').value);
  await b.sendRaw(P.cmdMeasure(type));
  btn.dataset.on = '1';
  btn.textContent = 'Live-Messung stoppen';
  stopLive.handler = [b, onNotify, type];
  $('liveType').disabled = true;
  status(type === 2 ? 'Live-Messung läuft. Puls nach ca. 10 s.' : 'Live-Messung läuft. Alle Werte nach ca. 30 s, Arm ruhig halten.');
}

async function stopLive() {
  const [b, fn, type] = stopLive.handler || [];
  if (b) { b.off('notify', fn); if (b.connected) await b.sendRaw(P.cmdMeasure(type, false)).catch(() => {}); }
  stopLive.handler = null;
  $('liveType').disabled = false;
  delete $('liveBtn').dataset.on;
  $('liveBtn').textContent = 'Live-Messung starten';
}

async function setClock() {
  if (!confirm('Uhr des Bands auf die Zeit dieses Geräts stellen? Dieser Schreibbefehl wurde noch nicht an einem echten Band getestet.')) return;
  const b = await connectBand();
  const reply = await b.request(P.OP.SET_TIME, P.bcdTimestamp(new Date()));
  if (P.isRejected(reply)) throw new Error('Das Band hat den Befehl abgelehnt.');
  status('Uhr gestellt.');
}

async function setInterval_() {
  const metric = Number($('metric').value), minutes = Number($('minutes').value);
  if (!(minutes >= 1 && minutes <= 180)) throw new Error('Intervall zwischen 1 und 180 Minuten wählen.');
  const b = await connectBand();
  const reply = await b.request(P.OP.SET_AUTO, [], { frame: P.cmdSetAuto(metric, minutes) });
  if (P.isRejected(reply)) throw new Error('Das Band hat den Befehl abgelehnt.');
  status(`Messintervall gespeichert: alle ${minutes} min.`);
}

// ---------- Pod ----------

async function weighPod() {
  $('podLog').textContent = '';
  const result = await weigh(profile, { onStatus: status, onLog: (hex) => { $('podLog').textContent += hex + '\n'; } });
  await store.put('body', [result]);
  await refresh();
  status(result.low && result.high ? 'Messung gespeichert.' : 'Nur Gewicht gespeichert (keine Impedanz – barfuß messen).');
}

async function addWeight() {
  const w = Number($('manualWeight').value.replace(',', '.'));
  if (!(w > 20 && w < 300)) throw new Error('Gewicht zwischen 20 und 300 kg eingeben.');
  await store.put('body', [{ time: new Date(), weight: w, low: null, high: null }]);
  $('manualWeight').value = '';
  await refresh();
}

// ---------- Apple Health, Blutdruck, KI ----------

async function importHealth() {
  const text = $('healthText').value.trim() || (await navigator.clipboard.readText());
  const h = parseHealth(text);
  const count = h.values.length + h.sleep.length + h.cuff.length + h.workouts.length;
  if (!count) {
    const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    throw new Error(lines.length
      ? `Keine Apple-Health-Daten erkannt (${lines.length} Zeilen). Erste Zeile: „${lines[0].slice(0, 80)}“`
      : 'Die Zwischenablage ist leer. Der Kurzbefehl hat nichts gefunden: Filter prüfen.');
  }
  // Mehrere Arten können denselben Zeitstempel haben: Zeit je Art um Millisekunden versetzen.
  const offset = { steps: 1, rhr: 2, hrv: 3, weight: 4, fat: 6, lean: 7 };
  await store.put('health', h.values.map((v) => ({ ...v, kind: v.kind === 'steps' ? 'stepsH' : v.kind, time: new Date(+v.time + offset[v.kind]) })));
  await store.put('healthSleep', h.sleep.map((v) => ({ ...v, end: +v.end })));
  await store.put('cuff', h.cuff);
  await store.put('workout', h.workouts.map((v) => ({ ...v, time: new Date(+v.time + 5), end: +v.end })));
  $('healthText').value = '';
  await refresh();
  status(`${count} Einträge aus Apple Health übernommen${h.skipped ? `, ${h.skipped} Zeilen nicht lesbar` : ''}.`, h.skipped > 0);
}

async function addCuff() {
  const sys = num($('sys').value), dia = num($('dia').value);
  if (!(sys >= 70 && sys <= 250 && dia >= 40 && dia <= 150 && sys > dia)) throw new Error('Bitte plausible Werte eingeben, z. B. 118 und 76.');
  await store.put('cuff', [{ time: new Date(), sys, dia }]);
  $('sys').value = $('dia').value = '';
  await refresh();
  status('Manschettenwert gespeichert. Trage dabei das Band und synchronisiere später.');
}

async function copyPrompt() {
  await navigator.clipboard.writeText(aiPrompt(buildReport(data, profile), profile));
  status('Kopiert. Jetzt den Kurzbefehl „KI-Bericht“ starten.');
}

// ---------- Sport ----------

const esc = (t) => String(t).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const options = (selected) => [...new Set([...SPORTS, selected])].map((s) => `<option${s === selected ? ' selected' : ''}>${esc(s)}</option>`).join('');
let suggestions = [];

function renderRunning() {
  const run = JSON.parse(localStorage.getItem('running') || 'null');
  $('startSport').hidden = !!run;
  $('stopSport').hidden = $('cancelSport').hidden = !run;
  $('running').textContent = run ? `${run.sport} läuft seit ${clock(new Date(run.time))} (${Math.floor((Date.now() - run.time) / 60000)} min)` : '';
}
function startSport() {
  localStorage.setItem('running', JSON.stringify({ sport: $('startType').value, time: Date.now() }));
  renderRunning();
}
async function stopSport() {
  const run = JSON.parse(localStorage.getItem('running'));
  await store.put('workout', [{ time: new Date(run.time), end: Date.now(), sport: run.sport, source: 'user' }]);
  localStorage.removeItem('running');
  await refresh();
  status('Training gespeichert. Puls erscheint nach dem nächsten Synchronisieren.');
}

function renderSport() {
  renderRunning();
  const hr = data.hr || [], all = data.workout || [];
  const rhr = S.median(S.during(hr, S.nights(S.sleepSessions(data.sleep || [])).at(-1))) ?? 60;
  suggestions = profile.age ? detect(hr, data.steps || [], all, profile, rhr).reverse() : [];
  const when = (w) => `${date(w.time)} ${clock(w.time)} – ${clock(w.end)}`;
  $('suggestions').innerHTML = !profile.age ? '<p>Trage unter „Mehr“ dein Alter ein.</p>' : suggestions.length
    ? suggestions.map((w, i) => `<div class="card"><span>${when(w)} · Ø ${fmt(workoutStats(w, hr).avg)} bpm${w.learned ? ' · aus deiner Gewohnheit' : ''}</span>
        <div class="row"><select aria-label="Sportart" id="s_${i}">${options(w.sport)}</select><button data-ok="${i}">Bestätigen</button><button class="ghost" data-no="${i}">Kein Sport</button></div></div>`).join('')
    : '<p class="note">Keine neuen Vorschläge.</p>';
  const done = confirmedWorkouts(all).reverse();
  const week = done.filter((w) => Date.now() - w.time < 7 * 86400000);
  $('sportStats').innerHTML = card('Sport in 7 Tagen', fmt(week.reduce((s, w) => s + workoutStats(w, hr).minutes, 0), 0, ' min'), `${week.length} Einheiten`);
  $('workouts').innerHTML = done.slice(0, 50).map((w) => {
    const x = workoutStats(w, hr);
    const load = profile.age && x.samples.length ? ` · Belastung ${fmt(S.strain(x.samples, profile, rhr), 1)}` : '';
    return `<div class="card"><b>${esc(w.sport)}</b><span>${when(w)} · ${x.minutes} min${x.avg ? ` · Ø ${fmt(x.avg)} / max ${x.max} bpm` : ''}${load}</span></div>`;
  }).join('') || '<p class="note">Noch keine Trainings.</p>';
}

async function decide(e) {
  const { ok, no } = e.target.dataset;
  const w = suggestions[ok ?? no];
  if (!w) return;
  await store.put('workout', [{ time: w.time, end: +w.end, sport: no !== undefined ? IGNORED : $(`s_${ok}`).value, source: 'user' }]);
  await refresh();
}

async function addWorkout() {
  const time = new Date($('wStart').value), minutes = num($('wMinutes').value);
  if (Number.isNaN(+time) || !(minutes >= 1 && minutes <= 1440)) throw new Error('Bitte Beginn und Dauer in Minuten angeben.');
  await store.put('workout', [{ time, end: +time + minutes * 60000, sport: $('wSport').value, source: 'user' }]);
  $('wMinutes').value = '';
  await refresh();
  status('Training gespeichert.');
}

async function copyClaude() {
  const text = claudeExport(data, profile);
  if (!text) throw new Error('Noch keine Daten zum Kopieren.');
  await navigator.clipboard.writeText(text);
  status('Für Claude kopiert. Jetzt in deinem Claude-Chat einfügen.');
  scrollTo(0, 0);
}

// ---------- Profil & Daten ----------

function fillProfile() {
  for (const k of Object.keys(DEFAULTS)) $(`p_${k}`).value = profile[k] ?? '';
}
function saveProfile() {
  for (const k of Object.keys(DEFAULTS)) {
    const v = $(`p_${k}`).value;
    profile[k] = k === 'sex' ? v : v === '' ? DEFAULTS[k] : Number(v.replace(',', '.'));
  }
  localStorage.setItem('profile', JSON.stringify(profile));
  status('Profil gespeichert.');
}

function download(name, text, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

// ---------- Start ----------

for (const b of document.querySelectorAll('nav button')) b.onclick = () => show(b.dataset.view);
$('sync').onclick = () => exclusive(sync);
$('disconnect').onclick = async () => { await stopLive(); await band?.disconnect(); };
$('liveBtn').onclick = () => exclusive(toggleLive);
$('suggestions').onclick = (e) => exclusive(() => decide(e));
$('startSport').onclick = startSport;
$('stopSport').onclick = () => exclusive(stopSport);
$('cancelSport').onclick = () => { if (confirm('Laufendes Training verwerfen?')) { localStorage.removeItem('running'); renderRunning(); } };
setInterval(renderRunning, 15000);
$('startType').innerHTML = options('Radfahren');
$('addWorkout').onclick = () => exclusive(addWorkout);
$('wSport').innerHTML = options('Radfahren');
$('importHealth').onclick = () => exclusive(importHealth);
$('addCuff').onclick = () => exclusive(addCuff);
$('copyClaude').onclick = () => exclusive(copyClaude);
$('copyPrompt').onclick = () => exclusive(copyPrompt);
$('weigh').onclick = () => exclusive(weighPod);
$('addWeight').onclick = () => exclusive(addWeight);
$('setClock').onclick = () => exclusive(setClock);
$('setInterval').onclick = () => exclusive(setInterval_);
$('night').onchange = renderSleep;
$('range').onchange = renderTrends;
$('profileForm').onsubmit = (e) => { e.preventDefault(); saveProfile(); };
$('backup').onclick = () => exclusive(async () => {
  const name = `hume-sicherung-${S.dayKey(new Date())}.json`;
  const text = await store.exportJson(profile);
  // iPhone: über „Teilen“ in Dateien/iCloud sichern; sonst normaler Download.
  const file = new File([text], name, { type: 'application/json' });
  if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file] });
  else download(name, text, 'application/json');
});
$('csv').onclick = () => {
  const type = $('csvType').value;
  if (!data[type]?.length) return status('Dafür gibt es noch keine Daten.', true);
  download(`${type}.csv`, recordsToCsv(type, data[type]), 'text/csv');
};
$('restore').onchange = (e) => exclusive(async () => {
  const file = e.target.files[0];
  if (!file) return;
  const p = await store.importJson(await file.text());
  if (p) { profile = { ...DEFAULTS, ...p }; localStorage.setItem('profile', JSON.stringify(profile)); fillProfile(); }
  e.target.value = '';
  await refresh();
  status('Sicherung eingespielt.');
});
$('wipe').onclick = () => exclusive(async () => {
  if (!confirm('Wirklich alle gespeicherten Daten in dieser App löschen? Das lässt sich nur mit einer Sicherung rückgängig machen.')) return;
  await store.clear();
  await refresh();
  status('Daten gelöscht.');
});
$('csvType').innerHTML = Object.keys(RECORD_TYPES).map((k) => `<option value="${k}">${k}</option>`).join('');

fillProfile();
if (!BleManager.supported) {
  status('Dieser Browser kann kein Bluetooth. Android/PC: Chrome oder Edge. iPhone: die Browser-App „Bluefy“.', true);
  for (const id of ['sync', 'liveBtn']) $(id).disabled = true;
}
else status('Version 20 · bereit');
navigator.storage?.persist?.();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(console.error);
refresh().catch(fail);
