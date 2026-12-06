# Masterplan: Audit-Umsetzung und Refactoring

**Umsetzung lokal beauftragt; keine Produktionsfreigabe.** Ziel ist eine Folge kleiner,
überprüfbarer Änderungen am bestehenden ASP.NET-Core-10-Monolithen. Grundlage sind
[Audit 01](AUDIT_01_DB_AND_SQLITE.md), [Audit 02](AUDIT_02_AUTH_AND_ROLES.md),
[Audit 03](AUDIT_03_API_AND_SERVICES.md), [Audit 04](AUDIT_04_FRONTEND_AND_MIGRATIONS.md),
[Backlog](REFACTORING_BACKLOG.md) und `.kilorules`.

## 1. Geltungsbereich und Rangfolge

Abgedeckt sind Zugangsschutz, Tests, SQLite und Backup, Web-Härtung, Projektberechtigungen,
Entra ID, Services/DTOs, XSS, lokale Assets, Tags, Frontend-Modularisierung,
D365-/MCP-Vorbereitung und überprüfte Altlastenbereinigung. Es wird kein Frameworkwechsel
und kein eigenständiger MCP-Server vorausgesetzt.

**Dieser Plan steuert die Reihenfolge.** Audit-Beispiele und das ältere Backlog sind
Hypothesen bzw. Entwürfe, keine ungeprüft zu übernehmenden Implementierungen. Widersprüche
vor dem jeweiligen Paket am Code und durch Tests auflösen. Insbesondere:

- Nur den Gast-Button zu entfernen schließt **nicht** die öffentliche Register-API.
- `User` und `Admin` dürfen Tasks und Anhänge heute gemeinsam bearbeiten; `Owner` ist ein
  fachlicher Bearbeiter, keine Zugriffskontrolle. Eine neue Autorenschaftspflicht für
  bestehende Rollen ist ohne ausdrückliche Produktentscheidung nicht Teil dieses Plans.
- SQLite-Journalmodus und vorhandene FK-Indizes nicht aus fehlender expliziter Konfiguration
  ableiten; tatsächliche Verbindungen, Migrationen und Abfragepläne prüfen.
- `UseAntiforgery` allein schützt nicht automatisch jedes JSON-/Minimal-API; für jede
  schreibende Route wirksame Validierung nachweisen. Audit-Code nicht blind übernehmen.
- Vorhandene API-Integrationstests und Upload-Checks behalten; die neue .NET- und
  Browser-Testbasis ersetzt weder Migrationstests noch eine vollständige Regression.

## 2. Leitplanken und Arbeit pro Paket

1. Vor jedem Paket Arbeitsbaum und aktuelle Referenzen lesen; vorhandene fremde Änderungen
   erhalten. Nur dokumentierte, zum Paket gehörende Dateien anfassen.
2. Detailplan und Schnittstellen prüfen; bei unklaren Berechtigungen oder produktiven
   Entscheidungen nicht raten. Kleinste Änderung und passende Regressionstests erstellen.
3. Nach jedem Codepaket `dotnet build` und relevante Tests ausführen; ab P02 zusätzlich
   den dokumentierten Gesamtcheck. Fehler und übersprungene Pflicht-Tests nicht als Erfolg
   ausgeben. Externe Systeme nur mit eigener Testumgebung prüfen.
4. Schemaänderungen nur als **neue** EF-Migrationen, zunächst auf isolierten Datenbanken.
   Migrationstests und Restore durchführen; die automatische Migration beim App-Start
   berücksichtigen. Keine Datenbanken, WAL-Dateien, Secrets oder personenbezogenen
   Testdaten committen.
5. Abschluss je Paket: Dateien, Befund, Testergebnisse, nicht ausgeführte Prüfungen,
   Risiken und Rollback dokumentieren; danach erst das nächste Paket starten.

**Produktionsgrenze:** Keine produktive DB öffnen, kopieren, migrieren oder Konten
deaktivieren und keine IIS-/Entra-Einstellungen ändern ohne ausdrückliche Betriebsfreigabe.
Für produktive Rollouts sind Wartungsfenster, geprüftes Backup, Verantwortliche und
Rückfallplan nötig. Temporäre Ressourcen eindeutig isolieren und nur selbst erzeugte
Ressourcen entfernen.

