using Microsoft.EntityFrameworkCore;
using PrKanban.Data;
using PrKanban.Models;
using PrKanban.Controllers;
using Microsoft.Data.Sqlite;
using System.Globalization;

namespace PrKanban.Services;

/// <summary>
/// Service for managing time entries
/// </summary>
public sealed class TimeEntryService(PrKanbanContext context) : ITimeEntryService
{
    public async System.Threading.Tasks.Task<int> CreateWeekAsync(
        string taskId, string userId, CreateWeekTimeEntriesRequest request, CancellationToken cancellationToken = default)
    {
        if (request is null || request.Entries is not { Length: > 0 and <= 5 }
            || request.ReplaceDays is not { Length: <= 5 } || request.ExpectedEntries is null)
            throw new ArgumentException("Invalid week booking");

        var days = new HashSet<DateTime>();
        foreach (var day in request.ReplaceDays)
        {
            if (day is null || !DateTime.TryParseExact(day, "yyyy-MM-dd", CultureInfo.InvariantCulture,
                    DateTimeStyles.None, out var date) || date == DateTime.MaxValue.Date || !days.Add(date))
                throw new ArgumentException("Invalid or duplicate replacement day");
        }

        var expected = new Dictionary<string, DateTime>(StringComparer.Ordinal);
        foreach (var entry in request.ExpectedEntries)
        {
            if (entry is null || string.IsNullOrWhiteSpace(entry.Id) || entry.UpdatedAt == default
                || !expected.TryAdd(entry.Id, entry.UpdatedAt.UtcDateTime))
                throw new ArgumentException("Invalid or duplicate expected entry");
        }
        if (days.Count == 0 && expected.Count != 0)
            throw new ArgumentException("Expected entries require replacement days");

        var newEntries = new List<TimeEntry>();
        var uniqueEntries = new HashSet<CreateTimeEntryRequest>();
        foreach (var entry in request.Entries)
        {
            if (entry is null || entry.StartTime == default || !uniqueEntries.Add(entry))
                throw new ArgumentException("Invalid or duplicate new entry");

            var duration = entry.DurationHours ?? (entry.EndTime - entry.StartTime)?.TotalHours ?? 0;
            if (!double.IsFinite(duration) || duration <= 0 ||
                (entry.EndTime.HasValue && (entry.EndTime <= entry.StartTime ||
                    (entry.DurationHours.HasValue && Math.Abs((entry.EndTime.Value - entry.StartTime).TotalHours - duration) > 1e-8))))
                throw new ArgumentException("Invalid duration");

            newEntries.Add(new TimeEntry
            {
                TaskId = taskId,
                UserId = userId,
                StartTime = entry.StartTime.UtcDateTime,
                EndTime = entry.EndTime?.UtcDateTime,
                DurationHours = duration,
                Comment = entry.Comment,
                IsBillable = entry.IsBillable
            });
        }

        var entryDays = newEntries.Select(entry => entry.StartTime.Date).ToHashSet();
        if (days.Any(day => !entryDays.Contains(day)))
            throw new ArgumentException("Replacement days must match new entries");

        await context.Database.OpenConnectionAsync(cancellationToken);
        try
        {
            var connection = (SqliteConnection)context.Database.GetDbConnection();
            // Reserve the SQLite writer before reading the snapshot to prevent a check/write race.
            await using var transaction = connection.BeginTransaction(deferred: false);
            await using var enlistment = await context.Database.UseTransactionAsync(transaction, cancellationToken);

            if (!await context.Tasks.AnyAsync(t => t.Id == taskId, cancellationToken) ||
                !await context.Users.AnyAsync(u => u.Id == userId, cancellationToken))
                throw new KeyNotFoundException();

            var existing = new List<TimeEntry>();
            foreach (var day in days)
            {
                var nextDay = day.AddDays(1);
                existing.AddRange(await context.TimeEntries
                    .AsNoTracking()
                    .Where(e => e.TaskId == taskId && e.StartTime >= day && e.StartTime < nextDay)
                    .ToListAsync(cancellationToken));
            }

            if (existing.Count != expected.Count || existing.Any(e =>
                    e.Locked || !expected.TryGetValue(e.Id, out var updatedAt) || e.UpdatedAt != updatedAt))
                throw new WeekTimeEntriesConflictException();

            foreach (var day in days)
            {
                var nextDay = day.AddDays(1);
                await context.TimeEntries
                    .Where(e => e.TaskId == taskId && e.StartTime >= day && e.StartTime < nextDay)
                    .ExecuteDeleteAsync(cancellationToken);
            }
            context.TimeEntries.AddRange(newEntries);
            await context.SaveChangesAsync(cancellationToken);
            await transaction.CommitAsync(cancellationToken);
            return newEntries.Count;
        }
        finally
        {
            await context.Database.CloseConnectionAsync();
        }
    }

