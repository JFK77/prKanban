using Microsoft.EntityFrameworkCore;
using PrKanban.Models;
using PrKanban.Services;
using Xunit;
using Task = System.Threading.Tasks.Task;

namespace PrKanban.Backend.Tests;

public sealed class TagConfigurationServiceTests
{
    [Fact]
    public async Task LegacySourcesPreserveRawValues()
    {
        await using var database = await TestDatabase.CreateAsync();
        const string raw = "  {\"tag\":\"ä <script>\", broken}\r\n";
        database.Context.BoardConfigs.Add(new BoardConfig { Id = "legacy", UserId = "user", TagsConfigJson = raw });
        await database.Context.SaveChangesAsync();
        database.Context.ChangeTracker.Clear();

        var source = Assert.Single(await new TagConfigurationService(database.Context).GetLegacySourcesAsync(default));
        Assert.Equal(raw, source.TagsConfigJson);
        Assert.Empty(database.Context.ChangeTracker.Entries());
    }

    [Fact]
    public async Task TagsAreIsolatedByProjectAndInUseChecksOnlyThatProject()
    {
        await using var database = await TestDatabase.CreateAsync();
        await AddProjectsAsync(database);
        var service = new TagConfigurationService(database.Context);
        var first = new SaveTagConfigurationRequest { Name = "Shared", Color = "#123456", SortOrder = 2 };
        var second = new SaveTagConfigurationRequest { Name = "Shared", Color = "#654321", SortOrder = 1 };
        Assert.Equal(TagConfigurationResult.Success, await service.CreateAsync("one", first, default));
        Assert.Equal(TagConfigurationResult.Success, await service.CreateAsync("two", second, default));
        Assert.Equal(TagConfigurationResult.Duplicate, await service.CreateAsync("one", first, default));
        Assert.Equal("#123456", Assert.Single(await service.GetAsync("one", default)).Color);
        Assert.Equal("#654321", Assert.Single(await service.GetAsync("two", default)).Color);

        database.Context.Tasks.Add(new PrKanban.Models.Task
        {
            Id = "task", Title = "Task", UserId = "user", Tags = ["Shared"],
            DeliverableAssignment = new TaskDeliverable { DeliverableId = "deliverable-one" }
        });
        await database.Context.SaveChangesAsync();
        Assert.Equal(TagConfigurationResult.InUse, await service.DeleteAsync("one", "Shared", default));
        Assert.Equal(TagConfigurationResult.InUse, await service.UpdateAsync("one", "Shared",
            new SaveTagConfigurationRequest { Name = "Other", Color = "#123456" }, default));
        Assert.Equal(TagConfigurationResult.Success, await service.DeleteAsync("two", "Shared", default));
        Assert.Equal(new[] { "Shared" }, (await database.Context.Tasks.SingleAsync(x => x.Id == "task")).Tags);
    }

    [Fact]
    public async Task TaskTypesAreScopedAndRejectForeignOrOccupiedColumns()
    {
        await using var database = await TestDatabase.CreateAsync();
        await AddProjectsAsync(database);
        var service = new TaskTypeService(database.Context);
        var one = new SaveTaskTypeRequest { Name = "Bug", Color = "#123456", Path = ["one-todo"] };
        var two = new SaveTaskTypeRequest { Name = "Bug", Color = "#654321", Path = ["two-todo"] };
        Assert.Equal(TaskTypeResult.Success, await service.CreateAsync("one", one, default));
        Assert.Equal(TaskTypeResult.Success, await service.CreateAsync("two", two, default));
        Assert.Equal(TaskTypeResult.Invalid, await service.CreateAsync("one",
            new SaveTaskTypeRequest { Name = "Invalid", Color = "#123456", Path = ["two-todo"] }, default));

        database.Context.Tasks.AddRange(
            new PrKanban.Models.Task
            {
                Id = "task-one", Title = "Task", UserId = "user", TaskType = "Bug",
                DeliverableAssignment = new TaskDeliverable { DeliverableId = "deliverable-one" },
                ProjectBoardPosition = new ProjectBoardTaskPosition { ProjectBoardColumnId = "one-todo" }
            },
            new PrKanban.Models.Task
            {
                Id = "task-two", Title = "Task", UserId = "user", TaskType = "Bug",
                DeliverableAssignment = new TaskDeliverable { DeliverableId = "deliverable-two" },
                ProjectBoardPosition = new ProjectBoardTaskPosition { ProjectBoardColumnId = "two-todo" }
            });
        await database.Context.SaveChangesAsync();
        Assert.Equal(TaskTypeResult.InUse, await service.UpdateAsync("one", "Bug",
            new SaveTaskTypeRequest { Name = "Bug", Color = "#123456", Path = [] }, default));
        Assert.Equal(TaskTypeResult.Success, await service.UpdateAsync("one", "Bug",
            new SaveTaskTypeRequest { Name = "Changed", Color = "#123456", Path = ["one-todo"] }, default));
        Assert.Equal("Changed", (await database.Context.Tasks.AsNoTracking().SingleAsync(x => x.Id == "task-one")).TaskType);
        Assert.Equal("Bug", (await database.Context.Tasks.AsNoTracking().SingleAsync(x => x.Id == "task-two")).TaskType);
        Assert.Equal("Bug", Assert.Single(await service.GetAsync("two", default)).Name);
    }

    private static async Task AddProjectsAsync(TestDatabase database)
    {
        database.Context.Customers.Add(new Customer { Id = "customer", Name = "Customer" });
        database.Context.Projects.AddRange(
            new Project { Id = "one", Name = "One", CustomerId = "customer" },
            new Project { Id = "two", Name = "Two", CustomerId = "customer" });
        database.Context.Deliverables.AddRange(
            new Deliverable { Id = "deliverable-one", Name = "Deliverable", ProjectId = "one" },
            new Deliverable { Id = "deliverable-two", Name = "Deliverable", ProjectId = "two" });
        database.Context.ProjectBoardColumns.AddRange(
            new ProjectBoardColumn { Id = "one-todo", ProjectId = "one", Name = "Todo", MasterColumnName = "ToDo" },
            new ProjectBoardColumn { Id = "two-todo", ProjectId = "two", Name = "Todo", MasterColumnName = "ToDo" });
        await database.Context.SaveChangesAsync();
    }
}
