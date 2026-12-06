# REFACTORING_BACKLOG — Priorisierter Umsetzungsplan

> **Aktualisierung:** Für Reihenfolge, Sicherheitsvorgaben und Ausführung gilt der
> [Masterplan](REFACTORING_MASTERPLAN.md) mit seinen Detailplänen. Die folgenden älteren
> Pakete dienen als Befund- und Ideensammlung; insbesondere Lösch-, Migrations- und
> Codevorschläge sind keine eigenständige Freigabe und vor Umsetzung zu überprüfen.

Stand: 06.12.2026 — konsolidiert aus `AUDIT_01_DB_AND_SQLITE.md`, `AUDIT_02_AUTH_AND_ROLES.md`,
`AUDIT_03_API_AND_SERVICES.md`, `AUDIT_04_FRONTEND_AND_MIGRATIONS.md` (inkl. §7 Altlasten-Bereinigung).

Sortierung: geringstes Umbau-Risiko zuerst, höchster Sicherheits-/Architekturnutzen.
Jedes Paket ist isoliert umsetzbar und testbar; nach jedem Paket: `dotnet build` grün +
genannte Verifikation. Vor jedem Paket mit Migration: DB-Backup (ab Paket 1 per `VACUUM INTO`).
Paket T schafft die gemeinsame Testbasis; neue Tests für noch nicht vorhandene Funktionen
entstehen jeweils mit dem betreffenden Implementierungspaket.

---

## Paket T — Automatisierte Testbasis und Node 24
*(AUDIT_04 §8, AUDIT_03 §6 Befund 12 — vor größeren Refactorings; vorhandene Tests erhalten)*

**Inhalt**
1. **Laufzeit festlegen:** Node.js 24 für Entwicklung und CI bereitstellen und die aufgelöste
   Version mit `node --version` prüfen. Derzeit ist auf diesem Arbeitsplatz Node 14.21.3
   verfügbar; das Backend-README nennt Node 24. Bevorzugt eine projektlokale Installation oder
   einen Versionsmanager verwenden; keine ungefragte systemweite Umstellung auf gemeinsam
   genutzten Rechnern. .NET 10 und eine zum Projekt passende `dotnet-ef`-10-Version für
   Integrationstests festlegen; die aktuell gefundene EF-CLI ist Version 11.
2. **Bestehende Tests verbindlich ausführen:** Node-Tests einschließlich
   `wip-integration.test.mjs` sowie `PrKanban.AttachmentSecurityChecks` behalten. Im
   Gesamtcheck fehlende Voraussetzungen und übersprungene Tests ausdrücklich ausweisen und
   nicht als vollständigen Erfolg behandeln; insbesondere darf der EF-bedingte Skip des
   Integrationstests nicht unbemerkt bleiben.
3. **.NET-Tests ergänzen:** Ein `dotnet test`-fähiges Projekt, z. B.
   `Backend/PrKanban.Backend.Tests/`, anlegen. Zunächst kleine Tests für vorhandene Fachlogik:
   Task-Verschieben/Reihenfolge, Zeitbuchungsdauer und -sperre, Validierung und Fehlerfälle.
   Die Upload-Checks erst ablösen, wenn gleichwertige Tests nachweislich übernommen sind.
4. **API und Migrationen:** Die vorhandenen Node-Integrationstests weiter nutzen und gezielt
   Auth-/Rollen- und CRUD-Tests sowie einen Test für Migration einer repräsentativen alten
   SQLite-Testdatenbank mit anschließendem Neustart ergänzen. Eine eigene temporäre DB pro
   Lauf verwenden; niemals den Factory-Standardpfad oder eine echte Datenbank beschreiben.
   Die bestehende modellbasierte Schemaerzeugung bzw. fingierte Migrationshistorie ist kein
   Nachweis, dass die gesamte Migrationskette funktioniert.
