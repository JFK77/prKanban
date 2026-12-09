using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.EntityFrameworkCore;
using PrKanban.Data;
using PrKanban.Models;
using Task = System.Threading.Tasks.Task;

namespace PrKanban.Services;

public sealed class TaskTypeService(PrKanbanContext db) : ITaskTypeService
{
    private static bool Valid(SaveTaskTypeRequest? item) =>
        item is not null && !string.IsNullOrWhiteSpace(item.Name) && item.Name == item.Name.Trim() &&
        item.Name.Length <= 100 && !item.Name.Any(char.IsControl) &&
        item.Color is not null && Regex.IsMatch(item.Color, "^#[0-9a-fA-F]{6}$") &&
        item.Path is not null && item.Path.All(id => !string.IsNullOrWhiteSpace(id)) &&
        item.Path.Distinct(StringComparer.Ordinal).Count() == item.Path.Count;

    private async Task<bool> ValidPathAsync(string projectId, IReadOnlyList<string> path, CancellationToken ct) =>
        await db.ProjectBoardColumns.CountAsync(x => x.ProjectId == projectId && path.Contains(x.Id), ct) == path.Count;

    public Task<IReadOnlyList<TaskTypeResponse>> GetAsync(CancellationToken ct) => GetCoreAsync(null, ct);

    public Task<IReadOnlyList<TaskTypeResponse>> GetAsync(string projectId, CancellationToken ct) =>
        GetCoreAsync(projectId, ct);

    private async Task<IReadOnlyList<TaskTypeResponse>> GetCoreAsync(string? projectId, CancellationToken ct)
    {
        var query = db.TaskTypeDefinitions.AsNoTracking();
        if (projectId is not null) query = query.Where(x => x.ProjectId == projectId);
        var types = await query.OrderBy(x => x.ProjectId).ThenBy(x => x.Name).ToListAsync(ct);
        return types.Select(x => new TaskTypeResponse(
            x.ProjectId, x.Name, x.Color, JsonSerializer.Deserialize<string[]>(x.PathJson)
                ?? throw new InvalidOperationException("Invalid stored task type workflow."))).ToList();
    }

    public async Task<TaskTypeResult> CreateAsync(string projectId, SaveTaskTypeRequest request, CancellationToken ct)
    {
        if (!Valid(request)) return TaskTypeResult.Invalid;
        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        if (!await db.Projects.AnyAsync(x => x.Id == projectId, ct)) return TaskTypeResult.NotFound;
        if (!await ValidPathAsync(projectId, request.Path, ct)) return TaskTypeResult.Invalid;
        var path = JsonSerializer.Serialize(request.Path);
        var inserted = await db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO "TaskTypeDefinitions" ("ProjectId", "Name", "Color", "PathJson")
            VALUES ({projectId}, {request.Name}, {request.Color}, {path})
            ON CONFLICT ("ProjectId", "Name") DO NOTHING;
            """, ct);
        await transaction.CommitAsync(ct);
        return inserted == 1 ? TaskTypeResult.Success : TaskTypeResult.Duplicate;
    }

    public async Task<TaskTypeResult> UpdateAsync(
        string projectId, string name, SaveTaskTypeRequest request, CancellationToken ct)
    {
        if (!Valid(request)) return TaskTypeResult.Invalid;
        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        if (!await ValidPathAsync(projectId, request.Path, ct)) return TaskTypeResult.Invalid;
        var existing = await db.TaskTypeDefinitions.FirstOrDefaultAsync(
            x => x.ProjectId == projectId && x.Name == name, ct);
        if (existing is null) return TaskTypeResult.NotFound;
        if (name != request.Name &&
            await db.TaskTypeDefinitions.AnyAsync(x => x.ProjectId == projectId && x.Name == request.Name, ct))
            return TaskTypeResult.Duplicate;

        var tasks = db.Tasks.Where(x => x.TaskType == name &&
            x.DeliverableAssignment != null && x.DeliverableAssignment.Deliverable.ProjectId == projectId);
        var occupiedColumns = await tasks.Where(x => x.ProjectBoardPosition != null)
            .Select(x => new
            {
                x.ProjectBoardPosition!.ProjectBoardColumnId,
                x.ProjectBoardPosition.Column!.MasterColumnName
            }).Distinct().ToListAsync(ct);
        if (occupiedColumns.Any(x => x.MasterColumnName != MasterBoardColumns.Backlog &&
            !request.Path.Contains(x.ProjectBoardColumnId)))
            return TaskTypeResult.InUse;

        if (name != request.Name)
        {
            db.TaskTypeDefinitions.Add(new TaskTypeDefinition
            {
                ProjectId = projectId, Name = request.Name, Color = request.Color,
                PathJson = JsonSerializer.Serialize(request.Path)
            });
            await tasks.ExecuteUpdateAsync(setters => setters.SetProperty(x => x.TaskType, request.Name), ct);
            db.TaskTypeDefinitions.Remove(existing);
        }
        else
        {
            existing.Color = request.Color;
            existing.PathJson = JsonSerializer.Serialize(request.Path);
        }
        await db.SaveChangesAsync(ct);
        await transaction.CommitAsync(ct);
        return TaskTypeResult.Success;
    }

    public async Task<TaskTypeResult> DeleteAsync(string projectId, string name, CancellationToken ct)
    {
        var deleted = await db.Database.ExecuteSqlInterpolatedAsync($"""
            DELETE FROM "TaskTypeDefinitions"
            WHERE "ProjectId" = {projectId} AND "Name" = {name}
              AND (SELECT COUNT(*) FROM "TaskTypeDefinitions" WHERE "ProjectId" = {projectId}) > 1
              AND NOT EXISTS (
                  SELECT 1 FROM "Tasks" t
                  JOIN "TaskDeliverables" td ON td."TaskId" = t."Id"
                  JOIN "Deliverables" d ON d."Id" = td."DeliverableId"
                  WHERE d."ProjectId" = {projectId} AND t."TaskType" = {name});
            """, ct);
        if (deleted > 0) return TaskTypeResult.Success;
        if (!await db.TaskTypeDefinitions.AnyAsync(x => x.ProjectId == projectId && x.Name == name, ct))
            return TaskTypeResult.NotFound;
        if (await db.Tasks.AnyAsync(x => x.TaskType == name && x.DeliverableAssignment != null &&
            x.DeliverableAssignment.Deliverable.ProjectId == projectId, ct)) return TaskTypeResult.InUse;
        return TaskTypeResult.LastType;
    }
}
