using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using PrKanban.Controllers;
using PrKanban.Data;
using PrKanban.Models;
using PrKanban.Services;
using Xunit;
using BoardTask = PrKanban.Models.Task;
using Task = System.Threading.Tasks.Task;

namespace PrKanban.Backend.Tests;

public sealed class WeekTimeEntryTests
{
    private static readonly DateTimeOffset Day = new(2026, 11, 2, 0, 0, 0, TimeSpan.Zero);

    [Fact]
    public async Task ReplacesAllUsersOnlyOnSelectedTaskAndUtcDays()
    {
        await using var db = await Setup();
        var context = db.Context;
        var first = Entry("first", "task", "user", Day);
        var second = Entry("second", "task", "other", Day.AddDays(1).AddTicks(-1));
        var third = Entry("third", "task", "other", Day.AddDays(2));
        context.TimeEntries.AddRange(first, second, third,
            Entry("outside", "task", "user", Day.AddDays(1)),
            Entry("other-task", "other-task", "other", Day));
        await context.SaveChangesAsync();
        var request = Request([New(Day.AddHours(8)), New(Day.AddDays(2).AddHours(8))],
            ["2026-11-02", "2026-11-04"], [Snapshot(first), Snapshot(second), Snapshot(third)]);
        context.ChangeTracker.Clear();

        var count = await new TimeEntryService(context).CreateWeekAsync("task", "user", request);

        Assert.Equal(2, count);
        context.ChangeTracker.Clear();
        var entries = await context.TimeEntries.OrderBy(e => e.Id).ToListAsync();
        Assert.Equal(4, entries.Count);
        Assert.Contains(entries, e => e.Id == "outside");
        Assert.Contains(entries, e => e.Id == "other-task");
        Assert.All(entries.Where(e => e.Id is not ("outside" or "other-task")), e => Assert.Equal("user", e.UserId));
        Assert.DoesNotContain(entries, e => e.Id is "first" or "second" or "third");
    }

    [Fact]
    public async Task AppendKeepsExistingEntriesIncludingLockedOnes()
    {
        await using var db = await Setup();
        db.Context.TimeEntries.Add(Entry("locked", "task", "other", Day, locked: true));
        await db.Context.SaveChangesAsync();
        db.Context.ChangeTracker.Clear();

        Assert.Equal(1, await new TimeEntryService(db.Context).CreateWeekAsync("task", "user",
            Request([New(Day.AddHours(8))], [], [])));
        db.Context.ChangeTracker.Clear();
        var entries = await db.Context.TimeEntries.ToListAsync();
        Assert.Equal(2, entries.Count);
        Assert.Contains(entries, e => e.Id == "locked" && e.Locked);
        Assert.Contains(entries, e => e.Id != "locked" && e.UserId == "user");
    }

    [Theory]
    [InlineData("locked")]
    [InlineData("modified")]
    [InlineData("added")]
    [InlineData("deleted")]
    public async Task RejectsLockedOrStaleSnapshotsWithoutChanges(string scenario)
    {
        await using var db = await Setup();
        var context = db.Context;
        var original = Entry("original", "task", "other", Day);
        context.TimeEntries.Add(original);
        await context.SaveChangesAsync();
        var snapshot = Snapshot(original);
        switch (scenario)
        {
            case "locked": original.Locked = true; break;
            case "modified": original.UpdatedAt = original.UpdatedAt.AddTicks(1); break;
            case "added": context.TimeEntries.Add(Entry("added", "task", "user", Day.AddHours(1))); break;
            case "deleted": context.TimeEntries.Remove(original); break;
        }
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();
        var before = await context.TimeEntries.AsNoTracking().OrderBy(e => e.Id)
            .Select(e => new { e.Id, e.UpdatedAt, e.Locked, e.UserId }).ToListAsync();

        await Assert.ThrowsAsync<WeekTimeEntriesConflictException>(() =>
            new TimeEntryService(context).CreateWeekAsync("task", "user",
                Request([New(Day.AddHours(8))], ["2026-11-02"], [snapshot])));

        context.ChangeTracker.Clear();
        var after = await context.TimeEntries.AsNoTracking().OrderBy(e => e.Id)
            .Select(e => new { e.Id, e.UpdatedAt, e.Locked, e.UserId }).ToListAsync();
        Assert.Equal(before, after);
    }

    [Fact]
    public async Task DatabaseErrorAfterDeleteRollsBackAllChanges()
    {
        await using var db = await Setup();
        var context = db.Context;
        var old = Entry("old", "task", "other", Day);
        context.TimeEntries.Add(old);
        await context.SaveChangesAsync();
        var snapshot = Snapshot(old);
        context.ChangeTracker.Clear();
        var deletes = 0;
        var connection = (SqliteConnection)context.Database.GetDbConnection();
        connection.CreateFunction("observe_delete", () => { deletes++; return 0; });
        await context.Database.ExecuteSqlRawAsync(
            "CREATE TRIGGER observe_delete AFTER DELETE ON TimeEntries BEGIN SELECT observe_delete(); END;");
        await context.Database.ExecuteSqlRawAsync(
            "CREATE TRIGGER fail_insert BEFORE INSERT ON TimeEntries BEGIN SELECT RAISE(ABORT, 'test failure'); END;");

        await Assert.ThrowsAsync<DbUpdateException>(() =>
            new TimeEntryService(context).CreateWeekAsync("task", "user",
                Request([New(Day.AddHours(8))], ["2026-11-02"], [snapshot])));

        Assert.Equal(1, deletes);
        context.ChangeTracker.Clear();
        var remaining = await context.TimeEntries.SingleAsync();
        Assert.Equal("old", remaining.Id);
        Assert.Equal("other", remaining.UserId);
    }

