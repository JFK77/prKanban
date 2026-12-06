# AUDIT_04 — Frontend, XSS, Assets & EF-Migrationen

> **Umsetzungsstand 06.12.2026:** Task-Karten, deren externe Links sowie Filter und
> Tag-Auswahl sowie die Zeiteintragsliste wurden für untrusted Text, Farben und
> Aktionsparameter gehärtet und mit Node-Tests geprüft.
> Historische Task-Beschreibungen und Kommentare werden bei der API-Ausgabe mit dem
> bestehenden Sanitizer bereinigt, ohne die gespeicherten Werte zu ändern. Weitere
> Sinks sind damit nicht pauschal abgesichert. Das Inline-CSS von Haupt- und
> Adminseite wurde in `board.css` bzw. `admin.css` ausgelagert; Theme, Login-Dialog,
> Authentifizierungs-Bootstrap, Task-Normalisierung, Wochenkonflikt-Dialog und Zeit-Hilfen
> liegen in eigenen Dateien. Tailwind, Font Awesome, jsPDF und
> AutoTable werden lokal mit Lockfile und Lizenzen bereitgestellt; ein Browserfall
> prüft Haupt- und Adminseite sowie PDF-Export ohne externe Anfragen. Der
> Gesamtcheck vergleicht reproduzierte Assets byteweise. Weitere Modularisierung,
> vollständige Prüfung dynamischer Klassen und CSP stehen noch aus.
> Das zuvor inline eingebettete Hauptmodul liegt inzwischen in `board.js`; es ist
> noch nicht vollständig fachlich aufgeteilt. Statische Task-, Projektboard- und
> Zeitaktionen verwenden Listener statt Inline-Handler; Werkzeugaktionen für
> Rich-Text enthalten weiterhin Inline-Handler. Historische Fundstellen im
> nachfolgenden Text können daher inzwischen in `board.js` liegen.
> Tags werden inzwischen über eine gemeinsame API geladen; lokaler Import ist
> ausdrücklich und konfliktgeprüft, lokale Daten und unbekannte Task-Tags bleiben
> erhalten. Umbenennen/Löschen verwendeter Tags ist derzeit nicht möglich. Historische
> `BoardConfigs`-Inhalte und reale Altstände sind noch nicht inventarisiert.
> Ein .NET-Testprojekt, Browser-Regressionstests und ein gemeinsamer Check-Einstieg
> existieren; die echte Kette wurde mit leerer und einem synthetischen älteren
> Datenbankstand geprüft. Reale Altstände stehen noch aus; siehe [Known Bugs](KNOWN_BUGS.md).
> Der nachfolgende Audittext
> dokumentiert den ursprünglichen Stand.

Stand: 06.12.2026 — geprüft gegen `Backend/PrKanban.Backend/wwwroot/*`
(`index.html` ≈ 539 KB, `admin.js`, `api-client.js`, `budget-kpis.js`, `hierarchy.js`,
`view-tabs.js`, `deep-links.js`, u. a.) sowie `Backend/PrKanban.Backend/Migrations/`.

## 1. XSS-Audit (`innerHTML` / `insertAdjacentHTML`)

### 1.1 Schutzlage

