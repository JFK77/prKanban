# AUDIT_01 — Datenbankzugriffsschicht & SQLite

> **Umsetzungsstand:** Die Anwendung aktiviert WAL und `busy_timeout=15000` beim
> Öffnen schreibbarer EF-Verbindungen; der Standard-Connection-String enthält
> `Default Timeout=15`. Schreibgeschützte EF-Existenzprüfungen ändern den
> Journalmodus nicht. Design-Time und extern geöffnete Verbindungen verwenden
> diesen Interceptor nicht. Eine opt-in Admin-API erstellt Online-Backups per
> `VACUUM INTO`; Konsistenz bei Schreiblast, BLOB-Erhalt und isolierter Restore
> wurden getestet. Die folgenden Befunde und Entwürfe beschreiben ansonsten
> den ursprünglichen Auditstand; produktive Prüfung und Migrations-
> bzw. Indexarbeiten stehen aus.

Stand: 06.12.2026 — geprüft gegen `Backend/PrKanban.Backend/Data/PrKanbanContext.cs`,
`Data/PrKanbanContextFactory.cs`, `Models/*.cs`, `Program.cs`, `appsettings.json` und die
Migrationen unter `Backend/PrKanban.Backend/Migrations/`.
Alle Zeilenangaben wurden gegen den aktuellen Code verifiziert und gegenüber der Vorversion korrigiert.

## 1. Entitäten & Beziehungen (PrKanbanContext.cs / Models/*.cs)

**Kernhierarchie: Kunden → Projekte → Lieferobjekte → Tasks**

| Beziehung | Typ | FK-Tabelle | Löschen (OnModelCreating) |
|---|---|---|---|
| Customer → Projects | 1 : ∞ | `Projects.CustomerId` | Restrict (L67) |
| Project → Deliverables | 1 : ∞ | `Deliverables.ProjectId` | Restrict (L75) |
| Deliverable → Tasks | 1 : ∞ | `TaskDeliverables.DeliverableId` | Restrict (L98) |
| Task → TimeEntries | 1 : ∞ | `TimeEntries.TaskId` | Cascade (L270–273) |
| Task → Comments | 1 : ∞ | `TaskComments.TaskId` | Cascade (L253) |
| Task → Attachments | 1 : ∞ | `TaskAttachments.TaskId` | Cascade (L237–240) |
| Task → StatusHistory | 1 : ∞ | `TaskStatusEvents.TaskId` | Cascade (L220–221) |

**Weitere Beziehungen:**

| Beziehung | Typ | FK-Tabelle | Löschen |
|---|---|---|---|
| Customer → CustomerDetails | 1 : 1 | `CustomerDetails.CustomerId` | Cascade (L61) |
| Project → ProjectDetails | 1 : 1 | `ProjectDetails.ProjectId` | Cascade (L68) |
| Deliverable → DeliverableDetails | 1 : 1 | `DeliverableDetails.DeliverableId` | Cascade (L76) |
| User → Tasks | 1 : ∞ | `Tasks.UserId` | Cascade (L172–175) |
| User → BoardConfig | 1 : 1 | `BoardConfigs.UserId` | Cascade (L178–181) |
| Task → Ordering | 1 : 1 | `TaskOrder.TaskId` | Cascade (L188–191) |
| Task → DeliverableAssignment | 1 : 1 | `TaskDeliverables.TaskId` | Cascade (L96–97) |
| Task → ProjectBoardPosition | 1 : 1 | `ProjectBoardTaskPositions.TaskId` | Cascade (L133–134) |
| ProjectBoardColumn → TaskPositions | 1 : ∞ | `ProjectBoardTaskPositions.ProjectBoardColumnId` | Cascade (L135) |
| ProjectBoardLead (Project, User) | ∞ : ∞ | Composite PK (L123) | Cascade (L125–126) |
| BoardWipLimit → ProjectBoardColumn | ∞ : 1 | `BoardWipLimits.ProjectBoardColumnId` | Cascade (L142–143) |
| TimeEntry → User | ∞ : 1 | `TimeEntries.UserId` | Restrict (L274–277) |
| TaskComment → User | ∞ : 1 | `TaskComments.UserId` | Restrict (L254) |

