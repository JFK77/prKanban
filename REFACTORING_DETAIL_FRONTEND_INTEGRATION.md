# Detailplan: Frontend, Services und Integration

[Masterplan und Abhängigkeiten](REFACTORING_MASTERPLAN.md). Vor jeder Extraktion aktuelle
Aufrufstellen prüfen und Verhaltenstests ergänzen; vorhandene API-Verträge bleiben erhalten.
Mechanische, klar eingegrenzte Extraktionen und Einzeltests sind delegierbar, Architektur-,
XSS-, Migrations- und Berechtigungsentscheidungen bleiben bei der Hauptinstanz.

## P03 — Akute XSS-Risiken

**Voraussetzung:** P02 für automatisierte Regression; unabhängige akute Fixes nicht wegen
vollständiger Browser-Suite verzögern. **Dateien:** `wwwroot/index.html`, JS-Module,
`Services/TaskDescriptionSanitizer.cs` und weitere tatsächlich eingesetzte Sanitizer,
relevante Tests.

1. Audit-Inventar aller `innerHTML`, `insertAdjacentHTML` und vergleichbaren DOM-Sinks
   gegen aktuellen Stand abgleichen. Je Stelle Ursprung, Zielkontext, vertrauenswürdigen
   Inhalt und Nutzung in Attributen/URLs/Event-Handlern erfassen.
2. Höchstrisiko-Sinks mit Daten aus Tasks, Nutzern, Tags und Fremdsystemen zuerst beheben:
   für Klartext `textContent`/DOM-APIs; für erlaubten Rich-Text genau definierte,
   serverseitig und bei Altdaten verlässlich angewandte Sanitization. URL-Schemata für
   Links/Bilder beschränken; HTML-Escaping nicht mit JavaScript- oder URL-Escaping
   verwechseln. Keine interpolierten untrusted Werte in Inline-Handler einsetzen.
3. Bestehende gespeicherte Inhalte und alle alternativen Schreib-/Lesepfade einbeziehen.
   Bereinigung historischer Daten nur nach Backup und Produktentscheidung.

**Akzeptanz:** Priorisierte gespeicherte und reflektierte Payloads werden nicht ausgeführt;
zulässige Rich-Text-Funktionen und Links bleiben nutzbar. Nicht bearbeitete Sinks im
Inventar ausdrücklich mit Risiko und Folgepaket auflisten.
**Prüfung:** echte Browserfälle mit bösartigen Titeln, Attributen, Tags, URLs und Alt-Rich-
Text, plus API-Sanitizer-Tests; Build und relevante Node-Tests.
**Rückfall:** nur sichere Alternativdarstellung als Text; keine erneute Freigabe bekannter
unsicherer Sinks.

## P12 — Task-Service und DTOs

**Voraussetzungen:** P02, P09/P10. **Dateien:** `Controllers/TasksController.cs`,
`TimeEntryEndpoints.cs`, bestehende Task-/Board-/TimeEntry-Services, DTOs und Tests.

**Teilstand:** Integrationstests charakterisieren Task-Listen und Einzeldetails
für Admin, User und anonyme Aufrufe einschließlich Antwort-Hülle, 404, Sortierung
bei gleichem Änderungszeitpunkt und Pagination. Create/Update und Archivierung
sind für ausgewählte Erfolgs-, Fehler- und Berechtigungsfälle sowie die initialen
Positionen und Statusereignisse charakterisiert. API-Tests prüfen Task-Verschiebungen
durch Admin und User, persistierte Reihenfolge sowie 400/409-Fehler ohne
Zustandsänderung und anonymen Zugriff; Move-Service-Tests ergänzen dies. Der
Service-/DTO-Umbau und die vollständige
Charakterisierung aller Schreiboperationen stehen noch aus.

1. Pro Task-Route JSON-Felder, Statuscodes, Nebenwirkungen, Reihenfolge, Nummerierung,
   Transaktionsgrenzen, Sanitization und Berechtigung charakterisieren. Bestehende Routen
   einschließlich Time-Entry-Routen beibehalten; kein ungeplanter `/api/v1`-Umzug.
2. Fachlogik in kleinen Schritten aus Endpunkten in bestehende oder gezielt ergänzte
   Services verlagern: zuerst Task-Verschieben/Reihenfolge/WIP, dann Erstellen/Bearbeiten,
   anschließend projektspezifische Board-Abfragen. `TimeEntryService` und
   `ProjectBoardService` auf Verantwortlichkeiten prüfen, nicht wahllos duplizieren.
   Resource-Zugriff über P09/P10 auch bei späteren Service-Nutzern durchsetzen.
