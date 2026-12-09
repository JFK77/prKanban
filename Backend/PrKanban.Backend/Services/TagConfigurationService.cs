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
        !string.IsNullOrWhiteSpace(name) && name.Length <= 100 &&
        name == name.Trim() && !name.Any(char.IsControl);

    private static bool Valid(SaveTagConfigurationRequest? request) =>
        request is not null && ValidName(request.Name) &&
        request.Color is not null && HexColor.IsMatch(request.Color) && request.SortOrder >= 0;

    public Task<IReadOnlyList<TagConfigurationResponse>> GetAsync(CancellationToken ct) => GetCoreAsync(null, ct);

    public Task<IReadOnlyList<TagConfigurationResponse>> GetAsync(string projectId, CancellationToken ct) =>
        GetCoreAsync(projectId, ct);

    private async Task<IReadOnlyList<TagConfigurationResponse>> GetCoreAsync(string? projectId, CancellationToken ct)
    {
        var query = db.TagConfigurations.AsNoTracking();
        if (projectId is not null) query = query.Where(x => x.ProjectId == projectId);
        return await query.OrderBy(x => x.ProjectId).ThenBy(x => x.SortOrder).ThenBy(x => x.Name)
            .Select(x => new TagConfigurationResponse(x.ProjectId, x.Name, x.Color, x.SortOrder))
            .ToListAsync(ct);
    }

    public async Task<IReadOnlyList<LegacyTagSourceResponse>> GetLegacySourcesAsync(CancellationToken ct) =>
        await db.BoardConfigs.AsNoTracking()
            .Where(x => x.TagsConfigJson != null && x.TagsConfigJson != "")
            .OrderBy(x => x.Id)
            .Select(x => new LegacyTagSourceResponse(x.Id, x.UserId, x.TagsConfigJson!))
            .ToListAsync(ct);

    public async Task<TagConfigurationResult> CreateAsync(
        string projectId, SaveTagConfigurationRequest request, CancellationToken ct)
    {
        if (!Valid(request)) return TagConfigurationResult.Invalid;
        if (!await db.Projects.AnyAsync(x => x.Id == projectId, ct)) return TagConfigurationResult.NotFound;
        var now = DateTime.UtcNow;
        var inserted = await db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO "TagConfigurations" ("ProjectId", "Name", "Color", "SortOrder", "CreatedAt", "UpdatedAt")
            VALUES ({projectId}, {request.Name}, {request.Color}, {request.SortOrder}, {now}, {now})
            ON CONFLICT ("ProjectId", "Name") DO NOTHING;
            """, ct);
        return inserted == 1 ? TagConfigurationResult.Success : TagConfigurationResult.Duplicate;
    }

    public async Task<TagConfigurationResult> UpdateAsync(
        string projectId, string name, SaveTagConfigurationRequest request, CancellationToken ct)
    {
        if (!ValidName(name) || !Valid(request)) return TagConfigurationResult.Invalid;
        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        var existing = await db.TagConfigurations.FirstOrDefaultAsync(
            x => x.ProjectId == projectId && x.Name == name, ct);
        if (existing is null) return TagConfigurationResult.NotFound;
        if (name != request.Name)
        {
            if (await db.TagConfigurations.AnyAsync(x => x.ProjectId == projectId && x.Name == request.Name, ct))
                return TagConfigurationResult.Duplicate;
            if (await IsUsedAsync(projectId, name, ct) || await IsUsedAsync(projectId, request.Name, ct))
                return TagConfigurationResult.InUse;
            db.TagConfigurations.Add(new TagConfiguration
            {
                ProjectId = projectId, Name = request.Name, Color = request.Color,
                SortOrder = request.SortOrder, CreatedAt = existing.CreatedAt, UpdatedAt = DateTime.UtcNow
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

    public async Task<TagConfigurationResult> DeleteAsync(string projectId, string name, CancellationToken ct)
    {
        if (!ValidName(name)) return TagConfigurationResult.Invalid;
        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        var existing = await db.TagConfigurations.FirstOrDefaultAsync(
            x => x.ProjectId == projectId && x.Name == name, ct);
        if (existing is null) return TagConfigurationResult.NotFound;
        if (await IsUsedAsync(projectId, name, ct)) return TagConfigurationResult.InUse;
        db.TagConfigurations.Remove(existing);
        await db.SaveChangesAsync(ct);
        await transaction.CommitAsync(ct);
        return TagConfigurationResult.Success;
    }

    private async Task<bool> IsUsedAsync(string projectId, string name, CancellationToken ct)
    {
        var inUse = await db.Database.SqlQuery<int>($"""
            SELECT CASE WHEN EXISTS (
                SELECT 1 FROM "Tasks" AS task
                JOIN "TaskDeliverables" td ON td."TaskId" = task."Id"
                JOIN "Deliverables" d ON d."Id" = td."DeliverableId"
                WHERE d."ProjectId" = {projectId} AND (
                    (task."Tags" IS NOT NULL AND NOT json_valid(task."Tags"))
                    OR (task."TagsJson" IS NOT NULL AND NOT json_valid(task."TagsJson"))
                    OR EXISTS (
                        SELECT 1 FROM json_each(CASE WHEN json_valid(task."Tags") THEN task."Tags" ELSE '[]' END) AS tag
                        WHERE tag.value = {name})
                    OR EXISTS (
                        SELECT 1 FROM json_each(CASE WHEN json_valid(task."TagsJson") THEN task."TagsJson" ELSE '[]' END) AS tag
                        WHERE tag.value = {name}))
            ) THEN 1 ELSE 0 END AS "Value"
            """).SingleAsync(ct);
        return inUse != 0;
    }
}