**Check-Constraints:** `CK_Deliverables_BudgetHours >= 0` (L74),
`CK_DeliverableDetails_InitialEstimate`/`_Actual >= 0` (L89–90),
`CK_BoardWipLimits_Limit IS NULL OR > 0` (L144).

**Automatik in SaveChanges (L297–372):** `UpdateTimestamps()` pflegt `UpdatedAt` für
`ApplicationUser`/`Task`/`BoardConfig`; `RecordTaskStatuses()` schreibt bei jeder Spalten-/
Subspaltenänderung ein `TaskStatusEvent`. Künftige Bulk-Operationen (`ExecuteUpdateAsync`)
umgehen diese Hooks — bei D365-Import beachten.

**Bestehende Indizes (PrKanbanContext.cs, verifiziert):**

| Tabelle | Index | Zeile |
|---|---|---|
| ProjectDetails.ShortKey | UNIQUE | L82 |
| HierarchyPositions (ItemKind, ParentId, SortOrder) | Composite | L106 |
| ProjectBoardColumns (ProjectId, SortOrder) | Composite | L117 |
| ProjectBoardColumns (ProjectId, MasterColumnName) | Composite | L118 |
| ProjectBoardTaskPositions (ProjectBoardColumnId, SortOrder) | Composite | L136 |
| Tasks.TaskNumber | UNIQUE | L201 |
| Tasks.UserId | Single | L204 |
| Tasks.ColumnName | Single | L205 |
| Tasks (UserId, IsArchived) | Composite | L206 |
| Tasks.CreatedAt / Tasks.UpdatedAt | Single | L207–208 |
| TaskStatusEvents (TaskId, Id) | Composite | L219 |
| TaskAttachments.TaskId | Single | L236 |
| TaskComments (TaskId, CreatedAt) | Composite | L252 |
| TimeEntries.TaskId / TimeEntries.UserId | Single | L268–269 |
| BoardConfigs.UserId | UNIQUE | L290 |

**Indexanalyse:** Der Modell-Snapshot enthält bereits Konventionsindizes auf
`Deliverables.ProjectId`, `Projects.CustomerId` und `TaskDeliverables.DeliverableId`.
Diese nicht erneut anlegen; der tatsächliche Stand bestehender Datenbanken ist damit
nicht belegt.

Für `TimeEntries(Locked, StartTime)` zeigt eine isolierte synthetische SQLite-Messung
mit 300.000 Einträgen und `ANALYZE` einen möglichen Nutzen bei großer Task-Auswahl:
Ein angenähertes `IN`-Query mit 1.500 von 3.000 Tasks und Datumsfilter nutzte den
zusätzlichen Index und benötigte im Median fünf warmer Läufe etwa 12 statt 47 ms;
bei 25 Tasks blieb der bestehende `TaskId`-Index gewählt. Das ist keine Messung des
generierten EF-SQL oder repräsentativer Betriebsdaten; Schreib- und Indexpflegekosten
wurden nicht gemessen. Deshalb vorerst keine neue Indexmigration: Provider-SQL,
realistische Last und Schreibkosten auf freigegebener isolierter Kopie messen.

## 2. SQLite-Betrieb, WAL & BLOBs

### 2.1 Ist-Zustand

- **WAL ist NICHT konfiguriert.** Weder in `Program.cs` (L26–30, nur `options.UseSqlite(connectionString)`)
  noch in `PrKanbanContextFactory.cs` (L13–15). SQLite läuft damit im Default-Journal-Modus
  (`delete`) → Schreiber blockieren Leser, „database is locked" unter Last wahrscheinlicher.
