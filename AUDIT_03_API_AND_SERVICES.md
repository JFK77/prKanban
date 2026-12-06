# AUDIT_03 — API-Schnitt, Services, Uploads & D365/MCP-Readiness

> **Umsetzungsstand 06.12.2026:** Unbehandelte Produktionsfehler vor Antwortbeginn
> liefern generische ProblemDetails. Der Upload-Service begrenzt das Einlesen bei
> abweichender deklarierter Länge; Größen- und Längenfehler sowie Dateinamen mit
> Verzeichniskomponenten wurden isoliert geprüft. Multipart-API-Tests prüfen 20 MiB,
> 20 MiB + 1 und das Request-Limit mit Fake-Scanner; letzteres liefert unter Kestrel
> einen Formularfehler mit Status 400 statt 413. IIS und echter Defender sind nicht
> geprüft. Weitere Upload-, CSRF- und Servicearbeiten stehen aus. Der folgende
> Audittext beschreibt den ursprünglichen Stand.

Stand: 06.12.2026 — geprüft gegen `Backend/PrKanban.Backend/Controllers/*.cs`,
`Services/*.cs`, `Program.cs`.

## 1. Controller-/Service-Schnitt (Ist-Zustand)

### 1.1 Inventar

| Controller / Endpoints | Route | Autorisierung | Datenzugriff |
|---|---|---|---|
| `TasksController.cs` | `api/v1/tasks` (8 Endpunkte, Z. 38–481) | `Admin,User` (Z. 17) | **direkt `PrKanbanContext`** (Z. 20–26); nur Move via `ITaskMoveService` |
| `ProjectHierarchyController.cs` | `api/v1/hierarchy` | `Admin,User`; Schreiben `Admin` (Move: beide) | `IProjectHierarchyService` |
| `ProjectBoardsController.cs` | `api/v1/project-boards` | `Admin,User`; Leads `Admin` | `IProjectBoardService` |
| `TaskAttachmentsController.cs` | `api/v1/tasks/{taskId}/attachments` | `Admin,User` | `ITaskAttachmentService` |
| `TaskCommentsController.cs` | `api/v1/tasks/{taskId}/comments` | `Admin,User` | `ITaskCommentService` |
| `TaskTypesController.cs` | `api/v1/task-types` | `Admin,User`; Schreiben `Admin` | `ITaskTypeService` |
| `BoardWipLimitsController.cs` | `api/v1/board-wip-limits` | `Admin,User` | `IBoardWipLimitService` |
| `TaskTableExportController.cs` / `BillingReportExportController.cs` | `api/v1/task-table/export`, `api/v1/billing-report/export` | `Admin,User` | `ITableExportService` |
| `AdminDatabaseController.cs` / `AdminUsersController.cs` / `AdminTranslationsController.cs` | `api/v1/admin/*` | `[Authorize]` + **manuelle** Admin-Prüfung in der Methode | Services |
| `AuthController.cs` | `api/v1/auth` | Register/Login anonym; Rest `[Authorize]` | Identity-Manager |
| `TranslationsController.cs` | `api/v1/translations` | anonym | `ITranslationService` |
| `TimeEntryEndpoints.cs` (Minimal API) | `/api/tasks/{taskId}/time-entries`, `/api/time-entries/lock-period` | `.RequireAuthorization()` **ohne Rollen** (Z. 19, 67–69) | `ITimeEntryService` |

Inkonsistenzen:

- **Route-Versionierung uneinheitlich:** Minimal-APIs laufen unter `/api/tasks/...` statt
  `/api/v1/tasks/...` — beim Refactoring angleichen.
- **Admin-Prüfung uneinheitlich:** teils deklarativ (`[Authorize(Roles="Admin")]`), teils manuell
  im Methodenrumpf (`AdminUsersController.cs:12–19`, `AdminDatabaseController.cs:21–24`,
  `AdminTranslationsController.cs:17–20`). Auf deklarative Policies vereinheitlichen.

### 1.2 Geschäftslogik in Endpunkten (Hauptbefund: `TasksController`)

`TasksController.cs` ist der einzige Controller mit direktem `DbContext` und enthält die
komplette Task-Geschäftslogik:

| Stelle | Logik |
|---|---|
| Z. 57–108, 376–402 | Listen-Query: Includes, Filter, Sortierung, Pagination, Hierarchie-Mapping |
| Z. 132–237 | `CreateTask`: Deliverable-/TaskType-Validierung, Tasknummern-Sequenz (`ProjectDetails.LastTaskNumber`), DB-Transaktion, Hierarchieposition, Projektboard-Spaltenzuordnung, HTML-Sanitizing (Z. 194), Entity-Konstruktion |
| Z. 240–385 | `UpdateTask`: Ziel-Deliverable-Prüfung, Reparenting, Sortierreihenfolge, Spaltenmapping, Feld-Mapping, Sanitizing (Z. 330) |
| Z. 405–481 | Delete inkl. Neusortierung; Archive/Restore |

