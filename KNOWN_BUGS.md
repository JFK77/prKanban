# Known Bugs

Stand: 3. Dezember 2026

Die beiden hier zuvor dokumentierten Fehler sind aktuell nicht mehr offen.
Diese Liste ist keine vollständige Aussage über alle möglichen Fehler der App.

## Behobene bzw. nicht mehr reproduzierbare Fehler

### Task-Typ wird nicht gespeichert

Der Task-Typ wird beim Aktualisieren übernommen. Am 2. Dezember 2026 wurde
die Änderung in einer isolierten Datenbankkopie über die Oberfläche getestet;
der neue Wert blieb nach dem Neuladen erhalten.

### Drag & Drop in die Done-Spalte

Der zuvor gemeldete Fehler ist nach manuellem Test durch den Nutzer nicht mehr
reproduzierbar. Zusätzlich wurden am 2. Dezember 2026 beide Done-Unterspalten
mit simulierten Drag-Ereignissen und einer isolierten Datenbankkopie getestet.
Die Position wurde gespeichert; für Done/Done wurde sie auch nach Neuladen
überprüft.
