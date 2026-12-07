namespace PrKanban.Services;

/// <summary>A system user available for task assignment.</summary>
public sealed record AssigneeResponse(string Id, string Name, bool Active);

/// <summary>Provides assignable users and validates assignment changes.</summary>
public interface IAssigneeService
{
    Task<IReadOnlyList<AssigneeResponse>> GetAsync(CancellationToken ct);
    Task<bool> IsValidAsync(string? userId, string? currentUserId, CancellationToken ct);
}