Kleinere Fälle: Pflichtfeld-Validierung in `ProjectHierarchyController.cs:27–90`,
Request-Validierung in den Export-Controllern (`TaskTableExportController.cs:15–24`,
`BillingReportExportController.cs:17–26`), Perioden-Validierung in `TimeEntryEndpoints.cs:190–195`
— akzeptabel (reine Eingangsvalidierung), idealerweise via DTO-Validation-Attribute.

### 1.3 Entity-Leaks in JSON

`TasksController` serialisiert **EF-Entities direkt** (Liste Z. 105–107, Einzelabruf Z. 128–129,
Create Z. 237, Update Z. 370–373, Archive/Restore Z. 458–481) — inkl. geladener Navigationen
(User, StatusHistory, Deliverable → Project → Customer). Risiken: unbeabsichtigte Datenoffenlegung
(z. B. künftige User-Felder), instabile JSON-Oberfläche bei Modelländerungen, Overposting-Nähe.
Alle anderen Services liefern bereits DTOs (`AdminUserResponse`, `TimeEntryResponse`,
`TaskCommentResponse`, Board-/Hierarchy-DTOs).

### 1.4 Ziel-Schnitt: `ITaskService` + DTOs (Basis für D365-Import & MCP)

```text
Controllers (HTTP-Adapter: ModelBinding, StatusCodes, User-Kontext)
   └── ITaskService            NEU — extrahiert aus TasksController
       ├── SearchAsync(TaskQuery q, AccessContext ctx)          → PagedResult<TaskDto>
       ├── GetAsync(string id, AccessContext ctx)               → TaskDto?
       ├── CreateAsync(CreateTaskRequest r, AccessContext ctx)  → TaskDto
       ├── UpdateAsync(string id, UpdateTaskRequest r, ctx)     → TaskDto
       ├── DeleteAsync / ArchiveAsync / RestoreAsync
       └── nutzt intern: ITaskMoveService, IProjectBoardService
   └── bestehende Services (Hierarchy, Board, TimeEntry, …)     unverändert wiederverwendbar
```

Regeln:

1. `TaskDto`/`CreateTaskRequest`/`UpdateTaskRequest` als Records neben den Entities;
   Mapping im Service; `Task`-Entity verlässt den Service nicht mehr.
2. `AccessContext` (UserId, Rollen, später Memberships aus AUDIT_02 §6.1) wird vom Controller
   gebaut und durchgereicht — damit funktionieren dieselben Methoden für HTTP, D365-Import-Job
   (System-Kontext) und MCP-Server (delegierter User-Kontext).
3. Transaktionen und Tasknummern-Vergabe wandern vollständig in den Service
   (heute Controller Z. 132–237).
4. Die bereits sauber geschnittenen Services (`ProjectHierarchyService`, `TimeEntryService`,
   `ProjectBoardService`, `TaskMoveService` — alle mit Interface + DTOs, siehe §4) bleiben die
   zweite Säule; ein D365-Import orchestriert dann nur noch:
   `IProjectHierarchyService.Create*` (mit `ExternalId`-Upsert, AUDIT_01 §3.3) + `ITaskService`.
