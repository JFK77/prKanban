# Detailplan: Testbasis, SQLite und Backup

Übergeordnete Reihenfolge und Arbeitsregeln: [Masterplan](REFACTORING_MASTERPLAN.md).
Dateipfade sind relativ zum Projekt-Root. Die Pakete beschreiben Arbeit, die noch aussteht.

## P00 — Bestandsaufnahme und Sicherung

**Ziel:** Ausgangszustand erfassen und Änderungen ohne Risiko für Bestandsdaten testen.

1. `git status --short` prüfen; Änderungen Dritter, unversionierte Dokumente und
   Werkzeugkonfigurationen nicht überschreiben oder löschen.
2. Laufzeitpfade, Startup-Migration (`Backend/PrKanban.Backend/Program.cs`) und hartcodierten
   Design-Time-Pfad (`Data/PrKanbanContextFactory.cs`) erfassen. Testserver nur mit eigener
   expliziter `ConnectionStrings__DefaultConnection` und eigenem temporärem Verzeichnis starten.
3. Für Test-/Staging eine repräsentative, autorisiert bereitgestellte Datenbankkopie verwenden;
   ggf. synthetische Daten anlegen. Bestehende Sicherungsanleitung in
   `PRODUKTIONSUPDATE.md` und `ADMIN_HANDOVER.md` auf Anwendbarkeit prüfen.
4. Vor Freigabe produktiver Änderungen ein konsistentes Backup und Wiederherstellung in
   isoliertem Ziel nachweisen; bei Datei-Kopie alle Schreiber stoppen oder SQLite-Backup-API
   verwenden. Details der Betriebsumgebung und des Backups nicht ins Repository schreiben.

**Akzeptanz:** Test und Restore verwenden ausschließlich verifizierte isolierte Pfade;
Verantwortliche, Wiederherstellungsschritte und Abbruchbedingungen stehen fest.
**Prüfung:** isolierte Kopie öffnen, `PRAGMA integrity_check`, relevante Datensätze und
Anmeldung mit Testkonto prüfen. Kein produktiver Eingriff ohne Freigabe.
**Rückfall:** Keine Schemaänderung; Testressourcen nur anhand expliziter eigener Pfade entfernen.

## P02 — Testbasis und CI

**Ziel:** Verlässliche, wiederholbare Tests vor großen Umbauten; P01 darf durch Tooling nicht
verzögert werden.

**Betroffene Bereiche:** `Backend/PrKanban.Backend/tests/`,
`Backend/PrKanban.AttachmentSecurityChecks/`, neues .NET-Testprojekt, Browser-Tests,
Test-Einstieg, `.github/workflows/` und Backend-README.

1. Node 24 projektbezogen verfügbar machen und `node --version` prüfen. .NET 10 und eine
   mit EF Core 10 kompatible `dotnet-ef`-10-Version festlegen; auf dieser Maschine wurde
   zuvor Node 14 und EF-CLI 11 festgestellt. Keine systemweite Änderung ohne Zustimmung.
2. Bestehende Tests zunächst unverändert ausführen und Baseline samt fehlgeschlagenen und
   übersprungenen Tests festhalten:
   - `dotnet build Backend\PrKanban.Backend\PrKanban.Backend.csproj`
   - `node --test Backend\PrKanban.Backend\tests\*.test.mjs`
   - `dotnet run --project Backend\PrKanban.AttachmentSecurityChecks`
   Versions-/Shellabhängigkeiten des Node-Befehls prüfen; falls nötig Testdateien explizit
   an den Runner übergeben. Integrationstests bauen und starten eigene Prozesse: Port, DB,
   Umgebung und Bereinigung vor Ausführung prüfen.
3. Ein .NET-Testprojekt mit passender Testplattform anlegen: zunächst schmale Tests für
   Task-Move/Reihenfolge und Zeitbuchungsdauer/Sperrung; Fehler- und Grenzfälle abdecken.
   Temporäre SQLite-Datenbanken statt Provider-InMemory für relationale Semantik verwenden.
   Existierende Upload-Prüfungen behalten, bis Ersatz nachweisbar gleichwertig ist.
