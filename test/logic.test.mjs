import assert from 'node:assert/strict';
import { Weighing, userProfile, validChecksum } from '../js/pod.js';
import { wholeBody, bodyComposition } from '../js/body.js';
import { sleepSessions, nights, sleepScore, strain } from '../js/scores.js';

const hex = (s) => Uint8Array.from(s.split(' '), (x) => parseInt(x, 16));
// Testvektoren aus openScale (BodyPod2HandlerTest), echte Wiegung aus PR #1537.
const w = new Weighing();
assert.ok(w.push(hex('cf 00 80 8e 21 00 00 00 00 01 e1')));
assert.equal(w.weight, 85.9);
assert.ok(!w.complete);
w.push(hex('be 00 02 0c 29 0c 0c 01 75 09 02 0a ec'));
w.push(hex('be 01 74 0a c3 0a f5 00 8f 08 f7 08 85'));
assert.ok(w.complete);
assert.ok(Math.abs(wholeBody(w.low) - 585.3) < 0.01);
assert.ok(Math.abs(wholeBody(w.high) - 520.35) < 0.01);
assert.ok(!validChecksum(hex('be 02 02 0c 29 0c 0c 01 75 09 02 0a ec')));
const p = userProfile({ sex: 'm', height: 173, age: 30, activity: 0 });
assert.equal(p[4], 0xad);
assert.equal(p[7], p.slice(1, 7).reduce((a, b) => a ^ b));

const c = bodyComposition(w.result(), { height: 180, sex: 'm', age: 35 });
assert.ok(c.fat > 10 && c.fat < 35, `fat ${c.fat}`);
assert.ok(Math.abs(c.fatMass + c.leanMass - 85.9) < 1e-9);
assert.equal(bodyComposition({ weight: 80, low: null, high: null }, { height: 180 }).fat, undefined);

const block = (time, n, stage = 'light') => ({ time, stages: Array.from({ length: n }, () => ({ stage })) });
const t = new Date(2026, 0, 1, 23, 0);
const at = (min) => new Date(+t + min * 60000);
const s = sleepSessions([block(at(0), 120), block(at(130), 120, 'deep'), block(at(800), 30)]);
assert.equal(s.length, 2);
assert.equal(s[0].total, 250);
assert.equal(s[0].asleep, 240);
assert.equal(nights(s).length, 1);
assert.ok(sleepScore(s[0], []) >= 0 && sleepScore(s[0], []) <= 100);

const hr = (v) => Array.from({ length: 12 }, (_, i) => ({ time: at(i * 5), value: v }));
assert.equal(strain(hr(60), { age: 35, sex: 'm' }), 0);
assert.ok(strain(hr(150), { age: 35, sex: 'm' }) > strain(hr(120), { age: 35, sex: 'm' }));
console.log('Alle Logik-Tests bestanden.');

const { parseHealth, healthSleepBlocks, num } = await import('../js/health.js');
const { calibration, estimate } = await import('../js/bp.js');
const { buildReport, aiPrompt } = await import('../js/report.js');
assert.equal(num('8.432'), 8432);
assert.equal(num('52,5 ms'), 52.5);
assert.equal(num('36.6'), 36.6);
const h = parseHealth(`steps;2026-12-20T00:00:00+01:00;8.432
sys;2026-12-20T08:00:00+01:00;118
dia;2026-12-20T08:00:00+01:00;76
sleep;2026-12-19T23:00:00+01:00;2026-12-20T03:00:00+01:00;Kern
sleep;2026-12-20T02:30:00+01:00;2026-12-20T04:00:00+01:00;Tief
sleep;2026-12-19T23:00:00+01:00;2026-12-20T06:00:00+01:00;Im Bett
Unsinn`);
assert.deepEqual([h.values.length, h.cuff.length, h.sleep.length, h.skipped], [1, 1, 2, 1]);
assert.equal(healthSleepBlocks(h.sleep)[0].stages.length, 300);
const band = [0, 1, 2].map((d) => ({ time: new Date(2026, 11, 20 + d, 8), systolic: 138, diastolic: 88 }));
const cuffs = band.map((b) => ({ time: new Date(+b.time + 600000), sys: 118, dia: 76 }));
assert.equal(calibration(cuffs.slice(0, 2), band).offset, null);
assert.deepEqual(calibration(cuffs, band).offset, { sys: -20, dia: -12 });
assert.equal(estimate(cuffs, band).sys, 118);
const now = new Date(2026, 11, 26, 12);
const health = Array.from({ length: 30 }, (_, i) => ({ time: new Date(2026, 11, 25 - i, 0), kind: 'stepsH', value: i < 7 ? 5000 : 9000 }));
const rep = buildReport({ health }, { age: 35, sex: 'm' }, now);
assert.match(rep.changes[0].text, /Schritte pro Tag: 5\.000 \(davor 9\.000\)/);
assert.match(aiPrompt(rep, { age: 35, sex: 'm' }), /Schritte/);
console.log('Health, Blutdruck und Bericht bestanden.');

