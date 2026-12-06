# Known Bugs

Stand: 3. Dezember 2026

Diese Liste ist keine vollständige Aussage über alle möglichen Fehler der App.

## Offenes Risiko: Migration unbekannter Altdatenbanken

Der ursprünglich beobachtete Fehler einer leeren Datenbank (`no such table: Tasks`)
ist für neue Datenbanken behoben: Eine neue vorgeschaltete Basismigration legt die
Grundtabellen an; ein isolierter App-Start und die gesamte erkannte Kette wurden
geprüft. `dotnet ef migrations list --no-connect` zeigt weiterhin, dass EF Core die
ursprüngliche `InitialCreate`-Migration
überhaupt nicht erkennt: Ihrem Designer fehlen die `DbContext`- und
`Migration`-Attribute. Sie wird deshalb bei einer leeren Datenbank nicht ausgeführt.

Auch das bloße Aktivieren dieser historischen Migration wäre keine nachgewiesene
Reparatur: Sie erstellt `Task` und `BoardConfig`, während spätere Migrationen und
das aktuelle Modell `Tasks` bzw. `BoardConfigs` erwarten; außerdem enthält sie
kein `TagsJson` und `AspNetUsers` kein `LastLoginAt`; diese Spalten sind im
aktuellen Modell enthalten. Spätere Migrationen ergänzen `EstimatedHours`, aber
keine explizite Migration für `TagsJson` oder `LastLoginAt` wurde gefunden.
Bereits initialisierte Datenbanken können unterschiedliche Schemata und
Migrationshistorien haben. Die Basismigration prüft Grundtabellen, wichtige Spalten
und eine bekannte Historie; fehlende Historie und bestimmte inkompatible Altschemata
werden abgewiesen. Diese Prüfung beweist **nicht**, dass alle späteren Schema- und
Historienstände zusammenpassen. Vor einem Upgrade weiterhin ein Backup erstellen und
eine autorisierte repräsentative Kopie samt Restore prüfen; keine Produktionsfreigabe
ist erfolgt. Die Basismigration hat bewusst keinen automatischen Down-Pfad.

Isolierte Tests migrieren eine leere Datenbank sowie einen synthetischen älteren
Migrationsstand mit Task und Attachment-BLOB; auch dessen Backup wird wiederhergestellt
und erneut migriert. Ein Test verwendet weiterhin eine künstlich ergänzte Historie;
keiner dieser Fälle belegt die Kompatibilität aller realen Altdatenbanken.

Der Vergleich einer frisch migrierten Datenbank mit dem EF-Modell ergab außerdem einen
fehlenden Modell-FK-Index auf `ProjectBoardLeads(UserId)` in der historischen Kette.
Sein Nutzen und seine Schreibkosten sind vor einer separaten Indexmigration zu messen.

## Offenes Risiko: Taskweite Ersetzung von Zeitbuchungen

Beim Ersetzen werden weiterhin alle Einträge des Tasks an den ausgewählten UTC-Tagen
ersetzt, auch Einträge anderer Benutzer. Der Dialog weist darauf hin. Die fachliche
Abgrenzung und ein vollständiges Mitgliedschafts-/Gastberechtigungsmodell sind offen;
die neue Wochen-API ist auf Admin und User beschränkt. Vor erneuten Versuchen nach
einer verlorenen Antwort den aktuellen Stand prüfen.

## Behobene bzw. nicht mehr reproduzierbare Fehler

### Falsche Kalenderwochen an Jahresgrenzen

Wochenanzeige und Buchungskommentare verwenden jetzt ISO-8601-Kalenderwochen.
Tests berücksichtigen Jahreswechsel und Sommerzeit.

### Wochenbuchungen ohne Atomarität

Die Wochenbuchung erfolgt über einen transaktionalen Serveraufruf. Vor dem Ersetzen
prüft der Server den gelesenen Snapshot und gesperrte Einträge; bei Konflikten
erfolgt keine Änderung. Isolierte Tests decken Rollback, konkurrierende Schreiber
und den Browserablauf ab. Die oben beschriebene taskweite Ersetzungssemantik bleibt.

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
