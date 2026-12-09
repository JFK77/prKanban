using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using Microsoft.EntityFrameworkCore.Metadata;
using PrKanban.Data;
using PrKanban.Models;
using System.Text.Json;
using Xunit;
using Task = System.Threading.Tasks.Task;

namespace PrKanban.Backend.Tests;

public sealed class MigrationTests
{
    [Fact]
    public async Task MissingPositionsUseAllowedMasterColumnOrFallBackToBacklog()
    {
        var directory = CreateDirectory();
        try
        {
            await using var db = CreateContext(Path.Combine(directory, "missing-positions.db"));
            var previous = db.Database.GetMigrations().Single(id => id.EndsWith("_AddSystemAssignees", StringComparison.Ordinal));
            await db.GetService<IMigrator>().MigrateAsync(previous);
            await db.Database.ExecuteSqlRawAsync("""
                INSERT INTO "AspNetUsers" ("Id", "CreatedAt", "UpdatedAt", "EmailConfirmed",
                    "PhoneNumberConfirmed", "TwoFactorEnabled", "LockoutEnabled", "AccessFailedCount")
                VALUES ('user', '2026-01-01', '2026-01-01', 0, 0, 0, 0, 0);
                INSERT INTO "Customers" ("Id", "Name") VALUES ('c', 'Customer');
                INSERT INTO "Projects" ("Id", "Name", "CustomerId") VALUES
                    ('p1', 'One', 'c'), ('p2', 'Two', 'c');
                INSERT INTO "Deliverables" ("Id", "Name", "ProjectId", "BudgetHours") VALUES
                    ('d1', 'One', 'p1', 0), ('d2', 'Two', 'p2', 0);
                INSERT INTO "ProjectBoardColumns" ("Id", "ProjectId", "Name", "MasterColumnName", "SortOrder", "ShowSubLanes") VALUES
                    ('back', 'p1', 'Backlog', 'Backlog', 0, 0),
                    ('todo-b', 'p1', 'Todo B', 'ToDo', 1, 0),
                    ('todo-a', 'p1', 'Todo A', 'ToDo', 1, 0),
                    ('analysis', 'p1', 'Analysis', 'Analysis', 2, 0),
                    ('progress', 'p1', 'Progress', 'InProgress', 3, 0),
                    ('other-todo', 'p2', 'Todo', 'ToDo', 1, 0);
                DELETE FROM "TaskTypeDefinitions";
                INSERT INTO "TaskTypeDefinitions" ("Name", "Color", "PathJson")
                VALUES ('limited', '#123456', '["ToDo","InProgress"]');
                INSERT INTO "Tasks" ("Id", "Title", "TaskType", "Tags", "TagsJson", "ColumnName", "SubColumnName",
                    "IsArchived", "UserId", "CreatedAt", "UpdatedAt") VALUES
                    ('existing', 'Existing', 'limited', '[]', '[]', 'ToDo', NULL, 0, 'user', '2026-01-01', '2026-01-01'),
                    ('alias', 'Alias', 'limited', '[]', '[]', ' IN PROGRESS ', NULL, 0, 'user', '2026-01-01', '2026-01-01'),
                    ('mismatch', 'Mismatch', 'limited', '[]', '[]', 'Analysis', NULL, 0, 'user', '2026-01-01', '2026-01-01'),
                    ('back-mismatch', 'Back mismatch', 'limited', '[]', '[]', 'ToDo', NULL, 0, 'user', '2026-01-01', '2026-01-01'),
                    ('allowed', 'Allowed', 'limited', '[]', '[]', 'to do', 'Doing', 0, 'user', '2026-01-01', '2026-01-01'),
                    ('allowed2', 'Allowed 2', 'limited', '[]', '[]', 'ToDo', NULL, 0, 'user', '2026-01-01', '2026-01-01'),
                    ('disallowed', 'Disallowed', 'limited', '[]', '[]', 'Analysis', NULL, 0, 'user', '2026-01-01', '2026-01-01'),
                    ('missing-column', 'Missing column', 'limited', '[]', '[]', 'Done', NULL, 0, 'user', '2026-01-01', '2026-01-01'),
                    ('backlog', 'Backlog', 'limited', '[]', '[]', 'Backlog', 'Backlog', 0, 'user', '2026-01-01', '2026-01-01'),
                    ('no-backlog', 'No backlog', 'limited', '[]', '[]', 'Done', NULL, 0, 'user', '2026-01-01', '2026-01-01'),
                    ('backlog-no-column', 'Backlog without column', 'limited', '[]', '[]', 'Backlog', 'Backlog', 0, 'user', '2026-01-01', '2026-01-01'),
                    ('orphan', 'Orphan', 'limited', '[]', '[]', 'Analysis', NULL, 0, 'user', '2026-01-01', '2026-01-01');
                INSERT INTO "TaskDeliverables" ("TaskId", "DeliverableId") VALUES
                    ('existing', 'd1'), ('alias', 'd1'), ('mismatch', 'd1'), ('back-mismatch', 'd1'),
                    ('allowed', 'd1'), ('allowed2', 'd1'),
                    ('disallowed', 'd1'), ('missing-column', 'd1'), ('backlog', 'd1'),
                    ('no-backlog', 'd2'), ('backlog-no-column', 'd2');
                INSERT INTO "ProjectBoardTaskPositions" ("TaskId", "ProjectBoardColumnId", "SortOrder")
                VALUES ('existing', 'todo-a', 42), ('alias', 'progress', 12),
                    ('mismatch', 'todo-b', 20), ('back-mismatch', 'back', 3);
                """);

            await db.Database.MigrateAsync();
            var positions = await db.ProjectBoardTaskPositions.AsNoTracking().ToDictionaryAsync(x => x.TaskId);
            Assert.Equal("todo-a", positions["allowed"].ProjectBoardColumnId);
            Assert.Equal("todo-a", positions["allowed2"].ProjectBoardColumnId);
            Assert.Equal(42, positions["existing"].SortOrder);
            Assert.Equal("progress", positions["alias"].ProjectBoardColumnId);
            Assert.Equal(12, positions["alias"].SortOrder);
            Assert.Equal("back", positions["mismatch"].ProjectBoardColumnId);
            Assert.Equal("back", positions["back-mismatch"].ProjectBoardColumnId);
            Assert.True(positions["allowed"].SortOrder > 42);
            Assert.NotEqual(positions["allowed"].SortOrder, positions["allowed2"].SortOrder);
            Assert.Equal("back", positions["disallowed"].ProjectBoardColumnId);
            Assert.Equal("back", positions["missing-column"].ProjectBoardColumnId);
            Assert.Equal("back", positions["backlog"].ProjectBoardColumnId);
            Assert.Equal(5, new[] { positions["disallowed"].SortOrder, positions["missing-column"].SortOrder,
                positions["backlog"].SortOrder, positions["mismatch"].SortOrder, positions["back-mismatch"].SortOrder }.Distinct().Count());
            var createdBacklog = await db.ProjectBoardColumns.AsNoTracking().SingleAsync(
                x => x.ProjectId == "p2" && x.MasterColumnName == "Backlog");
            Assert.Equal(createdBacklog.Id, positions["no-backlog"].ProjectBoardColumnId);
            Assert.Equal(createdBacklog.Id, positions["backlog-no-column"].ProjectBoardColumnId);
            Assert.DoesNotContain("orphan", positions.Keys);

            var tasks = await db.Tasks.AsNoTracking().ToDictionaryAsync(x => x.Id);
            Assert.Equal("to do", tasks["allowed"].ColumnName);
            Assert.Equal("Doing", tasks["allowed"].SubColumnName);
            Assert.Equal("Analysis", tasks["orphan"].ColumnName);
            foreach (var id in new[] { "disallowed", "missing-column", "no-backlog", "mismatch", "back-mismatch" })
            {
                Assert.Equal("Backlog", tasks[id].ColumnName);
                Assert.Equal("Backlog", tasks[id].SubColumnName);
            }
            var events = await db.TaskStatusEvents.AsNoTracking().ToListAsync();
            foreach (var id in new[] { "disallowed", "missing-column", "no-backlog", "mismatch", "back-mismatch" })
                Assert.Single(events, x => x.TaskId == id && x.ColumnName == "Backlog" && !x.IsBaseline);
            Assert.DoesNotContain(events, x => x.TaskId is "allowed" or "allowed2" or "alias" or "backlog" or "backlog-no-column" or "orphan");
        }
        finally
        {
            DeleteTestDirectory(directory);
        }
    }