4. API-Integrationstests für Login/Rollen, Tasks/Hierarchie und Neustart/Persistenz ergänzen.
   Die echte Kette wird für eine leere Testdatei und einen synthetischen älteren
   Stand geprüft; der Haupt-API- und Browser-Test starten mit leerer Testdatei.
   Separat eine autorisierte repräsentative ältere Datenbankkopie migrieren und
   wiederherstellen; künstliche Migrationshistorien sind dafür kein Ersatz.
5. Kleines Browserprojekt, z. B. Playwright: Login, Task anlegen und verschieben,
   Neuladen/Persistenz und Deep-Link. Testkonten und DB selbst erzeugen; Scanner im Test
   ersetzen. Kein Internetzugriff zur App-Laufzeit als vorausgesetzt annehmen.
6. Einen dokumentierten lokalen Einstieg und CI-Job für Build und Tests anlegen. Fehlende
   Tools, nicht gestartete Tests oder Skips von Pflichtprüfungen müssen den Gesamtstatus
   sichtbar fehlschlagen lassen. Testserver beenden und eigene Dateien bereinigen.
7. Separaten Deployment-Smoke definieren: HTTPS, Login mit dediziertem Testkonto
   und lesende API; ausdrücklich freigegebenes Ziel und keine committed Credentials.
   Die Anleitung steht im Backend-README. Login aktualisiert `LastLoginAt`, und
   Fehlversuche können das Konto sperren; der Smoke ist deshalb nicht vollständig
   lesend und wird nicht automatisch gegen ein Betriebsziel ausgeführt.

**Akzeptanz:** Ein dokumentierter Befehl und CI decken Build, vorhandene Tests, .NET- und
Browserfälle ab. Testberichte zeigen Anzahl, Fehler und Skips; eine absichtlich fehlende
Pflichtvoraussetzung ergibt keinen grünen Gesamtstatus.
**Prüfstand:** Der lokale Gesamtcheck besteht mit Node 24.19.0. Mit dem im
Standard-PATH vorhandenen Node 14.21.3 bricht `run-checks.ps1` vor den Tests mit
einem Fehler und Exitcode 1 ab; ein GitHub-CI-Lauf steht weiterhin aus.
**Prüfung:** Gesamtcheck in sauberer Testumgebung ausführen; zusätzlich fehlerhafte
Voraussetzung simulieren. Kein Test gegen reale Daten. **Rückfall:** Testtooling isoliert
zurücknehmen; vorhandene Checks und Dokumentation erhalten.

## P04 — SQLite WAL, Timeout und Indizes

**Voraussetzungen:** P00, P02. **Dateien:** `Program.cs`, `appsettings*.json`,
`Data/PrKanbanContext.cs`, ggf. neuer Interceptor unter `Data/`, neue Migration und Tests.

1. Vor Änderung mit frischer und bereits existierender **Test-DB** den tatsächlichen
   `journal_mode`, `busy_timeout`, Connection-/Command-Timeout und das Verhalten bei
   mehreren geöffneten Verbindungen messen. SQLite-/Provider-Verhalten, Connection-Pooling
   und vorhandene Konventionsindizes nicht aus dem Quelltext allein erraten.
2. `Default Timeout=15` im gültigen Microsoft.Data.Sqlite-Connection-String vorsehen;
   `journal_mode` und `busy_timeout` **nicht** als Connection-String-Keywords setzen.
   `DbConnectionInterceptor` nach erfolgreichem Öffnen für synchrone und asynchrone
   Verbindungen implementieren: `PRAGMA journal_mode=WAL;` und
   `PRAGMA busy_timeout=15000;`. Resultat des Journalmodus prüfen und Fehler sichtbar
   machen; keine PRAGMAs auf noch geschlossener Verbindung ausführen.