3. Explizite Request-/Response-DTOs statt unbeabsichtigter EF-Entity-Ausgaben einführen;
   JSON-Form und semantisches Verhalten für vorhandene Clients kompatibel halten.
   Autorisierung und Transaktion pro Operation explizit dokumentieren.
4. List-/Board-Queries auf Projection und N+1 prüfen; Attachment-BLOBs nicht für Listen
   laden. Servicevertrag soll später import- und MCP-fähig sein, ohne HTTP-Objekte oder
   simulierten Benutzerkontext zu benötigen. Trusted-Service-Identität und Berechtigungen
   vor echten neuen Aufrufern gesondert definieren.

**Akzeptanz:** Vorher-/Nachher-API-Vertrag und fachliche Resultate sind gleich; keine
Umgehung des Ressourcenschutzes und keine neue direkte Entity-/BLOB-Ausgabe.
**Prüfung:** Charakterisierungstests für Move/WIP/Konflikt, Time-Entry, Sanitization,
Berechtigung, Transaktionsfehler und DTO-Form; SQL-/Queryprüfung, Build/Gesamtcheck.
**Rückfall:** kleine Extraktionsschritte getrennt zurücknehmen; kein API- oder
Schema-Rollback ohne Datenverträglichkeitsprüfung.

## P13 — Gemeinsame Tags

**Voraussetzungen:** P02, P05. **Dateien:** `Models/`, `Data/PrKanbanContext.cs`,
neue Migration, Tag-API/Service, `wwwroot/index.html`/Admin-Oberfläche und Tests.

**Teilstand:** `TagConfigurations` und `/api/v1/tags` sind implementiert; Admins
verwalten gemeinsame Definitionen, Admin/User lesen sie. Der Browser zeigt lokale
Definitionen mit Konflikten zur gemeinsamen Konfiguration und importiert erst nach
Bestätigung; ein Konflikt verwirft den gesamten Import, lokale Daten bleiben erhalten.
Unbekannte Task-Tags bleiben sichtbar und beim Speichern erhalten. API-Ausfälle
werden angezeigt, nicht durch lokale Konfiguration verdeckt. Das Umbenennen oder
Löschen verwendeter Tags wird bewusst mit 409 abgewiesen, statt wie früher
Task-Zuweisungen einzeln zu ändern; diese müssen zunächst entfernt werden.
Historische `BoardConfigs.TagsConfigJson`-Werte können Admins quellenweise als
unveränderten Originaltext prüfen und gültige Name/Farbe-Definitionen nach
Konfliktvorschau einzeln auswählen und bestätigt importieren. Ungültige oder
unbekannte Formate werden abgewiesen; keine Quelle oder Task-Tags werden gelöscht.
Nach erfolgreichem Import und fehlgeschlagenem Neuladen wird der Teilerfolg
angezeigt und weitere Importe werden bis zum Neuladen gesperrt. Reale Altbestände
bleiben ungeprüft.

1. Aktuelle `kanban_tagsConfig`-Struktur, Farben, Namensvergleich und bestehende Tagwerte
   in Tasks sowie Unterscheidung zu bereits DB-gestützten Task-Typen/Workflows erfassen.
   Die scheinbare `BoardConfigAPI`-Synchronisation ruft derzeit einen nicht vorhandenen
   Endpunkt auf; Admin-Änderungen werden lokal gespeichert. Beim Import zusätzlich
   mögliche historische `BoardConfigs.TagsConfigJson`-Werte als getrennte Quellen
   inventarisieren, nicht ungeprüft zusammenführen oder löschen.
2. `TagConfigurations` mit validiertem Namen/Farbe und eindeutigem Vergleich definieren;
   Migrations- und API-Vertrag einschließlich Fehlern und Verwaltungsberechtigungen
   festlegen. Tasks dürfen durch Schemaänderung ihre Tags nicht verlieren.
3. UI auf gemeinsame Tag-API umstellen. Den einmaligen Import vorhandener localStorage-
   Daten explizit und administrativ kontrolliert anbieten: Quelle anzeigen, Unterschiede
   und Konflikte mehrerer Browser sichtbar machen, keinen automatischen Last-Writer-Wins-
   Import. Keine lokalen Daten löschen, bevor Import überprüft und bestätigt ist.
4. Leere Datenbank, fehlende API, Offline-/Fehlerzustand und bestehende unbekannte
   Task-Tags behandeln; kein stiller Erfolg bei fehlgeschlagenem Speichern.