    [Fact]
    public async Task DowngradeRetainsGlobalDefinitionsWhenThereAreNoProjects()
    {
        var directory = CreateDirectory();
        try
        {
            await using var db = CreateContext(Path.Combine(directory, "no-projects.db"));
            var previous = db.Database.GetMigrations().Single(id => id.EndsWith("_AddSystemAssignees", StringComparison.Ordinal));
            await db.GetService<IMigrator>().MigrateAsync(previous);
            await db.Database.ExecuteSqlRawAsync("""
                INSERT INTO "TagConfigurations" ("Name", "Color", "SortOrder", "CreatedAt", "UpdatedAt")
                VALUES ('legacy', '#123456', 3, '2026-01-01', '2026-01-01')
                """);
            await db.Database.MigrateAsync();
            Assert.Empty(await db.TagConfigurations.AsNoTracking().ToListAsync());
            await db.GetService<IMigrator>().MigrateAsync(previous);
            await db.Database.OpenConnectionAsync();
            await using var command = db.Database.GetDbConnection().CreateCommand();
            command.CommandText = """SELECT "Color" FROM "TagConfigurations" WHERE "Name" = 'legacy'""";
            Assert.Equal("#123456", await command.ExecuteScalarAsync());
            command.CommandText = """SELECT count(*) FROM "TaskTypeDefinitions" """;
            Assert.True((long)(await command.ExecuteScalarAsync())! > 0);
        }
        finally
        {
            DeleteTestDirectory(directory);
        }
    }

