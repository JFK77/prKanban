using Microsoft.EntityFrameworkCore;
using PrKanban.Models;
using PrKanban.Services;
using PrKanban.Controllers;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Logging.Abstractions;
using System.Security.Claims;
using System.Text.Json;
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

    [Fact]
    public async Task MasterAndProjectMovesUseProjectSpecificWorkflowAndAlwaysAllowBacklog()
    {
        await using var database = await TestDatabase.CreateAsync();
        var db = database.Context;
        await SeedProjectAsync(db);
        var moves = new TaskMoveService(db);

        Assert.Equal(TaskMoveResult.InvalidTarget, await moves.MoveToProjectColumnAsync("work", "forbidden", null, null, default));
        Assert.Equal(TaskMoveResult.Success, await moves.MoveAsync("work", "Analysis", "Doing", null, default));
        Assert.Equal("allowed", (await db.ProjectBoardTaskPositions.SingleAsync()).ProjectBoardColumnId);
        Assert.Equal(TaskMoveResult.Success, await moves.MoveToProjectColumnAsync("work", "backlog", null, null, default));
        Assert.Equal("backlog", (await db.ProjectBoardTaskPositions.SingleAsync()).ProjectBoardColumnId);
    }

    [Fact]
    public async Task ColumnReferencedByWorkflowCannotBeDeleted()
    {
        await using var database = await TestDatabase.CreateAsync();
        var db = database.Context;
        await SeedProjectAsync(db);
        var boards = new ProjectBoardService(db, new TaskMoveService(db));
        var result = await boards.DeleteColumnAsync("p1", "allowed", "user", true, default);
        Assert.Equal(ProjectBoardResultCode.Conflict, result.Code);
    }

    [Fact]
    public async Task ProjectCreationAddsLocalDefaultTypeWithNonBacklogColumns()
    {
        await using var database = await TestDatabase.CreateAsync();
        var db = database.Context;
        db.Customers.Add(new Customer { Id = "customer", Name = "Customer" });
        await db.SaveChangesAsync();
        var boards = new ProjectBoardService(db, new TaskMoveService(db));
        var hierarchy = new ProjectHierarchyService(db, boards, new AssigneeService(db));
        var project = await hierarchy.SaveProjectAsync(null, new ProjectRequest
        {
            Name = "Project", CustomerId = "customer", ShortKey = "PP"
        }, default);
        var type = await db.TaskTypeDefinitions.SingleAsync(x => x.ProjectId == project!.Id);
        var columns = await db.ProjectBoardColumns.Where(x => x.ProjectId == project!.Id).ToListAsync();
        Assert.Equal("task", type.Name);
        Assert.Equal(columns.Where(x => x.MasterColumnName != "Backlog").Select(x => x.Id).Order(),
            JsonSerializer.Deserialize<string[]>(type.PathJson)!.Order());
    }

    [Fact]
    public async Task CrossProjectTransferRejectsMissingTagsWithoutMovingDeliverableOrTask()
    {
        await using var database = await TestDatabase.CreateAsync();
        var db = database.Context;
        await SeedProjectAsync(db);
        db.Projects.Add(new Project { Id = "p2", CustomerId = "customer", Name = "Other" });
        db.TaskTypeDefinitions.Add(new TaskTypeDefinition { ProjectId = "p2", Name = "task", Color = "#123456", PathJson = "[\"other\"]" });
        db.ProjectBoardColumns.Add(new ProjectBoardColumn { Id = "other", ProjectId = "p2", Name = "Todo", MasterColumnName = "ToDo" });
        db.TagConfigurations.Add(new TagConfiguration { ProjectId = "p1", Name = "local", Color = "#123456" });
        (await db.Tasks.SingleAsync()).Tags = ["local"];
        await db.SaveChangesAsync();
        var hierarchy = new ProjectHierarchyService(db, new ProjectBoardService(db, new TaskMoveService(db)), new AssigneeService(db));
        var error = await Assert.ThrowsAsync<HierarchyConflictException>(() => hierarchy.SaveDeliverableAsync("deliverable",
            new DeliverableRequest { Name = "Deliverable", ProjectId = "p2", BudgetHours = 0 }, default));
        Assert.Contains("local", error.Message);
        db.ChangeTracker.Clear();
        Assert.Equal("p1", (await db.Deliverables.SingleAsync()).ProjectId);
        Assert.Equal("todo", (await db.ProjectBoardTaskPositions.SingleAsync()).ProjectBoardColumnId);
    }

    [Fact]
    public async Task TaskUpdateRejectsForeignTagsAndIncompatibleType()
    {
        await using var database = await TestDatabase.CreateAsync();
        var db = database.Context;
        await SeedProjectAsync(db);
        db.Projects.Add(new Project { Id = "p2", CustomerId = "customer", Name = "Other" });
        db.TagConfigurations.Add(new TagConfiguration { ProjectId = "p2", Name = "foreign", Color = "#123456" });
        db.TaskTypeDefinitions.Add(new TaskTypeDefinition { ProjectId = "p1", Name = "restricted", Color = "#123456", PathJson = "[]" });
        await db.SaveChangesAsync();
        var moves = new TaskMoveService(db);
        var controller = new TasksController(db, NullLogger<TasksController>.Instance, moves,
            new ProjectBoardService(db, moves), new AssigneeService(db))
        {
            ControllerContext = new ControllerContext
            {
                HttpContext = new DefaultHttpContext { User = new ClaimsPrincipal(new ClaimsIdentity(
                    [new Claim(ClaimTypes.NameIdentifier, "user")], "test")) }
            }
        };
        Assert.IsType<BadRequestObjectResult>(await controller.UpdateTask("work", new UpdateTaskRequest { Tags = ["foreign"] }, default));
        Assert.IsType<BadRequestObjectResult>(await controller.UpdateTask("work", new UpdateTaskRequest { TaskType = "restricted" }, default));
        db.ChangeTracker.Clear();
        var task = await db.Tasks.SingleAsync();
        Assert.Equal("task", task.TaskType);
        Assert.Empty(task.Tags);
    }

    [Fact]
    public async Task TaskUpdatePreservesUnconfiguredHistoricalTagsButRejectsNewOnes()
    {
        await using var database = await TestDatabase.CreateAsync();
        var db = database.Context;
        await SeedProjectAsync(db);
        (await db.Tasks.SingleAsync()).Tags = ["historical"];
        await db.SaveChangesAsync();
        var moves = new TaskMoveService(db);
        var controller = new TasksController(db, NullLogger<TasksController>.Instance, moves,
            new ProjectBoardService(db, moves), new AssigneeService(db))
        {
            ControllerContext = new ControllerContext
            {
                HttpContext = new DefaultHttpContext { User = new ClaimsPrincipal(new ClaimsIdentity(
                    [new Claim(ClaimTypes.NameIdentifier, "user")], "test")) }
            }
        };
        Assert.IsType<OkObjectResult>(await controller.UpdateTask("work",
            new UpdateTaskRequest { Title = "Updated", Tags = ["historical"], ColumnName = "Analysis" }, default));
        Assert.IsType<BadRequestObjectResult>(await controller.UpdateTask("work",
            new UpdateTaskRequest { Tags = ["historical", "new"] }, default));
        db.ChangeTracker.Clear();
        var task = await db.Tasks.SingleAsync();
        Assert.Equal("Updated", task.Title);
        Assert.Equal(new[] { "historical" }, task.Tags);
        Assert.Equal("Analysis", task.ColumnName);
    }

    [Fact]
    public async Task TaskCreationRejectsForeignProjectTypesAndTags()
    {
        await using var database = await TestDatabase.CreateAsync();
        var db = database.Context;
        await SeedProjectAsync(db);
        db.Set<ProjectDetails>().Add(new ProjectDetails { ProjectId = "p1", ShortKey = "PP" });
        db.Projects.Add(new Project { Id = "p2", CustomerId = "customer", Name = "Other" });
        db.TaskTypeDefinitions.Add(new TaskTypeDefinition { ProjectId = "p2", Name = "foreign", Color = "#123456", PathJson = "[]" });
        db.TagConfigurations.Add(new TagConfiguration { ProjectId = "p2", Name = "foreign", Color = "#123456" });
        await db.SaveChangesAsync();
        var moves = new TaskMoveService(db);
        var controller = new TasksController(db, NullLogger<TasksController>.Instance, moves,
            new ProjectBoardService(db, moves), new AssigneeService(db))
        {
            ControllerContext = new ControllerContext
            {
                HttpContext = new DefaultHttpContext { User = new ClaimsPrincipal(new ClaimsIdentity(
                    [new Claim(ClaimTypes.NameIdentifier, "user")], "test")) }
            }
        };
        Assert.IsType<BadRequestObjectResult>(await controller.CreateTask(new CreateTaskRequest
            { Title = "New", DeliverableId = "deliverable", TaskType = "foreign" }, default));
        Assert.IsType<BadRequestObjectResult>(await controller.CreateTask(new CreateTaskRequest
            { Title = "New", DeliverableId = "deliverable", Tags = ["foreign"] }, default));
        Assert.Equal(1, await db.Tasks.CountAsync());
    }

    [Theory]
    [InlineData("tasks")]
    [InlineData("deliverables")]
    public async Task HierarchyTransferRejectsMissingDestinationType(string kind)
    {
        await using var database = await TestDatabase.CreateAsync();
        var db = database.Context;
        await SeedProjectAsync(db);
        db.Projects.Add(new Project { Id = "p2", CustomerId = "customer", Name = "Other" });
        db.Deliverables.Add(new Deliverable { Id = "d2", ProjectId = "p2", Name = "Other" });
        await db.SaveChangesAsync();
        var hierarchy = new ProjectHierarchyService(db, new ProjectBoardService(db, new TaskMoveService(db)), new AssigneeService(db));
        var error = await Assert.ThrowsAsync<HierarchyConflictException>(() => hierarchy.MoveAsync(
            kind, kind == "tasks" ? "work" : "deliverable", kind == "tasks" ? "d2" : "p2", 0, default));
        Assert.Contains("task", error.Message);
        db.ChangeTracker.Clear();
        Assert.Equal("p1", (await db.Deliverables.FindAsync("deliverable"))!.ProjectId);
        Assert.Equal("deliverable", (await db.TaskDeliverables.SingleAsync()).DeliverableId);
        Assert.Equal("todo", (await db.ProjectBoardTaskPositions.SingleAsync()).ProjectBoardColumnId);
    }

    [Fact]
    public async Task HierarchyMoveReturnsConflictWhenDestinationTypeIsMissing()
    {
        await using var database = await TestDatabase.CreateAsync();
        var db = database.Context;
        await SeedProjectAsync(db);
        db.Projects.Add(new Project { Id = "p2", CustomerId = "customer", Name = "Other" });
        db.Deliverables.Add(new Deliverable { Id = "d2", ProjectId = "p2", Name = "Other" });
        await db.SaveChangesAsync();
        var hierarchy = new ProjectHierarchyService(db, new ProjectBoardService(db, new TaskMoveService(db)), new AssigneeService(db));
        var response = await new ProjectHierarchyController(hierarchy).Move(
            "tasks", "work", new MoveHierarchyItemRequest { ParentId = "d2", Index = 0 }, default);
        var conflict = Assert.IsType<ConflictObjectResult>(response);
        var problem = Assert.IsType<ProblemDetails>(conflict.Value);
        Assert.Equal("PROJECT_ASSIGNMENT_CONFLICT", problem.Extensions["code"]);
        db.ChangeTracker.Clear();
        Assert.Equal("deliverable", (await db.TaskDeliverables.SingleAsync()).DeliverableId);
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task DeliverableTransferPreservesTasksAndUsesDestinationColumn(bool useHierarchy)
    {
        await using var database = await TestDatabase.CreateAsync();
        var db = database.Context;
        await SeedProjectAsync(db);
        db.Projects.Add(new Project { Id = "p2", CustomerId = "customer", Name = "Other" });
        db.ProjectBoardColumns.Add(new ProjectBoardColumn { Id = "p2-todo", ProjectId = "p2", Name = "Todo", MasterColumnName = "ToDo" });
        db.TaskTypeDefinitions.Add(new TaskTypeDefinition { ProjectId = "p2", Name = "task", Color = "#123456", PathJson = "[\"p2-todo\"]" });
        db.TagConfigurations.AddRange(
            new TagConfiguration { ProjectId = "p1", Name = "shared", Color = "#123456" },
            new TagConfiguration { ProjectId = "p2", Name = "shared", Color = "#abcdef" });
        (await db.Tasks.SingleAsync()).Tags = ["shared"];
        await db.SaveChangesAsync();
        var hierarchy = new ProjectHierarchyService(db, new ProjectBoardService(db, new TaskMoveService(db)), new AssigneeService(db));
        if (useHierarchy)
            Assert.True(await hierarchy.MoveAsync("deliverables", "deliverable", "p2", 0, default));
        else
            Assert.NotNull(await hierarchy.SaveDeliverableAsync("deliverable",
                new DeliverableRequest { Name = "Deliverable", ProjectId = "p2", BudgetHours = 0 }, default));
        db.ChangeTracker.Clear();
        Assert.Equal("p2", (await db.Deliverables.FindAsync("deliverable"))!.ProjectId);
        Assert.Equal("p2-todo", (await db.ProjectBoardTaskPositions.SingleAsync()).ProjectBoardColumnId);
        Assert.Equal(new[] { "shared" }, (await db.Tasks.SingleAsync()).Tags);
    }

    private static async Task SeedProjectAsync(PrKanban.Data.PrKanbanContext db)
    {
        db.Customers.Add(new Customer { Id = "customer", Name = "Customer" });
        db.Projects.Add(new Project { Id = "p1", CustomerId = "customer", Name = "Project" });
        db.Deliverables.Add(new Deliverable { Id = "deliverable", ProjectId = "p1", Name = "Deliverable" });
        db.ProjectBoardColumns.AddRange(
            new ProjectBoardColumn { Id = "todo", ProjectId = "p1", Name = "Todo", MasterColumnName = "ToDo" },
            new ProjectBoardColumn { Id = "backlog", ProjectId = "p1", Name = "Backlog", MasterColumnName = "Backlog" },
            new ProjectBoardColumn { Id = "forbidden", ProjectId = "p1", Name = "First", MasterColumnName = "Analysis", SortOrder = 0 },
            new ProjectBoardColumn { Id = "allowed", ProjectId = "p1", Name = "Second", MasterColumnName = "Analysis", SortOrder = 1 });
        db.TaskTypeDefinitions.Add(new TaskTypeDefinition { ProjectId = "p1", Name = "task", Color = "#123456", PathJson = "[\"todo\",\"allowed\"]" });
        var task = NewTask("work", "ToDo", "Doing", 10);
        task.TaskType = "task";
        task.DeliverableAssignment = new TaskDeliverable { TaskId = task.Id, DeliverableId = "deliverable" };
        task.ProjectBoardPosition = new ProjectBoardTaskPosition { TaskId = task.Id, ProjectBoardColumnId = "todo" };
        db.Tasks.Add(task);
        await db.SaveChangesAsync();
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