const { detect, confirmedWorkouts, IGNORED } = await import('../js/activity.js');
const clk = (h, m) => new Date(2026, 11, 22, h, m);
const ride = [0, 5, 10, 15, 20].map((m) => ({ time: clk(7, 30 + m), value: 125 }));
const calm = [clk(7, 0), clk(8, 30)].map((time) => ({ time, value: 65 }));
const me = { age: 40 };
let found = detect([...calm, ...ride], [], [], me);
assert.equal(found.length, 1);
assert.equal(found[0].sport, 'Radfahren');
assert.equal(detect(ride, [{ time: clk(7, 30), steps: 1600 }, { time: clk(7, 40), steps: 1600 }], [], me)[0].sport, 'Laufen');
assert.equal(detect(ride, [], [{ time: clk(7, 30), end: clk(7, 50), sport: IGNORED }], me).length, 0);
const habit = { time: new Date(2026, 11, 21, 7, 35), end: new Date(2026, 11, 21, 7, 55), sport: 'Wandern' };
assert.equal(detect(ride, [], [habit], me)[0].sport, 'Wandern');
assert.equal(detect(calm, [], [], me).length, 0);
assert.equal(confirmedWorkouts([{ ...habit, source: 'user' }, { ...habit, source: 'watch', sport: 'Radfahren' }])[0].sport, 'Radfahren');
assert.equal(parseHealth('workout;2026-12-22T07:30:00+01:00;2026-12-22T07:50:00+01:00;Radfahren im Freien').workouts[0].sport, 'Radfahren');
console.log('Sport bestanden.');

const { warnings } = await import('../js/report.js');
const nowW = new Date(2026, 11, 26, 12);
const series = (kind, f) => Array.from({ length: 14 }, (_, i) => ({ time: new Date(2026, 11, 26 - i), kind, value: f(i) }));
assert.equal(warnings({ health: series('rhr', () => 55) }, nowW).length, 0);
assert.match(warnings({ health: series('rhr', (i) => (i < 2 ? 66 : 55)) }, nowW)[0].text, /Ruhepuls/);
assert.match(warnings({ health: series('hrv', (i) => (i < 2 ? 30 : 55)) }, nowW)[0].text, /HRV/);
assert.equal(warnings({ cuff: [{ time: nowW, sys: 185, dia: 100 }] }, nowW)[0].urgent, true);
console.log('Warnungen bestanden.');