    [Fact]
    public async Task MissingBacklogIsCreatedAndOnlyActualStatusChangesAreRecorded()
    {
        var directory = CreateDirectory();
        try
        {
            await using var db = CreateContext(Path.Combine(directory, "missing-backlog.db"));
            var previous = db.Database.GetMigrations().Single(id => id.EndsWith("_AddSystemAssignees", StringComparison.Ordinal));
            await db.GetService<IMigrator>().MigrateAsync(previous);
            await db.Database.ExecuteSqlRawAsync("""
                INSERT INTO "AspNetUsers" ("Id", "CreatedAt", "UpdatedAt", "EmailConfirmed",
                    "PhoneNumberConfirmed", "TwoFactorEnabled", "LockoutEnabled", "AccessFailedCount")
                VALUES ('user', '2026-01-01', '2026-01-01', 0, 0, 0, 0, 0);
                INSERT INTO "Customers" ("Id", "Name") VALUES ('c', 'Customer');
                INSERT INTO "Projects" ("Id", "Name", "CustomerId") VALUES ('p', 'Project', 'c');
                INSERT INTO "Deliverables" ("Id", "Name", "ProjectId", "BudgetHours") VALUES ('d', 'D', 'p', 0);
                INSERT INTO "ProjectBoardColumns" ("Id", "ProjectId", "Name", "MasterColumnName", "SortOrder", "ShowSubLanes") VALUES
                    ('todo-a', 'p', 'Todo A', 'ToDo', 1, 0), ('todo-b', 'p', 'Todo B', 'ToDo', 2, 0),
                    ('analysis', 'p', 'Analysis', 'Analysis', 3, 0);
                DELETE FROM "TaskTypeDefinitions";
                INSERT INTO "TaskTypeDefinitions" ("Name", "Color", "PathJson") VALUES ('limited', '#123456', '["ToDo"]');
                INSERT INTO "Tasks" ("Id", "Title", "TaskType", "Tags", "TagsJson", "ColumnName", "SubColumnName",
                    "IsArchived", "UserId", "CreatedAt", "UpdatedAt") VALUES
                    ('a', 'A', 'limited', '[]', '[]', 'Analysis', NULL, 0, 'user', '2026-01-01', '2026-01-01'),
                    ('b', 'B', 'limited', '[]', '[]', 'Backlog', 'Backlog', 0, 'user', '2026-01-01', '2026-01-01');
                INSERT INTO "TaskDeliverables" ("TaskId", "DeliverableId") VALUES ('a', 'd'), ('b', 'd');
                INSERT INTO "ProjectBoardTaskPositions" ("TaskId", "ProjectBoardColumnId", "SortOrder") VALUES
                    ('a', 'analysis', 1), ('b', 'analysis', 2);
                """);
            await db.Database.MigrateAsync();
            var backlog = await db.ProjectBoardColumns.AsNoTracking().SingleAsync(x => x.MasterColumnName == "Backlog");
            var positions = await db.ProjectBoardTaskPositions.AsNoTracking().OrderBy(x => x.TaskId).ToListAsync();
            Assert.All(positions, position => Assert.Equal(backlog.Id, position.ProjectBoardColumnId));
            Assert.NotEqual(positions[0].SortOrder, positions[1].SortOrder);
            var events = await db.TaskStatusEvents.AsNoTracking().ToListAsync();
            Assert.Single(events, x => x.TaskId == "a" && x.ColumnName == "Backlog");
            Assert.DoesNotContain(events, x => x.TaskId == "b");

            await db.Database.ExecuteSqlRawAsync("""
                UPDATE "TaskTypeDefinitions" SET "PathJson" = '["todo-a"]'
                WHERE "ProjectId" = 'p' AND "Name" = 'limited'
                """);
            var conflict = await Assert.ThrowsAsync<SqliteException>(() => db.GetService<IMigrator>().MigrateAsync(previous));
            Assert.Contains("CK_ProjectDefinitions_DowngradeWouldLoseData", conflict.Message);
        }
        finally
        {
            DeleteTestDirectory(directory);
        }
    }

