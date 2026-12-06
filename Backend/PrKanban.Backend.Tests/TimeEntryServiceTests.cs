using Microsoft.EntityFrameworkCore;
using PrKanban.Controllers;
using PrKanban.Models;
using PrKanban.Services;
using Xunit;
using BoardTask = PrKanban.Models.Task;
using Task = System.Threading.Tasks.Task;

namespace PrKanban.Backend.Tests;

public sealed class TimeEntryServiceTests
{
    private static readonly DateTimeOffset Start = new(2026, 11, 1, 10, 0, 0, TimeSpan.FromHours(2));

    [Fact]
    public async Task CreateComputesDurationAndPersistsUtcTimes()
    {
        await using var database = await CreateDatabaseWithTaskAsync();
        var db = database.Context;

        var result = await new TimeEntryService(db).CreateAsync("task", "user", new CreateTimeEntryRequest
        {
            StartTime = Start,
            EndTime = Start.AddMinutes(90)
        });

        Assert.Equal(1.5, result.DurationHours);
        Assert.Equal(Start.ToUniversalTime(), result.StartTime);
        db.ChangeTracker.Clear();
        var stored = await db.TimeEntries.SingleAsync();
        Assert.Equal(1.5, stored.DurationHours);
        Assert.Equal(Start.UtcDateTime, stored.StartTime);
        Assert.Equal(Start.AddMinutes(90).UtcDateTime, stored.EndTime);
    }

    [Theory]
    [InlineData(0)]
    [InlineData(-1)]
    public async Task CreateRejectsNonPositiveDurationWithoutPersisting(double duration)
    {
        await using var database = await CreateDatabaseWithTaskAsync();
        var db = database.Context;

        await Assert.ThrowsAsync<ArgumentException>(() => new TimeEntryService(db).CreateAsync(
            "task", "user", new CreateTimeEntryRequest { StartTime = Start, DurationHours = duration }));
        Assert.Equal(0, await db.TimeEntries.CountAsync());
    }

    [Fact]
    public async Task CreateRejectsEndBeforeStartWithoutPersisting()
    {
        await using var database = await CreateDatabaseWithTaskAsync();
        var db = database.Context;

        await Assert.ThrowsAsync<ArgumentException>(() => new TimeEntryService(db).CreateAsync(
            "task", "user", new CreateTimeEntryRequest { StartTime = Start, EndTime = Start.AddMinutes(-1) }));
        Assert.Equal(0, await db.TimeEntries.CountAsync());
    }

    [Fact]
    public async Task LockedEntryCannotBeUpdatedOrDeletedUntilUnlocked()
    {
        await using var database = await CreateDatabaseWithTaskAsync();
        var db = database.Context;
        db.TimeEntries.Add(new TimeEntry
        {
            Id = "entry", TaskId = "task", UserId = "user",
            StartTime = Start.UtcDateTime, DurationHours = 1, Comment = "original",
            Locked = true, LockedAt = Start.UtcDateTime, LockedPeriod = "November"
        });
        await db.SaveChangesAsync();
        var service = new TimeEntryService(db);

        await Assert.ThrowsAsync<InvalidOperationException>(() => service.UpdateAsync(
            "task", "entry", new UpdateTimeEntryRequest { Comment = "changed" }));
        await Assert.ThrowsAsync<InvalidOperationException>(() => service.DeleteAsync("task", "entry"));
        db.ChangeTracker.Clear();
        var locked = await db.TimeEntries.SingleAsync();
        Assert.True(locked.Locked);
        Assert.Equal("original", locked.Comment);

        await service.SetLockedAsync("task", "entry", false);
        await service.UpdateAsync("task", "entry", new UpdateTimeEntryRequest { Comment = "changed" });
        db.ChangeTracker.Clear();
        var unlocked = await db.TimeEntries.SingleAsync();
        Assert.False(unlocked.Locked);
        Assert.Null(unlocked.LockedAt);
        Assert.Null(unlocked.LockedPeriod);
        Assert.Equal("changed", unlocked.Comment);
        await service.DeleteAsync("task", "entry");
        Assert.Equal(0, await db.TimeEntries.CountAsync());
    }

    [Fact]
    public async Task LockPeriodIncludesBoundariesAndRespectsTaskAndUserFilters()
    {
        await using var database = await CreateDatabaseWithTaskAsync();
        var db = database.Context;
        db.Users.Add(new ApplicationUser { Id = "other-user", UserName = "other-user" });
        db.Tasks.Add(new BoardTask { Id = "other-task", Title = "Other", UserId = "user" });
        var from = Start.ToUniversalTime();
        var to = from.AddDays(1);
        db.TimeEntries.AddRange(
            Entry("from", "task", "user", from),
            Entry("to", "task", "user", to),
            Entry("outside", "task", "user", to.AddTicks(1)),
            Entry("other-user", "task", "other-user", from),
            Entry("other-task", "other-task", "user", from));
        await db.SaveChangesAsync();

        var count = await new TimeEntryService(db).LockPeriodAsync(new LockPeriodRequest
        {
            TaskIds = ["task", "task"], From = from, To = to,
            UserId = "user", LockedPeriod = "period"
        });

        Assert.Equal(2, count);
        db.ChangeTracker.Clear();
        var entries = await db.TimeEntries.ToDictionaryAsync(e => e.Id);
        foreach (var id in new[] { "from", "to" })
        {
            Assert.True(entries[id].Locked);
            Assert.NotNull(entries[id].LockedAt);
            Assert.Equal("period", entries[id].LockedPeriod);
        }
        foreach (var id in new[] { "outside", "other-user", "other-task" })
            Assert.False(entries[id].Locked);
    }

    private static TimeEntry Entry(string id, string taskId, string userId, DateTimeOffset start) => new()
    {
        Id = id, TaskId = taskId, UserId = userId,
        StartTime = start.UtcDateTime, DurationHours = 1
    };

    private static async Task<TestDatabase> CreateDatabaseWithTaskAsync()
    {
        var database = await TestDatabase.CreateAsync();
        database.Context.Tasks.Add(new BoardTask { Id = "task", Title = "Task", UserId = "user" });
        await database.Context.SaveChangesAsync();
        return database;
    }
}
