using Microsoft.EntityFrameworkCore;
using PrKanban.Services;
using Xunit;
using Task = System.Threading.Tasks.Task;

namespace PrKanban.Backend.Tests;

public sealed class TagConfigurationServiceTests
{
    [Fact]
    public async Task LegacySourcesPreserveRawValuesAndDoNotChangeStoredData()
    {
        await using var database = await TestDatabase.CreateAsync();
        database.Context.Users.AddRange(
            Enumerable.Range(1, 5).Select(i => new PrKanban.Models.ApplicationUser
            {
                Id = $"user-{i}", UserName = $"user-{i}"
            }));
        const string raw = "  {\"tag\":\"ä <script>\", broken}\r\n";
        database.Context.BoardConfigs.AddRange(
            new PrKanban.Models.BoardConfig { Id = "z", UserId = "user", TagsConfigJson = raw },
            new PrKanban.Models.BoardConfig { Id = "b", UserId = "user-1", TagsConfigJson = "{}" },
            new PrKanban.Models.BoardConfig { Id = "a", UserId = "user-2", TagsConfigJson = " \t" },
            new PrKanban.Models.BoardConfig { Id = "empty", UserId = "user-3", TagsConfigJson = "" },
            new PrKanban.Models.BoardConfig { Id = "null", UserId = "user-4", TagsConfigJson = null },
            new PrKanban.Models.BoardConfig { Id = "c", UserId = "user-5", TagsConfigJson = "[]" });
        database.Context.TagConfigurations.Add(new PrKanban.Models.TagConfiguration
        {
            Name = "Existing", Color = "#123456", SortOrder = 7
        });
        await database.Context.SaveChangesAsync();
        database.Context.ChangeTracker.Clear();
        var before = await database.Context.BoardConfigs.AsNoTracking().OrderBy(x => x.Id)
            .Select(x => new { x.Id, x.UserId, x.TagsConfigJson, x.Theme, x.UpdatedAt }).ToListAsync();

        var sources = await new TagConfigurationService(database.Context).GetLegacySourcesAsync(default);

        Assert.Equal(new[]
        {
            new LegacyTagSourceResponse("a", "user-2", " \t"),
            new LegacyTagSourceResponse("b", "user-1", "{}"),
            new LegacyTagSourceResponse("c", "user-5", "[]"),
            new LegacyTagSourceResponse("z", "user", raw)
        }, sources);
        Assert.Empty(database.Context.ChangeTracker.Entries());
        var after = await database.Context.BoardConfigs.AsNoTracking().OrderBy(x => x.Id)
            .Select(x => new { x.Id, x.UserId, x.TagsConfigJson, x.Theme, x.UpdatedAt }).ToListAsync();
        Assert.Equal(before, after);
        var shared = Assert.Single(await database.Context.TagConfigurations.AsNoTracking().ToListAsync());
        Assert.Equal(("Existing", "#123456", 7), (shared.Name, shared.Color, shared.SortOrder));
    }

    [Fact]
    public async Task CreateValidatesAndListsDefinitionsByOrder()
    {
        await using var database = await TestDatabase.CreateAsync();
        var service = new TagConfigurationService(database.Context);

        Assert.Equal(TagConfigurationResult.Invalid, await service.CreateAsync(
            new SaveTagConfigurationRequest { Name = " ", Color = "#123456" }, default));
        Assert.Equal(TagConfigurationResult.Invalid, await service.CreateAsync(
            new SaveTagConfigurationRequest { Name = "bad", Color = "red" }, default));
        Assert.Equal(TagConfigurationResult.Success, await service.CreateAsync(
            new SaveTagConfigurationRequest { Name = "Later", Color = "#ABCDEF", SortOrder = 20 }, default));
        Assert.Equal(TagConfigurationResult.Success, await service.CreateAsync(
            new SaveTagConfigurationRequest { Name = "Earlier", Color = "#123456", SortOrder = 10 }, default));
        Assert.Equal(TagConfigurationResult.Duplicate, await service.CreateAsync(
            new SaveTagConfigurationRequest { Name = "Earlier", Color = "#654321" }, default));

        var tags = await service.GetAsync(default);
        Assert.Equal(new[] { "Earlier", "Later" }, tags.Select(tag => tag.Name));
    }