    [Fact]
    public async Task ProjectDefinitionsMigrateLegacyWorkflowsTagsAndPositions()
    {
        var directory = CreateDirectory();
        try
        {
            await using var db = CreateContext(Path.Combine(directory, "project-definitions.db"));
            var previous = db.Database.GetMigrations().Single(id => id.EndsWith("_AddSystemAssignees", StringComparison.Ordinal));
            await db.GetService<IMigrator>().MigrateAsync(previous);
            await db.Database.ExecuteSqlRawAsync("""
                INSERT INTO "AspNetUsers" ("Id", "CreatedAt", "UpdatedAt", "EmailConfirmed",
                    "PhoneNumberConfirmed", "TwoFactorEnabled", "LockoutEnabled", "AccessFailedCount")
                VALUES ('user', '2026-01-01', '2026-01-01', 0, 0, 0, 0, 0);
                INSERT INTO "Customers" ("Id", "Name") VALUES ('customer', 'Customer');
                INSERT INTO "Projects" ("Id", "Name", "CustomerId") VALUES
                    ('p1', 'One', 'customer'), ('p2', 'Two', 'customer'), ('p3', 'Three', 'customer');
                INSERT INTO "Deliverables" ("Id", "Name", "ProjectId", "BudgetHours") VALUES ('d1', 'D', 'p1', 0);
                INSERT INTO "ProjectBoardColumns" ("Id", "ProjectId", "Name", "MasterColumnName", "SortOrder", "ShowSubLanes") VALUES
                    ('p1-back', 'p1', 'Backlog', 'Backlog', 0, 0),
                    ('p1-todo-a', 'p1', 'Todo A', 'ToDo', 1, 0),
                    ('p1-todo-b', 'p1', 'Todo B', 'ToDo', 2, 0),
                    ('p1-analysis', 'p1', 'Analysis', 'Analysis', 3, 0),
                    ('p2-back', 'p2', 'Backlog', 'Backlog', 0, 0),
                    ('p2-todo', 'p2', 'Todo', 'ToDo', 1, 0),
                    ('p2-analysis', 'p2', 'Analysis', 'Analysis', 2, 0);
                DELETE FROM "TaskTypeDefinitions";
                INSERT INTO "TaskTypeDefinitions" ("Name", "Color", "PathJson")
                VALUES ('limited', '#123456', '["ToDo"]');
                INSERT INTO "TagConfigurations" ("Name", "Color", "SortOrder", "CreatedAt", "UpdatedAt")
                VALUES ('known', '#123456', 2, '2026-01-01', '2026-01-01');
                INSERT INTO "Tasks" ("Id", "Title", "TaskType", "Tags", "TagsJson", "ColumnName", "SubColumnName",
                    "IsArchived", "UserId", "CreatedAt", "UpdatedAt") VALUES
                    ('valid', 'Valid', 'limited', '["known"]', '["known"]', 'ToDo', NULL, 0, 'user', '2026-01-01', '2026-01-01'),
                    ('invalid', 'Invalid', 'limited', '["unknown"]', '["unknown"]', 'Analysis', 'Doing', 0, 'user', '2026-01-01', '2026-01-01'),
                    ('missing', 'Missing', NULL, '[]', '[]', 'Analysis', NULL, 0, 'user', '2026-01-01', '2026-01-01'),
                    ('custom', 'Custom', 'old-type', '[]', '[]', 'Analysis', NULL, 0, 'user', '2026-01-01', '2026-01-01'),
                    ('orphan', 'Orphan', NULL, '["unknown"]', '["unknown"]', 'Analysis', NULL, 0, 'user', '2026-01-01', '2026-01-01');
                INSERT INTO "TaskDeliverables" ("TaskId", "DeliverableId") VALUES
                    ('valid', 'd1'), ('invalid', 'd1'), ('missing', 'd1'), ('custom', 'd1');
                INSERT INTO "ProjectBoardTaskPositions" ("TaskId", "ProjectBoardColumnId", "SortOrder") VALUES
                    ('valid', 'p1-todo-b', 17), ('invalid', 'p1-analysis', 20),
                    ('missing', 'p1-analysis', 30), ('custom', 'p1-analysis', 40);
                """);

            await db.Database.MigrateAsync();
            var types = await db.TaskTypeDefinitions.AsNoTracking().ToListAsync();
            Assert.Equal(new[] { "p1-todo-a", "p1-todo-b" },
                JsonSerializer.Deserialize<string[]>(types.Single(x => x.ProjectId == "p1" && x.Name == "limited").PathJson));
            Assert.Equal(new[] { "p2-todo" },
                JsonSerializer.Deserialize<string[]>(types.Single(x => x.ProjectId == "p2" && x.Name == "limited").PathJson));
            Assert.Contains(types, x => x.ProjectId == "p1" && x.Name == "old-type");
            Assert.Contains(types, x => x.ProjectId == "p1" && x.Name == "task");
            Assert.DoesNotContain(types, x => x.ProjectId == "p2" && x.Name == "old-type");
            var tags = await db.TagConfigurations.AsNoTracking().ToListAsync();
            Assert.Equal(3, tags.Count(x => x.Name == "known"));
            Assert.Contains(tags, x => x.ProjectId == "p1" && x.Name == "unknown" && x.Color == "#64748b");
            Assert.DoesNotContain(tags, x => x.ProjectId == "p2" && x.Name == "unknown");
            var tasks = await db.Tasks.AsNoTracking().ToDictionaryAsync(x => x.Id);
            Assert.Equal("task", tasks["missing"].TaskType);
            Assert.Null(tasks["orphan"].TaskType);
            Assert.Equal("Analysis", tasks["orphan"].ColumnName);
            Assert.Equal(new[] { "unknown" }, tasks["invalid"].Tags);
            Assert.Equal("Backlog", tasks["invalid"].ColumnName);
            Assert.Equal("Backlog", tasks["invalid"].SubColumnName);
            var positions = await db.ProjectBoardTaskPositions.AsNoTracking().ToDictionaryAsync(x => x.TaskId);
            Assert.Equal("p1-back", positions["invalid"].ProjectBoardColumnId);
            Assert.Equal("p1-todo-b", positions["valid"].ProjectBoardColumnId);
            Assert.Equal(17, positions["valid"].SortOrder);
            Assert.Equal("p1-analysis", positions["missing"].ProjectBoardColumnId);
            Assert.Equal("p1-analysis", positions["custom"].ProjectBoardColumnId);
            var events = await db.TaskStatusEvents.AsNoTracking().ToListAsync();
            Assert.Single(events, x => x.TaskId == "invalid" && x.ColumnName == "Backlog" && !x.IsBaseline);
            Assert.DoesNotContain(events, x => x.TaskId == "valid");
            var fk = await Assert.ThrowsAsync<SqliteException>(() => db.Database.ExecuteSqlRawAsync(
                """INSERT INTO "TaskTypeDefinitions" VALUES ('absent', 'bad', '#123456', '[]')"""));
            Assert.Equal(787, fk.SqliteExtendedErrorCode);
            await db.Database.ExecuteSqlRawAsync("""DELETE FROM "Projects" WHERE "Id" = 'p3'""");
            Assert.DoesNotContain(await db.TagConfigurations.AsNoTracking().ToListAsync(), x => x.ProjectId == "p3");
            Assert.DoesNotContain(await db.TaskTypeDefinitions.AsNoTracking().ToListAsync(), x => x.ProjectId == "p3");

            await db.Database.ExecuteSqlRawAsync("""UPDATE "TagConfigurations" SET "Color" = '#abcdef' WHERE "ProjectId" = 'p2' AND "Name" = 'known'""");
            var conflict = await Assert.ThrowsAsync<SqliteException>(() => db.GetService<IMigrator>().MigrateAsync(previous));
            Assert.Contains("CK_ProjectDefinitions_DowngradeWouldLoseData", conflict.Message);
            Assert.Equal(2, await db.TagConfigurations.CountAsync(x => x.Name == "known"));
            await db.Database.ExecuteSqlRawAsync("""UPDATE "TagConfigurations" SET "Color" = '#123456' WHERE "ProjectId" = 'p2' AND "Name" = 'known'""");
            await db.GetService<IMigrator>().MigrateAsync(previous);
            await db.Database.MigrateAsync();
            Assert.Equal("Backlog", (await db.Tasks.AsNoTracking().SingleAsync(x => x.Id == "invalid")).ColumnName);
        }
        finally
        {
            DeleteTestDirectory(directory);
        }
    }

