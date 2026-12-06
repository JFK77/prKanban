namespace PrKanban.Services;

public interface IDatabaseBackupService
{
    Task<DatabaseBackupResponse?> CreateAsync(string actorId, CancellationToken cancellationToken);
}

/// <summary>Identifies a completed database backup without exposing its server path.</summary>
public sealed record DatabaseBackupResponse(string FileName, DateTimeOffset CreatedAt);

public sealed class BackupConfigurationException(string message) : Exception(message);
