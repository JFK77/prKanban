using System.ComponentModel.DataAnnotations;

namespace PrKanban.Services;

/// <summary>Shared WIP limits indexed by board, column and lane.</summary>
public sealed record BoardWipLimitsResponse(IReadOnlyDictionary<string, int?> Limits);

/// <summary>Updates one main-board or project-board WIP limit.</summary>
public sealed record UpdateBoardWipLimitRequest
{
    [MaxLength(256)] public string? ProjectId { get; init; }
    [Required, MaxLength(256)] public required string ColumnId { get; init; }
    [Required, MaxLength(20)] public required string Lane { get; init; }
    [Range(1, int.MaxValue)] public required int? Limit { get; init; }
}

/// <summary>Shared WIP limit persistence.</summary>
public interface IBoardWipLimitService
{
    Task<BoardWipLimitsResponse> GetAsync(CancellationToken ct);
    Task<bool> UpdateAsync(UpdateBoardWipLimitRequest request, CancellationToken ct);
}