**Akzeptanz:** Zwei Clients sehen nach Refresh dieselbe Konfiguration; Konflikte und
ungültige Werte werden explizit behandelt; Task-Tags bleiben erhalten.
**Prüfung:** Migration, API-/Autorisierungstests, zwei isolierte Browser mit
abweichendem localStorage, Import wiederholen/Konflikt, Fehlerzustände und Browser-Suite.
**Rückfall:** DB- und Browserkonfiguration erhalten, alte UI nur mit dokumentierter
Synchronisationslücke reaktivieren; keine importierten Daten ohne Backup löschen.

## P14 — Gast-Frontend und Deep-Links

**Voraussetzungen:** P03, P10 und freigegebene Gast-Rechtematrix.
**Dateien:** `wwwroot/index.html`, Module/API-Client und Browser-Tests.

1. `/api/me` beim Anmelden/Start laden, bestätigte Fähigkeiten in UI-Zustand überführen;
   ausstehende/fehlgeschlagene Abfrage führt nicht zu voreiligem Anzeigen privilegierter
   Aktionen. Bei Rollen-/Sessionwechsel Status aktualisieren.
2. Gemäß Matrix nicht erlaubte Tabs, Aufgaben-/Admin-/Upload-/Zeit- und Exportaktionen
   ausblenden oder deaktivieren. Genaues Gast-Sichtbarkeitsinventar erstellen; nicht
   benötigte Projektdaten gar nicht erst anfordern.
3. Deep-Links und Direktnavigation auf erlaubte Ressourcen beschränken; verweigerte oder
   entzogene Berechtigung verständlich anzeigen. Prüfung bleibt auf dem Server, auch
   wenn ein Gast UI-Code manipuliert.

**Akzeptanz:** Gast sieht und erreicht nur vereinbarte Bereiche, Admin/User bleiben
funktionsfähig; direkter API-Aufruf umgeht keine Regel.
**Prüfung:** echte Browser als Gast mit/ohne Mitgliedschaft, Deep-Link zu fremdem Projekt,
Mitgliedschaftsentzug während Session, `/api/me`-Fehler und direkte API-Requests.
**Rückfall:** Gast serverseitig deaktivieren, bis UI/API wieder abgestimmt sind.

## P15 — Frontend-Module, Assets und CSP

**Entspricht dem bisherigen Paket 5a.** **Voraussetzungen:** P02/P03; geänderter Tag-
bzw. Gast-Code erst nach P13/P14 modularisieren. **Dateien:** `wwwroot/index.html`,
neue CSS-/JS-Module, lokales Asset-Build und Frontend-/Browser-Tests.

**Teilstand:** CSS von Haupt- und Adminseite, HTML-Sicherheitshilfen, Zeit- und
Stundeneingabe, Task-Normalisierung, Theme-Initialisierung sowie Login- und
Wochenkonflikt-Dialog sind ausgelagert. Die doppelte Auth-Initialisierung wurde
entfernt. Wochenbuchungen verwenden einen
atomaren Serveraufruf; die taskweite Ersetzung und offene Berechtigungsfragen stehen
in [Known Bugs](KNOWN_BUGS.md). Die globalen WIP-Buttons verwenden registrierte
Listener statt generierter Inline-Handler; Setzen und erneutes Öffnen sind im
Browser geprüft. Wochen- und Zeithilfen liegen im Stundenmodul; die
Kalenderwochenberechnung wurde auf ISO 8601 korrigiert.
Die reinen Task-Sortier- und Positionsberechnungen liegen in `task-order.mjs`;
die bisherige Reihenfolge und Randfälle sind isoliert getestet.
Die Swimlane-Gruppierung und ihre IDs liegen in `swimlanes.mjs`; Filter,
verschachtelte und eingeklappte Gruppen sowie das Ein- und Ausklappen im
Browser sind geprüft.
Projekt-/Kundenkontext und Board-Filterberechnungen liegen in
`board-filters.mjs`; Kombinationen und Archivverhalten sind isoliert und in
Board und Hierarchie im Browser geprüft.
Die gemeinsamen Multi-Filter-Dropdowns liegen in `multi-filter-dropdown.mjs`.
Gespeicherte Zugewiesenen- und Typfilter werden erst nach erfolgreichem Laden
der jeweiligen Daten bereinigt; Reload und Ladefehler sind im Browser geprüft.
Die Task-Kartendarstellung liegt in `task-card.mjs`; Darstellung, Actions und
die vorhandenen Escape- und URL-Prüfungen sind gezielt getestet.
Das große Hauptmodul liegt nun extern in `board.js` statt inline in `index.html`.
Der Checklist-Zustand, seine Darstellung und Listener liegen in
`task-checklists.mjs`; Anlegen, Speichern, erneutes Laden und Bearbeiten sind
im isolierten Browsertest geprüft.
Die Anhangsoberfläche und Upload-Warteschlange liegen in `task-attachments.mjs`.
Unit-Tests prüfen die UI- und Fehlerpfade; ein Browsertest prüft die Einbindung
im Task-Editor mit simulierten Anhangsantworten, nicht den echten Defender.
Der Tailwind-Build erfasst HTML, JS und alle `.mjs`-Module; generierte Assets
und verwendete Modulklassen werden lokal geprüft.
Es ist weiterhin umfangreich und muss schrittweise in fachliche Module aufgeteilt
werden; die bestehenden globalen Einstiegspunkte bleiben vorerst erhalten.
Statische Task-, Projektboard- und Zeiterfassungsaktionen verwenden registrierte
Listener statt Inline-Handler. Rich-Text-Werkzeugaktionen und weitere dynamische
Handler sowie eine durchgehende CSP bleiben offen.
Tailwind, Font Awesome, jsPDF und AutoTable liegen samt Lizenzen lokal; das
Asset-Projekt besitzt ein Lockfile und einen reproduzierenden Check. Ein Browserfall
prüft Haupt- und Adminseite einschließlich mobiler Admin-Darstellung sowie den
PDF-Export ohne externe Anfragen. Die
vollständige Prüfung dynamischer Klassen, Modularisierung und CSP bleibt offen.

