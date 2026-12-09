using System.ComponentModel.DataAnnotations;

namespace PrKanban.Services;

/// <summary>A project tag definition returned to board clients.</summary>
public sealed record TagConfigurationResponse(string ProjectId, string Name, string Color, int SortOrder);

/// <summary>A historical board configuration's unmodified tag configuration source.</summary>
public sealed record LegacyTagSourceResponse(string ConfigId, string UserId, string TagsConfigJson);

/// <summary>A validated tag name, color and display order.</summary>
public sealed record SaveTagConfigurationRequest
{
    [Required, StringLength(100)]
    public required string Name { get; init; }

    [Required, RegularExpression("^#[0-9a-fA-F]{6}$")]
    public required string Color { get; init; }

    [Range(0, int.MaxValue)]
    public int SortOrder { get; init; }
}

public enum TagConfigurationResult
{
    Success,
    Invalid,
    NotFound,
    Duplicate,
    InUse
}

/// <summary>Project tag configuration persistence and administration.</summary>
public interface ITagConfigurationService
{
    Task<IReadOnlyList<TagConfigurationResponse>> GetAsync(CancellationToken ct);
    Task<IReadOnlyList<TagConfigurationResponse>> GetAsync(string projectId, CancellationToken ct);
    Task<IReadOnlyList<LegacyTagSourceResponse>> GetLegacySourcesAsync(CancellationToken ct);
    Task<TagConfigurationResult> CreateAsync(string projectId, SaveTagConfigurationRequest request, CancellationToken ct);
    Task<TagConfigurationResult> UpdateAsync(string projectId, string name, SaveTagConfigurationRequest request, CancellationToken ct);
    Task<TagConfigurationResult> DeleteAsync(string projectId, string name, CancellationToken ct);
}
