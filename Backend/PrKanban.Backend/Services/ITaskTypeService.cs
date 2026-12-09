using System.ComponentModel.DataAnnotations;

namespace PrKanban.Services;

/// <summary>Project-specific task-type configuration.</summary>
public sealed record TaskTypeResponse(string ProjectId, string Name, string Color, IReadOnlyList<string> Path);

/// <summary>Task-type name, color and permitted workflow columns.</summary>
public sealed record SaveTaskTypeRequest
{
    [Required, MaxLength(100)] public required string Name { get; init; }
    [Required, RegularExpression("^#[0-9a-fA-F]{6}$")] public required string Color { get; init; }
    [Required] public required IReadOnlyList<string> Path { get; init; }
}

public enum TaskTypeResult { Success, Invalid, NotFound, Duplicate, InUse, LastType }

/// <summary>Project-specific task-type persistence and administration.</summary>
public interface ITaskTypeService
{
    Task<IReadOnlyList<TaskTypeResponse>> GetAsync(CancellationToken ct);
    Task<IReadOnlyList<TaskTypeResponse>> GetAsync(string projectId, CancellationToken ct);
    Task<TaskTypeResult> CreateAsync(string projectId, SaveTaskTypeRequest request, CancellationToken ct);
    Task<TaskTypeResult> UpdateAsync(string projectId, string name, SaveTaskTypeRequest request, CancellationToken ct);
    Task<TaskTypeResult> DeleteAsync(string projectId, string name, CancellationToken ct);
}
