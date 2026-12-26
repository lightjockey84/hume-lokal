# Hume Lokal

Inoffizielle Web-App für Hume Band 2.0 und Hume Body Pod. Ohne Abo, Konto oder Cloud.
Nicht mit Hume Health verbunden. Kein Medizinprodukt.

## Starten

Web Bluetooth braucht HTTPS (oder `localhost`).

- **Am PC:** `python3 -m http.server 8000` in diesem Ordner, dann `http://localhost:8000` in Chrome/Edge.
- **Am Handy:** Ordner bei einem HTTPS-Webspace hochladen (z. B. GitHub Pages).
  Android: Chrome → „App installieren“. iPhone: in der Browser-App „Bluefy“ öffnen (Safari kann kein Bluetooth).

Vor dem Verbinden die Hume-App ganz schließen: Band und Pod nehmen nur eine Verbindung an.

## Apple Health und KI-Bericht

Siehe `KURZBEFEHLE.md`.

## Tests

    node test/logic.test.mjs

## Herkunft und Lizenz

GPL-3.0 (`LICENSE`).
- Band-Protokoll: brendangooden/j2208-band-tools.
  `protocol.js`, `history.js`, `ble.js`, `charts.js` stammen (teils angepasst) aus Remaxmobility/Hume, MIT (`LICENSE.band-code-MIT`).
- Pod-Protokoll: oliexdev/openScale, `BodyPod2Handler.kt`, GPL-3.0.
