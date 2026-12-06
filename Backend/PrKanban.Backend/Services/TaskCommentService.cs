using AngleSharp.Html.Parser;
using Microsoft.EntityFrameworkCore;
using PrKanban.Data;
using PrKanban.Models;
using Task = System.Threading.Tasks.Task;

namespace PrKanban.Services;

public sealed class TaskCommentService(PrKanbanContext db) : ITaskCommentService
{
    private static string? SanitizeBody(string body)
    {
        var sanitized = TaskDescriptionSanitizer.Sanitize(body);
        var document = new HtmlParser().ParseDocument(sanitized);
        return string.IsNullOrWhiteSpace(document.Body?.TextContent?.Replace('\u00a0', ' ')) &&
               document.QuerySelector("img[src]") is null ? null : sanitized;
    }

    private static TaskCommentResponse Map(TaskComment comment) => new(
        comment.Id, comment.TaskId, comment.UserId,
        string.IsNullOrWhiteSpace(comment.User.FullName) ? comment.User.UserName ?? "User" : comment.User.FullName,
        TaskDescriptionSanitizer.Sanitize(comment.Body),
        new DateTimeOffset(DateTime.SpecifyKind(comment.CreatedAt, DateTimeKind.Utc)),
        new DateTimeOffset(DateTime.SpecifyKind(comment.UpdatedAt, DateTimeKind.Utc)));

    public async Task<IReadOnlyList<TaskCommentResponse>?> ListAsync(string taskId, CancellationToken ct)
    {
        if (!await db.Tasks.AnyAsync(task => task.Id == taskId, ct)) return null;
        var comments = await db.TaskComments.AsNoTracking().Include(comment => comment.User)
            .Where(comment => comment.TaskId == taskId)
            .OrderByDescending(comment => comment.CreatedAt).ThenByDescending(comment => comment.Id)
            .ToListAsync(ct);
        return comments.Select(Map).ToList();
    }

    public async Task<TaskCommentResponse?> GetAsync(string taskId, string id, CancellationToken ct)
    {
        var comment = await db.TaskComments.AsNoTracking().Include(item => item.User)
            .SingleOrDefaultAsync(item => item.TaskId == taskId && item.Id == id, ct);
        return comment is null ? null : Map(comment);
    }

    public async Task<TaskCommentResult> CreateAsync(string taskId, string userId, SaveTaskCommentRequest request, CancellationToken ct)
    {
        var body = SanitizeBody(request.Body);
        if (body is null) return new(TaskCommentStatus.Invalid);
        if (!await db.Tasks.AnyAsync(task => task.Id == taskId, ct)) return new(TaskCommentStatus.NotFound);
        var now = DateTime.UtcNow;
        var comment = new TaskComment { TaskId = taskId, UserId = userId, Body = body, CreatedAt = now, UpdatedAt = now };
        db.TaskComments.Add(comment);
        await db.SaveChangesAsync(ct);
        return new(TaskCommentStatus.Success, await GetAsync(taskId, comment.Id, ct));
    }

    public async Task<TaskCommentResult> UpdateAsync(string taskId, string id, SaveTaskCommentRequest request, CancellationToken ct)
    {
        var body = SanitizeBody(request.Body);
        if (body is null) return new(TaskCommentStatus.Invalid);
        var comment = await db.TaskComments.SingleOrDefaultAsync(item => item.TaskId == taskId && item.Id == id, ct);
        if (comment is null) return new(TaskCommentStatus.NotFound);
        comment.Body = body;
        comment.UpdatedAt = DateTime.UtcNow;
        await db.SaveChangesAsync(ct);
        return new(TaskCommentStatus.Success, await GetAsync(taskId, id, ct));
    }

    public async Task<bool> DeleteAsync(string taskId, string id, CancellationToken ct)
    {
        var comment = await db.TaskComments.SingleOrDefaultAsync(item => item.TaskId == taskId && item.Id == id, ct);
        if (comment is null) return false;
        db.TaskComments.Remove(comment);
        await db.SaveChangesAsync(ct);
        return true;
    }
}
