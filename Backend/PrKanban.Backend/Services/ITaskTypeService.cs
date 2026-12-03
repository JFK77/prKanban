using System.ComponentModel.DataAnnotations;

namespace PrKanban.Services;

/// <summary>Shared task-type configuration.</summary>
public sealed record TaskTypeResponse(string Name, string Color, IReadOnlyList<string> Path);

/// <summary>Task-type name, color and permitted workflow columns.</summary>
public sealed record SaveTaskTypeRequest
{
    [Required, MaxLength(100)] public required string Name { get; init; }
    [Required, RegularExpression("^#[0-9a-fA-F]{6}$")] public required string Color { get; init; }
    [Required] public required IReadOnlyList<string> Path { get; init; }
}

/// <summary>Browser-local task types explicitly selected for import.</summary>
public sealed record ImportTaskTypesRequest
{
    [Required] public required IReadOnlyList<SaveTaskTypeRequest> Types { get; init; }
}

public enum TaskTypeResult { Success, Invalid, NotFound, Duplicate, InUse, LastType }

/// <summary>Shared task-type persistence and administration.</summary>
public interface ITaskTypeService
{
    Task<IReadOnlyList<TaskTypeResponse>> GetAsync(CancellationToken ct);
    Task<TaskTypeResult> CreateAsync(SaveTaskTypeRequest request, CancellationToken ct);
    Task<TaskTypeResult> UpdateAsync(string name, SaveTaskTypeRequest request, CancellationToken ct);
    Task<TaskTypeResult> DeleteAsync(string name, CancellationToken ct);
    Task<TaskTypeResult> ImportAsync(ImportTaskTypesRequest request, CancellationToken ct);
}
