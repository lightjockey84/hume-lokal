// Körperzusammensetzung aus Gewicht + Impedanz mit veröffentlichten BIA-Formeln.
// Das sind NICHT die Formeln von Hume – Werte weichen ab, der Trend zählt.

/** Ganzkörper-Widerstand: Mittel aus rechtem und linkem Pfad (Arm + Rumpf + Bein). */
export function wholeBody(s) {
  if (!s) return null;
  const r = (s[0] + s[1]) / 2 + s[2] + (s[3] + s[4]) / 2;
  return r >= 100 && r <= 1500 ? r : null;
}

export function bodyComposition(m, profile) {
  const { height, sex, age, fatOffset = 0 } = profile;
  const out = { weight: m.weight, bmi: m.weight / (height / 100) ** 2 };
  const lo = wholeBody(m.low), hi = wholeBody(m.high);
  if (!lo || !hi) return out;
  // Die Formeln gelten für 50 kHz; das Mittel beider Frequenzen dient als Näherung.
  const r = (lo + hi) / 2, male = sex === 'm', ri = height ** 2 / r, w = m.weight;
  // Fettfreie Masse und Körperwasser: Sun et al. 2003
  let ffm = male ? -10.68 + 0.65 * ri + 0.26 * w + 0.02 * r : -9.53 + 0.69 * ri + 0.17 * w + 0.02 * r;
  const fat = Math.min(60, Math.max(3, ((w - ffm) / w) * 100 + fatOffset));
  ffm = w * (1 - fat / 100);
  const water = male ? 1.2 + 0.45 * ri + 0.18 * w : 3.75 + 0.45 * ri + 0.11 * w;
  return {
    ...out,
    fat,
    fatMass: w - ffm,
    leanMass: ffm,
    // Skelettmuskelmasse: Janssen et al. 2000
    muscle: 0.401 * ri + (male ? 3.825 : 0) - 0.071 * age + 5.102,
    water: (water / w) * 100,
    bmr: 370 + 21.6 * ffm, // Katch-McArdle
    resistance: r,
  };
}