5. **Wenige Browser-Regressionen:** Ein schlankes Playwright-Testprojekt für Login → Task
   anlegen → verschieben → Neuladen/Persistenz und Deep-Link öffnen. Nur lokale Testinstanz,
   Testkonten und isolierte DB; Gast-Zugriff und Upload mit Fake-Scanner ergänzen, sobald die
   Voraussetzungen aus Paket 3 bzw. der Testumgebung existieren.
6. **Einheitlicher Einstieg und CI:** Einen dokumentierten lokalen Gesamtbefehl und einen
   CI-Workflow mit denselben Teststufen bereitstellen. Fehler, Laufzeitversionen und Skips
   sichtbar ausgeben; Testserver und eigene temporäre Dateien auch bei Fehlern aufräumen.
7. **Deployment-Smoke separat:** Nach Deployment HTTPS/Startseite, Anmeldung mit dediziertem
   Testkonto und einen lesenden API-Zugriff prüfen. Nur ausdrücklich konfiguriertes Ziel,
   keine Produktionsdaten anlegen, ändern oder löschen; Zugangsdaten nicht einchecken.

**Dateien:** `Backend/PrKanban.Backend/tests/*.test.mjs`,
`Backend/PrKanban.AttachmentSecurityChecks/`, neues .NET-Testprojekt unter `Backend/`,
neue Browser-Testkonfiguration und Tests, lokaler Test-Einstieg, `.github/workflows/` (neu),
`Backend/PrKanban.Backend/README.md` und ggf. Tool-/Versionskonfiguration.

**Akzeptanzkriterien**
- Ein dokumentierter Befehl startet Build, vorhandene Node- und Upload-Checks, neue .NET-Tests
  und die vorgesehenen Browser-Regressionen; CI führt die gleichen Stufen aus.
- Erfolgreiche Läufe weisen Node 24 und die festgelegten .NET-/EF-Versionen aus; fehlende
  Voraussetzungen, fehlgeschlagene oder übersprungene Pflicht-Tests sind sichtbar und
  verhindern eine vollständige Erfolgsmeldung.
- Der Migrationstest startet mit einer repräsentativen älteren Testdatenbank; ein
  Browser-Test bestätigt eine Taskänderung nach dem Neuladen.
- Tests laufen ohne Produktionsdaten oder echte Defender-Abhängigkeit; der separate
  Deployment-Smoke bleibt lesend und benötigt bewusst konfigurierte Testzugangsdaten.

**Verifikation:** Auf einem Rechner mit den festgelegten Versionen den Gesamtbefehl lokal und
in CI ausführen, Ergebnisse einschließlich Test-/Skip-Zahlen prüfen und absichtlich eine
Pflichtvoraussetzung fehlen lassen. Die bestehenden Einzelbefehle sind:
`dotnet build Backend\PrKanban.Backend\PrKanban.Backend.csproj`,
`node --test Backend\PrKanban.Backend\tests\*.test.mjs` und
`dotnet run --project Backend\PrKanban.AttachmentSecurityChecks`.
Der Befehl für das neue .NET-Testprojekt (`dotnet test`) und der Browser-Testbefehl werden
bei dessen Anlage dokumentiert.

**Weitere Tests mit den Änderungen:** Paket 1: WAL/Timeout und Online-Backup/Restore unter
Schreiblast; Paket 2: CSRF, Proxy/HTTPS/Cookies und Upload-Grenzfälle; Paket 3: Gast-/IDOR-
Matrix für Liste, Detail und Schreiben; Paket 5/5a: XSS und Browser-Regressionen. Diese Tests
setzen die jeweiligen Funktionen voraus und sind keine Voraussetzung für den ersten Testaufbau.

---

## Paket 0 — Repository-Bereinigung: Altlasten, toter Code, Gast-Login
*(AUDIT_04 §7, AUDIT_02 Befunde 12–15, AUDIT_03 Befunde 10–12 — Risiko: sehr gering, Nutzen: mittel–hoch)*