    public async System.Threading.Tasks.Task<TimeEntryResponse?> GetByIdAsync(string taskId, string timeEntryId, CancellationToken cancellationToken = default)
    {
        var entry = await context.TimeEntries
            .AsNoTracking()
            .FirstOrDefaultAsync(e => e.TaskId == taskId && e.Id == timeEntryId, cancellationToken);

        if (entry is null)
            return null;

        var user = await context.Users
            .AsNoTracking()
            .FirstOrDefaultAsync(u => u.Id == entry.UserId, cancellationToken);

        return MapToResponse(entry, user?.Email);
    }

    public async System.Threading.Tasks.Task<IReadOnlyList<TimeEntryResponse>> GetByTaskIdAsync(string taskId, CancellationToken cancellationToken = default)
    {
        var entries = await context.TimeEntries
            .AsNoTracking()
            .Where(e => e.TaskId == taskId)
            .OrderByDescending(e => e.StartTime)
            .ToListAsync(cancellationToken);

        // Load all users for this batch of entries
        var userIds = entries.Select(e => e.UserId).Distinct().ToList();
        var users = await context.Users
            .AsNoTracking()
            .Where(u => userIds.Contains(u.Id))
            .ToDictionaryAsync(u => u.Id, u => u.Email, cancellationToken);

        return entries.Select(e => MapToResponse(e, users.TryGetValue(e.UserId, out var email) ? email : null)).ToList().AsReadOnly();
    }

    public async System.Threading.Tasks.Task<TimeEntryResponse> CreateAsync(string taskId, string userId, CreateTimeEntryRequest request, CancellationToken cancellationToken = default)
    {
        // Verify task exists
        var taskExists = await context.Tasks.AnyAsync(t => t.Id == taskId, cancellationToken);
        if (!taskExists)
            throw new KeyNotFoundException($"Task {taskId} not found");

        // Get user and verify exists
        var user = await context.Users
            .AsNoTracking()
            .FirstOrDefaultAsync(u => u.Id == userId, cancellationToken);
        if (user is null)
            throw new KeyNotFoundException($"User {userId} not found");

        // Calculate duration if not provided
        double durationHours = request.DurationHours ?? 0;
        if (request.EndTime.HasValue && !request.DurationHours.HasValue)
        {
            var duration = request.EndTime.Value - request.StartTime;
            durationHours = duration.TotalHours;
        }

        if (durationHours <= 0)
            throw new ArgumentException("Duration must be greater than 0 hours");

        var entry = new TimeEntry
        {
            TaskId = taskId,
            UserId = userId,
            StartTime = request.StartTime.UtcDateTime,
            EndTime = request.EndTime?.UtcDateTime,
            DurationHours = durationHours,
            Comment = request.Comment,
            IsBillable = request.IsBillable,
            CreatedAt = DateTime.UtcNow,
            UpdatedAt = DateTime.UtcNow
        };

        context.TimeEntries.Add(entry);
        await context.SaveChangesAsync(cancellationToken);

        return MapToResponse(entry, user.Email);
    }

