// Lokale Ablage (IndexedDB). Nichts verlässt das Gerät.
let dbp;
const db = () => (dbp ??= new Promise((res, rej) => {
  const q = indexedDB.open('hume-lokal', 1);
  q.onupgradeneeded = () => q.result.createObjectStore('records', { keyPath: ['type', 't'] });
  q.onsuccess = () => res(q.result);
  q.onerror = () => rej(q.error);
}));
const done = (tx) => new Promise((res, rej) => { tx.oncomplete = () => res(); tx.onerror = tx.onabort = () => rej(tx.error); });

/** Speichert Datensätze; neuere Stände ersetzen ältere (z. B. Tagessummen von heute). */
export async function put(type, records) {
  const tx = (await db()).transaction('records', 'readwrite');
  const os = tx.objectStore('records');
  for (const rec of records) {
    const t = +rec.time;
    const q = os.get([type, t]);
    q.onsuccess = () => {
      // Ein unvollständiger Schlafblock darf einen vollständigen nicht überschreiben.
      if (type === 'sleep' && q.result && q.result.rec.stages.length > rec.stages.length) return;
      os.put({ type, t, rec });
    };
  }
  await done(tx);
}

async function rows() {
  const q = (await db()).transaction('records').objectStore('records').getAll();
  return new Promise((res, rej) => { q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
}

export async function all() {
  const out = {};
  for (const { type, rec } of await rows()) (out[type] ??= []).push({ ...rec, time: new Date(rec.time), ...(rec.end && { end: new Date(rec.end) }) });
  return out; // wegen des Schlüssels [type, t] bereits zeitlich sortiert
}

export async function exportJson(profile) {
  return JSON.stringify({ app: 'hume-lokal', version: 1, profile, rows: await rows() });
}

export async function importJson(text) {
  const data = JSON.parse(text);
  if (data.app !== 'hume-lokal' || !Array.isArray(data.rows)) throw new Error('Keine Sicherung dieser App.');
  const byType = {};
  for (const { type, rec } of data.rows) (byType[type] ??= []).push({ ...rec, time: new Date(rec.time) });
  for (const [type, recs] of Object.entries(byType)) await put(type, recs);
  return data.profile;
}

export async function clear() {
  const tx = (await db()).transaction('records', 'readwrite');
  tx.objectStore('records').clear();
  await done(tx);
}
