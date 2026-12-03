using System.ComponentModel.DataAnnotations;

namespace PrKanban.Services;

/// <summary>Comment text formatted like a task description.</summary>
public sealed record SaveTaskCommentRequest
{
    [Required, MaxLength(200000)]
    public required string Body { get; init; }
}

/// <summary>A task comment with its original author and timestamps.</summary>
public sealed record TaskCommentResponse(
    string Id, string TaskId, string UserId, string Author, string Body,
    DateTimeOffset CreatedAt, DateTimeOffset UpdatedAt);

public enum TaskCommentStatus { Success, NotFound, Invalid }

public sealed record TaskCommentResult(TaskCommentStatus Status, TaskCommentResponse? Comment = null);

public interface ITaskCommentService
{
    Task<IReadOnlyList<TaskCommentResponse>?> ListAsync(string taskId, CancellationToken ct);
    Task<TaskCommentResponse?> GetAsync(string taskId, string id, CancellationToken ct);
    Task<TaskCommentResult> CreateAsync(string taskId, string userId, SaveTaskCommentRequest request, CancellationToken ct);
    Task<TaskCommentResult> UpdateAsync(string taskId, string id, SaveTaskCommentRequest request, CancellationToken ct);
    Task<bool> DeleteAsync(string taskId, string id, CancellationToken ct);
}