## 3. Reihenfolge und Abhängigkeiten

Ein Pfeil bedeutet echte fachliche Voraussetzung, nicht nur empfohlene Reihenfolge.
Sofortmaßnahmen P01 sollen nicht auf die vollständige Testsuite oder Entra warten.

| ID | Teilpaket und Ergebnis | Voraussetzung | Detail |
|---|---|---|---|
| P00 | Bestandsaufnahme, isolierte Testdaten und Backup-/Restore-Probe | — | [Grundlagen §P00](REFACTORING_DETAIL_GRUNDLAGEN.md#p00--bestandsaufnahme-und-sicherung) |
| P01 | Öffentliche Registrierung serverseitig schließen, alten Gast-Login entfernen | P00; Admin-Zugang bestätigen | [Sicherheit §P01](REFACTORING_DETAIL_SICHERHEIT.md#p01--offene-registrierung-und-alter-gast-login) |
| P02 | Node 24, vorhandene Tests, .NET-/Browser-Testbasis und CI | P00; P01 kann parallel konzipiert werden | [Grundlagen §P02](REFACTORING_DETAIL_GRUNDLAGEN.md#p02--testbasis-und-ci) |
| P03 | Kritische XSS-Sinks und URL-Prüfung | P02 für automatisierte Regression; P01 nicht blockieren | [Frontend §P03](REFACTORING_DETAIL_FRONTEND_INTEGRATION.md#p03--akute-xss-risiken) |
| P04 | SQLite WAL, Timeout und begründet ausgewählte Indizes | P00, P02 | [Grundlagen §P04](REFACTORING_DETAIL_GRUNDLAGEN.md#p04--sqlite-wal-timeout-und-indizes) |
| P05 | Konsistentes Online-Backup und Restore | P00, P02; P04 für WAL-Betriebsprüfung | [Grundlagen §P05](REFACTORING_DETAIL_GRUNDLAGEN.md#p05--online-backup-und-restore) |
| P06 | IIS/HTTPS, Proxy und Cookies | P02; reale Topologie vor Produktion klären | [Sicherheit §P06](REFACTORING_DETAIL_SICHERHEIT.md#p06--iis-proxy-und-cookies) |
| P07 | Antiforgery und explizite API-Fehler | P02, P06 | [Sicherheit §P07](REFACTORING_DETAIL_SICHERHEIT.md#p07--antiforgery-und-fehlerbehandlung) |
| P08 | Upload-Härtung und Regressionen | P02; P07 für geschützte Schreib-API | [Sicherheit §P08](REFACTORING_DETAIL_SICHERHEIT.md#p08--upload-härtung) |
| P09 | Membership-Schema und Zugriffsservice | P02, P05; Rechtematrix festlegen | [Sicherheit §P09](REFACTORING_DETAIL_SICHERHEIT.md#p09--membership-und-berechtigungsmodell) |
| P10 | Gast-Endpunkte, querybasierter Schutz und `/api/me` | P07, P09; Gast bis vollständig geschützt deaktiviert | [Sicherheit §P10](REFACTORING_DETAIL_SICHERHEIT.md#p10--autorisierung-und-api-me) |
| P11 | Entra-ID-Anbindung | P06, P07; Tenant/Identitätszuordnung freigegeben | [Sicherheit §P11](REFACTORING_DETAIL_SICHERHEIT.md#p11--entra-id) |
| P12 | Task-Service und DTO-Vertrag, D365-/MCP-fähiger Schnitt | P02, P09/P10 für Zugriffsvertrag | [Frontend/Integration §P12](REFACTORING_DETAIL_FRONTEND_INTEGRATION.md#p12--task-service-und-dtos) |
| P13 | Datenbankgestützte Tags und kontrollierter Import | P02, P05 | [Frontend/Integration §P13](REFACTORING_DETAIL_FRONTEND_INTEGRATION.md#p13--gemeinsame-tags) |
| P14 | Gast-Frontend und Deep-Links | P10; P03 | [Frontend/Integration §P14](REFACTORING_DETAIL_FRONTEND_INTEGRATION.md#p14--gast-frontend-und-deep-links) |
| P15 | CSS/JS modularisieren und Assets lokal bereitstellen | P02, P03; Tag-/Gast-Code abhängig von P13/P14 | [Frontend/Integration §P15](REFACTORING_DETAIL_FRONTEND_INTEGRATION.md#p15--frontend-module-assets-und-csp) |
| P16 | D365-Sync-Schema und Import-Grundlage | P05, P12; D365-Vertrag spezifizieren | [Frontend/Integration §P16](REFACTORING_DETAIL_FRONTEND_INTEGRATION.md#p16--d365-und-mcp-vorbereitung) |
| P17 | Geprüfte Altlastenbereinigung und Abschluss | Abhängigkeiten je Kandidat prüfen; P13 vor BoardConfig-Drop | [Frontend/Integration §P17](REFACTORING_DETAIL_FRONTEND_INTEGRATION.md#p17--altlasten-und-abschluss) |

P11 kann nach P06/P07 unabhängig von P12–P15 bearbeitet werden. P13 kann nach P05
unabhängig von Entra erfolgen. Parallele Änderungen an denselben Dateien, insbesondere
`Program.cs`, `index.html`, `api-client.js` und `PrKanbanContext.cs`, vermeiden.
P02 legt zuerst eine kleine lauffähige Basis an; weitere Tests entstehen mit den Paketen.

### Umsetzungsstand 06.12.2026

- **P00 teilweise:** Isolierte Integrationstests prüfen ein `VACUUM INTO`-Backup auf
  Integrität, Testdaten und Attachment-BLOB und starten die App mit der Sicherung neu.
  Ein weiterer isolierter Test prüft ein WAL-Backup während paralleler Schreibvorgänge
  auf Integrität, konsistente Werte und BLOB-Inhalt.
  Ein produktiver Backup-/Restore-Nachweis steht aus.
  Eine neue Basismigration ermöglicht den isolierten Start mit leerer Datenbank.
  Synthetischer Altstand und dessen Backup wurden migriert; reale Altstände und
  Kompatibilitätsgrenzen stehen in [Known Bugs](KNOWN_BUGS.md).
- **P01 weitgehend lokal umgesetzt:** Registrierung serverseitig gesperrt, Gast-Login
  entfernt, Admin-Bootstrap für vorhandene initialisierte Datenbanken ergänzt. Login,
  Admin-Benutzeranlage, Deaktivierung und Session-Sperre mit Testdaten geprüft; echter
  Admin-Zugang und Rollout bleiben Betriebsfreigaben.
- **P02 teilweise:** Node 24, lokales EF-10-Tool, .NET-Testprojekt, gemeinsame
  `run-checks.ps1`, CI für aktuelle Checks und Browser-Regressionen. Die reale Kette
  läuft für leere Testdatenbanken; synthetische Altstände sind teilweise geprüft.
  Repräsentative reale Altstände und der GitHub-CI-Lauf bleiben offen.
- **P03 teilweise:** Kartenwerte/-links, Filter-/Tag-Eingaben und Zeiteintragsliste
  gehärtet; historische Task-Beschreibungen und Kommentare werden für API-Ausgaben
  bereinigt. Weitere Sinks und alternative Ausgabepfade bleiben zu prüfen.
- **P04 teilweise:** WAL und verbindungsbezogener Busy-Timeout für die
  Anwendungskonfiguration ergänzt und isoliert getestet. Eine synthetische Indexanalyse
  bestätigt FK-Indizes im Snapshot und einen nur bei großer Task-Auswahl auffälligen
  Kandidaten; Provider-SQL, Schreibkosten und repräsentative Last bleiben zu messen.
  Die frisch migrierte Datenbank besitzt den Modellindex `ProjectBoardLeads(UserId)`
  nicht; ein eigener Index ist noch nicht ausreichend begründet.
  Reale Altstandsmigration und produktive Betriebsprüfung stehen aus.
- **P05 teilweise:** Opt-in Admin-API erstellt konsistente SQLite-Backups in einem
  konfigurierten, nicht unter `wwwroot` liegenden Verzeichnis. WAL-Schreiblast,
  BLOB-Erhalt, Fehlerbereinigung, Rollen und isolierter App-Restore sind geprüft.
  ACLs, Speicherplatz, Mehrprozess-Koordination, Verschlüsselung, Aufbewahrung und
  tatsächlicher Betriebs-Restore benötigen weiterhin Betriebsprüfung.
- **P06 teilweise:** Sicherheitsheader für MIME-Sniffing, Framing und Referrer
  sowie opt-in `X-Forwarded-Proto` für explizite Proxy-IP-Adressen ergänzt;
  vertrauenswürdige und gefälschte Header sowie Cookie-Flags isoliert getestet.
  Die localhost-CORS-Freigabe gilt nur noch in Development; Production erwartet
  Same-Origin-Clients und wurde auf fehlende CORS-Freigabe geprüft.
  Die tatsächliche IIS-Topologie, Produktions-HTTPS und Betriebsprüfung stehen aus.
- **P07 teilweise:** Unbehandelte Produktionsfehler liefern ProblemDetails ohne
  interne Ausnahmeinformationen. Swagger-Dokument und UI sind nur in Development
  erreichbar und wurden integriert geprüft. Schreibende API-Anfragen, einschließlich
  Login und Multipart, verlangen Antiforgery-Tokens; das Frontend bezieht diese vor
  jedem Schreibaufruf. Für alle 47 derzeit in Development-OpenAPI erfassten
  Schreiboperationen werden fehlende, ungültige und gültige Tokens geprüft;
  Multipart und Identitätswechsel sind ebenfalls getestet. Die Zeiterfassungs-
  Minimal-APIs sind nun ebenfalls in Development-OpenAPI enthalten. Individuelle
  Fehlerpfade und Staging-Prüfungen stehen noch aus; externe Schreibclients müssen
  angepasst werden.
- **P08 teilweise:** Der Upload-Service begrenzt das Einlesen auch bei falscher
  deklarierter Länge; Größen-, Längen- und Dateinamenfälle sind getestet. Ein
  Fake-Scanner-Prozess prüft unter Windows Abbruch und tatsächlichen 60-Sekunden-
  Timeout samt Bereinigung seines temporären Verzeichnisses. Isolierte Multipart-
  API-Tests prüfen 20 MiB, 20 MiB + 1 und das Request-Limit mit Fake-Scanner;
  letzteres liefert bei Kestrel-Formularbindung 400 statt 413. Echte Defender-Tests
  und die vollständige Paketabnahme stehen noch aus.
- **P15 teilweise:** Das Inline-CSS von Haupt- und Adminseite liegt in eigenen
  Dateien; HTML-/URL-Sicherheitshilfen liegen in einem
  ES-Modul, Zeit- und Stundeneingabe sowie Task-Normalisierungshilfen in weiteren Modulen;
  Theme-Initialisierung und Login-Dialog werden
  synchron aus eigenen Dateien geladen. Der Wochenkonflikt-Dialog ist ebenfalls
  ausgelagert; Abbrechen beendet ihn sofort. Wochenbuchungen erfolgen atomar
  über einen Serveraufruf mit Snapshot- und Sperrenprüfung. Die bisherige
  taskweite Ersetzung einschließlich fremder Buchungen bleibt als fachliches
  Risiko in [Known Bugs](KNOWN_BUGS.md) festgehalten. Globale WIP-Buttons verwenden
  registrierte Listener statt generierter Inline-Handler.
  Tailwind, Font Awesome, jsPDF und AutoTable werden mit Lockfile und
  Lizenzen lokal bereitgestellt; der Gesamtcheck prüft ihre Reproduzierbarkeit.
  Haupt- und Adminseite, einschließlich mobiler Admin-Darstellung, sowie der
  PDF-Export sind offline im Browser geprüft.
  Task-Sortierung und Positionsberechnung liegen ebenfalls in einem eigenen Modul.
  Auch die Swimlane-Gruppierung ist als unabhängig getestetes Modul ausgelagert;
  Ein- und Ausklappen ist im Browser geprüft.
  Kontext- und Board-Filter liegen in `board-filters.mjs`; Filter- und
  Archivverhalten sind auch in Board und Hierarchie im Browser geprüft.
  Gemeinsame Filter-Dropdowns sind ausgelagert; gespeicherte Owner-/Typfilter
  bleiben während des Ladens und bei Fehlern erhalten.
  Task-Karten werden in `task-card.mjs` dargestellt und gezielt getestet.
  Checklist-Zustand und -Darstellung liegen in `task-checklists.mjs`; Anlegen,
  Bearbeiten und Persistenz sind im Browser geprüft.
  Anhangsoberfläche und Upload-Warteschlange sind in `task-attachments.mjs`
  ausgelagert; der Browsertest simuliert die Anhangs-API und ersetzt keinen
  Betriebsmitteltest mit Windows Defender.
  Das verbleibende große ES-Modul ist aus `index.html` nach `board.js` ausgelagert,
  aber noch nicht fachlich vollständig aufgeteilt. Weitere JavaScript-Module,
  dynamische Darstellungen und CSP stehen noch aus.
- **P17 teilweise:** Veraltete Firebase-/Google-Bezeichner und das irreführende
  Google-Icon der lokalen Anmeldung wurden entfernt; Login und Logout sind jetzt
  nur einmal pro Klick registriert und im Browser geprüft. Das unbrauchbare alte
  Admin-Skript wurde nach Einführung des dokumentierten Bootstrap-Werkzeugs entfernt;
  Konsolen-Debugausgaben mit Benutzer- und Taskdaten entfallen. Taskdaten werden
  nicht mehr in localStorage zwischengespeichert oder daraus bei API-Fehlern angezeigt;
  vorhandene Alt-Caches bleiben zum Schutz möglicher ungesicherter Daten unangetastet
  und müssen nach Prüfung manuell entfernt werden. Verzögerte Task-/Auth-Antworten
  stellen die Sitzung nach Logout nicht wieder her; ein offener Task-Editor wird
  vor Logout nach Bestätigung geschlossen. Die doppelte Auth-Initialisierung
  wurde entfernt, damit Deep-Links den vollständigen Task-Ladevorgang abwarten.
  Fehler bei der Sitzungsprüfung werden sichtbar gemeldet; nur 401 bedeutet
  eine regulär nicht angemeldete Sitzung.
  Weitere Altlasten und die
  abschließende Bereinigung stehen aus.
- **P10 teilweise:** Zeiterfassungsrouten einschließlich Periodensperre verlangen
  jetzt Admin oder User; reine Gast- und rollenlose Accounts werden abgewiesen.
  Frühere Gastkonten mit User-Rolle bleiben davon unberührt. Membership-basierte
  Filterung und `/api/me` fehlen weiterhin. Lokale Rollenänderungen gelten für
  bestehende Cookies ab der nächsten Anfrage; Entzug und erneute Vergabe der
  Adminrolle wurden integriert geprüft.
- **P09 teilweise:** Membership-Tabelle und Migration mit restriktiven
  Datenbank-Constraints und leeren Standardrechten angelegt. Sie ändern noch keine
  Berechtigungen; Zugriffsservice, Rechtematrix und Vergabe fehlen. Keine globale
  Gastrolle vergeben, bevor P10 sämtliche Routen absichert.
- **P13 teilweise:** Gemeinsame Tags, API und expliziter konfliktgeprüfter Import
  aus dem jeweiligen Browser umgesetzt; Task-Tags bleiben erhalten. Verwendete Tags
  können derzeit nicht umbenannt oder gelöscht werden. Historische Datenbankquellen
  sind für Admins im Original sichtbar; gültige Definitionen können nach Vorschau
  und Bestätigung ausgewählt importiert werden, ohne Quellen oder Task-Tags zu
  löschen. Reale Altstände sind noch nicht geprüft.
- **P12 teilweise:** Task-Lesevertrag, Rollen, Sortierung, Pagination und
  ausgewählte Schreibverträge einschließlich Task-Verschiebung und deren
  Fehlerfällen sind für das spätere Service-Refactoring charakterisiert;
  der Umbau steht noch aus.
- **P11, P14 und P16:** noch nicht umgesetzt. Keine Produktionssysteme geändert.

Lokal geprüft: .NET-SDK 10.0.404, Node 24.19.0 und EF-CLI 10.0.15; 48 .NET-Tests,
130 Node-Tests, 28 Browser-Tests sowie Upload-Sicherheitschecks bestanden. Der
CI-Workflow wurde angelegt, aber noch nicht auf GitHub ausgeführt.

## 4. Test- und Freigabestufen

| Stufe | Mindestumfang | Ausführung |
|---|---|---|
| Schnell | Build; betroffene Unit-/Komponententests; Upload-Checks bei Änderungen daran | nach jedem kleinen Codepaket |
| Integration | API mit temporärer SQLite-DB; Rollen, Migrationen, Fehlerpfade | bei API-/Schema-/Security-Paketen und im Gesamtcheck |
| Browser | wenige echte Tests: Login → Task anlegen/verschieben → Neuladen, Deep-Link; später Gast- und Upload-Szenarien | nach größeren Frontend-/Auth-Änderungen und in CI |
| Betrieb | Backup-Restore; Smoke über HTTPS mit dediziertem Konto, nur lesende API-Prüfung | vor/nach ausdrücklich freigegebenem Deployment |

Die Testumgebung darf weder durch `PrKanbanContextFactory` noch `Database.Migrate()` auf
eine echte DB zeigen. Temporärer Dateipfad, Konfiguration, Serverport und Cleanup müssen
vor dem Teststart überprüft werden. Ein fehlender Pflicht-Test ist kein grüner Lauf.

## 5. Agenten- und Kostenstrategie

Dein Vorschlag ist sinnvoll: **kleine, klar abgegrenzte Aufgaben** können mit günstigeren
Agenten bearbeitet werden, sofern deren Ergebnis geprüft wird. Längere Laufzeit ist dafür
akzeptabel; Korrektheit und Datenschutz haben Vorrang. Modellpreise und tatsächliche
Einstellungen sind hier nicht nachgewiesen; keine Einsparhöhe versprechen.

- Geeignet: gezielte Dateiinventare, bekannte Testbefehle, kleine unabhängige Tests,
  Dokumentationsabgleich und klar spezifizierte, isolierte Änderungen. Den Kontext auf
  betroffene Dateien, Ergebnisformat und Abnahmekriterien begrenzen.
- Hohe Risiken – Auth/CSRF, Gast-/IDOR-Schutz, Entra-Verknüpfung, Migrationen,
  Backup/Restore und XSS – durch die verantwortliche Hauptinstanz entwerfen und anhand
  von Code und Tests prüfen; günstige Agenten können begrenzte Teilaufgaben übernehmen.
- Wenn Delegation tatsächlich mehr Aufwand spart: einen Agenten pro unabhängiger,
  hinreichend großer Teilaufgabe verwenden; keine konkurrierenden Edits derselben Datei
  oder parallele Migrationserstellung. Ergebnisse integrieren und verifizieren.
- Keine Repository-Inhalte, Zugangsdaten oder Datenbankinhalte an nicht autorisierte
  externe Dienste senden. Keine konkreten Modelle festschreiben: Agentenlaufzeit und
  Budget werden über die jeweils verfügbaren Einstellungen ausgewählt.

## 6. Externe Voraussetzungen und Stopps

Vor produktiver Einführung müssen Betreiber bzw. Produktverantwortliche bestätigen:
Backup-Ziel/Retention und Restore-Verantwortung; IIS-Topologie und vertraute Proxy-Adressen;
Gast-Bereiche und Schreibrechte; Entra-Tenant/App-Registrierung, Identitätszuordnung und
Notfallzugang; D365-Identitäts-/Synchronisationsvertrag; Importquellen bei abweichenden
Browser-Tags. Fehlen diese Angaben, lokale Arbeit und Tests fortsetzen, aber die betreffende
Produktivfreigabe nicht als erledigt markieren.