1. Abhängigkeiten des bestehenden ES-Moduls, globaler `window`-Exports, Inline-Handler,
   Initialisierungsreihenfolge und dynamisch erzeugter DOM-Elemente inventarisieren.
   Erst CSS extrahieren, dann unabhängige Hilfsfunktionen, API-Zugriff, State und einzelne
   Views in getrennten kleinen Schritten. Währenddessen bestehende Schnittstellen und
   Deep-Links erhalten; nur tatsächlich benötigte globale Brücken behalten.
2. Inline-Event-Handler schrittweise durch registrierte Listener/Event-Delegation ersetzen.
   Keine versteckten Reihenfolgeabhängigkeiten erzeugen. HTML als Struktur, CSS für
   Darstellung und JS für Verhalten trennen; keine Komplettneuschreibung.
3. Tailwind-CSS und Font-Awesome-Ressourcen versioniert lokal bündeln; Build-Eingaben,
   reproduzierbaren Paketmanager-Lockfile, Lizenzen und Deployment-Inhalt dokumentieren.
   Externe CDN-Skripte/-Fonts entfernen, ohne Icons oder dynamische Klassen zu verlieren.
4. Nach Entfernung benötigter Inline-Skripte geeignete CSP zunächst im Report-Only-
   Betrieb mit lokalen Assets prüfen; danach erzwingen, ohne unnötige `unsafe-inline`
   oder fremde Origins. Ausnahmen nur begründet und zeitlich verfolgt.

**Akzeptanz:** Bestehende Ansichten/Interaktionen und Deep-Links bleiben funktionsfähig;
UI lädt ohne externe CDN-Anfragen; CSP blockiert die Anwendung nicht und keine alten
globalen Aufrufe sind ungewollt verschwunden.
**Prüfung:** nach jedem Extraktionsschritt Node-/Browser-Gesamtcheck, Offline-Netzwerk-
Inspektion, Icons/responsive Ansichten, dynamische Aktionen und CSP-Verletzungen;
Build und Asset-Erzeugung aus sauberer Installation.
**Rückfall:** jeweils zuletzt extrahiertes Modul samt HTML-Verweis atomar zurücknehmen;
keine versehentliche Abhängigkeit von externen CDNs einführen.

## P16 — D365 und MCP-Vorbereitung

**Voraussetzungen:** P05, P12. **Dateien:** Detailmodelle `CustomerDetails`,
`ProjectDetails`, `DeliverableDetails`, `PrKanbanContext`, neue EF-Migration,
Import-/Service-Verträge, Tests und Integrationsdokumentation.

1. In allen drei Detailmodellen `ExternalId` nullable und `LastSyncedAt` nullable einführen.
   `ExternalId` vor Persistenz trimmen und leere Werte zu NULL normalisieren; Vergleichs-/
   Großschreibung und ID-Quelle explizit festlegen. Pro Tabelle gefilterten eindeutigen
   Index `WHERE "ExternalId" IS NOT NULL` erstellen; nicht davon ausgehen, dass eine ID
   über mehrere Tabellen oder unterschiedliche Quellsysteme global eindeutig ist.