    [Fact]
    public async Task EmptyDatabaseMigratesToAllModelTablesAndColumns()
    {
        var directory = CreateDirectory();
        try
        {
            await using var db = CreateContext(Path.Combine(directory, "empty.db"));
            await db.Database.MigrateAsync();
            Assert.Empty(await db.Database.GetPendingMigrationsAsync());

            var connection = (SqliteConnection)db.Database.GetDbConnection();
            await db.Database.OpenConnectionAsync();
            foreach (var entity in db.Model.GetEntityTypes().Where(e => e.GetTableName() is not null))
            {
                var tableName = entity.GetTableName()!;
                var table = StoreObjectIdentifier.Table(tableName, entity.GetSchema());
                await using var command = connection.CreateCommand();
                command.CommandText = "SELECT name FROM pragma_table_info($table)";
                command.Parameters.AddWithValue("$table", tableName);
                var columns = new HashSet<string>(StringComparer.Ordinal);
                await using var reader = await command.ExecuteReaderAsync();
                while (await reader.ReadAsync()) columns.Add(reader.GetString(0));
                foreach (var property in entity.GetProperties())
                {
                    var column = property.GetColumnName(table);
                    if (column is not null)
                        Assert.True(columns.Contains(column), $"{tableName}.{column} missing after migration");
                }
            }
            await using var check = connection.CreateCommand();
            check.CommandText = "PRAGMA foreign_key_check;";
            await using var foreignKeys = await check.ExecuteReaderAsync();
            Assert.False(await foreignKeys.ReadAsync());
        }
        finally
        {
            DeleteTestDirectory(directory);
        }
    }

    [Fact]
    public async Task CurrentSchemaWithHistoricalLedgerRetainsExistingData()
    {
        var directory = CreateDirectory();
        try
        {
            await using var db = CreateContext(Path.Combine(directory, "current.db"));
            await db.Database.EnsureCreatedAsync();
            db.Users.Add(new ApplicationUser { Id = "user", UserName = "user" });
            db.Tasks.Add(new PrKanban.Models.Task
            {
                Id = "task", Title = "Current task", UserId = "user", Tags = ["one"]
            });
            db.TaskAttachments.Add(new TaskAttachment
            {
                Id = "attachment", TaskId = "task", FileName = "test.bin", SizeBytes = 2,
                CreatedByUserId = "user", Content = [7, 42]
            });
            await db.SaveChangesAsync();
            await db.Database.ExecuteSqlRawAsync(
                "CREATE TABLE \"__EFMigrationsHistory\" (\"MigrationId\" TEXT NOT NULL PRIMARY KEY, \"ProductVersion\" TEXT NOT NULL)");
            foreach (var migration in db.Database.GetMigrations().Where(id => id != "20240101000001_ValidatedBaseline"))
                await db.Database.ExecuteSqlInterpolatedAsync(
                    $"INSERT INTO \"__EFMigrationsHistory\" VALUES ({migration}, {"10.0.15"})");

            await db.Database.MigrateAsync();
            db.ChangeTracker.Clear();
            Assert.Empty(await db.Database.GetPendingMigrationsAsync());
            Assert.Equal("Current task", (await db.Tasks.SingleAsync()).Title);
            Assert.Equal(new byte[] { 7, 42 }, (await db.TaskAttachments.SingleAsync()).Content);
        }
        finally
        {
            DeleteTestDirectory(directory);
        }
    }

