using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using Microsoft.EntityFrameworkCore.Metadata;
using PrKanban.Data;
using PrKanban.Models;
using Xunit;
using Task = System.Threading.Tasks.Task;

namespace PrKanban.Backend.Tests;

public sealed class MigrationTests
{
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
            Directory.Delete(directory, recursive: true);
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
            Directory.Delete(directory, recursive: true);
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
            Directory.Delete(directory, recursive: true);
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
            Directory.Delete(directory, recursive: true);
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
            Directory.Delete(directory, recursive: true);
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
            Directory.Delete(directory, recursive: true);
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
            Directory.Delete(directory, recursive: true);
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
            Directory.Delete(directory, recursive: true);
        }
    }

    private static string CreateDirectory()
    {
        var directory = Path.Combine(Path.GetTempPath(), $"prkanban-migrations-{Guid.NewGuid():N}");
        Directory.CreateDirectory(directory);
        return directory;
    }

    private static PrKanbanContext CreateContext(string path) => new(
        new DbContextOptionsBuilder<PrKanbanContext>()
            .UseSqlite(new SqliteConnectionStringBuilder { DataSource = path, Pooling = false }.ToString())
            .Options);
}