2. Migrations-/Upgrade- und Downgrade-Risiken prüfen; bestehende Daten nicht automatisch
   mit externen Entitäten verknüpfen. UTC-Semantik von `LastSyncedAt`, Zeitpunkt nur nach
   erfolgreichem Commit und Wiederholbarkeit dokumentieren.
3. Vor produktivem Import Quellsystem, Tenant, Identität, Lösch-/Update-Semantik,
   Konfliktauflösung, Mapping, Berechtigungen, Fehler-/Retry-Verhalten, Rate-Limits und
   Audit vereinbaren. Nur den hierfür freigegebenen Servicevertrag implementieren;
   MCP-Readiness bedeutet nicht, einen funktionsfähigen Server zu behaupten.

**Akzeptanz:** Alte Datensätze bleiben unverändert; mehrere NULL-/leere IDs sind erlaubt,
normalisierte doppelte Nicht-NULL-IDs werden je Tabelle verhindert; Sync-Zeit wird bei
Fehler nicht als Erfolg gespeichert.
**Prüfung:** neue und aktualisierte SQLite-Test-DB, Leerzeichen/NULL/ID-Duplikat,
Rollback nach Fehler, Re-Import-/Idempotenztests soweit Import implementiert;
Build/Gesamtcheck.
**Rückfall:** Import abschalten; vor Rückbau von Spalten/Indizes gespeicherte
Synchronisationsmetadaten sichern und Auswirkungen prüfen.

## P17 — Altlasten und Abschluss

**Voraussetzung:** je Kandidat einzeln prüfen; Board-/Tag-Konfigurationsdaten erst nach
P13 und verifiziertem Import/Erhalt entfernen. **Dateien:** tatsächlich nachgewiesene
veraltete Dateien, Referenzen, Migrations-/Betriebsdoku und Testinventar.

1. Firebase-/ASPX-Behauptung durch Repository-, Build-, Laufzeit- und dokumentierte
Deployment-Suche prüfen. Firebase-Namen oder Agent-Skills allein belegen keine aktive
Abhängigkeit; keine ASPX-Datei im Repository beweist nichts über einen IIS-Server.
2. Für jeden Löschkandidaten Eigentümer, Versionierung, Referenzen, Build-/Deploy-Nutzung,
Dateninhalt und Ersatz erfassen. Unversionierte Benutzerdateien, Research und persönliche
Konfiguration nicht automatisch löschen. Produktionsserver nur nach Freigabe inventarisieren.
3. `TODO`/`FIXME`, bisherige Migrationen und Audit-/Backlog-Widersprüche nachverfolgen;
nicht beweisbar angewandte Migrationen als unbekannt kennzeichnen. Veraltete Anleitungen
nach Abschluss aktualisieren, offene Risiken und nicht ausgeführte Prüfungen dokumentieren.
4. Gesamtcheck, Backup-/Restore-Probe und freigegebene Staging-Smokes durchführen; pro
Paket Testergebnis, Deployment-Reihenfolge und Rückfall prüfen.

**Teilstand Task-Cache:** Neue Task-Snapshots werden nicht mehr in `localStorage`
geschrieben oder bei API-Fehlern als Fallback angezeigt. Ein Fehler wird sichtbar
gemeldet. Bereits gespeicherte `kanban_tasks` bleiben unangetastet, da ältere,
möglicherweise nicht synchronisierte Daten nicht ungeprüft gelöscht werden dürfen;
sie können nach Prüfung und Sicherung manuell entfernt werden und sind bis dahin
weiterhin auf dem jeweiligen Browserprofil zugänglich. Verzögerte Task- und
Benutzerantworten können nach erfolgreichem Logout den Zustand nicht wiederherstellen.
Ein offener Task-Editor wird vor dem Logout nach Bestätigung geschlossen; bei
Abbruch bleibt der Benutzer angemeldet.

**Akzeptanz:** Jeder entfernte Bestandteil ist nachweislich entbehrlich und autorisiert;
alle Audit-Befunde sind erledigt, begründet zurückgestellt oder als externer Blocker mit
Verantwortung dokumentiert. Keine Aussage über Produktionsfreigabe ohne tatsächliche
Prüfung.
**Prüfung:** Referenzsuche, Build/Gesamtcheck, isolierter Upgrade-/Restore-Test und
freigegebener lesender Smoke. **Rückfall:** versionierte Dateien gezielt wiederherstellen;
unversionierte Daten nicht ungesichert entfernen.