    public async System.Threading.Tasks.Task<TimeEntryResponse> UpdateAsync(string taskId, string timeEntryId, UpdateTimeEntryRequest request, CancellationToken cancellationToken = default)
    {
        var entry = await context.TimeEntries
            .FirstOrDefaultAsync(e => e.TaskId == taskId && e.Id == timeEntryId, cancellationToken);

        if (entry is null)
            throw new KeyNotFoundException($"Time entry {timeEntryId} not found for task {taskId}");

        if (entry.Locked)
            throw new InvalidOperationException($"Time entry {timeEntryId} is locked");

        if (request.StartTime.HasValue)
            entry.StartTime = request.StartTime.Value.UtcDateTime;

        if (request.EndTime.HasValue)
            entry.EndTime = request.EndTime.Value.UtcDateTime;

        if (request.DurationHours.HasValue)
        {
            if (request.DurationHours <= 0)
                throw new ArgumentException("Duration must be greater than 0 hours");
            entry.DurationHours = request.DurationHours.Value;
        }

        if (request.Comment is not null)
            entry.Comment = request.Comment;

        if (request.IsBillable.HasValue)
            entry.IsBillable = request.IsBillable.Value;

        entry.UpdatedAt = DateTime.UtcNow;

        await context.SaveChangesAsync(cancellationToken);

        // Load user email
        var user = await context.Users
            .AsNoTracking()
            .FirstOrDefaultAsync(u => u.Id == entry.UserId, cancellationToken);

        return MapToResponse(entry, user?.Email);
    }

    public async System.Threading.Tasks.Task DeleteAsync(string taskId, string timeEntryId, CancellationToken cancellationToken = default)
    {
        var entry = await context.TimeEntries
            .FirstOrDefaultAsync(e => e.TaskId == taskId && e.Id == timeEntryId, cancellationToken);

        if (entry is null)
            throw new KeyNotFoundException($"Time entry {timeEntryId} not found for task {taskId}");

        if (entry.Locked)
            throw new InvalidOperationException($"Time entry {timeEntryId} is locked");

        context.TimeEntries.Remove(entry);
        await context.SaveChangesAsync(cancellationToken);
    }

    public async System.Threading.Tasks.Task<TimeEntryResponse> SetLockedAsync(string taskId, string timeEntryId, bool locked, CancellationToken cancellationToken = default)
    {
        var entry = await context.TimeEntries
            .FirstOrDefaultAsync(e => e.TaskId == taskId && e.Id == timeEntryId, cancellationToken);

        if (entry is null)
            throw new KeyNotFoundException($"Time entry {timeEntryId} not found for task {taskId}");

        entry.Locked = locked;
        entry.LockedAt = locked ? DateTime.UtcNow : null;
        if (!locked)
            entry.LockedPeriod = null;

        await context.SaveChangesAsync(cancellationToken);

        var user = await context.Users
            .AsNoTracking()
            .FirstOrDefaultAsync(u => u.Id == entry.UserId, cancellationToken);

        return MapToResponse(entry, user?.Email);
    }

    public async System.Threading.Tasks.Task<int> LockPeriodAsync(LockPeriodRequest request, CancellationToken cancellationToken = default)
    {
        var from = request.From.UtcDateTime;
        var to = request.To.UtcDateTime;
        var taskIds = request.TaskIds.Distinct().ToList();

        var query = context.TimeEntries
            .Where(e => taskIds.Contains(e.TaskId) && !e.Locked && e.StartTime >= from && e.StartTime <= to);
        if (!string.IsNullOrEmpty(request.UserId))
            query = query.Where(e => e.UserId == request.UserId);

        var entries = await query.ToListAsync(cancellationToken);
        var now = DateTime.UtcNow;
        foreach (var entry in entries)
        {
            entry.Locked = true;
            entry.LockedAt = now;
            entry.LockedPeriod = request.LockedPeriod;
        }

        await context.SaveChangesAsync(cancellationToken);
        return entries.Count;
    }

    private static TimeEntryResponse MapToResponse(TimeEntry entry, string? userEmail = null)
    {
        return new TimeEntryResponse(
            entry.Id,
            entry.TaskId,
            entry.UserId,
            userEmail,
            new DateTimeOffset(entry.StartTime, TimeSpan.Zero),
            entry.EndTime.HasValue ? new DateTimeOffset(entry.EndTime.Value, TimeSpan.Zero) : null,
            entry.DurationHours,
            entry.Comment,
            entry.IsBillable,
            entry.Locked,
            entry.LockedAt.HasValue ? new DateTimeOffset(entry.LockedAt.Value, TimeSpan.Zero) : null,
            entry.LockedPeriod,
            new DateTimeOffset(entry.CreatedAt, TimeSpan.Zero),
            new DateTimeOffset(entry.UpdatedAt, TimeSpan.Zero)
        );
    }
}

/// <summary>The replacement snapshot is stale or contains a locked entry.</summary>
public sealed class WeekTimeEntriesConflictException : Exception;
