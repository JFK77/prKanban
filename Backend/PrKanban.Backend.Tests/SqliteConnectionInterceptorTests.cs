using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using PrKanban.Data;
using Xunit;

namespace PrKanban.Backend.Tests;

public sealed class SqliteConnectionInterceptorTests
{
    [Theory]
    [InlineData(false, false)]
    [InlineData(true, false)]
    [InlineData(true, true)]
    public async Task EachOpenedConnectionUsesWalAndBusyTimeout(bool asyncOpen, bool pooling)
    {
        var directory = Path.Combine(Path.GetTempPath(), $"prkanban-wal-{Guid.NewGuid():N}");
        Directory.CreateDirectory(directory);
        var connectionString = new SqliteConnectionStringBuilder
        {
            DataSource = Path.Combine(directory, "test.db"),
            DefaultTimeout = 15,
            Pooling = pooling
        }.ToString();
        try
        {
            var options = new DbContextOptionsBuilder<PrKanbanContext>()
                .UseSqlite(connectionString)
                .AddInterceptors(new SqliteConnectionInterceptor())
                .Options;
            await using var first = new PrKanbanContext(options);
            await using var second = new PrKanbanContext(options);
            if (asyncOpen)
            {
                await first.Database.OpenConnectionAsync();
                await second.Database.OpenConnectionAsync();
            }
            else
            {
                first.Database.OpenConnection();
                second.Database.OpenConnection();
            }

            AssertPragmas(first);
            AssertPragmas(second);
            await first.Database.CloseConnectionAsync();
            await first.Database.OpenConnectionAsync();
            AssertPragmas(first);
        }
        finally
        {
            using var pooledConnection = new SqliteConnection(connectionString);
            SqliteConnection.ClearPool(pooledConnection);
            Directory.Delete(directory, recursive: true);
        }
    }

    [Fact]
    public async Task WalAllowsWriterWhileReaderHasSnapshotAndReportsWriterConflict()
    {
        var directory = Path.Combine(Path.GetTempPath(), $"prkanban-wal-{Guid.NewGuid():N}");
        Directory.CreateDirectory(directory);
        var connectionString = new SqliteConnectionStringBuilder
        {
            DataSource = Path.Combine(directory, "test.db"),
            DefaultTimeout = 15,
            Pooling = false
        }.ToString();
        try
        {
            var options = new DbContextOptionsBuilder<PrKanbanContext>()
                .UseSqlite(connectionString)
                .AddInterceptors(new SqliteConnectionInterceptor())
                .Options;
            await using var first = new PrKanbanContext(options);
            await using var second = new PrKanbanContext(options);
            await first.Database.OpenConnectionAsync();
            await second.Database.OpenConnectionAsync();
            var readerConnection = (SqliteConnection)first.Database.GetDbConnection();
            var writerConnection = (SqliteConnection)second.Database.GetDbConnection();
            using (var setup = readerConnection.CreateCommand())
            {
                setup.CommandText = "CREATE TABLE sample (value INTEGER NOT NULL); INSERT INTO sample VALUES (1);";
                setup.ExecuteNonQuery();
            }

            using var readerTransaction = readerConnection.BeginTransaction(deferred: true);
            using var read = readerConnection.CreateCommand();
            read.Transaction = readerTransaction;
            read.CommandText = "SELECT value FROM sample;";
            Assert.Equal(1L, read.ExecuteScalar());

            using var writerTransaction = writerConnection.BeginTransaction();
            using var write = writerConnection.CreateCommand();
            write.Transaction = writerTransaction;
            write.CommandText = "UPDATE sample SET value = 2;";
            write.ExecuteNonQuery();
            writerTransaction.Commit();
            Assert.Equal(1L, read.ExecuteScalar());
            readerTransaction.Commit();
            read.Transaction = null;
            Assert.Equal(2L, read.ExecuteScalar());

            using var heldWriter = writerConnection.BeginTransaction();
            await using var concurrent = new PrKanbanContext(options);
            await concurrent.Database.OpenConnectionAsync();
            AssertPragmas(concurrent);
            using var competingWrite = readerConnection.CreateCommand();
            competingWrite.CommandText = "UPDATE sample SET value = 3;";
            competingWrite.CommandTimeout = 1;
            var error = Assert.Throws<SqliteException>(() => competingWrite.ExecuteNonQuery());
            Assert.Equal(5, error.SqliteErrorCode);
            heldWriter.Rollback();
        }
        finally
        {
            Directory.Delete(directory, recursive: true);
        }
    }

    [Fact]
    public async Task UnsupportedJournalModeFailsInsteadOfSilentlyContinuing()
    {
        var options = new DbContextOptionsBuilder<PrKanbanContext>()
            .UseSqlite("Data Source=:memory:")
            .AddInterceptors(new SqliteConnectionInterceptor())
            .Options;
        await using var context = new PrKanbanContext(options);
        var error = await Assert.ThrowsAsync<InvalidOperationException>(() => context.Database.OpenConnectionAsync());
        Assert.Contains("could not enable WAL", error.Message);
    }

    [Fact]
    public async Task ReadOnlyExistenceProbeDoesNotAttemptToChangeJournalMode()
    {
        var directory = Path.Combine(Path.GetTempPath(), $"prkanban-wal-{Guid.NewGuid():N}");
        Directory.CreateDirectory(directory);
        var path = Path.Combine(directory, "test.db");
        try
        {
            await using (var setup = new SqliteConnection(new SqliteConnectionStringBuilder
            {
                DataSource = path,
                Pooling = false
            }.ToString()))
            {
                await setup.OpenAsync();
                await using var command = setup.CreateCommand();
                command.CommandText = "CREATE TABLE sample (value INTEGER);";
                await command.ExecuteNonQueryAsync();
            }

            var options = new DbContextOptionsBuilder<PrKanbanContext>()
                .UseSqlite(new SqliteConnectionStringBuilder
                {
                    DataSource = path,
                    Mode = SqliteOpenMode.ReadOnly,
                    Pooling = false
                }.ToString())
                .AddInterceptors(new SqliteConnectionInterceptor())
                .Options;
            await using var context = new PrKanbanContext(options);
            await context.Database.OpenConnectionAsync();
            await using var query = context.Database.GetDbConnection().CreateCommand();
            query.CommandText = "PRAGMA journal_mode;";
            Assert.Equal("delete", await query.ExecuteScalarAsync());
            query.CommandText = "PRAGMA busy_timeout;";
            Assert.Equal(15000L, await query.ExecuteScalarAsync());
        }
        finally
        {
            Directory.Delete(directory, recursive: true);
        }
    }

    private static void AssertPragmas(PrKanbanContext context)
    {
        using var command = context.Database.GetDbConnection().CreateCommand();
        command.CommandText = "PRAGMA journal_mode;";
        Assert.Equal("wal", command.ExecuteScalar());
        command.CommandText = "PRAGMA busy_timeout;";
        Assert.Equal(15000L, command.ExecuteScalar());
    }
}
