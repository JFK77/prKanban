using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.AspNetCore.Hosting;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.FileProviders;
using Microsoft.Extensions.Logging.Abstractions;
using PrKanban.Data;
using PrKanban.Services;
using Xunit;

namespace PrKanban.Backend.Tests;

public sealed class SqliteBackupTests
{
    [Fact]
    public async Task VacuumIntoProducesConsistentBackupWhileWalWriterIsActive()
    {
        var directory = Path.Combine(Path.GetTempPath(), $"prkanban-backup-{Guid.NewGuid():N}");
        Directory.CreateDirectory(directory);
        var sourcePath = Path.Combine(directory, "source.db");
        var backups = Directory.CreateDirectory(Path.Combine(directory, "backups")).FullName;
        var webRoot = Directory.CreateDirectory(Path.Combine(directory, "wwwroot")).FullName;
        string backupPath;
        var connectionString = new SqliteConnectionStringBuilder
        {
            DataSource = sourcePath,
            DefaultTimeout = 15,
            Pooling = false
        }.ToString();
        try
        {
            var options = new DbContextOptionsBuilder<PrKanbanContext>()
                .UseSqlite(connectionString)
                .AddInterceptors(new SqliteConnectionInterceptor())
                .Options;
            await using var source = new PrKanbanContext(options);
            await using var writer = new PrKanbanContext(options);
            await source.Database.OpenConnectionAsync();
            await writer.Database.OpenConnectionAsync();
            await using (var setup = source.Database.GetDbConnection().CreateCommand())
            {
                setup.CommandText = "CREATE TABLE sample (version INTEGER NOT NULL, mirror INTEGER NOT NULL, payload BLOB NOT NULL); " +
                                    "INSERT INTO sample VALUES (0, 0, X'000102FF');";
                await setup.ExecuteNonQueryAsync();
            }

            using var stop = new CancellationTokenSource();
            var firstWrite = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
            var writing = Task.Run(async () =>
            {
                await using var command = writer.Database.GetDbConnection().CreateCommand();
                command.CommandText = "UPDATE sample SET version = version + 1, mirror = version + 1;";
                try
                {
                    while (!stop.IsCancellationRequested)
                    {
                        await command.ExecuteNonQueryAsync();
                        firstWrite.TrySetResult();
                        await Task.Yield();
                    }
                }
                catch (Exception error)
                {
                    firstWrite.TrySetException(error);
                    throw;
                }
            });

            try
            {
                await firstWrite.Task.WaitAsync(TimeSpan.FromSeconds(10));
                var service = CreateService(source, backups, webRoot);
                var result = await service.CreateAsync("test-user", CancellationToken.None);
                Assert.NotNull(result);
                Assert.Equal(Path.GetFileName(result.FileName), result.FileName);
                backupPath = Path.Combine(backups, result.FileName);
            }
            finally
            {
                stop.Cancel();
                await writing;
            }

            await using var backup = new SqliteConnection(new SqliteConnectionStringBuilder
            {
                DataSource = backupPath,
                Mode = SqliteOpenMode.ReadOnly,
                Pooling = false
            }.ToString());
            await backup.OpenAsync();
            await using var check = backup.CreateCommand();
            check.CommandText = "PRAGMA integrity_check;";
            Assert.Equal("ok", await check.ExecuteScalarAsync());
            check.CommandText = "SELECT version, mirror, payload FROM sample;";
            await using var rows = await check.ExecuteReaderAsync();
            Assert.True(await rows.ReadAsync());
            Assert.True(rows.GetInt64(0) > 0);
            Assert.Equal(rows.GetInt64(0), rows.GetInt64(1));
            Assert.Equal(new byte[] { 0, 1, 2, 255 }, (byte[])rows.GetValue(2));
            Assert.False(await rows.ReadAsync());
        }
        finally
        {
            Directory.Delete(directory, recursive: true);
        }
    }

