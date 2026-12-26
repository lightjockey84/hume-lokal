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
const health = Array.from({ length: 30 }, (_, i) => ({ time: new Date(2026, 11, 25 - i, 0), kind: 'steps', value: i < 7 ? 5000 : 9000 }));
const rep = buildReport({ health }, { age: 35, sex: 'm' }, now);
assert.match(rep.changes[0].text, /Schritte pro Tag: 5\.000 \(davor 9\.000\)/);
assert.match(aiPrompt(rep, { age: 35, sex: 'm' }), /Schritte/);
console.log('Health, Blutdruck und Bericht bestanden.');