3. Für bereits offen übergebene Verbindungen und Design-Time-/Testkonfigurationen explizit
   prüfen, welche Initialisierung tatsächlich ausgeführt wird. `busy_timeout` ist
   verbindungsbezogen; WAL ist datenbankbezogen persistent. Interaktion von Provider-Retry,
   Command-Timeout und PRAGMA unter Konkurrenz messen statt eine Wartezeit zu versprechen.
   `synchronous` nicht ohne begründete Haltbarkeits-/Betriebsentscheidung ändern.
4. Snapshot und migrationsseitige Indizes sowie reale Queries/`EXPLAIN QUERY PLAN`
   prüfen. Nur fehlende, messbar hilfreiche Indizes in neuer Migration ergänzen;
   bestehende FK-Konventionsindizes nicht duplizieren.
   Eine synthetische In-Memory-Analyse bestätigte die FK-Indizes im Snapshot und
   zeigte einen möglichen Nutzen von `TimeEntries(Locked, StartTime)` bei großer
   Task-Auswahl. EF-generiertes SQL, repräsentative Daten und Schreibkosten wurden
   dabei nicht gemessen; keine Indexmigration allein auf dieser Grundlage erstellen.
   Ein späterer Schemaabgleich zeigte, dass der Modell-FK-Index
   `ProjectBoardLeads(UserId)` in der frisch migrierten Datenbank fehlt; vor einer
   Indexmigration ebenfalls Nutzung und Schreibkosten messen.

**Akzeptanz:** Frische und erneut geöffnete Testverbindungen zeigen die vorgesehenen
Einstellungen; Leser/Schreiber-Szenario und Fehlermeldung unter konkurrierenden Schreibern
sind reproduzierbar. Keine unbegründeten doppelten Indizes.
**Prüfung:** Integrationstests synchron/asynchron, Neustart und Parallelzugriff;
Migrationslauf von Altstand auf Testkopie; Build/Gesamtcheck.
**Rückfall:** Konfigurationsänderung zurücknehmen, Journalmodus auf isolierter Kopie und
Sidecar-/Backup-Strategie prüfen; produktiver Rückwechsel nur im Wartungsfenster.

## P05 — Online-Backup und Restore

**Voraussetzungen:** P00/P02; mit WAL aus P04 testen. **Dateien:** Backup-Service/Interface,
DI in `Program.cs`, ggf. `AdminDatabaseController.cs`, Betriebshandbücher und Tests.

1. SQLite `VACUUM INTO` für eine konsistente Einzeldatei unter laufendem Betrieb oder
   `SqliteConnection.BackupDatabase` evaluieren; `VACUUM INTO` außerhalb einer Transaktion
   auf ein nicht vorhandenes Ziel ausführen. Pfadwerte sicher binden, nicht SQL konkatenieren.
2. Admin-only-Auslösung und konfiguriertes, nicht öffentliches Ziel entwerfen; nur
   serverseitig kontrollierte Pfade/Dateinamen zulassen. Schreibrechte, freie Kapazität,
   parallele Läufe, Dateinamenskollisionen, Fehler und Audit-Logs behandeln.
3. Retention/automatischer Zeitplan nur nach Betriebsentscheidung; keine Löschung fremder
   Dateien. Geplante Features nicht als bereits vorhandene Funktion ausgeben.
4. Restore-Prozedur auf isoliertem Ziel inkl. Datenbank, App-Konfiguration und ggf.
   Data-Protection-Schlüsseln dokumentieren; Schlüssel und Backups geschützt verwahren.

**Akzeptanz:** Backup ist während paralleler Testschreibvorgänge konsistent, enthält
Attachments und lässt sich auf isolierter Instanz öffnen; gescheiterte Sicherung meldet
Fehler und erzeugt keine Erfolgsmeldung.
**Prüfung:** paralleler Writer, Restore, `PRAGMA integrity_check`, Vergleich repräsentativer
Daten/BLOBs und Zugriffsrechte; Build/Gesamtcheck.
**Rückfall:** Bisherige konsistente Offline-Sicherung nach Betriebsanleitung beibehalten;
keine Produktionsdateien ohne Freigabe ersetzen.