- **Kein Busy-Timeout** konfiguriert (Microsoft.Data.Sqlite-Default: 30 s Command-Timeout, aber
  `busy_timeout`-PRAGMA ist nicht gesetzt).
- Connection-String: `Data Source=C:\prKanban-migration\Data\prkanban.db` (`appsettings.json`),
  identisch hartcodiert in `PrKanbanContextFactory.cs:14` (Design-Time; bei `dotnet ef database update`
  immer `--connection` angeben, sonst trifft es die Dev-Datenbank).
- `dbContext.Database.Migrate()` läuft bei jedem Start (`Program.cs:137`).

### 2.2 Soll-Zustand: WAL über `DbConnectionInterceptor`

**Wichtig:** `journal_mode` und `busy_timeout` sind **keine gültigen Connection-String-Keywords**
in `Microsoft.Data.Sqlite` — sie werfen eine `ArgumentException`. Erlaubt und empfohlen im
Connection-String ist nur `Default Timeout=15;` (Command-Timeout in Sekunden). Die PRAGMAs müssen
pro geöffneter Connection ausgeführt werden, da EF Core Connections poolt/öffnet/schließt —
ein einmaliges `ExecuteSqlRaw` beim Start reicht für `busy_timeout` NICHT (connection-scoped).

```text
appsettings.json:
"DefaultConnection": "Data Source=...\\prkanban.db;Default Timeout=15"
```

```csharp
// Data/SqlitePragmaInterceptor.cs
public sealed class SqlitePragmaInterceptor : DbConnectionInterceptor
{
    public override void ConnectionOpened(DbConnection connection, ConnectionEndEventData eventData)
        => Apply(connection);

    public override async Task ConnectionOpenedAsync(DbConnection connection,
        ConnectionEndEventData eventData, CancellationToken ct = default)
        => Apply(connection);

    private static void Apply(DbConnection connection)
    {
        using var cmd = connection.CreateCommand();
        cmd.CommandText = "PRAGMA journal_mode=WAL; PRAGMA busy_timeout=15000; PRAGMA synchronous=NORMAL;";
        cmd.ExecuteNonQuery();
    }
}

// Program.cs (DbContext-Registrierung erweitern):
builder.Services.AddDbContext<PrKanbanContext>(options =>
{
    options.UseSqlite(builder.Configuration.GetConnectionString("DefaultConnection"));
    options.AddInterceptors(new SqlitePragmaInterceptor());
});
```

Anmerkungen:
- `journal_mode=WAL` ist in der DB-Datei persistent, `busy_timeout` dagegen **pro Connection** —
  deshalb der Interceptor und kein Startup-Einmal-Befehl.
- `synchronous=NORMAL` ist die übliche, sichere Paarung mit WAL (optional).
- WAL erzeugt `*.db-wal`/`*.db-shm` Sidecar-Dateien → in `.gitignore` belassen (DB-Dateien werden
  ohnehin nicht committet) und beim Datei-Backup berücksichtigen (siehe 3.1).

### 2.3 BLOB-Anhänge

- Anhänge liegen als `byte[] Content` in `TaskAttachments` (`Models/TaskAttachment.cs:18`,
  `Required` in `PrKanbanContext.cs:234`), Limit 20 MiB (`TaskAttachmentService.cs:10–12`).