    [Fact]
    public async Task BackupRejectsUnsafeConfigurationAndRemovesIncompleteFiles()
    {
        var directory = Path.Combine(Path.GetTempPath(), $"prkanban-backup-{Guid.NewGuid():N}");
        Directory.CreateDirectory(directory);
        var backups = Directory.CreateDirectory(Path.Combine(directory, "backups")).FullName;
        var webRoot = Directory.CreateDirectory(Path.Combine(directory, "wwwroot")).FullName;
        var webChild = Directory.CreateDirectory(Path.Combine(webRoot, "backups")).FullName;
        try
        {
            var options = new DbContextOptionsBuilder<PrKanbanContext>()
                .UseSqlite($"Data Source={Path.Combine(directory, "source.db")};Pooling=False")
                .Options;
            await using var database = new PrKanbanContext(options);
            await database.Database.OpenConnectionAsync();
            await using (var command = database.Database.GetDbConnection().CreateCommand())
            {
                command.CommandText = "CREATE TABLE sample (value INTEGER);";
                await command.ExecuteNonQueryAsync();
            }
            foreach (var invalid in new[] { "", "relative", webRoot, webChild, Path.Combine(directory, "missing") })
            {
                var service = CreateService(database, invalid, webRoot);
                await Assert.ThrowsAsync<BackupConfigurationException>(() => service.CreateAsync("test-user", CancellationToken.None));
            }

            var backupService = CreateService(database, backups, webRoot);
            using var cancelled = new CancellationTokenSource();
            cancelled.Cancel();
            await Assert.ThrowsAnyAsync<OperationCanceledException>(() => backupService.CreateAsync("test-user", cancelled.Token));
            Assert.Empty(Directory.GetFiles(backups));
            await using var transaction = await database.Database.BeginTransactionAsync();
            await Assert.ThrowsAsync<SqliteException>(() => backupService.CreateAsync("test-user", CancellationToken.None));
            Assert.Empty(Directory.GetFiles(backups));
        }
        finally
        {
            Directory.Delete(directory, recursive: true);
        }
    }

    [Fact]
    public async Task ConcurrentBackupIsRejectedUntilFirstBackupCompletes()
    {
        var directory = Path.Combine(Path.GetTempPath(), $"prkanban-backup-{Guid.NewGuid():N}");
        Directory.CreateDirectory(directory);
        var backups = Directory.CreateDirectory(Path.Combine(directory, "backups")).FullName;
        var webRoot = Directory.CreateDirectory(Path.Combine(directory, "wwwroot")).FullName;
        var connectionString = new SqliteConnectionStringBuilder
        {
            DataSource = Path.Combine(directory, "source.db"), Pooling = false, DefaultTimeout = 15
        }.ToString();
        try
        {
            await using var locker = new SqliteConnection(connectionString);
            await locker.OpenAsync();
            await using var command = locker.CreateCommand();
            command.CommandText = "CREATE TABLE sample (value INTEGER); INSERT INTO sample VALUES (1); BEGIN EXCLUSIVE;";
            await command.ExecuteNonQueryAsync();
            var options = new DbContextOptionsBuilder<PrKanbanContext>().UseSqlite(connectionString).Options;
            await using var firstDb = new PrKanbanContext(options);
            await using var secondDb = new PrKanbanContext(options);
            var firstService = CreateService(firstDb, backups, webRoot);
            var secondService = CreateService(secondDb, backups, webRoot);
            var first = Task.Run(() => firstService.CreateAsync("first", CancellationToken.None));
            try
            {
                var deadline = DateTime.UtcNow.AddSeconds(5);
                while (Directory.GetFiles(backups).Length == 0 && !first.IsCompleted && DateTime.UtcNow < deadline)
                    await Task.Delay(20);
                Assert.Single(Directory.GetFiles(backups));
                Assert.Null(await secondService.CreateAsync("second", CancellationToken.None));
            }
            finally
            {
                await locker.CloseAsync();
                await first.WaitAsync(TimeSpan.FromSeconds(20));
            }
            Assert.NotNull(await first);
        }
        finally
        {
            Directory.Delete(directory, recursive: true);
        }
    }

    private static SqliteDatabaseBackupService CreateService(PrKanbanContext database, string directory, string webRoot)
    {
        var configuration = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>
        {
            ["Backups:Directory"] = directory
        }).Build();
        return new SqliteDatabaseBackupService(database, configuration,
            new TestEnvironment { WebRootPath = webRoot }, NullLogger<SqliteDatabaseBackupService>.Instance);
    }

    private sealed class TestEnvironment : IWebHostEnvironment
    {
        public string ApplicationName { get; set; } = "Test";
        public IFileProvider WebRootFileProvider { get; set; } = new NullFileProvider();
        public string WebRootPath { get; set; } = "";
        public string EnvironmentName { get; set; } = "Test";
        public string ContentRootPath { get; set; } = "";
        public IFileProvider ContentRootFileProvider { get; set; } = new NullFileProvider();
    }
}
