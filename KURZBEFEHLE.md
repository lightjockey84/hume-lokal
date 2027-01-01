# Zwei Kurzbefehle fürs iPhone

Die Namen der Aktionen können je nach iOS-Version leicht abweichen.

## „Health Export“

Für jede Zeile der Tabelle diesen Block bauen:

1. **Health-Messungen suchen**: Art laut Tabelle, Startdatum in den letzten 35 Tagen, ggf. gruppieren nach Tag.
2. **Mit jedem wiederholen**
3. darin **Text**: wie in der Spalte „Text“. Beim Datum „Datumsformat: ISO 8601“ mit Uhrzeit wählen.

| Art in Health | Gruppieren | Text |
|---|---|---|
| Schritte (je Quelle einzeln) | Stunde | `steps;Startdatum;Wert` |
| Ruhepuls | Tag | `rhr;Startdatum;Wert` |
| Herzfrequenzvariabilität | Tag | `hrv;Startdatum;Wert` |
| Gewicht | Tag | `weight;Startdatum;Wert` |
| Körperfettanteil | Tag | `fat;Startdatum;Wert` |
| Fettfreie Körpermasse | Tag | `lean;Startdatum;Wert` |
| Blutdruck systolisch | – | `sys;Startdatum;Wert` |
| Blutdruck diastolisch | – | `dia;Startdatum;Wert` |
| Schlaf (letzte 14 Tage) | – | `sleep;Startdatum;Enddatum;Wert` |
| Trainings | – | `workout;Startdatum;Enddatum;Trainingsart` |

Die Trainings-Zeile ist noch nicht am iPhone geprüft. Je nach iOS heißt die Aktion „Trainings suchen“.

Nach jedem „Wiederholen“ die Ergebnisse mit **Zu Variable hinzufügen** (Variable `Export`) sammeln.
Am Ende: **Text kombinieren** (Export, neue Zeilen) → **In die Zwischenablage kopieren**.

**Schritte:** Filter „Quelle ist <dein iPhone>“ und nach Stunde gruppieren. Die App gleicht sie
stundenweise mit dem Band ab. Andere Quellen nicht mit abfragen.

Fange mit Schritten an, teste den Import und ergänze dann den Rest.
Liefert eine Art nichts, schreibt deine Uhr sie nicht nach Apple Health.

## „KI-Bericht“

1. **Zwischenablage abrufen**
2. **Modell verwenden** (Apple Intelligence: „Auf dem Gerät“ oder „Private Cloud Compute“), Eingabe: Zwischenablage
3. **Ergebnis anzeigen**