    [Fact]
    public async Task HistoricalMigrationAndRestoredBackupPreserveTasksAndAttachments()
    {
        var directory = CreateDirectory();
        var database = Path.Combine(directory, "old.db");
        var backup = Path.Combine(directory, "backup.db");
        try
        {
            await using (var db = CreateContext(database))
            {
                await db.GetService<IMigrator>().MigrateAsync("20261117000100_AddTaskAttachments");
                await db.Database.ExecuteSqlRawAsync("""
                    INSERT INTO "AspNetUsers" ("Id", "CreatedAt", "UpdatedAt", "EmailConfirmed",
                        "PhoneNumberConfirmed", "TwoFactorEnabled", "LockoutEnabled", "AccessFailedCount")
                    VALUES ('user', '2026-01-01', '2026-01-01', 0, 0, 0, 0, 0);
                    INSERT INTO "Tasks" ("Id", "Title", "Tags", "TagsJson", "ColumnName", "IsArchived",
                        "UserId", "CreatedAt", "UpdatedAt")
                    VALUES ('task', 'Old task', '["tag"]', '["tag"]', 'ToDo', 0,
                        'user', '2026-01-01', '2026-01-01');
                    INSERT INTO "TaskAttachments" ("Id", "TaskId", "FileName", "SizeBytes",
                        "IsInlineImage", "CreatedAt", "CreatedByUserId", "Content")
                    VALUES ('attachment', 'task', 'test.bin', 4, 0, '2026-01-01', 'user', X'000102FF');
                    DELETE FROM "__EFMigrationsHistory"
                    WHERE "MigrationId" = '20240101000001_ValidatedBaseline';
                    """);
                await db.Database.OpenConnectionAsync();
                await using var target = new SqliteConnection($"Data Source={backup};Pooling=False");
                await target.OpenAsync();
                ((SqliteConnection)db.Database.GetDbConnection()).BackupDatabase(target);
            }

            foreach (var path in new[] { database, backup })
            {
                await using var upgraded = CreateContext(path);
                await upgraded.Database.MigrateAsync();
                Assert.Empty(await upgraded.Database.GetPendingMigrationsAsync());
                Assert.Empty(await upgraded.ProjectMemberships.AsNoTracking().ToListAsync());
                var task = await upgraded.Tasks.AsNoTracking().SingleAsync();
                Assert.Equal("Old task", task.Title);
                Assert.Equal(new[] { "tag" }, task.Tags);
                var attachment = await upgraded.TaskAttachments.AsNoTracking().SingleAsync();
                Assert.Equal(new byte[] { 0, 1, 2, 255 }, attachment.Content);
                await upgraded.Database.MigrateAsync();
                Assert.Equal(1, await upgraded.Tasks.CountAsync());
            }
        }
        finally
        {
            DeleteTestDirectory(directory);
        }
    }

