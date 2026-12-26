// Hume Body Pod ("Body Pod 2", Lefu) über Web Bluetooth.
// Protokoll nach openScale, BodyPod2Handler.kt (GPL-3.0).
// Ausgeschrieben: Bluefy (iOS) versteht die Zahlen-Kurzform nicht.
const uuid = (short) => `0000${short}-0000-1000-8000-00805f9b34fb`;
const SERVICE = uuid('fff0'), CH_PROFILE = uuid('fff1'), CH_FALLBACK = uuid('fff2'), CH_DATA = uuid('fff4');
export const SEGMENTS = ['Rechter Arm', 'Linker Arm', 'Rumpf', 'Rechtes Bein', 'Linkes Bein'];

const xor = (b, from, to) => { let r = 0; for (let i = from; i < to; i++) r ^= b[i]; return r; };
export const validChecksum = (b) => b.length > 1 && xor(b, 0, b.length - 1) === b[b.length - 1];
const u16 = (b, o) => b[o] | (b[o + 1] << 8);

export function userProfile({ sex, height, age, activity = 1 }) {
  const p = Uint8Array.of(0xfe, 0x01, sex === 'm' ? 1 : 0, activity, Math.round(height), age, 0x01, 0);
  p[7] = xor(p, 1, 7);
  return p;
}

/** Sammelt Pakete einer Wiegung. push() liefert true, wenn sich etwas geändert hat. */
export class Weighing {
  weight = 0; stable = false; low = null; high = null;
  push(b) {
    if (!validChecksum(b)) return false;
    if (b[0] === 0xcf && b.length >= 11) {
      const w = u16(b, 3) / 100;
      if (!w) return false;
      this.weight = w;
      if (b[2] & 0x80) this.stable = true;
      return true;
    }
    if (b[0] === 0xbe && b.length >= 13 && b[1] <= 1) {
      const v = [0, 1, 2, 3, 4].map((i) => u16(b, 2 + i * 2) / 10);
      if (b[1] === 0) this.low = v; else this.high = v;
      return true;
    }
    return false;
  }
  get complete() { return this.stable && this.low !== null && this.high !== null; }
  result() { return { time: new Date(), weight: this.weight, low: this.low, high: this.high }; }
}

/**
 * Verbindet, sendet das Profil und wartet auf eine Wiegung.
 * onStatus(text), onLog(hex) sind optional.
 */
export async function weigh(profile, { onStatus = () => {}, onLog = () => {}, timeoutMs = 90000, impedanceWaitMs = 20000 } = {}) {
  const device = await navigator.bluetooth.requestDevice({
    acceptAllDevices: true,
    optionalServices: [SERVICE],
  });
  onStatus('Verbinde …');
  const server = await device.gatt.connect();
  try {
    const service = await server.getPrimaryService(SERVICE);
    const session = new Weighing();
    let settle, hardTimer, softTimer;
    const finished = new Promise((resolve, reject) => {
      settle = () => resolve(session.result());
      hardTimer = setTimeout(() => (session.stable ? settle() : reject(new Error('Keine stabile Messung empfangen.'))), timeoutMs);
      device.addEventListener('gattserverdisconnected', () => (session.stable ? settle() : reject(new Error('Waage hat die Verbindung getrennt.'))), { once: true });
    });
    const onData = (e) => {
      const dv = e.target.value;
      const bytes = new Uint8Array(dv.buffer.slice(dv.byteOffset, dv.byteOffset + dv.byteLength));
      onLog([...bytes].map((x) => x.toString(16).padStart(2, '0')).join(' '));
      if (!session.push(bytes)) return;
      onStatus(`${session.weight.toFixed(2)} kg${session.stable ? ' – bleib stehen, Körperanalyse läuft …' : ''}`);
      if (session.complete) settle();
      // Ohne Impedanz (z. B. mit Socken) nach Wartezeit nur das Gewicht speichern.
      else if (session.stable && !softTimer) softTimer = setTimeout(settle, impedanceWaitMs);
    };
    for (const id of [CH_DATA, CH_FALLBACK]) {
      try {
        const c = await service.getCharacteristic(id);
        c.addEventListener('characteristicvaluechanged', onData);
        await c.startNotifications();
      } catch (e) { if (id === CH_DATA) throw e; }
    }
    await (await service.getCharacteristic(CH_PROFILE)).writeValue(userProfile(profile));
    onStatus('Barfuß auf die Waage stellen und die Griffe halten.');
    try { return await finished; } finally { clearTimeout(hardTimer); clearTimeout(softTimer); }
  } finally {
    if (device.gatt.connected) device.gatt.disconnect();
  }
}
