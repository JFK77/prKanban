using System.Data.Common;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore.Diagnostics;

namespace PrKanban.Data;

public sealed class SqliteConnectionInterceptor : DbConnectionInterceptor
{
    public override void ConnectionOpened(DbConnection connection, ConnectionEndEventData eventData)
    {
        using var timeout = connection.CreateCommand();
        timeout.CommandText = "PRAGMA busy_timeout=15000;";
        timeout.ExecuteNonQuery();

        if (IsReadOnly(connection))
            return;

        using var journal = connection.CreateCommand();
        journal.CommandText = "PRAGMA journal_mode=WAL;";
        var mode = journal.ExecuteScalar()?.ToString();
        if (!string.Equals(mode, "wal", StringComparison.OrdinalIgnoreCase))
            throw new InvalidOperationException($"SQLite could not enable WAL journal mode (returned '{mode ?? "null"}').");
    }

    public override async Task ConnectionOpenedAsync(
        DbConnection connection, ConnectionEndEventData eventData, CancellationToken cancellationToken = default)
    {
        await using var timeout = connection.CreateCommand();
        timeout.CommandText = "PRAGMA busy_timeout=15000;";
        await timeout.ExecuteNonQueryAsync(cancellationToken);

        if (IsReadOnly(connection))
            return;

        await using var journal = connection.CreateCommand();
        journal.CommandText = "PRAGMA journal_mode=WAL;";
        var mode = (await journal.ExecuteScalarAsync(cancellationToken))?.ToString();
        if (!string.Equals(mode, "wal", StringComparison.OrdinalIgnoreCase))
            throw new InvalidOperationException($"SQLite could not enable WAL journal mode (returned '{mode ?? "null"}').");
    }

    // EF Core uses a read-only connection when checking whether the database exists.
    private static bool IsReadOnly(DbConnection connection) =>
        connection is SqliteConnection sqlite &&
        new SqliteConnectionStringBuilder(sqlite.ConnectionString).Mode == SqliteOpenMode.ReadOnly;
}