    [Fact]
    public async Task TagConfigurationMigrationPreservesTaskTagsAndLegacyBoardConfiguration()
    {
        var directory = CreateDirectory();
        try
        {
            await using var db = CreateContext(Path.Combine(directory, "tags.db"));
            var membershipMigration = db.Database.GetMigrations()
                .Single(id => id.EndsWith("_AddProjectMemberships", StringComparison.Ordinal));
            await db.GetService<IMigrator>().MigrateAsync(membershipMigration);
            const string legacyTagConfig = """{"legacy":"#123456"}""";
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO "AspNetUsers" ("Id", "CreatedAt", "UpdatedAt", "EmailConfirmed",
                    "PhoneNumberConfirmed", "TwoFactorEnabled", "LockoutEnabled", "AccessFailedCount")
                VALUES ('user', '2026-01-01', '2026-01-01', 0, 0, 0, 0, 0);
                INSERT INTO "Tasks" ("Id", "Title", "Tags", "TagsJson", "ColumnName", "IsArchived",
                    "UserId", "CreatedAt", "UpdatedAt")
                VALUES ('task', 'Tagged task', '["kept","unknown"]', '["kept","unknown"]',
                    'ToDo', 0, 'user', '2026-01-01', '2026-01-01');
                INSERT INTO "BoardConfigs" ("Id", "UserId", "TagsConfigJson", "Theme", "CreatedAt", "UpdatedAt")
                VALUES ('config', 'user', {legacyTagConfig}, 'light', '2026-01-01', '2026-01-01');
                """);

            await db.Database.MigrateAsync();
            db.ChangeTracker.Clear();
            Assert.Empty(await db.Database.GetPendingMigrationsAsync());
            Assert.Equal(new[] { "kept", "unknown" }, (await db.Tasks.AsNoTracking().SingleAsync()).Tags);
            Assert.Equal("{\"legacy\":\"#123456\"}",
                (await db.BoardConfigs.AsNoTracking().SingleAsync()).TagsConfigJson);
            Assert.Empty(await db.TagConfigurations.AsNoTracking().ToListAsync());
        }
        finally
        {
            DeleteTestDirectory(directory);
        }
    }

    [Fact]
    public async Task AssigneeMigrationMatchesOnlyUniqueNamesAndKeepsLegacyValues()
    {
        var directory = CreateDirectory();
        try
        {
            await using var db = CreateContext(Path.Combine(directory, "assignees.db"));
            var previous = db.Database.GetMigrations().Single(id => id.EndsWith("_AddTagConfigurations", StringComparison.Ordinal));
            await db.GetService<IMigrator>().MigrateAsync(previous);
            await db.Database.ExecuteSqlRawAsync("""
                INSERT INTO "AspNetUsers" ("Id", "FullName", "CreatedAt", "UpdatedAt", "EmailConfirmed",
                    "PhoneNumberConfirmed", "TwoFactorEnabled", "LockoutEnabled", "AccessFailedCount")
                VALUES ('unique', 'Unique Name', '2026-01-01', '2026-01-01', 0, 0, 0, 0, 0),
                       ('dup1', 'Duplicate', '2026-01-01', '2026-01-01', 0, 0, 0, 0, 0),
                       ('dup2', 'Duplicate', '2026-01-01', '2026-01-01', 0, 0, 0, 0, 0),
                       ('placeholder', 'Not Assigned', '2026-01-01', '2026-01-01', 0, 0, 0, 0, 0);
                INSERT INTO "Tasks" ("Id", "Title", "Owner", "Tags", "TagsJson", "ColumnName", "IsArchived", "UserId", "CreatedAt", "UpdatedAt")
                VALUES ('one', 'One', 'Unique Name', '[]', '[]', 'ToDo', 0, 'unique', '2026-01-01', '2026-01-01'),
                       ('two', 'Two', 'Duplicate', '[]', '[]', 'ToDo', 0, 'unique', '2026-01-01', '2026-01-01'),
                       ('three', 'Three', 'Missing', '[]', '[]', 'ToDo', 0, 'unique', '2026-01-01', '2026-01-01'),
                       ('four', 'Four', 'Not Assigned', '[]', '[]', 'ToDo', 0, 'unique', '2026-01-01', '2026-01-01');
                INSERT INTO "Customers" ("Id", "Name") VALUES ('customer', 'Customer');
                INSERT INTO "Projects" ("Id", "Name", "CustomerId") VALUES ('project', 'Project', 'customer');
                INSERT INTO "ProjectDetails" ("ProjectId", "DefaultAssignee", "LastTaskNumber")
                VALUES ('project', 'Unique Name', 0);
                """);
            await db.Database.MigrateAsync();
            var tasks = await db.Tasks.AsNoTracking().ToDictionaryAsync(t => t.Id);
            Assert.Equal("unique", tasks["one"].AssigneeId);
            Assert.Equal("Unique Name", tasks["one"].LegacyOwner);
            Assert.Null(tasks["two"].AssigneeId);
            Assert.Equal("Duplicate", tasks["two"].LegacyOwner);
            Assert.Null(tasks["three"].AssigneeId);
            Assert.Equal("Missing", tasks["three"].LegacyOwner);
            Assert.Null(tasks["four"].AssigneeId);
            var details = await db.Set<ProjectDetails>().AsNoTracking().SingleAsync();
            Assert.Equal("unique", details.DefaultAssigneeId);
            Assert.Equal("Unique Name", details.DefaultAssignee);
            var invalid = await Assert.ThrowsAsync<SqliteException>(() =>
                db.Database.ExecuteSqlRawAsync("UPDATE \"Tasks\" SET \"AssigneeId\" = 'missing' WHERE \"Id\" = 'one'"));
            Assert.Equal(787, invalid.SqliteExtendedErrorCode);
        }
        finally
        {
            DeleteTestDirectory(directory);
        }
    }

    [Fact]
    public async Task UnknownLegacySchemaFailsWithoutChangingItsData()
    {
        var directory = CreateDirectory();
        try
        {
            await using var db = CreateContext(Path.Combine(directory, "legacy.db"));
            await db.Database.ExecuteSqlRawAsync("CREATE TABLE \"Task\" (\"Id\" TEXT PRIMARY KEY, \"Title\" TEXT); " +
                "INSERT INTO \"Task\" VALUES ('legacy', 'keep');");
            var error = await Assert.ThrowsAsync<SqliteException>(() => db.Database.MigrateAsync());
            Assert.Contains("CK_PrankanbanBaseline_CompatibleSchema", error.Message);
            await db.Database.OpenConnectionAsync();
            await using var command = db.Database.GetDbConnection().CreateCommand();
            command.CommandText = "SELECT \"Title\" FROM \"Task\" WHERE \"Id\" = 'legacy'";
            Assert.Equal("keep", await command.ExecuteScalarAsync());
        }
        finally
        {
            DeleteTestDirectory(directory);
        }
    }

    [Fact]
    public async Task ExistingModelSchemaWithoutMigrationHistoryIsNotAssumedToBeCurrent()
    {
        var directory = CreateDirectory();
        try
        {
            await using var db = CreateContext(Path.Combine(directory, "untracked.db"));
            await db.Database.EnsureCreatedAsync();
            db.Users.Add(new ApplicationUser { Id = "user", UserName = "keep" });
            await db.SaveChangesAsync();
            var error = await Assert.ThrowsAsync<SqliteException>(() => db.Database.MigrateAsync());
            Assert.Contains("CK_PrankanbanBaseline_CompatibleSchema", error.Message);
            Assert.Equal("keep", (await db.Users.AsNoTracking().SingleAsync()).UserName);
        }
        finally
        {
            DeleteTestDirectory(directory);
        }
    }

    [Fact]
    public async Task MembershipSchemaRequiresValidUniqueAssignmentsAndCascades()
    {
        var directory = CreateDirectory();
        try
        {
            await using var db = CreateContext(Path.Combine(directory, "memberships.db"));
            await db.Database.MigrateAsync();
            await db.Database.ExecuteSqlRawAsync("""
                INSERT INTO "AspNetUsers" ("Id", "CreatedAt", "UpdatedAt", "EmailConfirmed",
                    "PhoneNumberConfirmed", "TwoFactorEnabled", "LockoutEnabled", "AccessFailedCount")
                VALUES ('user', '2026-01-01', '2026-01-01', 0, 0, 0, 0, 0);
                INSERT INTO "Customers" ("Id", "Name") VALUES ('customer', 'Customer');
                INSERT INTO "Projects" ("Id", "Name", "CustomerId") VALUES ('project', 'Project', 'customer');
                """);
            Assert.Empty(await db.ProjectMemberships.ToListAsync());
            await db.Database.ExecuteSqlRawAsync("""
                INSERT INTO "ProjectMemberships" ("UserId", "ProjectId", "Role", "AllowedAreas", "CreatedAt")
                VALUES ('user', 'project', 0, 0, '2026-01-01')
                """);
            var membership = await db.ProjectMemberships.AsNoTracking().SingleAsync();
            Assert.Equal(ProjectMembershipRole.Gast, membership.Role);
            Assert.Equal(ProjectAreas.None, membership.AllowedAreas);

            var duplicate = await Assert.ThrowsAsync<SqliteException>(() => db.Database.ExecuteSqlRawAsync("""
                INSERT INTO "ProjectMemberships" ("UserId", "ProjectId", "Role", "AllowedAreas", "CreatedAt")
                VALUES ('user', 'project', 0, 0, '2026-01-01')
                """));
            Assert.Equal(1555, duplicate.SqliteExtendedErrorCode);
            foreach (var sql in new[]
            {
                "UPDATE \"ProjectMemberships\" SET \"Role\" = 3",
                "UPDATE \"ProjectMemberships\" SET \"AllowedAreas\" = 64",
                "UPDATE \"ProjectMemberships\" SET \"AllowedAreas\" = -1"
            })
            {
                var invalid = await Assert.ThrowsAsync<SqliteException>(() => db.Database.ExecuteSqlRawAsync(sql));
                Assert.Equal(275, invalid.SqliteExtendedErrorCode);
            }
            var missingUser = await Assert.ThrowsAsync<SqliteException>(() => db.Database.ExecuteSqlRawAsync("""
                INSERT INTO "ProjectMemberships" ("UserId", "ProjectId", "Role", "AllowedAreas", "CreatedAt")
                VALUES ('missing', 'project', 0, 0, '2026-01-01')
                """));
            Assert.Equal(787, missingUser.SqliteExtendedErrorCode);
            await db.Database.ExecuteSqlRawAsync("""
                UPDATE "ProjectMemberships" SET "Role" = 2, "AllowedAreas" = 35
                """);
            membership = await db.ProjectMemberships.AsNoTracking().SingleAsync();
            Assert.Equal(ProjectMembershipRole.Lead, membership.Role);
            Assert.Equal(ProjectAreas.Board | ProjectAreas.TaskDetails | ProjectAreas.Dashboard, membership.AllowedAreas);
            await db.Database.ExecuteSqlRawAsync("DELETE FROM \"AspNetUsers\" WHERE \"Id\" = 'user'");
            Assert.Empty(await db.ProjectMemberships.AsNoTracking().ToListAsync());
            await db.Database.ExecuteSqlRawAsync("""
                INSERT INTO "AspNetUsers" ("Id", "CreatedAt", "UpdatedAt", "EmailConfirmed",
                    "PhoneNumberConfirmed", "TwoFactorEnabled", "LockoutEnabled", "AccessFailedCount")
                VALUES ('user', '2026-01-01', '2026-01-01', 0, 0, 0, 0, 0);
                INSERT INTO "ProjectMemberships" ("UserId", "ProjectId", "Role", "AllowedAreas", "CreatedAt")
                VALUES ('user', 'project', 0, 0, '2026-01-01');
                DELETE FROM "Projects" WHERE "Id" = 'project';
                """);
            Assert.Empty(await db.ProjectMemberships.AsNoTracking().ToListAsync());
        }
        finally
        {
            DeleteTestDirectory(directory);
        }
    }

    private static void DeleteTestDirectory(string directory)
    {
        for (var attempt = 0; ; attempt++)
        {
            try
            {
                Directory.Delete(directory, recursive: true);
                return;
            }
            catch (IOException) when (attempt < 5)
            {
                Thread.Sleep(100);
            }
        }
    }

    private static string CreateDirectory()
    {
        var directory = Path.Combine(Directory.GetCurrentDirectory(), $"prkanban-migrations-{Guid.NewGuid():N}");
        Directory.CreateDirectory(directory);
        return directory;
    }

    private static PrKanbanContext CreateContext(string path) => new(
        new DbContextOptionsBuilder<PrKanbanContext>()
            .UseSqlite(new SqliteConnectionStringBuilder { DataSource = path, Pooling = false }.ToString())
            .Options);
}