5. MCP-Readiness: Da MCP-Tools idealerweise 1:1 auf Service-Methoden mappen
   („create_task", „move_task", „log_time"), ist nach dieser Extraktion kein weiterer
   Umbau nötig — nur ein dünner MCP-Host, der dieselben DI-Services konsumiert.

## 2. Exception-Handling & Fehlerformat

Befunde:

| # | Befund | Beleg |
|---|---|---|
| 1 | **Kein globales API-Exception-Handling:** `UseExceptionHandler("/error")` nur in Produktion und `/error` existiert nicht → Re-Execute endet im SPA-Fallback (`index.html`); im Development liefert der Default-Handler die Developer-Exception-Page (inkl. Stacktrace) auch an `fetch`-Clients | `Program.cs:171–184` |
| 2 | Drei parallele Fehlerformate: `ProblemDetails` (`ProjectBoardsController.cs:103–112`, `TaskTypesController.cs:56–70`), ad-hoc-JSON `success/error/code/message` (`TasksController.cs:127–130`), nackte Statuscodes (`TimeEntryEndpoints.cs:113–187`) | — |
| 3 | Kontrollierte Konflikt-Weitergabe ist ok: `HierarchyConflictException.Message` → `ProblemDetails.Detail` (`ProjectHierarchyController.cs:13–18, 50–98`; Mapping von SQLite-Duplikaten in `ProjectHierarchyService.cs:106–108`) | — |
| 4 | Keine Stelle gefunden, die `ex.Message`/`ex.ToString()` unkontrolliert an Clients gibt; Malware-Scan-Fehler werden generisch beantwortet (`TaskAttachmentService.cs:102–106`). Identity-Fehlertexte bei Registrierung (`AuthController.cs:67–80`) sind Validierungsmeldungen, kein Leak | — |

Soll:

```csharp
builder.Services.AddProblemDetails();                 // RFC-7807-Defaults
builder.Services.AddExceptionHandler<GlobalExceptionHandler>(); // IExceptionHandler
app.UseExceptionHandler();                            // ohne Pfad, in ALLEN Umgebungen für /api
```

`GlobalExceptionHandler`: loggt die Exception vollständig (Serilog ist referenziert, aber in
`Program.cs` nicht aktiviert — mit aufsetzen), liefert an den Client nur
`ProblemDetails { Status=500, Title="Unerwarteter Fehler", traceId }` — **nie** Message/Stacktrace.
Danach die ad-hoc-JSON-Formate (`TasksController`) schrittweise auf ProblemDetails migrieren.

## 3. Swagger

- `app.UseSwagger()/UseSwaggerUI()` sind bereits korrekt auf `IsDevelopment()` begrenzt
  (`Program.cs:214–217`). ✔
- `builder.Services.AddSwaggerGen()` (L121) läuft unconditional — unkritisch (nur Registrierung,
  keine Endpunkte), kann aber der Klarheit halber ebenfalls in `if (builder.Environment.IsDevelopment())`
  gezogen werden.

## 4. Service-Qualität (Kurzbewertung)

| Service | Interface | Bewertung |
|---|---|---|
| `AdminUserService` | ✔ | Transaktionen bei Create/Update; DTO-Antworten (`AdminUserService.cs:27–98`) |
| `ProjectHierarchyService` | ✔ | DTO-Mapping, Transaktion für Move (Z. 43–171) |
| `ProjectBoardService` | ✔ | DTOs; Lead-Zugriffsprüfung für Spaltenverwaltung (Z. 250–257) |
| `TaskMoveService` | ✔ | Transaktion + Commit (Z. 60–120) |
| `TimeEntryService` | ✔ | DTO-Mapping (Z. 11–45); keine Owner-Prüfung bei Update/Delete/Lock (→ AUDIT_02 §6) |
| `TaskAttachmentService` | ✔ | Metadaten-Projektion ohne BLOB (Z. 14–29); siehe §5 |
| `TaskCommentService` | ✔ | DTOs; keine Autorenschafts-Prüfung (Z. 55–73, → AUDIT_02 §6) |
| `TaskTypeService` | ✔ | transaktionaler Import/Rename (Z. 35–98) |
| `BoardWipLimitService` | ✔ | Upsert via SQL, DTOs |
| `TranslationService` / `UserLanguageService` | ✔ | DTOs bzw. Claim-Transaktion |
| `TableExportService` / `DatabaseInformationService` | ✔ | kein DbContext, reine Funktionen |
| `AttachmentMalwareScanner` | ✔ (`IAttachmentMalwareScanner`) | siehe §5 |
| `AccountStatus`, `TaskDescriptionSanitizer` | statisch | ok als Hilfsklassen |

Einziger struktureller Ausreißer ist `TasksController` (§1.2/§1.3).

## 5. Sicherheitsaudit Datei-Upload

Pfad: `POST api/v1/tasks/{taskId}/attachments` → `TaskAttachmentService.CreateAsync` →
`AttachmentMalwareScanner.ScanAsync` (Windows Defender `MpCmdRun.exe`).

### 5.1 Positiv (bereits gehärtet)

| Aspekt | Beleg |
|---|---|
| Request-Größenlimit: 20 MiB + 128 KiB Overhead auf Controller-Ebene, Multipart-Limit identisch | `TaskAttachmentsController.cs:9–13, 32–39` |
| Service validiert exakte Länge vs. tatsächlich gelesene Bytes, Limit 20 MiB | `TaskAttachmentService.cs:10–12, 63–80` |
| Speicherung als BLOB in der DB — **kein benutzergesteuerter Dateipfad**, kein Web-Root-Write | `TaskAttachmentService.cs:82–120` |
| Dateinamen-Normalisierung: Pfadpräfixe/Backslashes entfernt, Steuerzeichen gestrippt, 255-Zeichen-Limit, Fallback `attachment.bin` → Path-Traversal für gespeicherte Namen verhindert | `TaskAttachmentService.cs:164–170` |
| Defender-Aufruf ohne Shell, Argumente per `ArgumentList` (keine Command-Injection) | `AttachmentMalwareScanner.cs:56–67` |
| Scan-Timeout 60 s mit Prozessbaum-Kill | `AttachmentMalwareScanner.cs:21, 69–85` |
| Temp-Dateien: zufälliges Verzeichnis unter `%TEMP%`, Extension-Whitelist-Fallback `.upload`, Aufräumen in `finally` | `AttachmentMalwareScanner.cs:28–39, 90–95` |
| Defender-Pfad: Konfiguration → Platform-Suche → Program-Files-Fallback (nicht hart verdrahtet) | `AttachmentMalwareScanner.cs:109–139` |
| Scan-Fehler → generische Client-Antwort, Details nur ins Log | `TaskAttachmentService.cs:102–106` |
| Download: `X-Content-Type-Options: nosniff`; nur signatur-verifizierte Inline-Bilder (PNG/JPEG/GIF/WebP, `TaskAttachmentService.cs:92–94, 172–185`) mit Bild-MIME, alles andere `application/octet-stream` + Dateiname | `TaskAttachmentsController.cs:68–81` |

### 5.2 Lücken / Empfehlungen

| # | Befund | Empfehlung | Schwere |
|---|---|---|---|
| 1 | **Keine Extension-/Content-Type-Allowlist** für Nicht-Inline-Anhänge — `.exe`, `.js`, `.html` etc. werden (nach Defender-Scan) akzeptiert | Konfigurierbare Allow-/Denylist (`.exe .dll .bat .cmd .ps1 .js .html .svg` blocken); `Content-Disposition: attachment` beibehalten | Mittel |
| 2 | Cleanup-Exceptions im `finally` nicht abgefangen — ein fehlgeschlagenes `File.Delete` maskiert das Scan-Ergebnis | Cleanup in `try { … } catch (IOException ex) { _logger.LogWarning(...) }` kapseln | Niedrig |
| 3 | Scan-Verfügbarkeit: Wenn Defender fehlt/fehlschlägt wird abgelehnt (fail-closed, gut) — aber ohne Health-Signal für Admins | Scanner-Status im Admin-Database-Endpoint mit ausgeben | Niedrig |
| 4 | Download-Response ohne `Content-Security-Policy: sandbox` für Inline-Bilder | Optionaler Zusatzheader bei `GET …/content` | Niedrig |
| 5 | Kein Virenscan-Ergebnis-/Audit-Log pro Attachment (wer hat was hochgeladen → `CreatedByUserId` existiert, Scan-Resultat wird nicht persistiert) | optional `ScanResult`/`ScannedAt`-Felder | Niedrig |

## 6. Zusammenfassung der Befunde

| # | Befund | Schwere |
|---|---|---|
| 1 | Gesamte Task-Geschäftslogik + DbContext direkt im `TasksController` → blockiert D365-Import & MCP | Hoch (Architektur) |
| 2 | EF-Entities direkt als JSON (Tasks) → Offenlegungs-/Vertragsrisiko | Mittel |
| 3 | Kein globaler API-Exception-Handler; `/error` zeigt ins Leere; Dev-Stacktraces an fetch-Clients | Mittel |
| 4 | Drei inkonsistente Fehlerformate | Mittel |
| 5 | Upload: keine Extension-/Content-Type-Allowlist | Mittel |
| 6 | Minimal-API ohne Rollenregel + abweichendes Routen-Präfix (`/api` statt `/api/v1`) | Mittel |
| 7 | Admin-Prüfungen teils manuell statt deklarativ | Niedrig |
| 8 | Swagger-UI korrekt auf Development begrenzt | ✔ kein Handlungsbedarf (nur `AddSwaggerGen` optional kapseln) |
| 9 | Serilog referenziert, aber nicht konfiguriert | Niedrig |
| 10 | Ungenutzte NuGet-Pakete: `Serilog`, `Serilog.AspNetCore`, `Serilog.Sinks.File` (`PrKanban.Backend.csproj:29–31`) und `Microsoft.AspNetCore.OpenApi` (`:16`, kein `AddOpenApi`/`MapOpenApi`; Swagger läuft über Swashbuckle) → entfernen oder (Serilog) bewusst verdrahten; AUDIT_04 §7.3 | Niedrig |
| 11 | CORS-Entwicklungs-Policy (Ports 3000/5173, `file://`) stammt aus einer früheren Architektur mit getrenntem Frontend-Dev-Server; Frontend wird heute vom Backend ausgeliefert → entfernen | Niedrig–Mittel |
| 12 | Kein standardisiertes .NET-Testprojekt: `PrKanban.AttachmentSecurityChecks` prüft Uploads; zusätzlich existieren echte API-Integrationstests in `tests/wip-integration.test.mjs`. Ein `dotnet test`-Projekt für Fachlogik und zusätzliche API-Tests fehlt; bestehende Tests erhalten und ergänzen (AUDIT_04 §8). | Mittel |
