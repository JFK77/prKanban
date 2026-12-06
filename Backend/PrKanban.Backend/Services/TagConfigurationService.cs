using System.Text.RegularExpressions;
using Microsoft.EntityFrameworkCore;
using PrKanban.Data;
using PrKanban.Models;
using Task = System.Threading.Tasks.Task;

namespace PrKanban.Services;

public sealed class TagConfigurationService(PrKanbanContext db) : ITagConfigurationService
{
    private static readonly Regex HexColor = new("^#[0-9a-fA-F]{6}$", RegexOptions.CultureInvariant);

    private static bool ValidName(string? name) =>
        !string.IsNullOrWhiteSpace(name) &&
        name.Length <= 100 &&
        name == name.Trim() &&
        !name.Any(char.IsControl);

    private static bool Valid(SaveTagConfigurationRequest? request) =>
        request is not null &&
        ValidName(request.Name) &&
        request.Color is not null &&
        HexColor.IsMatch(request.Color) &&
        request.SortOrder >= 0;

    public async Task<IReadOnlyList<TagConfigurationResponse>> GetAsync(CancellationToken ct)
    {
        return await db.TagConfigurations.AsNoTracking()
            .OrderBy(x => x.SortOrder)
            .ThenBy(x => x.Name)
            .Select(x => new TagConfigurationResponse(x.Name, x.Color, x.SortOrder))
            .ToListAsync(ct);
    }

    public async Task<IReadOnlyList<LegacyTagSourceResponse>> GetLegacySourcesAsync(CancellationToken ct)
    {
        return await db.BoardConfigs.AsNoTracking()
            .Where(x => x.TagsConfigJson != null && x.TagsConfigJson != "")
            .OrderBy(x => x.Id)
            .Select(x => new LegacyTagSourceResponse(x.Id, x.UserId, x.TagsConfigJson!))
            .ToListAsync(ct);
    }

    public async Task<TagConfigurationResult> CreateAsync(SaveTagConfigurationRequest request, CancellationToken ct)
    {
        if (!Valid(request)) return TagConfigurationResult.Invalid;

        var now = DateTime.UtcNow;
        var inserted = await db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO "TagConfigurations" ("Name", "Color", "SortOrder", "CreatedAt", "UpdatedAt")
            VALUES ({request.Name}, {request.Color}, {request.SortOrder}, {now}, {now})
            ON CONFLICT ("Name") DO NOTHING;
            """, ct);
        return inserted == 1 ? TagConfigurationResult.Success : TagConfigurationResult.Duplicate;
    }

    public async Task<TagConfigurationResult> UpdateAsync(
        string name, SaveTagConfigurationRequest request, CancellationToken ct)
    {
        if (!ValidName(name) || !Valid(request)) return TagConfigurationResult.Invalid;

        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        var existing = await db.TagConfigurations.FirstOrDefaultAsync(x => x.Name == name, ct);
        if (existing is null) return TagConfigurationResult.NotFound;

        if (name != request.Name)
        {
            if (await db.TagConfigurations.AnyAsync(x => x.Name == request.Name, ct))
                return TagConfigurationResult.Duplicate;
            if (await IsUsedAsync(name, ct) || await IsUsedAsync(request.Name, ct))
                return TagConfigurationResult.InUse;

            var now = DateTime.UtcNow;
            db.TagConfigurations.Add(new TagConfiguration
            {
                Name = request.Name,
                Color = request.Color,
                SortOrder = request.SortOrder,
                CreatedAt = now,
                UpdatedAt = now
            });
            db.TagConfigurations.Remove(existing);
        }
        else
        {
            existing.Color = request.Color;
            existing.SortOrder = request.SortOrder;
            existing.UpdatedAt = DateTime.UtcNow;
        }

        await db.SaveChangesAsync(ct);
        await transaction.CommitAsync(ct);
        return TagConfigurationResult.Success;
    }

    public async Task<TagConfigurationResult> DeleteAsync(string name, CancellationToken ct)
    {
        if (!ValidName(name)) return TagConfigurationResult.Invalid;

        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        var existing = await db.TagConfigurations.FirstOrDefaultAsync(x => x.Name == name, ct);
        if (existing is null) return TagConfigurationResult.NotFound;
        if (await IsUsedAsync(name, ct)) return TagConfigurationResult.InUse;

        db.TagConfigurations.Remove(existing);
        await db.SaveChangesAsync(ct);
        await transaction.CommitAsync(ct);
        return TagConfigurationResult.Success;
    }

    public async Task<TagConfigurationImportResult> ImportAsync(
        ImportTagConfigurationsRequest request, CancellationToken ct)
    {
        if (request?.Configurations is null ||
            request.Configurations.Count is < 1 or > 500 ||
            request.Configurations.Any(item => !Valid(item)) ||
            request.Configurations.Select(item => item.Name).Distinct(StringComparer.Ordinal).Count() != request.Configurations.Count)
            return new(TagConfigurationResult.Invalid, Array.Empty<string>());

        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        var existing = await db.TagConfigurations.ToDictionaryAsync(x => x.Name, StringComparer.Ordinal, ct);
        var conflicts = request.Configurations
            .Where(item => existing.TryGetValue(item.Name, out var current) &&
                (current.Color != item.Color || current.SortOrder != item.SortOrder))
            .Select(item => item.Name)
            .OrderBy(name => name, StringComparer.Ordinal)
            .ToArray();
        if (conflicts.Length > 0)
            return new(TagConfigurationResult.ImportConflict, conflicts);

        var now = DateTime.UtcNow;
        foreach (var item in request.Configurations)
        {
            if (existing.ContainsKey(item.Name)) continue;
            db.TagConfigurations.Add(new TagConfiguration
            {
                Name = item.Name,
                Color = item.Color,
                SortOrder = item.SortOrder,
                CreatedAt = now,
                UpdatedAt = now
            });
        }

        await db.SaveChangesAsync(ct);
        await transaction.CommitAsync(ct);
        return new(TagConfigurationResult.Success, Array.Empty<string>());
    }

    private async Task<bool> IsUsedAsync(string name, CancellationToken ct)
    {
        var inUse = await db.Database.SqlQuery<int>($"""
            SELECT CASE WHEN EXISTS (
                SELECT 1 FROM "Tasks" AS task
                WHERE (task."Tags" IS NOT NULL AND NOT json_valid(task."Tags"))
                   OR (task."TagsJson" IS NOT NULL AND NOT json_valid(task."TagsJson"))
                   OR EXISTS (
                       SELECT 1 FROM json_each(CASE WHEN json_valid(task."Tags") THEN task."Tags" ELSE '[]' END) AS tag
                       WHERE tag.value = {name})
                   OR EXISTS (
                       SELECT 1 FROM json_each(CASE WHEN json_valid(task."TagsJson") THEN task."TagsJson" ELSE '[]' END) AS tag
                       WHERE tag.value = {name})
            ) THEN 1 ELSE 0 END AS "Value"
            """).SingleAsync(ct);
        return inUse != 0;
    }
}