const early = buildReport({ health: series('rhr', () => 55).slice(0, 6) }, { age: 40 }, nowW);
assert.match(aiPrompt(early, { age: 40 }), /Ruhepuls: 55 bpm \(Mittel aus/);
assert.match(aiPrompt(early, { age: 40 }), /KEINEN Vergleich/);
assert.doesNotMatch(aiPrompt(early, { age: 40 }), /Auffällig:|Verändert/);
console.log('Früher Bericht bestanden.');

const { cmdMeasure } = await import('../js/protocol.js');
assert.deepEqual([...cmdMeasure(2)].slice(0, 3), [0x28, 2, 1]);
assert.deepEqual([...cmdMeasure(3, false)].slice(0, 3), [0x28, 3, 0]);
console.log('Live-Befehl bestanden.');

const { claudeExport } = await import('../js/report.js');
assert.equal(claudeExport({}, { sleepGoal: 8, stepGoal: 10000 }, nowW), null);
const table = claudeExport({ health: series('rhr', () => 55), cuff: [{ time: nowW, sys: 118, dia: 76 }] }, { age: 40, sex: 'm', height: 180, sleepGoal: 8, stepGoal: 10000 }, nowW).split('\n');
const header = table.findIndex((l) => l.startsWith('Datum;'));
assert.equal(table.length - header - 1, 14);
assert.equal(table.at(-1).split(';').length, table[header].split(';').length);
assert.match(table.at(-1), /^2026-12-26;.*;55;.*118\/76/);
console.log('Claude-Export bestanden.');

const two = parseHealth('steps;2026-12-20T00:00:00+01:00;8000\nsteps;2026-12-20T00:00:00+01:00;5000\nsteps;2026-12-21T00:00:00+01:00;100');
assert.deepEqual(two.values.map((v) => v.value), [8000, 100]);
const { stepsPerDay } = await import('../js/health.js');
const at20 = (h) => new Date(2026, 11, 20, h);
const phone = (h, value) => ({ time: at20(h), kind: 'stepsH', value });
const mixed = { steps: [{ time: at20(9), steps: 500 }, { time: at20(10), steps: 100 }], totals: [{ time: at20(0), steps: 600 }],
  health: [phone(9, 450), phone(10, 300), phone(11, 200), { time: at20(0), kind: 'steps', value: 9999 }] };
assert.equal(stepsPerDay(mixed).get('2026-12-20'), 1000);
assert.equal(stepsPerDay({ totals: mixed.totals, health: [phone(0, 700)] }).get('2026-12-20'), 700);
console.log('Schritte-Quellen bestanden.');

const phoneOnly = Array.from({ length: 30 }, (_, i) => ({ time: new Date(2026, 11, 26 - i), kind: 'stepsH', value: 7000 }));
const bandDays = Array.from({ length: 7 }, (_, i) => ({ time: new Date(2026, 11, 25 - i), steps: 11000 }));
const r2 = buildReport({ health: phoneOnly, totals: bandDays }, { age: 40 }, nowW);
assert.ok(![...r2.changes.map((c) => c.text), ...r2.stable].some((t) => t.startsWith('Schritte')));
console.log('Schrittvergleich bestanden.');

const { trends } = await import('../js/report.js');
const tNow = new Date(2026, 11, 27, 12);
const tDay = (i) => new Date(2026, 11, 27 - i, 12);
const tData = {
  totals: Array.from({ length: 14 }, (_, i) => ({ time: tDay(i), steps: i === 0 ? 100 : i < 7 ? 9000 : 6000 })),
  health: [{ time: tDay(20), kind: 'stepsH', value: 3000 }],
  hrv: [{ time: tDay(1), stress: 40 }, { time: tDay(1), stress: 20 }],
};
const by = Object.fromEntries(trends(tData, 7, tNow).map((t) => [t.key, t]));
assert.equal(by.steps.points.length, 6); // heute (unvollständig) zählt nicht
assert.equal(by.steps.avg, 9000);
assert.equal(by.steps.prev, 6000);
assert.equal(by.stress.avg, 30);
assert.equal(by.stress.prev, null);
assert.equal(trends(tData, 0, tNow).find((t) => t.key === 'steps').points.length, 13); // ohne das iPhone vor dem Band
console.log('Verlauf bestanden.');

const exp = claudeExport(tData, { age: 40, sleepGoal: 8, stepGoal: 10000 }, tNow);
assert.ok(!exp.includes('3.000;') && exp.includes('9.000'));
console.log('Export ohne alte Schritte bestanden.');

const scale = parseHealth('weight;2026-12-26T00:00:00+01:00;85,4 kg\nfat;2026-12-26T00:00:00+01:00;0,224\nlean;2026-12-26T00:00:00+01:00;66,3 kg');
assert.deepEqual(scale.values.map((v) => v.value), [85.4, 22.4, 66.3]);
assert.equal(parseHealth('fat;2026-12-26T00:00:00+01:00;22,4 %').values[0].value, 22.4);
const row = claudeExport({ health: scale.values }, { age: 40, sleepGoal: 8, stepGoal: 10000 }, tNow).split('\n').at(-1);
assert.ok(row.includes(';85,4;22,4;66,3;'), row);
console.log('Waage aus Apple Health bestanden.');

assert.deepEqual(parseHealth('Weight;2026-12-14T00:00:00+01:00;76,8 kg').values.map((v) => [v.kind, v.value]), [['weight', 76.8]]);
console.log('Großschreibung bestanden.');