    [Fact]
    public async Task RenameAndDeleteRefuseInUseTagsWithoutChangingTaskAssignments()
    {
        await using var database = await TestDatabase.CreateAsync();
        database.Context.Tasks.Add(new PrKanban.Models.Task
        {
            Id = "task", Title = "Task", UserId = "user", Tags = ["Used", "Unknown"]
        });
        database.Context.TagConfigurations.Add(new PrKanban.Models.TagConfiguration
        {
            Name = "Used", Color = "#123456"
        });
        database.Context.TagConfigurations.Add(new PrKanban.Models.TagConfiguration
        {
            Name = "LegacyOnly", Color = "#654321"
        });
        await database.Context.SaveChangesAsync();
        const string legacyTags = """["LegacyOnly"]""";
        await database.Context.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO "Tasks" ("Id", "Title", "Tags", "TagsJson", "ColumnName", "IsArchived",
                "UserId", "CreatedAt", "UpdatedAt")
            VALUES ('legacy-task', 'Legacy task', {legacyTags}, NULL, 'ToDo', 0,
                'user', '2026-01-01', '2026-01-01')
            """);
        var service = new TagConfigurationService(database.Context);

        Assert.Equal(TagConfigurationResult.InUse, await service.UpdateAsync("Used",
            new SaveTagConfigurationRequest { Name = "Renamed", Color = "#654321" }, default));
        Assert.Equal(TagConfigurationResult.InUse, await service.DeleteAsync("Used", default));
        Assert.Equal(TagConfigurationResult.InUse, await service.UpdateAsync("LegacyOnly",
            new SaveTagConfigurationRequest { Name = "Legacy renamed", Color = "#654321" }, default));
        Assert.Equal(TagConfigurationResult.InUse, await service.DeleteAsync("LegacyOnly", default));
        Assert.Equal(TagConfigurationResult.Success, await service.UpdateAsync("Used",
            new SaveTagConfigurationRequest { Name = "Used", Color = "#654321" }, default));

        database.Context.ChangeTracker.Clear();
        Assert.Equal(new[] { "Used", "Unknown" },
            (await database.Context.Tasks.SingleAsync(task => task.Id == "task")).Tags);
        Assert.Equal("""["LegacyOnly"]""", await database.Context.Database
            .SqlQuery<string>($"""SELECT "Tags" AS "Value" FROM "Tasks" WHERE "Id" = 'legacy-task'""")
            .SingleAsync());
        Assert.Equal("#654321", (await database.Context.TagConfigurations.SingleAsync(tag => tag.Name == "Used")).Color);
    }

    [Fact]
    public async Task ImportAbortsAllConflictsIsIdempotentAndPreservesUnrelatedDefinitions()
    {
        await using var database = await TestDatabase.CreateAsync();
        database.Context.TagConfigurations.AddRange(
            new PrKanban.Models.TagConfiguration { Name = "Shared", Color = "#111111", SortOrder = 1 },
            new PrKanban.Models.TagConfiguration { Name = "Keep", Color = "#222222", SortOrder = 2 });
        await database.Context.SaveChangesAsync();
        var service = new TagConfigurationService(database.Context);

        var conflicting = await service.ImportAsync(new ImportTagConfigurationsRequest
        {
            Configurations =
            [
                new SaveTagConfigurationRequest { Name = "New", Color = "#333333" },
                new SaveTagConfigurationRequest { Name = "Shared", Color = "#FFFFFF", SortOrder = 1 }
            ]
        }, default);
        Assert.Equal(TagConfigurationResult.ImportConflict, conflicting.Result);
        Assert.Equal(new[] { "Shared" }, conflicting.ConflictingNames);
        Assert.DoesNotContain(await database.Context.TagConfigurations.ToListAsync(), tag => tag.Name == "New");
        Assert.Equal("#111111", (await database.Context.TagConfigurations.SingleAsync(tag => tag.Name == "Shared")).Color);

        var import = new ImportTagConfigurationsRequest
        {
            Configurations =
            [
                new SaveTagConfigurationRequest { Name = "Shared", Color = "#111111", SortOrder = 1 },
                new SaveTagConfigurationRequest { Name = "New", Color = "#333333", SortOrder = 3 }
            ]
        };
        Assert.Equal(TagConfigurationResult.Success, (await service.ImportAsync(import, default)).Result);
        Assert.Equal(TagConfigurationResult.Success, (await service.ImportAsync(import, default)).Result);
        Assert.Equal(new[] { "Keep", "New", "Shared" },
            (await service.GetAsync(default)).Select(tag => tag.Name).OrderBy(name => name, StringComparer.Ordinal));
        Assert.Equal("#222222", (await database.Context.TagConfigurations.SingleAsync(tag => tag.Name == "Keep")).Color);
        Assert.Equal("#111111", (await database.Context.TagConfigurations.SingleAsync(tag => tag.Name == "Shared")).Color);
    }
}