    [Fact]
    public async Task ConcurrentWriterCommitsBeforeSnapshotIsChecked()
    {
        var path = Path.Combine(Directory.GetCurrentDirectory(), $"week-booking-{Guid.NewGuid():N}.db");
        var options = new DbContextOptionsBuilder<PrKanbanContext>()
            .UseSqlite(new SqliteConnectionStringBuilder { DataSource = path, DefaultTimeout = 5, Pooling = false }.ToString())
            .Options;
        try
        {
            await using var writer = new PrKanbanContext(options);
            await writer.Database.EnsureCreatedAsync();
            writer.Users.Add(new ApplicationUser { Id = "user", UserName = "user" });
            writer.Tasks.Add(new BoardTask { Id = "task", Title = "Task", UserId = "user" });
            var old = Entry("old", "task", "user", Day);
            writer.TimeEntries.Add(old);
            await writer.SaveChangesAsync();
            var snapshot = Snapshot(old);
            await using var transaction = await writer.Database.BeginTransactionAsync();
            old.UpdatedAt = old.UpdatedAt.AddSeconds(1);
            await writer.SaveChangesAsync();

            using var started = new ManualResetEventSlim();
            var booking = Task.Run(async () =>
            {
                await using var competing = new PrKanbanContext(options);
                started.Set();
                await new TimeEntryService(competing).CreateWeekAsync("task", "user",
                    Request([New(Day.AddHours(8))], ["2026-11-02"], [snapshot]));
            });
            Assert.True(started.Wait(TimeSpan.FromSeconds(5)));
            await Task.Delay(200);
            Assert.False(booking.IsCompleted);
            await transaction.CommitAsync();
            await Assert.ThrowsAsync<WeekTimeEntriesConflictException>(() => booking);

            await using var verify = new PrKanbanContext(options);
            var remaining = await verify.TimeEntries.SingleAsync();
            Assert.Equal("old", remaining.Id);
            Assert.Equal(Day.UtcDateTime.AddSeconds(1), remaining.UpdatedAt);
        }
        finally
        {
            if (File.Exists(path)) File.Delete(path);
            if (File.Exists(path + "-wal")) File.Delete(path + "-wal");
            if (File.Exists(path + "-shm")) File.Delete(path + "-shm");
        }
    }

    [Fact]
    public async Task ValidatesInputAndUnknownTaskOrUser()
    {
        await using var db = await Setup();
        var service = new TimeEntryService(db.Context);
        var valid = Request([New(Day.AddHours(8))], [], []);
        await Assert.ThrowsAsync<KeyNotFoundException>(() => service.CreateWeekAsync("missing", "user", valid));
        await Assert.ThrowsAsync<KeyNotFoundException>(() => service.CreateWeekAsync("task", "missing", valid));
        var badRequests = new[]
        {
            Request([], [], []),
            Request(Enumerable.Repeat(New(Day), 6).ToArray(), [], []),
            Request([New(Day)], ["2026-11-02", "2026-11-02"], []),
            Request([New(Day)], ["2026-02-29"], []),
            Request([New(Day)], ["2026-11-03"], []),
            Request([New(Day)], ["9999-12-31"], []),
            Request([New(Day)], Enumerable.Range(1, 6).Select(i => $"2026-11-0{i}").ToArray(), []),
            Request([New(Day), New(Day)], [], []),
            Request([New(Day)], [], [new ExpectedTimeEntry { Id = "x", UpdatedAt = Day }]),
            Request([New(Day)], ["2026-11-02"], [new ExpectedTimeEntry { Id = "x", UpdatedAt = Day }, new ExpectedTimeEntry { Id = "x", UpdatedAt = Day }]),
            Request([New(Day) with { DurationHours = double.NaN }], [], []),
            Request([New(Day) with { DurationHours = double.PositiveInfinity }], [], []),
            Request([New(Day) with { DurationHours = 0 }], [], []),
            Request([New(Day) with { EndTime = Day.AddHours(-1) }], [], []),
            Request([New(Day) with { EndTime = Day.AddHours(2) }], [], [])
        };
        foreach (var request in badRequests)
            await Assert.ThrowsAsync<ArgumentException>(() => service.CreateWeekAsync("task", "user", request));
        Assert.Empty(await db.Context.TimeEntries.ToListAsync());
    }

    private static async Task<TestDatabase> Setup()
    {
        var db = await TestDatabase.CreateAsync();
        db.Context.Users.Add(new ApplicationUser { Id = "other", UserName = "other" });
        db.Context.Tasks.AddRange(
            new BoardTask { Id = "task", Title = "Task", UserId = "user" },
            new BoardTask { Id = "other-task", Title = "Other", UserId = "other" });
        await db.Context.SaveChangesAsync();
        return db;
    }

    private static TimeEntry Entry(string id, string taskId, string userId, DateTimeOffset start, bool locked = false) => new()
    {
        Id = id, TaskId = taskId, UserId = userId, StartTime = start.UtcDateTime,
        DurationHours = 1, Locked = locked, UpdatedAt = Day.UtcDateTime
    };

    private static CreateTimeEntryRequest New(DateTimeOffset start) => new() { StartTime = start, DurationHours = 1 };
    private static ExpectedTimeEntry Snapshot(TimeEntry entry) => new()
    {
        Id = entry.Id, UpdatedAt = new DateTimeOffset(DateTime.SpecifyKind(entry.UpdatedAt, DateTimeKind.Utc))
    };
    private static CreateWeekTimeEntriesRequest Request(CreateTimeEntryRequest[] entries, string[] days, ExpectedTimeEntry[] expected) => new()
    {
        Entries = entries, ReplaceDays = days, ExpectedEntries = expected
    };
}
