using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using PrKanban.Models;
using PrKanban.Services;
using Xunit;
using BoardTask = PrKanban.Models.Task;
using Task = System.Threading.Tasks.Task;

namespace PrKanban.Backend.Tests;

public sealed class LegacyRichTextTests
{
    private const string UnsafeHtml = "<p><strong>Keep</strong><script>alert(1)</script><img src=\"/image\" onerror=\"alert(1)\"></p>";

    [Fact]
    public void TaskResponsesSanitizeLegacyDescriptionsWithoutChangingStoredValues()
    {
        var task = new BoardTask { Description = UnsafeHtml };
        using var json = JsonDocument.Parse(JsonSerializer.Serialize(task));
        var description = json.RootElement.GetProperty("Description").GetString();
        Assert.Contains("<strong>Keep</strong>", description);
        Assert.DoesNotContain("script", description);
        Assert.DoesNotContain("onerror", description);
        Assert.Equal(UnsafeHtml, task.Description);

        task.Description = null;
        using var emptyJson = JsonDocument.Parse(JsonSerializer.Serialize(task));
        Assert.Equal(JsonValueKind.Null, emptyJson.RootElement.GetProperty("Description").ValueKind);
    }

    [Theory]
    [InlineData("<a href=\"javascript:alert(1)\">link</a>", "javascript:")]
    [InlineData("<img src=\"data:text/html,alert(1)\">", "data:text/html")]
    [InlineData("<p onclick=\"alert(1)\">text</p>", "onclick")]
    public void TaskResponsesRemoveUnsafeLegacyUrlsAndHandlers(string unsafeHtml, string forbidden)
    {
        var task = new BoardTask { Description = unsafeHtml };
        using var json = JsonDocument.Parse(JsonSerializer.Serialize(task));
        var description = json.RootElement.GetProperty("Description").GetString();
        Assert.DoesNotContain(forbidden, description, StringComparison.OrdinalIgnoreCase);
        Assert.Equal(unsafeHtml, task.Description);
    }

    [Fact]
    public void TaskResponsesPreserveSupportedLegacyLinks()
    {
        var task = new BoardTask
        {
            Description = "<p><strong>Keep</strong> <a href=\"https://example.test/\">link</a></p>"
        };
        using var json = JsonDocument.Parse(JsonSerializer.Serialize(task));
        var description = json.RootElement.GetProperty("Description").GetString();
        Assert.Contains("<strong>Keep</strong>", description);
        Assert.Contains("href=\"https://example.test/\"", description);
    }

    [Fact]
    public async Task CommentReadsSanitizeLegacyBodiesWithoutChangingTheDatabase()
    {
        await using var database = await TestDatabase.CreateAsync();
        database.Context.Tasks.Add(new BoardTask { Id = "task", Title = "Task", UserId = "user" });
        database.Context.TaskComments.Add(new TaskComment
        {
            Id = "comment", TaskId = "task", UserId = "user", Body = UnsafeHtml
        });
        await database.Context.SaveChangesAsync();
        database.Context.ChangeTracker.Clear();
        var service = new TaskCommentService(database.Context);

        var comments = await service.ListAsync("task", default);
        var single = await service.GetAsync("task", "comment", default);
        Assert.NotNull(comments);
        Assert.NotNull(single);
        foreach (var comment in new[] { Assert.Single(comments), single })
        {
            Assert.Contains("<strong>Keep</strong>", comment.Body);
            Assert.DoesNotContain("script", comment.Body);
            Assert.DoesNotContain("onerror", comment.Body);
        }
        Assert.Equal(UnsafeHtml, (await database.Context.TaskComments.AsNoTracking().SingleAsync()).Body);
    }
}
