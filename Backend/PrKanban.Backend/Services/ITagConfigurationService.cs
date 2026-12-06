using System.ComponentModel.DataAnnotations;

namespace PrKanban.Services;

/// <summary>A shared tag definition returned to board clients.</summary>
public sealed record TagConfigurationResponse(string Name, string Color, int SortOrder);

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

/// <summary>Tag definitions explicitly selected by an administrator for import.</summary>
public sealed record ImportTagConfigurationsRequest
{
    [Required, MinLength(1), MaxLength(500)]
    public required IReadOnlyList<SaveTagConfigurationRequest> Configurations { get; init; }
}

public enum TagConfigurationResult
{
    Success,
    Invalid,
    NotFound,
    Duplicate,
    InUse,
    ImportConflict
}

/// <summary>Result of an import, including definitions that conflict with shared values.</summary>
public sealed record TagConfigurationImportResult(
    TagConfigurationResult Result,
    IReadOnlyList<string> ConflictingNames);

/// <summary>Shared tag configuration persistence and administration.</summary>
public interface ITagConfigurationService
{
    Task<IReadOnlyList<TagConfigurationResponse>> GetAsync(CancellationToken ct);
    Task<IReadOnlyList<LegacyTagSourceResponse>> GetLegacySourcesAsync(CancellationToken ct);
    Task<TagConfigurationResult> CreateAsync(SaveTagConfigurationRequest request, CancellationToken ct);
    Task<TagConfigurationResult> UpdateAsync(string name, SaveTagConfigurationRequest request, CancellationToken ct);
    Task<TagConfigurationResult> DeleteAsync(string name, CancellationToken ct);
    Task<TagConfigurationImportResult> ImportAsync(ImportTagConfigurationsRequest request, CancellationToken ct);
}