Wichtig: Der Gast-Login ist eine echte Sicherheitslücke und wird daher hier und nicht erst in
Paket 3 behoben. **Nichts löschen, was nicht per Suche als unreferenziert belegt ist; keine
bestehenden EF-Migrationen anfassen.**

**Sofortmaßnahme:** [P01](REFACTORING_DETAIL_SICHERHEIT.md#p01--offene-registrierung-und-alter-gast-login)
schließt die anonyme Register-API serverseitig und entfernt den alten Gast-Login;
das bloße Entfernen des Buttons genügt nicht. Vorher ist ein sicherer Admin-/Notfallzugang
nachzuweisen. Bestehende Konten nicht pauschal deaktivieren oder löschen.

**Spätere Bereinigung:** Firebase-Namen, Agent-Skills, BoardConfig, Konfiguration,
Skripte und Dokumente sind lediglich Kandidaten. Nutzung, Eigentümerschaft und
Betriebsrelevanz vor jeder Änderung prüfen; unversionierte Benutzerdateien und fremde
Änderungen nicht automatisch löschen. Siehe
[P17](REFACTORING_DETAIL_FRONTEND_INTEGRATION.md#p17--altlasten-und-abschluss).

**Akzeptanz und Verifikation:** Direkter anonymer Registrierungsversuch schlägt fehl;
regulärer Login und Admin-Verwaltung funktionieren. Weitere Prüfungen und Rückfall:
P01/P17. Bestehende EF-Migrationen bleiben unverändert.

---

## Paket 1 — SQLite-Härtung: WAL, Timeouts, Indizes, Online-Backup
*(AUDIT_01 §2.2, §1, §3.1 — Risiko: sehr gering, Nutzen: hoch)*

**Inhalt**
1. `SqlitePragmaInterceptor` (`DbConnectionInterceptor`): `PRAGMA journal_mode=WAL;`,
   `PRAGMA busy_timeout=15000;` (+ optional `synchronous=NORMAL`) bei jedem Connection-Open.
2. Connection-String um `Default Timeout=15;` ergänzen — KEINE Keywords
   `journal_mode`/`busy_timeout` im Connection-String (ArgumentException).
3. Migration `AddMissingIndexes`: `TimeEntries(Locked, StartTime)`, `Deliverables(ProjectId)`,
   `Projects(CustomerId)`, `TaskDeliverables(DeliverableId)` — vorher gegen
   `PrKanbanContextModelSnapshot.cs` prüfen, welche Konventions-Indizes schon existieren.
4. `BackupService` + `POST /api/v1/admin/database/backup` (Admin) mit `VACUUM INTO`
   nach konfigurierbarem `Backup:Directory`, Rotation; optional täglicher `IHostedService`.

**Dateien:** `Data/SqlitePragmaInterceptor.cs` (neu), `Program.cs`, `appsettings.json`,
`Migrations/*AddMissingIndexes*`, `Services/BackupService.cs` (neu),
`Controllers/AdminDatabaseController.cs`, `PRODUKTIONSUPDATE.md`.

**Akzeptanzkriterien**
- `PRAGMA journal_mode;` auf der Produktions-DB liefert `wal`; `-wal`/`-shm`-Dateien entstehen.
- Backup-Endpoint erzeugt eine öffnbare, konsistente `.db`-Kopie im laufenden Betrieb.
- Keine Verhaltensänderung an bestehenden APIs.

**Verifikation:** `dotnet build`; App starten, `sqlite3 prkanban.db "PRAGMA journal_mode;"`;
Backup-Endpoint per `AdminDatabase.http` aufrufen und Kopie mit sqlite3 öffnen;
`dotnet ef database update --connection "..."` (Zielpfad!) für die Index-Migration.

---

## Paket 2 — IIS ForwardedHeaders, Middleware-Ordnung, Antiforgery & Upload-Feinschliff
*(AUDIT_02 §2, §4, §5; AUDIT_03 §2, §5.2 — Risiko: gering, Nutzen: hoch)*

**Inhalt**
1. `UseForwardedHeaders` (`X-Forwarded-Proto`/`For`) als erste Middleware; Cookies auf
   `SecurePolicy=Always`, Application-Cookie explizit `SameSite=Lax`.
2. Middleware-Reihenfolge gemäß AUDIT_02 §2.2; `UseCors("Development")` nur noch in Development;
   `MapFallbackToFile` von `/api`-Pfaden ausnehmen.
3. Antiforgery: `AddAntiforgery(HeaderName="X-CSRF-TOKEN")`, Token-Ausgabe (eigener Endpoint oder
   via `/api/me` in Paket 3), `UseAntiforgery` + `[AutoValidateAntiforgeryToken]`;
   `api-client.js` sendet den Header bei `POST/PUT/DELETE`.
4. Globales Exception-Handling: `AddProblemDetails` + `IExceptionHandler` (loggt voll, antwortet
   ohne Stacktrace); toten `/error`-Pfad ersetzen; Security-Header-Middleware
   (`nosniff`, `X-Frame-Options`, `Referrer-Policy`; CSP erst nach Paket 5 scharf).
5. Upload: Extension-/Content-Type-Denylist (`.exe .dll .bat .cmd .ps1 .js .html .svg` …),
   Cleanup-Fehler im Scanner-`finally` abfangen und loggen.
6. Minimal-API-TimeEntries: `RequireAuthorization` um Rollenregel `Admin,User` ergänzen und
   Präfix auf `/api/v1` angleichen (Frontend-Pfad in `api-client.js` mitziehen).

**Dateien:** `Program.cs`, `Infrastructure/GlobalExceptionHandler.cs` (neu),
`Controllers/TimeEntryEndpoints.cs`, `Services/TaskAttachmentService.cs`,
`Services/AttachmentMalwareScanner.cs`, `wwwroot/api-client.js`.

**Akzeptanzkriterien**
- Hinter IIS/HTTPS keine Redirect-Schleife; Auth-Cookie trägt `Secure`.
- Schreibender Request ohne `X-CSRF-TOKEN` → 400; mit Token → OK.
- Provozierter Serverfehler liefert ProblemDetails-JSON ohne Stacktrace (Dev UND Prod).
- Upload einer `.exe` wird abgelehnt; legitime Uploads unverändert möglich.

**Verifikation:** `dotnet build`; manuelle Checks per `.http`-Dateien
(`TimeEntries.http`, Upload via UI); curl-Test ohne CSRF-Header; Fehlerroute testen.

---

## Paket 3 — Entra ID, Registrierung schließen, Gast-Rolle & IDOR-Schutz
*(AUDIT_02 §1.3, §3, §6 — Risiko: mittel, Nutzen: sehr hoch)*

**Inhalt**
1. Selbstregistrierung deaktivieren (Konfig-Schalter, Default aus; Frontend blendet Formular aus).
   Der Gast-Login-Button ist bereits in Paket 0 entfernt; hier zusätzlich Admin-Bootstrap
   (Ersatz für `create-admin-user.ps1`: Initial-Admin einmalig aus Konfiguration/Secret).
2. Rolle `Gast` seeden; Migration `AddProjectMemberships`
   (`UserId`, `ProjectId`, `Role` [Gast/Member/Lead], `AllowedAreas`-Flags, Composite-PK).
3. `IProjectAccessService`: `GetAccessibleProjectIdsAsync`, Task→Projekt-Auflösung über
   `TaskDeliverables`; Durchsetzung auf Query-Ebene in Tasks-, Hierarchy-, Board-, Comment-,
   Attachment- und TimeEntry-Pfaden; fremde Ressourcen → 404.
   Zusätzlich: Autorenschafts-Prüfung bei Kommentar-/TimeEntry-Update/Delete (Admin ausgenommen).
4. Admin-Verwaltung `GET/PUT /api/v1/admin/projects/{projectId}/members`.
5. `GET /api/v1/me`: Rollenliste, Memberships, `allowSelfRegistration`, CSRF-Token.
6. Entra ID: `Microsoft.Identity.Web` als Challenge-Schema, JIT-/Admin-Provisionierung,
   `ApplicationUser.EntraObjectId` (Unique), Identity-Cookie bleibt Session-Träger
   (bestehende Rollenprüfungen & `prkanban:disabled` unverändert).

**Dateien:** `Program.cs`, `appsettings.json`, `Controllers/AuthController.cs`,
`Models/ProjectMembership.cs` (neu), `Data/PrKanbanContext.cs`, Migrationen,
`Services/ProjectAccessService.cs` (neu), `Controllers/TasksController.cs`,
`ProjectHierarchyController.cs`, `ProjectBoardsController.cs`, `TaskCommentsController.cs`,
`TaskAttachmentsController.cs`, `TimeEntryEndpoints.cs` (+ Services),
`Controllers/MeController.cs` (neu), `Controllers/AdminUsersController.cs`.

**Akzeptanzkriterien**
- `POST /api/v1/auth/register` liefert 403 (Schalter aus).
- Gast ohne Membership: `GET /api/v1/tasks` liefert leere Liste; Deep-Link auf fremden
  Task/Projekt → 404; mit Membership nur freigegebene Bereiche.
- User mit Rolle `User`/`Admin`: Verhalten wie heute (Regression!).
- OIDC-Login gegen Test-Tenant stellt Identity-Cookie aus; deaktivierte Konten bleiben gesperrt.

**Verifikation:** `dotnet build`; manuelle Matrix-Tests mit drei Testkonten (Admin/User/Gast)
über UI + `.http`-Dateien; vorhandene Tests unter `Backend/PrKanban.Backend/tests` ausführen.

---

## Paket 4 — Service-Refactoring `ITaskService` + DTOs (D365-/MCP-Fundament)
*(AUDIT_03 §1.2–1.4 — Risiko: mittel [größte Codebewegung], Nutzen: hoch)*

**Inhalt**
1. `ITaskService`/`TaskService`: Search/Get/Create/Update/Delete/Archive/Restore aus
   `TasksController` extrahieren (inkl. Tasknummern-Sequenz, Transaktionen, Sanitizing,
   Hierarchie-/Boardposition); Controller wird reiner HTTP-Adapter.
2. `TaskDto` + Request-Records; keine EF-Entities mehr im JSON (identische Feldnamen wie heute,
   damit das Frontend unverändert bleibt — JSON-Vertrag per Vorher/Nachher-Vergleich absichern).
3. Fehlerformate des TasksControllers auf ProblemDetails umstellen; manuelle Admin-Prüfungen der
   Admin-Controller auf deklarative Policies heben.
4. `AccessContext` (UserId, Rollen, Memberships) als Parameter aller Service-Methoden —
   Schnittstelle, auf der D365-Import-Job und MCP-Server später direkt aufsetzen.
5. Optional: Skeleton `Dynamics365ImportService` (Upsert per `ExternalId`, setzt `LastSyncedAt`;
   Felder aus Paket 6 bzw. AUDIT_01 §3.3 — kann auch vorgezogen werden).

**Dateien:** `Services/ITaskService.cs`/`TaskService.cs` (neu), `Controllers/TasksController.cs`,
`Controllers/TaskDtos.cs` (neu), `AdminUsersController.cs`, `AdminDatabaseController.cs`,
`AdminTranslationsController.cs`, `Program.cs` (DI).

**Akzeptanzkriterien**
- `TasksController` enthält keinen `PrKanbanContext` mehr.
- JSON-Antworten aller 8 Task-Endpunkte feldidentisch zur Vorversion
  (Snapshot-Vergleich mit `TaskPosition.http`/UI).
- Board/Drag&Drop, Anlegen, Archivieren funktionieren unverändert.

**Verifikation:** `dotnet build`; `.http`-Smoke-Tests (`TaskPosition.http`, `ProjectBoards.http`,
`TaskTypes.http`); manueller UI-Durchlauf Kanban/Tabelle/Archiv; Tests unter `tests/`.

---

## Paket 5 — Frontend: XSS-Fixes, lokale Assets & Tag-API
*(AUDIT_04 §1, §2, §3; AUDIT_01 §3.2 — Risiko: gering–mittel, Nutzen: hoch)*

**Inhalt**
1. XSS: `escapeHtml` bzw. `createElement`/`textContent` für `task.title/owner/customer`
   (`index.html:5182–5198`), Tags (`6863–6871`), Filteroptionen (`3130–3155, 3379`);
   Inline-`onclick` → `addEventListener`+`dataset`; URL-Allowlist für `d365Link`/`timeLink`
   (`5176, 5179`); `budget-kpis.js:1182` prüfen; Alt-Daten-Re-Sanitize für
   Beschreibungen/Kommentare (Admin-Job).
2. CDNs lokal: Tailwind-CLI-Build → `wwwroot/assets/tailwind.css` (Play-CDN raus aus
   `index.html:10`, `admin.html:7`); Font Awesome + Webfonts lokal (`index.html:25`);
   jsPDF/autotable lokal (`budget-kpis.js:759–761`). Danach CSP (`default-src 'self'`) aktivieren.
3. Tag-API: Migration `AddTagConfigurations` + `TagConfigurationsController`/`Service`
   (Muster `TaskTypes*`), `TagAPI` in `api-client.js`, Umstellung von `kanban_tagsConfig`
   (`index.html:2186, 2945`; `admin.js:375–387`) inkl. einmaligem Browser-Import.
   Folgeschritt: Migration `DropBoardConfigs` für die tote Tabelle (AUDIT_01 §5), nach Prüfung
   auf vorhandene Zeilen und Übernahme nach `TagConfigurations`.
4. Gast-UI: `window.currentUser` aus `/api/v1/me`; `can(area, projectId)`-Helper;
   Tabs/Buttons/Editoren gemäß AUDIT_04 §4.2 ausblenden; Deep-Link-404 → freundlicher Toast.

**Dateien:** `wwwroot/index.html`, `admin.html`, `admin.js`, `api-client.js`, `budget-kpis.js`,
`hierarchy.js`, `view-tabs.js`, `deep-links.js`, `wwwroot/assets/*` (neu),
`Models/TagConfiguration.cs` (neu), `Data/PrKanbanContext.cs`, Migration,
`Controllers/TagConfigurationsController.cs` (neu), `Services/TagConfigurationService.cs` (neu),
`tailwind.config.js`/`package.json` (neu), `PRODUKTIONSUPDATE.md`.

**Akzeptanzkriterien**
- Task mit Titel `<img src=x onerror=alert(1)>` rendert als Text, kein Script läuft;
  Tag `'); alert(1); ('` ist harmlos.
- App funktioniert vollständig ohne Internetzugang (DevTools: keine externen Requests).
- Tags sind in zwei verschiedenen Browsern identisch; Legacy-Import übernimmt Bestand.
- Gast sieht nur freigegebene Tabs/Projekte; direkte URL-Eingabe fremder Deep-Links → Hinweis.

**Verifikation:** `dotnet build`; manuelle XSS-Probes (Titel, Tag, Kommentar, Link-Feld);
Offline-Test; Browser-Vergleichstest Tags; Gast-Konto-Durchklick aller Tabs/Deep-Links.

---

## Paket 5a — Frontend-Modularisierung: CSS/JS aus `index.html` auslagern
*(AUDIT_04 §1.4, §2, §4.4 — Risiko: mittel [Regressionsrisiko durch globale Funktionen], Nutzen: hoch)*

Ausgangslage: `wwwroot/index.html` hat 8.826 Zeilen / ca. 526 KB, davon ca. 394 KB Inline-JavaScript
(5 `<script>`-Blöcke, Hauptmodul ab Zeile ~1796) und ca. 21 KB Inline-CSS. Reines Refactoring ohne
Funktionsänderung; kein Bundler/Framework nötig (native ES-Module, IIS liefert sie aus).

**Inhalt (strikt in dieser Reihenfolge, jeder Schritt einzeln testbar/committbar)**
1. **CSS:** Inline-`<style>` nach `wwwroot/css/app.css` (neben bestehendem `hierarchy.css`);
   Inline-`tailwind.config` nach `tailwind.config.js` (zusammen mit dem Tailwind-Build aus Paket 5).
2. **Inline-Event-Handler entfernen:** alle `onclick="…"`/`onchange="…"` in HTML und in per
   `innerHTML` erzeugtem Markup durch `addEventListener` + `data-*`-Attribute ersetzen
   (Event-Delegation für dynamische Karten/Chips/Filter). Greift mit den XSS-Fixes aus Paket 5 ineinander.
3. **Modul-Split des Haupt-Skripts** nach `wwwroot/js/` (Vorschlag):
   `state.js` (State, `window.currentUser`), `board.js` (Kartenrendering, Drag & Drop),
   `task-modal.js` (Modal, Kommentare, Anhänge), `filters.js` (Filter + `localStorage`-Filterauswahl),
   `tags.js` (Tag-Konfiguration/-API), `time-tracking.js` (Zeiterfassung), `main.js` (Bootstrap).
   Bestehende Module (`api-client.js`, `hierarchy.js`, `view-tabs.js`, `deep-links.js`,
   `task-table.js`, `budget-kpis.js`, `kanban-kpis.js`) bleiben unverändert.
4. **Globale Schnittstellen explizit machen:** alles, was andere Scripts über `window` erwarten
   (z. B. `window.currentUser`, `app-auth-changed`-Event, Funktionen, die `hierarchy.js`/`view-tabs.js`
   aufrufen), vorab per Suche inventarisieren und gezielt als `export` bzw. kontrolliertes
   `window.*` bereitstellen.
5. `index.html` enthält danach nur noch Markup + `<script type="module" src="/js/main.js">`;
   Cache-Busting über Versions-Query (`?v=<Build>`) oder Dateihash.
6. **CSP scharf stellen:** `script-src 'self'; style-src 'self'` ohne `'unsafe-inline'`
   (zuvor `Content-Security-Policy-Report-Only` mitlaufen lassen und Verstöße beheben).

**Dateien:** `wwwroot/index.html`, `wwwroot/admin.html` (Inline-Anteile prüfen), `wwwroot/css/app.css` (neu),
`wwwroot/js/*.js` (neu), `tailwind.config.js`, Security-Header-Middleware in `Program.cs`
(CSP-Wert), `PRODUKTIONSUPDATE.md` (Deployment der neuen Dateien/Caching).

**Akzeptanzkriterien**
- `index.html` enthält keine Inline-`<script>`-/`<style>`-Blöcke und keine Inline-Event-Handler mehr
  (`grep -E "onclick=|<script>|<style>"` ohne Treffer).
- Alle Ansichten (Liste, Kanban, Tabelle, Dashboard, Hierarchie, Admin) verhalten sich wie vorher;
  DevTools-Konsole ohne `ReferenceError`/CSP-Verstöße.
- App läuft mit aktiver CSP ohne `unsafe-inline`.
- Browser-Cache liefert die statischen Dateien (304), nach Deployment greift Cache-Busting.

**Verifikation:** `dotnet build`; manueller Regressions-Durchlauf je Schritt (Task anlegen/bearbeiten,
Drag & Drop in alle Spalten inkl. Done-Unterspalten, Filter, Tags, Kommentare, Anhänge, Zeitbuchung,
Deep-Links, Admin-Seite, Theme-Umschaltung); DevTools Network/Console prüfen; Report-Only-CSP-Log
vor dem Scharfschalten leer.

**Hinweis:** Nach Paket 5 (XSS-Fixes, lokale Assets) ausführen — nicht als Big-Bang, sondern
Schritt für Schritt. Die Gast-UI-Steuerung (Paket 5, Punkt 4) lässt sich danach deutlich einfacher
im Modul `state.js` zentralisieren.

---

## Paket 6 — Dynamics-365-Sync-Felder & Import-Grundgerüst
*(AUDIT_01 §3.3; AUDIT_03 §1.4 — Risiko: gering, Nutzen: mittel [Enabler])*

**Inhalt**
1. Migration `AddDynamics365SyncFields`: `ExternalId` (MaxLength 100) + `LastSyncedAt` in
   `CustomerDetails`, `ProjectDetails`, `DeliverableDetails`; Filtered Unique Index
   `WHERE "ExternalId" IS NOT NULL` je Tabelle.
2. Null-Normalisierung (`"" → NULL`, Trim) zentral im `ProjectHierarchyService` bei allen
   Create/Update-Pfaden.
3. `IDynamics365ImportService` mit idempotentem Upsert (Lookup per `ExternalId`, `LastSyncedAt`
   setzen, nie fremde `ExternalId` überschreiben) auf Basis von `IProjectHierarchyService` +
   `ITaskService` (Paket 4).

**Dateien:** `Models/ProjectHierarchy.cs`, `Data/PrKanbanContext.cs`, Migration,
`Services/ProjectHierarchyService.cs`, `Services/Dynamics365ImportService.cs` (neu).

**Akzeptanzkriterien**
- Zwei Datensätze mit gleicher `ExternalId` → Unique-Verletzung; beliebig viele mit `NULL` ok.
- Import desselben D365-Datensatzes zweimal erzeugt genau einen lokalen Datensatz (Idempotenz),
  `LastSyncedAt` aktualisiert.
- Bestehende Hierarchie-UI unverändert.

**Verifikation:** `dotnet build`; `dotnet ef database update --connection "..."`;
Idempotenz-Test über `ProjectHierarchy.http` bzw. Service-Test unter `tests/`.

---

## Reihenfolge-Begründung & Abhängigkeiten

| Paket | Hängt ab von | Begründung der Position |
|---|---|---|
| T | — | Node-24-Testumgebung, vorhandene Tests und zusätzliche Regressionen vor größeren Umbauten etablieren; dringende Sicherheitsmaßnahmen nicht verzögern |
| 0 | — | Geringstes Risiko (Löschen von totem Code/Dokumenten), schließt sofort die Gast-Login-Lücke und reduziert Rauschen für alle Folgepakete |
| 1 | — | Reine Infrastruktur, kein API-/UI-Risiko; Backup ist Voraussetzung für alle weiteren Migrationen |
| 2 | — | Kleine, lokal testbare Sicherheitsfixes; ForwardedHeaders ist Vorbedingung für OIDC (Paket 3) |
| 3 | 2 (Cookies/Proxy), 1 (Backup vor Membership-Migration) | Größter Sicherheitsgewinn (IDOR/Gast); bewusst vor dem großen Service-Umbau, da Query-Filter auch im Controller-Code greifen |
| 4 | 3 (AccessContext nutzt Memberships) | Architektur-Fundament für D365/MCP; größte Codebewegung, daher nach den Security-Paketen |
| 5 | 3 (`/api/me`), 1 (Tag-Tabelle folgt DB-Mustern) | Frontend-Härtung + Assets; Tag-API braucht Backend-Muster, Gast-UI braucht `/api/me` |
| 5a | 5 (XSS-Fixes, lokale Assets, Tailwind-Build) | Reines Refactoring ohne Funktionsänderung; Voraussetzung für strikte CSP ohne `unsafe-inline`; nach den Frontend-Fixes, damit Fehlerursachen getrennt bleiben |
| 6 | 4 (Import nutzt `ITaskService`), Teil 1–2 (Felder/Index) auch früher möglich | Reiner Enabler; Schema-Teil risikolos vorziehbar |

Hinweis gemäß Projektregeln (`.kilorules`): pro Paket erst Plan, dann Umsetzung, direkt danach
`dotnet build`; Migrations-Updates stets mit explizitem `--connection`; DB-Dateien niemals committen.
