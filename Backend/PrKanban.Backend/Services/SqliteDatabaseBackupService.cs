using System.Data;
using Microsoft.EntityFrameworkCore;
using PrKanban.Data;

namespace PrKanban.Services;

public sealed class SqliteDatabaseBackupService(
    PrKanbanContext database,
    IConfiguration configuration,
    IWebHostEnvironment environment,
    ILogger<SqliteDatabaseBackupService> logger) : IDatabaseBackupService
{
    private static readonly SemaphoreSlim BackupSlot = new(1, 1);

    public async Task<DatabaseBackupResponse?> CreateAsync(string actorId, CancellationToken cancellationToken)
    {
        var directory = GetBackupDirectory();
        if (!await BackupSlot.WaitAsync(0, cancellationToken))
            return null;

        try
        {
            var fileName = $"prkanban-{DateTimeOffset.UtcNow:yyyyMMdd-HHmmss}-{Guid.NewGuid():N}.db";
            var path = Path.Combine(directory, fileName);
            await using (new FileStream(path, FileMode.CreateNew, FileAccess.Write, FileShare.None)) { }
            var completed = false;
            try
            {
                var connection = database.Database.GetDbConnection();
                var openedHere = connection.State != ConnectionState.Open;
                if (openedHere) await database.Database.OpenConnectionAsync(cancellationToken);
                try
                {
                    await using var command = connection.CreateCommand();
                    command.CommandText = "VACUUM INTO $path;";
                    var parameter = command.CreateParameter();
                    parameter.ParameterName = "$path";
                    parameter.Value = path;
                    command.Parameters.Add(parameter);
                    await command.ExecuteNonQueryAsync(cancellationToken);
                }
                finally
                {
                    if (openedHere) await database.Database.CloseConnectionAsync();
                }
                completed = true;
                var createdAt = DateTimeOffset.UtcNow;
                logger.LogInformation("Database backup {FileName} created by user {UserId}.", fileName, actorId);
                return new DatabaseBackupResponse(fileName, createdAt);
            }
            finally
            {
                if (!completed)
                {
                    try { File.Delete(path); }
                    catch (Exception exception) when (exception is IOException or UnauthorizedAccessException)
                    {
                        logger.LogError(exception, "Could not remove incomplete database backup {FileName}.", fileName);
                    }
                }
            }
        }
        finally
        {
            BackupSlot.Release();
        }
    }

    private string GetBackupDirectory()
    {
        var configured = configuration["Backups:Directory"];
        if (string.IsNullOrWhiteSpace(configured) || !Path.IsPathFullyQualified(configured))
            throw new BackupConfigurationException("An absolute backup directory must be configured.");

        var directory = Path.TrimEndingDirectorySeparator(Path.GetFullPath(configured));
        if (!Directory.Exists(directory))
            throw new BackupConfigurationException("The configured backup directory does not exist.");

        var webRoot = Path.TrimEndingDirectorySeparator(Path.GetFullPath(environment.WebRootPath));
        var comparison = OperatingSystem.IsWindows() ? StringComparison.OrdinalIgnoreCase : StringComparison.Ordinal;
        if (string.Equals(directory, webRoot, comparison)
            || directory.StartsWith(webRoot + Path.DirectorySeparatorChar, comparison))
            throw new BackupConfigurationException("The backup directory must not be web-accessible.");

        for (var current = new DirectoryInfo(directory); current is not null; current = current.Parent)
        {
            if ((current.Attributes & FileAttributes.ReparsePoint) != 0)
                throw new BackupConfigurationException("The backup directory must not traverse symbolic links or junctions.");
        }
        return directory;
    }
}