- **Positiv:** Listen-/Metadaten-Abfragen projizieren auf DTOs ohne `Content`
  (`TaskAttachmentService.cs:14–29`) — BLOBs werden nur beim Download geladen. Diese Regel
  (`.kilorules`: „BLOB-Anhänge niemals bei Listenabfragen mitladen") ist eingehalten; bei neuen
  Abfragen beibehalten und `Include` auf `TaskAttachments` vermeiden.
- Risiko: 20-MiB-BLOBs blähen die DB-Datei auf; `VACUUM INTO`-Backups (3.1) bleiben dadurch
  trotzdem konsistent, dauern aber länger.

## 3. Ausbau: Backup, TagConfigurations, Dynamics-365-Felder

### 3.1 Konsistentes Online-Backup (`VACUUM INTO`)

Ist-Zustand: `PRODUKTIONSUPDATE.md:26–64` stoppt den IIS-App-Pool und kopiert DB + Journaldateien
per Robocopy — ein Kalt-Backup mit Downtime. Es gibt keinen Backup-Mechanismus im laufenden Betrieb.

Soll-Zustand:

- **Hot-Backup per `VACUUM INTO`:** erzeugt eine transaktional konsistente, defragmentierte Kopie
  ohne App-Stopp — funktioniert auch im WAL-Modus:
  ```csharp
  // z. B. BackupService, aufrufbar via Admin-Endpoint und/oder BackgroundService (täglich)
  var target = Path.Combine(backupDir, $"prkanban-{DateTime.UtcNow:yyyyMMdd-HHmmss}.db");
  await context.Database.ExecuteSqlAsync($"VACUUM INTO {target}");
  ```
  Alternative: `SqliteConnection.BackupDatabase(...)` (inkrementell, API-basiert). `VACUUM INTO`
  ist einfacher und liefert eine einzelne Datei ohne `-wal`/`-shm`-Sidecars.
- Zielverzeichnis per Konfiguration (`Backup:Directory`), Schreibrechte für den IIS-App-Pool,
  Aufbewahrung/Rotation (z. B. letzte 14 Backups) im Service.
- Auslösung: neuer Admin-Endpoint `POST /api/v1/admin/database/backup` (Rolle Admin, analog
  `AdminDatabaseController`) + optional `IHostedService` mit Zeitplan.
- `PRODUKTIONSUPDATE.md` anpassen: Dateikopie bleibt als Deployment-Backup, Betriebs-Backups
  laufen künftig über `VACUUM INTO`.

### 3.2 Tabelle `TagConfigurations` (Ablösung `localStorage`)

Ist-Zustand: Tag-Farben liegen clientseitig in `localStorage` unter `kanban_tagsConfig`
(`wwwroot/index.html:2186,2945`; `wwwroot/admin.js:375–387`) — pro Browser, nicht geteilt, nicht
gesichert. Task-Typen/Workflows wurden bereits nach demselben Muster in die DB migriert
(`TaskTypeDefinitions`, `PrKanbanContext.cs:146–152`, inkl. Admin-Import des Legacy-Zustands).

Soll-Schema (analog `TaskTypeDefinition`):

```csharp
public sealed class TagConfiguration
{
    public string Name { get; set; } = "";      // PK, MaxLength(100)
    public string Color { get; set; } = "";     // Hex, Required, MaxLength(7)
    public int SortOrder { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
}
```

- `OnModelCreating`: `HasKey(x => x.Name)`, Längen wie oben; Migration `AddTagConfigurations`.
- API: `api/v1/tags` — `GET` (Admin,User), `POST`/`PUT`/`DELETE` + `POST import` (Admin),
  gleicher Zuschnitt wie `TaskTypesController`/`TaskTypeService`.
- `POST import` übernimmt den Legacy-`localStorage`-Inhalt einmalig durch den Admin
  (gleiches Muster wie der Workflow-Import in `admin.js:206 ff.`).
- Frontend-Umbau siehe `AUDIT_04_FRONTEND_AND_MIGRATIONS.md` §3.

### 3.3 Dynamics-365-Anbindung: `ExternalId` + `LastSyncedAt`

Für den geplanten D365-Import erhalten die drei Detail-Tabellen (`CustomerDetails`,
`ProjectDetails`, `DeliverableDetails` in `Models/ProjectHierarchy.cs:32–57`) jeweils:

```csharp
public string? ExternalId { get; set; }      // D365-GUID/Key, MaxLength(100)
public DateTime? LastSyncedAt { get; set; }  // UTC des letzten erfolgreichen Sync
```

Modellkonfiguration (pro Details-Entity):

```csharp
entity.Property(x => x.ExternalId).HasMaxLength(100);
entity.HasIndex(x => x.ExternalId)
      .IsUnique()
      .HasFilter("\"ExternalId\" IS NOT NULL");   // Filtered Unique Index
```

Verbindliche Regeln:

1. **Filtered Unique Index** (`WHERE ExternalId IS NOT NULL`): erlaubt beliebig viele lokale
   Datensätze ohne D365-Bezug (NULL), erzwingt aber Eindeutigkeit pro externem Schlüssel.
   SQLite unterstützt partielle Indizes; EF Core erzeugt sie über `HasFilter`.
2. **Null-Normalisierung:** Leer-/Whitespace-Strings werden vor dem Speichern in `NULL`
   normalisiert (`ExternalId = string.IsNullOrWhiteSpace(v) ? null : v.Trim()`), zentral im
   jeweiligen Service (`ProjectHierarchyService` bzw. künftiger Import-Service) — sonst
   kollidieren mehrere `""`-Werte am Unique-Index bzw. umgehen ihn je nach Collation.
3. **Upsert-Logik des Imports:** Lookup per `ExternalId`, bei Treffer Update + `LastSyncedAt`,
   sonst Insert; niemals `ExternalId` eines bestehenden Datensatzes überschreiben.
4. Eine Migration (`AddDynamics365SyncFields`) für alle drei Tabellen; `PrKanbanContextFactory`
   nutzt den hartcodierten Dev-Pfad — Produktions-Update nur mit `--connection` (siehe 2.1).

## 4. Zusammenfassung der Befunde

| # | Befund | Schwere | Abschnitt |
|---|---|---|---|
| 1 | Kein WAL / kein busy_timeout → Lock-Fehler unter Last | Hoch | 2.2 |
| 2 | Kein `Default Timeout` im Connection-String | Mittel | 2.2 |
| 3 | Kein Online-Backup; nur Kalt-Backup mit Downtime | Hoch | 3.1 |
| 4 | Tag-Konfiguration nur in `localStorage` (Datenverlust-/Konsistenzrisiko) | Mittel | 3.2 |
| 5 | Keine `ExternalId`/`LastSyncedAt`-Felder → D365-Import nicht idempotent möglich | Mittel | 3.3 |
| 6 | Indexkandidat `TimeEntries(Locked,StartTime)` unter repräsentativer Last prüfen; FK-Indizes im Snapshot vorhanden | Niedrig–Mittel | 1 |
| 7 | Design-Time-Factory mit hartcodiertem Dev-Pfad (`--connection` Pflicht) | Mittel (Betriebsrisiko) | 2.1 |
| 8 | Totes Schema: `BoardConfigs`/`BoardConfig` (kein Endpoint, nie gelesen/geschrieben), ungenutztes `ApplicationUser.ProfilePictureUrl` → Drop-Migration nach Tag-API; Details in AUDIT_04 §7.3 | Niedrig | 1 |

## 5. Hinweis: tote Tabelle `BoardConfigs`

`BoardConfig` (`Models/BoardConfig.cs`, `PrKanbanContext.cs:38, 178–181, 280–290`, Timestamp-Hook
`:347–358`) hat weder Controller noch Service; die Frontend-Aufrufe auf `/api/v1/board-config`
laufen ins Leere (AUDIT_04 §7.4). Vor einer Drop-Migration (`DropBoardConfigs`, nach der Tag-API
aus §3.2) prüfen, ob Zeilen existieren (`SELECT COUNT(*) FROM BoardConfigs`), und etwaige
Tag-Daten einmalig nach `TagConfigurations` übernehmen. Beim Entfernen auch den
`UpdateTimestamps()`-Filter (`Entity is … or BoardConfig`) und die Navigation
`ApplicationUser.BoardConfig` bereinigen. Bestehende Migrationen bleiben unangetastet.