- Escape-Hilfe vorhanden: `escapeHtml` (`index.html:6886–6893`), außerdem
  `escapeSingleQuotedJs` (`index.html:6895–6897` — escaped nur `\` und `'`, KEIN HTML/URL-Escaping).
- Serverseitiger Sanitizer vorhanden (NuGet `HtmlSanitizer`, `PrKanban.Backend.csproj:13`):
  Task-Beschreibungen (`TasksController.cs:194, 330`) und Kommentar-Bodies
  (`TaskCommentService.cs:13`) werden beim **Schreiben** über `TaskDescriptionSanitizer.cs`
  bereinigt. Das Frontend rendert diese Felder bewusst als Rich-Text-HTML und verlässt sich
  vollständig auf diese Backend-Grenze — Altbestände/Direktschreibzugriffe sind nicht abgedeckt.

### 1.2 Kritische ungeschützte Sinks (nutzer-/API-gelieferte Daten OHNE Escaping)

| Fundstelle | Sink | Daten | Risiko |
|---|---|---|---|
| `index.html:5182–5198` | `card.innerHTML` (Task-Karte) | `task.title` (5190), `task.owner` (5196), `task.customer` (5197) **ungeescapt**; `taskNumber` (5185) und `taskType` (5198) nutzen dagegen `escapeHtml` | **Hoch** — Task-Titel ist freies Nutzerfeld |
| `index.html:5176, 5179` | `href="${task.d365Link}"` / `${task.timeLink}` | URLs ungeprüft in Attribut | **Hoch** — `javascript:`-URLs möglich; `escapeHtml` + URL-Allowlist (`http/https`) nötig |
| `index.html:6863–6871` | Tag-Chips | `tag` ungeescapt als Text UND in `onclick="toggleModalTag('${tag}')"`; `color` ungeprüft in `style` | **Hoch** — Tags sind Nutzereingaben |
| `index.html:3130–3155` (bes. 3149), `3379` | Filter-Dropdowns | `option` (Owner/Creator/Typ/Tag aus Board-Daten) ungeescapt in Text + Inline-Handler, nur Apostroph-`replace` | **Hoch** |
| `index.html:7105` | `comment.body` via `innerHTML` | Rendering vertraut allein dem Backend-Sanitizer; `target=_blank` erhält `rel="noopener noreferrer"` (7106) | Mittel (by design, dokumentieren) |
| `index.html:6402` (Laden), `6210/6279` (Zurücklesen) | `task.description` im `contenteditable`-Editor | Rich-Text by design; Schutz = Backend-Sanitizer | Mittel (by design) |
| `index.html:7640` | Zeiteintrags-Markup | dynamische Werte, Einzelprüfung nötig | Mittel |
| `budget-kpis.js:1182` | `lockCell.innerHTML` | abhängig von `entry.locked`, Ausdruck prüfen | Niedrig |

### 1.3 Unkritische Sinks (statisch / bereits escaped)

- Statische Icons/Markup: `index.html:2536, 2576, 4824, 4872, 5053, 5908, 6075, 6649, 6725, 6735, 6760`;
  `budget-kpis.js:594, 831, 837, 981, 986, 991`.
- Leeren von Containern (`innerHTML = ''`): `index.html:3605, 3621, 6368`.
- Spalten-/Subspalten-Labels mit `escapeHtml`: `index.html:5069–5072, 5124`.
- Konfliktdialog `insertAdjacentHTML` (`index.html:8047`): nur interne Dialog-ID.
- `index.html:7638`: nur übersetzter Text.
- Kein `eval`, `document.write`, `outerHTML` gefunden; übrige JS-Dateien ohne HTML-Sinks.

### 1.4 Maßnahmen

1. `escapeHtml` konsequent auf `title`, `owner`, `customer`, Tags, Filteroptionen anwenden —
   oder (besser) Karten-/Chip-Rendering auf `createElement` + `textContent` umstellen.
2. Inline-`onclick`-Handler mit interpolierten Werten durch `addEventListener` + `dataset` ersetzen
   (beseitigt die JS-Injection-Klasse vollständig und ist Voraussetzung für eine CSP ohne
   `unsafe-inline`).
3. URL-Felder (`d365Link`, `timeLink`, `CrmUrl`): Schema-Allowlist (`http:`/`https:`) vor dem
   Einsetzen in `href`.
4. Rich-Text-Felder (`description`, `comment.body`): Backend-Sanitizer bleibt die Grenze;
   zusätzlich empfohlen: einmalige Alt-Daten-Bereinigung (Re-Sanitize-Migration/Admin-Job) und
   optional clientseitig `DOMPurify` als Defense-in-Depth (lokal gebundelt, kein CDN).

## 2. Externe CDNs → lokale Assets

| Fundstelle | URL |
|---|---|
| `index.html:10` | `https://cdn.tailwindcss.com` (Play-CDN!) |
| `admin.html:7` | `https://cdn.tailwindcss.com` |
| `index.html:25` | `https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/css/all.min.css` |
| `budget-kpis.js:759` | jsPDF 2.5.1 (zur Laufzeit nachgeladen) |
| `budget-kpis.js:761` | jspdf-autotable 3.8.2 (zur Laufzeit nachgeladen) |

Probleme: Offline-/Intranet-Betrieb bricht, Supply-Chain-Risiko, Telemetrie-Abfluss, keine CSP
mit `default-src 'self'` möglich. Das Tailwind-**Play-CDN** ist zudem ausdrücklich nicht für
Produktion gedacht (JIT im Browser, Performance).

**Umbauplan:**

1. **Tailwind:** Tailwind CLI als Dev-Abhängigkeit (`package.json` im Frontend- oder Tool-Ordner);
   Utility-Klassen aus `index.html`/`admin.html`/JS scannen (`content`-Globs auf `wwwroot/**`),
   `tailwind.css` nach `wwwroot/assets/tailwind.css` bauen; die Inline-`tailwind.config`-Blöcke
   aus den HTML-Dateien in `tailwind.config.js` überführen; `<script src="https://cdn.tailwindcss.com">`
   durch `<link rel="stylesheet" href="/assets/tailwind.css">` ersetzen. Build-Schritt in
   README/`PRODUKTIONSUPDATE.md` dokumentieren (kein Build auf dem Server nötig — Artefakt wird
   mit deployed).
2. **Font Awesome:** `all.min.css` + `webfonts/` (woff2) nach `wwwroot/assets/fontawesome/`
   kopieren; Link-Tag umstellen. Alternativ auf benötigte Subset-Icons reduzieren.
3. **jsPDF/autotable:** beide UMD-Bundles nach `wwwroot/assets/vendor/`; `budget-kpis.js:759–761`
   lädt dann lokale Pfade (Lazy-Load-Mechanik kann bleiben).
4. Danach CSP scharf stellen (AUDIT_02 §5): `default-src 'self'` + Übergangsregelung für
   Inline-Skripte.

## 3. `localStorage`-Inventar & Tag-Migration

| Key | Fundstellen | Zweck | Verbleib |
|---|---|---|---|
| `kanban_tagsConfig` | `index.html:2186, 2945`; `admin.js:375–387` | Tag-Farben/-Definitionen | **→ DB-Tabelle `TagConfigurations`** (AUDIT_01 §3.2) |
| `kanban_workflowPaths` | `admin.js:207, 675` | Legacy-Workflow-Konfig (DB-Ablösung existiert: `TaskTypeDefinitions`); nur noch Import-Quelle | bleibt als Legacy-Import |
| `kanban_tasks` | `index.html:2112, 2324` | lokaler Fallback-Taskzustand | prüfen/entfernen (API ist Quelle) |
| `theme` | `index.html:18, 8671–8700` | Theme | bleibt lokal (ok) |
| `kanban_selectedFilter*` (Owners/Creators/Types/Tags) | `index.html:2399–2402, 3273, 3306–3436`; `admin.js:270–278, 391–400` | Filterauswahl | bleibt lokal (ok) |
| `kanban_activeProjectBoard`, `kanban_activeCustomer` | `index.html:2408–2409, 2791–2875` | aktive Auswahl | bleibt lokal (ok) |
| `kanban_wipLimits`, `kanban_sharedWipNoticeShown` | `index.html:2989–3005` | Legacy-Prüfung / Hinweis | Legacy-Pfad nach Übergangszeit entfernen |
| `kanban_tableGrouping/-Subgrouping` | `index.html:3081–3083, 8485–8496` | Tabellen-Gruppierung | bleibt lokal (ok) |
| `kanban_panel_width` | `view-tabs.js:36`; `index.html:8711–8734` | Panelbreite | bleibt lokal (ok) |
| Berichtsersteller/Logo (`CREATOR_STORAGE_KEY`, `LOGO_STORAGE_KEY`) | `budget-kpis.js:809–810, 914, 940, 947` | PDF-Report-Branding | optional in DB (Admin-Setting) |

**Ablöseplan `kanban_tagsConfig` → Tag-API** (nach AUDIT_01 §3.2):

1. `api-client.js`: neues `TagAPI` (`GET/POST/PUT/DELETE /api/v1/tags`, `POST /api/v1/tags/import`)
   neben den bestehenden APIs (`api-client.js:585–591`).
2. `index.html`: `tagsConfig` beim Start aus `TagAPI.getAll()` laden (statt `loadFromStorage`,
   `index.html:2186`); Schreibpfade (Tag anlegen/Farbe ändern) auf API umstellen.
3. `admin.js`: Tag-Verwaltung (`admin.js:375–387`) auf API; einmaliger „Import aus diesem Browser"-
   Button analog zum Workflow-Import (`admin.js:206 ff.`).
4. Fallback-Lesen aus `localStorage` nur noch für den Import-Dialog; danach Key stilllegen.

## 4. Gast-Ansicht über `/api/me`

### 4.1 Ist-Zustand der Frontend-Auth

- Haupt-Modul startet bei `index.html:1796` (ES-Modul, importiert `toast.js`, KPI-Module,
  `task-table.js`, `deep-links.js`); `api-client.js`, `hierarchy.js`, `view-tabs.js` sind klassische
  Scripts; gemeinsame Schnittstellen hängen an `window` (`api-client.js:585–591`:
  `AuthAPI`, `TaskAPI`, `ProjectBoardAPI` …).
- Auth-Status: `AuthAPI.getCurrentUser()` → `GET /api/v1/auth/user`
  (`api-client.js:102–123`; Aufruf `index.html:2011–2014`); `window.currentUser`
  (`index.html:1804`), Event `app-auth-changed` (`index.html:2003`).
- Einzige Rollensteuerung heute: `isAdmin` blendet `#admin-link` (`index.html:686, 1984`) und
  `#new-customer` (`hierarchy.js:842`) — **kein Read-only-/Gast-Modus vorhanden**; Schreibaktionen
  prüfen nur Login (`ensureAuthenticatedOrToast`, `index.html:1817`).

### 4.2 Steuerungskonzept

`window.currentUser` wird aus dem neuen `/api/v1/me` (AUDIT_02 §6.2) befüllt:
`roles`, `memberships[{projectId, role, allowedAreas}]`. Zentrale Helfer im Modul:

```js
const can = (area, projectId) => currentUser?.isAdmin
  || currentUser?.roles?.includes('User')
  || currentUser?.memberships?.some(m => m.projectId === projectId
       && m.allowedAreas.includes(area));
const isGuest = () => currentUser?.roles?.length === 1 && currentUser.roles[0] === 'Gast';
```

**Auszublenden/zu deaktivieren für `Gast`:**

| UI-Element | Fundstelle | Regel |
|---|---|---|
| `#admin-link`, `admin.html` | `index.html:686, 1984` | nur Admin (bereits vorhanden) |
| Tabs `#tab-list`/`#tab-kanban`/`#tab-table`/`#tab-dashboard` | `index.html:764–768` | pro `allowedAreas` (`Board`, `Dashboard`); Dashboard-Untertabs `#tab-kanban-kpis`/`#tab-budget-kpis` (`index.html:1557–1564`) |
| Task-Anlage, Edit-Felder `#modal-title`/`#modal-owner`/`#modal-description` | `index.html:970, 983, 1025` | read-only, Save/Delete-Buttons verbergen |
| Kommentar-Editor `#comment-editor` | `index.html:1114` | nur bei `Comments`-Area |
| Anhänge-Upload/-Delete, Zeiterfassung, Checklisten im Task-Panel | Task-Panel-Sektionen | `Attachments`/`TimeEntries`-Area |
| Drag & Drop (Karten, Hierarchie; `canRearrange = true` in `hierarchy.js` `loadHierarchy`) | `hierarchy.js` | für Gast deaktivieren |
| Board-Verwaltung `#project-board-manage-button`, WIP-Konfiguration | `index.html:710` | Admin/Lead |
| Hierarchie-Editor `#hierarchy-entity-editor`, `#hierarchy-tabs` | `index.html:1449–1451` | read-only für Gast |

**Deep-Links** (`deep-links.js:3–34`: Typen `task`/`deliverable`/`project`/`customer`,
Query-Parameter `item`, `id`, `boardCustomer`, `boardProject`; `view` in `view-tabs.js:116`):
Beim Auflösen eines Deep-Links liefert das Backend für fremde Projekte 404 (AUDIT_02 §6.1) —
das Frontend muss diesen Fall mit Toast „kein Zugriff" statt Fehlkaskade behandeln.
**Wichtig:** UI-Ausblendung ist reine UX; maßgeblich ist die Backend-Autorisierung.

### 4.3 Sonstige Frontend-Befunde

- Kein CSRF-Header in `api-client.js` (`:22–30, 53–61, 84–90`) — wird mit AUDIT_02 §4 nachgerüstet.
- API-Basis relativ (`api-client.js:10` → `/api/v1`), keine hartcodierten Hosts/Ports ✔
  (Platzhalter-URLs nur in `index.html:1079, 1083`).
- Fetch-Fehlerbehandlung uneinheitlich (`admin.js:20–40`, `hierarchy.js:32–44` prüfen Status,
  andere Stellen nicht) — bei API-Umbauten vereinheitlichen.

### 4.4 Monolithische `index.html` → Modularisierung

Gemessen: `wwwroot/index.html` = 8.826 Zeilen / ca. 526 KB; davon ca. 394 KB Inline-JavaScript
(5 `<script>`-Blöcke, Hauptmodul ab `index.html:1796`) und ca. 21 KB Inline-CSS (1 `<style>`-Block).
Nur ein kleiner Teil ist bereits ausgelagert (`api-client.js`, `hierarchy.js`, `view-tabs.js`,
`deep-links.js`, `task-table.js`, `budget-kpis.js`, `kanban-kpis.js`, `hierarchy.css`).

Folgen: keine strikte CSP möglich (Inline-Skripte + Inline-`onclick`, siehe AUDIT_02 §5),
XSS-Prüfung in einer Datei mit fast 9.000 Zeilen schwer, kein Browser-Caching von Code/Styles,
hohe Merge-Konflikt-Gefahr, Rollenlogik (Gast) kaum zentralisierbar.

Konzept (Umsetzung als **Paket 5a** in `REFACTORING_BACKLOG.md`): ohne Bundler, mit nativen
ES-Modulen — (1) CSS nach `css/app.css`, (2) Inline-Handler durch `addEventListener`/`data-*`
ersetzen, (3) Hauptskript in `state`/`board`/`task-modal`/`filters`/`tags`/`time-tracking`/`main`
aufteilen, (4) `window`-Schnittstellen inventarisieren und explizit exportieren, (5) CSP ohne
`unsafe-inline` aktivieren (vorher Report-Only).

## 5. EF-Core-Migrationen & offene Bug-/TODO-Dokumente

### 5.1 Migrationsbestand (66 Dateien)

- Migrationsdateien von `20240101000000_InitialCreate` bis `20261203200630_AddTaskComments`;
  Snapshot (`PrKanbanContextModelSnapshot.cs`) vorhanden. EF Core erkennt `InitialCreate`
  jedoch nicht, weil dessen Designer die erforderlichen Attribute nicht enthält.
  Die Mehrheit der übrigen Migrationen sind **Übersetzungs-Seeds** (`Add*Translations`).
- `grep TODO|FIXME|HACK` über `Migrations/`: **keine Treffer.**
- Schema-relevante Migrationen: InitialCreate, AddTaskOrder, AddTaskAttachments,
  AddProjectHierarchy/-Details/-Ordering, AddProjectBoards(+SubLanes/Labels),
  AddProjectTaskNumbers, AddTaskChecklists, AddTaskStatusHistory, AddTimeTracking,
  AddTaskBudgetHours, AddTimeEntryLocking, AddAutomaticDeliverableEstimates,
  AddTaskBillingType, AddSharedBoardWipLimits, AddSharedTaskTypes, AddTaskComments.
- **Blocker:** Eine leere Datenbank lässt sich mit der erkannten Kette nicht migrieren.
  Auch die historische Basismigration passt nicht ohne Weiteres zu den späteren
  Tabellennamen. Vor neuen Schemaänderungen müssen leere und repräsentative ältere
  Datenbanken sowie deren Upgrade- und Wiederherstellungspfade nachgewiesen werden;
  Einzelheiten und Grenzen stehen in [KNOWN_BUGS.md](KNOWN_BUGS.md).

### 5.2 Betriebs-/Prozessrisiken für neue Migrationen

| # | Risiko | Beleg / Maßnahme |
|---|---|---|
| 1 | `PrKanbanContextFactory` hardcodet den Dev-DB-Pfad (`Data/PrKanbanContextFactory.cs:14`); `dotnet ef database update` ohne `--connection` trifft die Dev-DB | Bei jedem Update `--connection "Data Source=<ziel>"` angeben; perspektivisch Factory auf `appsettings`-Lookup umstellen |
| 2 | `Database.Migrate()` bei jedem App-Start (`Program.cs:137`) — neue Migrationen laufen beim ersten Produktionsstart automatisch; bei WAL-/Index-Migrationen vorher Backup (AUDIT_01 §3.1) | In `PRODUKTIONSUPDATE.md` verankern |
| 3 | DB-Dateien/Sidecars dürfen nicht committet werden (nur Schema/Migrationen) | `.gitignore` beibehalten; WAL erzeugt zusätzlich `-wal`/`-shm` |
| 4 | [KNOWN_BUGS.md](KNOWN_BUGS.md): Migrationskette für leere Datenbanken defekt | Schemaänderungen bis zum Nachweis kompatibler Upgradepfade zurückstellen |

## 6. Zusammenfassung der Befunde

| # | Befund | Schwere |
|---|---|---|
| 1 | Ungeescapte Task-Felder (`title`, `owner`, `customer`), Tags & Filteroptionen in `innerHTML`/Inline-Handlern | Hoch |
| 2 | Nutzer-URLs ungeprüft in `href` (`d365Link`, `timeLink`) | Hoch |
| 3 | Tailwind-Play-CDN + Font-Awesome-/jsPDF-CDNs in Produktion | Mittel–Hoch |
| 4 | Tag-Konfiguration nur in `localStorage` | Mittel |
| 5 | Kein Gast-/Read-only-Modus; Rollensteuerung nur `isAdmin` | Hoch (zusammen mit AUDIT_02 §6) |
| 6 | Kommentar-/Beschreibungs-HTML vertraut allein dem Backend-Sanitizer (Altdaten ungeprüft) | Mittel |
| 7 | Kein CSRF-Header im API-Client | Hoch (Backend-Teil in AUDIT_02) |
| 8 | Migrationen: konfliktfrei; Risiken nur prozessual (Factory-Pfad, Auto-Migrate) | Niedrig |
| 9 | `index.html` monolithisch (ca. 394 KB Inline-JS, 21 KB Inline-CSS) → keine strikte CSP, schlechte Wartbarkeit/Auditierbarkeit | Mittel (Paket 5a) |
| 10 | „Gast-Login" (`loginAsGuest`) registriert per offener Registrierung Konten mit festem Passwort; Handler doppelt gebunden | Hoch (Paket 0/3, §7.2) |
| 11 | Firebase-Reste (Skills, IDE-Auto-Approve, `firebase-*`-IDs/Funktionsnamen) in einem ASP.NET-/SQLite-Projekt | Niedrig–Mittel (Paket 0, §7.1) |
| 12 | Toter Code: `BoardConfig` (Tabelle + API-Client + Sync) ohne Backend-Endpoint, ungenutzte NuGet-Pakete/Konfiguration, kaputtes `create-admin-user.ps1` | Niedrig–Mittel (Paket 0, §7.3–7.5) |
| 13 | Fremde/veraltete Dateien im Repo-Root (Mockup, Research, leere Ordner, Theorie-Notiz) | Niedrig (Paket 0, §7.6) |

## 7. Repository- und Code-Bereinigung (Altlasten aus früheren Migrationen)

Anlass: Hinweis, dass noch Firebase- und ASPX-Reste im Projekt liegen. Geprüft wurden alle
versionierten Dateien (269), die Git-Historie (498 Commits) sowie `Backend/`, `wwwroot/` und das
Repo-Root. **Es wurde nichts gelöscht oder geändert** — dies ist die Entscheidungsgrundlage für
Paket 0 in `REFACTORING_BACKLOG.md`.

**Ergebnis der Aussage-Prüfung:** Die Vermutung stimmt für **Firebase** (nur noch Reste, keine
aktive Firebase-Nutzung) und allgemein für **tote Code-/Dokumentenbestandteile**. Für **ASPX**
gilt sie **nicht**: Im Repo gibt es keine `*.aspx/*.ashx/*.asax/*.master/*.cshtml/*.vb`-Dateien und
keine `web.config`; auch in der Git-Historie wurde nie eine solche Datei gelöscht oder umbenannt.
Liegen ASPX-Dateien auf dem Server (z. B. im IIS-Ordner `C:\prkanban`, siehe `ADMIN_HANDOVER.md`),
stammen sie nicht aus diesem Repository und müssen dort separat geprüft werden (z. B. alte
Deployments, die beim Update nicht geleert wurden — `PRODUKTIONSUPDATE.md` kopiert nur drüber).

### 7.1 Firebase-Reste

Bereits erledigt: Commit `452b34a` (02.12.2026, „Remove Firebase remnants …") hat `firebase.json`
und `.firebaserc` entfernt. **Im Code gibt es keinerlei Firebase-SDK-/gstatic-Einbindung mehr**
(Treffer ausschließlich Namen/Dokumentation). Verbleibend:

| Fundstelle | Befund | Empfehlung |
|---|---|---|
| `.agents/skills/` (84 versionierte Dateien, ca. 0,4 MB; 10× `firebase-*` + `xcode-project-setup`) und `skills-lock.json` | Agent-Skills für Firebase/iOS — für den Stack ASP.NET Core + SQLite + Vanilla JS irrelevant; fördern falsche Vorschläge (Firebase statt Entra ID/SQLite) | Alle 11 Skill-Ordner entfernen, `skills-lock.json` bereinigen bzw. `.agents/` aus dem Repo nehmen (`.gitignore`) |
| `.vscode/settings.json` (versioniert, obwohl `.vscode/` in `.gitignore` steht) | Terminal-Auto-Approve für `npx -y firebase-tools@latest` und einen Firebase-Befehlsblock (Dateien `.firebaserc`/`firebase.json` existieren nicht mehr). **Auto-Approve von `npx -y …@latest` führt ungeprüft Fremdcode aus** | Einträge entfernen; Datei aus dem Index nehmen (`git rm --cached`) |
| `wwwroot/index.html:671–683` | DOM-IDs `firebase-connection-status`, `firebase-project-pill`, `firebase-user-pill`, `firebase-login-google`, `firebase-login-guest`, `firebase-logout` | Umbenennen (`auth-*`) — als Teil von Paket 5a, da IDs auch in `index.html:1978–1983, 8644–8646` und ggf. Tests stehen |
| `wwwroot/index.html:2064` (`window.logoutFromFirebase`), `:8646` | Funktionsname aus der Firebase-Zeit; ruft heute `AuthAPI.logout()` | Umbenennen in `logout` |
| `wwwroot/index.html:2039` (`window.loginWithGoogle`), `:677` | Öffnet nur `showLoginModal()` — **kein Google-Login** (irreführender Name, ggf. irreführendes Label). Wird mit Entra ID (AUDIT_02 §3) durch „Mit Microsoft anmelden" ersetzt | Umbenennen/ersetzen |
| `wwwroot/index.html:1724, 2017, 2054, 2172, 2324` (`loadBoardConfigFromCloud`, `loadTasksFromCloud`) | „Cloud"-Namen aus der Firebase-Zeit; es gibt keine Cloud, nur die REST-API | Umbenennen (`loadBoardConfig`, `loadTasks`) |
| `wwwroot/index.html:1985` (`API: REST (ASP.NET Core)`-Pill, Status-Box `:671–675`) | Debug-Statusanzeige im Header („API: REST…") ohne Nutzwert für Anwender | Entfernen oder auf Benutzername/Rolle reduzieren |

### 7.2 Sicherheitsrelevanter Altlast-Code: „Gast-Login" und doppelte Handler

- `wwwroot/index.html:2043–2062` (`window.loginAsGuest`): erzeugt per
  `AuthAPI.register(email, password)` ein **neues Konto** `guest-<timestamp>@local.dev` mit
  **hartcodiertem Passwort** `GuestPass123!` (`:2046`) und meldet es an. Folgen: (1) Jeder
  Besucher kann sich ohne Zugangsdaten ein Konto mit Rolle `User` (= Vollzugriff auf alle
  Tasks/Projekte, AUDIT_02 §6) anlegen — de facto eine Authentifizierungs-Umgehung;
  (2) ein Angreifer kennt das Passwort aller Gast-Konten; (3) pro Klick bleibt ein verwaister
  Benutzer in `AspNetUsers`; (4) kollidiert begrifflich mit der **neuen Rolle `Gast`**
  (AUDIT_02 §6.1), die explizit zugewiesene Projekte erfordert.
  **Empfehlung:** Funktion + Button (`#firebase-login-guest`, `:680`) ersatzlos entfernen —
  unabhängig von der Registrierungs-Abschaltung (AUDIT_02 §1.3), mit dieser zusammen in
  Paket 0/3 umsetzen. Bereits angelegte `guest-*@local.dev`-Konten per Admin-Auswertung
  prüfen und deaktivieren (`prkanban:disabled`-Claim).
- **Doppelt gebundene Handler:** Die Buttons haben Inline-`onclick` (`:677, 680, 683`) **und**
  zusätzlich `addEventListener('click', …)` (`:8644–8646`) → ein Klick ruft `loginAsGuest`/
  Login/Logout zweimal auf (bei Gast-Login: zwei Registrierungen). Beim Wechsel auf
  `addEventListener`-only (Paket 5a, Schritt 2) verschwindet der Fehler.

### 7.3 Toter Backend-Code und Schema

| Fundstelle | Befund | Empfehlung |
|---|---|---|
| `Models/BoardConfig.cs`, `PrKanbanContext.cs:38, 178–181, 280–290, 347–358`, `ApplicationUser.cs:40` | `BoardConfig` (Tabelle `BoardConfigs`, 1:1 zu User, Unique-Index, Timestamp-Hook) wird **von keinem Controller/Service gelesen oder geschrieben** — es existiert kein `board-config`-Endpoint (bestätigt durch `Backend/PrKanban.Backend/README.md:51`) | Nach Einführung der Tag-API (Paket 5) Migration `DropBoardConfigs`; zuvor prüfen, ob Zeilen in `BoardConfigs` existieren (ggf. nach `TagConfigurations` übernehmen). **Nur per neuer Migration entfernen, nie bestehende Migrationen ändern** |
| `Models/ApplicationUser.cs:19`, `PrKanbanContext.cs:167` (`ProfilePictureUrl`) | Feld wird nirgends befüllt oder ausgeliefert | Optional mit der nächsten Schema-Migration entfernen (niedrige Priorität) |
| `PrKanban.Backend.csproj:29–31` (`Serilog`, `Serilog.AspNetCore`, `Serilog.Sinks.File`) | Kein `using Serilog`/Konfiguration im gesamten Code — ungenutzte Abhängigkeiten | Entweder entfernen oder in Paket 2 tatsächlich verdrahten (Logging für `GlobalExceptionHandler`, AUDIT_03 §2) — Entscheidung treffen, nicht beides lassen |
| `PrKanban.Backend.csproj:16` (`Microsoft.AspNetCore.OpenApi`) | Kein `AddOpenApi()`/`MapOpenApi()` — Swagger läuft über Swashbuckle | Paket entfernen |
| `appsettings.json` Abschnitt `Authentication` (`PasswordPolicy`, `Lockout`, `Session`) | Wird **nirgends gelesen**; Werte sind in `Program.cs:33–64` hartcodiert → Pflege der JSON-Werte hat keine Wirkung (Konfigurationsdrift, trügerische Sicherheit) | Entweder in `Program.cs` binden (`GetSection("Authentication")`) oder Abschnitt löschen; zusätzlich dokumentierter, aber nicht vorhandener Schalter `AllowRegistration` (`ADMIN_HANDOVER.md:15`) → durch `AllowSelfRegistration` (AUDIT_02 §1.3) ersetzen |
| `Program.cs:96–117` CORS-Policy „Development" (Vite/CRA-Ports 3000/5173, `file://`) | Rest einer früheren Architektur mit getrenntem Frontend-Dev-Server; heute wird das Frontend vom Backend selbst ausgeliefert (Same-Origin) | Entfernen (AUDIT_02 §2.1 #3) |
| `Program.cs:173` `UseExceptionHandler("/error")` | Ziel-Endpoint existiert nicht | siehe AUDIT_03 §2 |

### 7.4 Toter bzw. veralteter Frontend-Code

| Fundstelle | Befund | Empfehlung |
|---|---|---|
| `wwwroot/api-client.js:463–500, 588` (`BoardConfigAPI`) und `index.html:2163–2200, 8740` (`queueBoardConfigSync`, `loadBoardConfigFromCloud`) | Ruft `GET/PUT /api/v1/board-config` auf — **Endpoint existiert nicht** (404 wird nur als `console.warn` geschluckt) → bei jedem Login ein fehlschlagender Request; Tags werden so nie serverseitig gesichert | Mit der Tag-API (Paket 5) ersatzlos entfernen |
| `wwwroot/index.html:2112, 2324` (`kanban_tasks` in `localStorage`) | Lokaler Task-Cache/Fallback aus der Offline-/Firebase-Zeit; zeigt bei API-Ausfall veraltete Daten, auch nach Logout (Datenschutz: Taskdaten bleiben im Browser) | Entfernen; bei Logout lokale Daten löschen |
| `wwwroot/hierarchy.html` (309 Byte) | Reiner Redirect-Stub auf `index.html?view=projects`; **von nichts referenziert** | Nach Prüfung der IIS-Logs auf Zugriffe (alte Lesezeichen) löschen |
| `console.log`-Debugausgaben, z. B. `index.html:1774`, `:2008` (`"initAuth() called"`), `:2012` (`getCurrentUser() result:` inkl. Benutzerdaten) | Debug-Logging im Produktivcode | Entfernen |

### 7.5 Veraltete Skripte und Dokumente

| Datei | Befund | Empfehlung |
|---|---|---|
| `create-admin-user.ps1` | **Funktionsunfähig:** nutzt `/auth/register`/`/auth/login` statt `/api/v1/auth/...`, ruft nicht existierenden `/api/v1/health` auf, verweist auf Port 3000 und **vergibt gar keine Admin-Rolle** (Registrierung erzeugt nur Rolle `User`, `AuthController.cs:52–57`) | Löschen und durch dokumentierten Bootstrap ersetzen (z. B. Konfig-gesteuerter Initial-Admin beim Start oder CLI-Befehl, abgestimmt mit Paket 3) |
| `ADMIN_HANDOVER.md` | Inhaltlich weitgehend aktuell, aber Registrierungsabschnitt (Z. 15) beschreibt einen Schalter, den es nicht gibt; „SQLite online backup API" ist noch nicht implementiert (AUDIT_01 §3.1) | Nach Paket 1/3 aktualisieren; mit `PRODUKTIONSUPDATE.md` zu einem Betriebshandbuch zusammenführen |
| `Backend/PrKanban.Backend/README.md` | Datei ist gültiges UTF-8 (Mojibake nur bei Anzeige mit falscher Codepage, z. B. Windows PowerShell 5.1 ohne BOM — kein Dateifehler). Inhaltlich: Endpunktliste lückenhaft (Hierarchie ist dokumentiert, **Project-Boards, Zeiterfassung und die Excel-Exporte fehlen**), „Testing"-Anleitung nutzt den Register-Aufruf, Hinweis „no board-config endpoint" ist nur Symptom des toten `BoardConfig`-Codes (§7.3) | Endpunktliste aus Swagger ableiten, Register-Beispiel durch Admin-Anlage ersetzen; Emoji-Überschriften optional vereinfachen |
| `README.md` (Root) | Aktuell; Abschnitt „Documentation" verweist auf `KNOWN_BUGS.md` | beibehalten; Link-Liste um Audit-/Backlog-Dokumente ergänzen |
| `KNOWN_BUGS.md` | Enthält laut eigener Aussage nur noch behobene Bugs → keine Information mehr | Löschen oder durch echte Issue-Liste ersetzen |
| `TIMETRACKING-FEATURE.md` | Historisches Implementierungsprotokoll („has been successfully implemented"), Endnutzer-Doku existiert separat in `BENUTZERHANDBUCH-ZEITERFASSUNG.md` | Nach Abgleich archivieren/löschen (`docs/archive/`); Handbuch behalten |
| `KPI Dashboard.md` | Allgemeine Kanban-Theorie ohne Projektbezug (Dateiname mit Leerzeichen) | Nach `docs/` verschieben oder löschen; `Research/` enthält thematisch Ähnliches |

### 7.6 Fremde/unversionierte Dateien und leere Ordner

| Pfad | Befund | Empfehlung |
|---|---|---|
| `Download_PrimtechInside_Mockup.html` (70 KB, unversioniert) | Mockup eines „Customer Download Portal" — **gehört nicht zu prKanban**; lädt Tailwind-CDN + Google Fonts | Aus dem Repo-Root entfernen (ggf. separat ablegen); niemals mit deployen |
| `Research/` (2 PDFs + `Kanban-Maturity-Assessment.md`, unversioniert) | Recherche-/Studienmaterial, kein Produktbestandteil; das `.md` enthält veraltete Aussagen („no board-config endpoint…") | Außerhalb des Code-Repos ablegen oder bewusst nach `docs/research/` versionieren |
| `docs/`, `public/` (leere Ordner) | Leer, ohne Funktion | `public/` löschen; `docs/` nur anlegen, wenn befüllt (z. B. Audit-Dokumente) |
| `Data/prkanban.db` (ca. 0,5 MB, korrekt ignoriert) | Standard-Connection-String zeigt in `appsettings.json` auf diesen Repo-Pfad (`C:\prKanban-migration\Data\…`) — gleiche Datei wie Design-Time-Factory | Pfad per `appsettings.Development.json` überschreiben; Produktivpfad nur per Umgebung/`appsettings.Production.json` |
| `Backend/PrKanban.Backend/*.http` (9 Dateien im Projektstamm) | Funktionierende Entwickler-Smoke-Tests (Routen gegen Controller geprüft); `ProjectBoards.http` nutzt abweichend `@baseUrl …/api/v1` | In Unterordner `http/` bündeln und `baseUrl` vereinheitlichen; **nicht löschen** (werden in `REFACTORING_BACKLOG.md` zur Verifikation genutzt) |

### 7.7 Bewusst NICHT entfernen

- **Alle 57 EF-Migrationen** (davon 34 Übersetzungs-Seeds): bereits auf Produktions-DB angewendet;
  Löschen/Zusammenfassen würde `__EFMigrationsHistory` brechen. Nur neue Migrationen ergänzen.
  Ein „Squash" wäre nur mit frischer Baseline-DB + Datenexport sinnvoll und gehört nicht in dieses Paket.
- `PrKanban.AttachmentSecurityChecks/`: Konsolen-Prüfprogramm für `TaskAttachmentService`
  (In-Memory-SQLite, Fake-Scanner, `-Scan`-Stub für Defender-Ersatz) — kein Altcode, sondern der
  automatisierte Upload-Prüfungen enthält; zusätzlich gibt es API-Integrationstests (§8).
  Nicht in einer Solution-Datei (es gibt keine `.sln`); bei einer Überführung in ein
  .NET-Testprojekt die vorhandenen Prüfungen bis zum Nachweis gleichwertiger Tests behalten.
- `Backend/PrKanban.Backend/tests/*.test.mjs` (17 Testdateien einschließlich API-Integration, Aufruf per
  `node --test …` laut Backend-README, kein `package.json`): bleiben. Sie referenzieren die
  `firebase-*`-IDs nicht (Suche in `Backend/` ergab Treffer nur in `index.html`), das Umbenennen
  (§7.1) ist für sie also unkritisch; nach Paket 5a (Modul-Split) Importpfade der Tests prüfen.
- `.kilorules`, `kilo.jsonc`, `.kilo/`: aktuelle Projektregeln bzw. Tool-Konfiguration — behalten
  (`.kilo/agent-manager.json` ist reine Tool-Konfiguration, ggf. in `.gitignore`).
- Mockup-Datei und `Research/` sind **keine** Laufzeitabhängigkeiten (in keiner Datei referenziert),
  daher gefahrlos verschiebbar; `wwwroot/` hingegen nur mit Referenzprüfung (`grep`) ändern.

## 8. Automatisierte Tests und Node-Version

### 8.1 Bestandsaufnahme und Bewertung

Die vorhandenen Tests sind eine Grundlage, aber noch keine ausreichende, einheitlich ausführbare
Regressionstestsuite für größere Änderungen:

| Stufe | Ist-Zustand und Beleg | Bewertung |
|---|---|---|
| JavaScript | 17 `*.test.mjs`-Dateien unter `Backend/PrKanban.Backend/tests/`; `node:test` und `node:assert`, Startbefehl in `Backend/PrKanban.Backend/README.md:326–332`. `task-table.test.mjs` und `deep-links.test.mjs` prüfen Funktionen; `task-actions.test.mjs` extrahiert Code aus `index.html` und simuliert DOM. | Behalten; einige Tests hängen von Quelltextmarkierungen ab und sind kein Ersatz für echte Browserläufe. |
| API-/DB-Integration | `tests/wip-integration.test.mjs:24–129, 131 ff.` baut und startet den echten Server mit temporärer SQLite-Datei; prüft u. a. Auth, Task-Metadaten, Kommentare, Tasktypen und WIP. | Behalten und gezielt ergänzen. Ein Test überspringt sich bei fehlendem `dotnet-ef`; die Tests erzeugen teils ein Modell-Schema bzw. fingieren frühere Migrationen und beweisen daher nicht die vollständige Migrationskette. |
| Backend-Upload | `Backend/PrKanban.AttachmentSecurityChecks/Program.cs` prüft u. a. akzeptierte/abgelehnte Uploads und Scannerfehler mit In-Memory-SQLite und Fake-Scanner. Windows-Prozesschecks simulieren Defender; echte Defender-Signaturen werden nicht getestet (`Backend/PrKanban.Backend/README.md:145–163`). | Behalten; ergänzendes .NET-Testprojekt für Fachlogik und weitere Integrationsfälle fehlt. |
| Browser-E2E | Kein Browser-Testprojekt oder Playwright-/Selenium-Konfiguration im Repository gefunden. | Wenige kritische Benutzerwege ergänzen. |
| Smoke/CI | `.http`-Dateien sind manuelle Beispiele; kein CI-Workflow im Repository gefunden. | Wiederholbare lokale und CI-Prüfung sowie einen separaten, nicht destruktiven Deployment-Smoke definieren. |

Auf diesem Arbeitsplatz meldete `node --version` am 06.12.2026 **v14.21.3**; das
Backend-README verlangt für die Tests **Node.js 24**. Ein Testlauf wurde bei dieser Bewertung
nicht durchgeführt. `dotnet --version` meldete `10.0.404`, `dotnet ef --version` `11.0.0`;
für reproduzierbare EF-Tests ist die zur EF-Core-10-Projektversion passende Toolversion
festzulegen. Die Node-Version für Entwicklung und CI auf Node 24 aktualisieren bzw. festlegen;
auf gemeinsam genutzten Rechnern bevorzugt projektlokal oder per Versionsmanager, nicht
ungefragt global umstellen. Die für den Testlauf tatsächlich aufgelösten Versionen prüfen.

### 8.2 Fehlende Tests und Ausführungsrhythmus

| Wann | Ergänzung | Konkrete Prüffälle |
|---|---|---|
| Vor größeren Refactorings und nach jedem größeren Code-Change | Einheitlicher lokaler/CI-Check: Build, vorhandene Node-Tests und Upload-Checks; neues .NET-Testprojekt mit Unit-/Service-Tests. | Task-Validierung und -Verschiebung einschließlich Reihenfolge, Zeitbuchungsdauer/Sperre, Berechtigungsentscheidungen; Rand- und Fehlerfälle. |
| Bei Backend-/DB-Änderungen | Isolierte API-/SQLite-Integrationstests mit eigener Datenbank und kontrollierten Testkonten. | Auth und Rollen, Task-/Hierarchieänderungen, Zeitbuchung, Upload-Fehler, Migration einer repräsentativen alten Datenbank und Neustart/Persistenz. |
| Mit Paketen 1–3 | Sicherheits-/Betriebsregressionen parallel zur jeweiligen Implementierung ergänzen. | WAL und Busy-Timeout auf neu geöffneten Verbindungen; konsistentes Backup und Restore während Schreiblast; CSRF mit/ohne Token; Proxy/HTTPS/Cookie; Gast: zugewiesenes und fremdes Projekt, Listen, Einzelzugriff und Schreiben. |
| Mit Paketen 5/5a | Wenige echte Browser-E2E-Tests, z. B. Playwright, gegen isolierte Testinstanz. | Login → Task anlegen → verschieben → Neuladen und Persistenz; Deep-Link öffnen; nach Gast-Implementierung erlaubten und verweigerten Zugriff prüfen. Upload im Test mit Fake-Scanner, echten Defender separat unter IIS prüfen. |
| Nach Deployment | Separater, explizit konfigurierter Smoke-Test. | HTTPS/Startseite, Anmeldung mit dediziertem Testkonto und lesender API-Zugriff; keine schreibenden/destruktiven Produktionsdaten-Operationen. |

Testläufe müssen Fehler und übersprungene Tests sichtbar ausweisen; der verbindliche Gesamtcheck
darf bei fehlenden Voraussetzungen nicht durch einen unbemerkten Skip erfolgreich wirken. Alle
automatisierten Schreib- und Migrationstests nutzen temporäre, eindeutig isolierte Datenbanken
und bereinigen nur selbst erzeugte Ressourcen. Tests gegen echte Bestands- oder Produktionsdaten
sind ausgeschlossen. Aufbau, Abhängigkeiten und Abnahmekriterien stehen in
`REFACTORING_BACKLOG.md`, Paket T.
