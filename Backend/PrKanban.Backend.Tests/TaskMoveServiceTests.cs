using Microsoft.EntityFrameworkCore;
using PrKanban.Models;
using PrKanban.Services;
using Xunit;
using BoardTask = PrKanban.Models.Task;
using Task = System.Threading.Tasks.Task;

namespace PrKanban.Backend.Tests;

public sealed class TaskMoveServiceTests
{
    [Fact]
    public async Task MoveBeforeTaskReordersTargetLaneAndPersists()
    {
        await using var database = await TestDatabase.CreateAsync();
        var db = database.Context;
        db.Tasks.AddRange(
            NewTask("first", "ToDo", "Doing", 100),
            NewTask("second", "ToDo", "Doing", 200),
            NewTask("moved", "Analysis", "Doing", 50),
            NewTask("other-lane", "ToDo", "Done", 7));
        await db.SaveChangesAsync();

        var result = await new TaskMoveService(db).MoveAsync("moved", "ToDo", "Doing", "second", default);

        Assert.Equal(TaskMoveResult.Success, result);
        db.ChangeTracker.Clear();
        var tasks = await db.Tasks.Include(t => t.Ordering).ToDictionaryAsync(t => t.Id);
        Assert.Equal(("ToDo", "Doing", 1024d), (tasks["first"].ColumnName, tasks["first"].SubColumnName, tasks["first"].Order));
        Assert.Equal(("ToDo", "Doing", 2048d), (tasks["moved"].ColumnName, tasks["moved"].SubColumnName, tasks["moved"].Order));
        Assert.Equal(("ToDo", "Doing", 3072d), (tasks["second"].ColumnName, tasks["second"].SubColumnName, tasks["second"].Order));
        Assert.Equal(7d, tasks["other-lane"].Order);
    }

    [Fact]
    public async Task MoveBeforeTaskOutsideTargetLaneDoesNotPersistChanges()
    {
        await using var database = await TestDatabase.CreateAsync();
        var db = database.Context;
        db.Tasks.AddRange(
            NewTask("moved", "Analysis", "Doing", 10),
            NewTask("target", "ToDo", "Doing", 20),
            NewTask("wrong-lane", "ToDo", "Done", 30));
        await db.SaveChangesAsync();

        var result = await new TaskMoveService(db).MoveAsync("moved", "ToDo", "Doing", "wrong-lane", default);

        Assert.Equal(TaskMoveResult.InvalidBeforeTask, result);
        db.ChangeTracker.Clear();
        var tasks = await db.Tasks.Include(t => t.Ordering).ToDictionaryAsync(t => t.Id);
        Assert.Equal(("Analysis", "Doing", 10d), (tasks["moved"].ColumnName, tasks["moved"].SubColumnName, tasks["moved"].Order));
        Assert.Equal(20d, tasks["target"].Order);
    }

    [Theory]
    [InlineData("Backlog", "Doing", null)]
    [InlineData("ToDo", "Doing", "moved")]
    [InlineData("unknown", "Doing", null)]
    public async Task InvalidTargetIsRejectedWithoutChangingTask(string column, string subColumn, string? before)
    {
        await using var database = await TestDatabase.CreateAsync();
        var db = database.Context;
        db.Tasks.Add(NewTask("moved", "Analysis", "Doing", 10));
        await db.SaveChangesAsync();

        var result = await new TaskMoveService(db).MoveAsync("moved", column, subColumn, before, default);

        Assert.Equal(TaskMoveResult.InvalidTarget, result);
        db.ChangeTracker.Clear();
        var task = await db.Tasks.Include(t => t.Ordering).SingleAsync();
        Assert.Equal(("Analysis", "Doing", 10d), (task.ColumnName, task.SubColumnName, task.Order));
    }

    private static BoardTask NewTask(string id, string column, string subColumn, double order) => new()
    {
        Id = id,
        Title = id,
        UserId = "user",
        ColumnName = column,
        SubColumnName = subColumn,
        Ordering = new TaskOrder { TaskId = id, Value = order }
    };
}
