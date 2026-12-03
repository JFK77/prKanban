using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.EntityFrameworkCore;
using PrKanban.Data;
using PrKanban.Models;
using Task = System.Threading.Tasks.Task;

namespace PrKanban.Services;

public sealed class TaskTypeService(PrKanbanContext db) : ITaskTypeService
{
    private static readonly string[] Columns = ["ToDo", "Analysis", "InProgress", "Done"];

    private static bool Valid(SaveTaskTypeRequest item) =>
        item is not null && !string.IsNullOrWhiteSpace(item.Name) && item.Name == item.Name.Trim() &&
        item.Name.Length <= 100 && item.Color is not null && Regex.IsMatch(item.Color, "^#[0-9a-fA-F]{6}$") &&
        item.Path is not null && item.Path.Count >= 2 && item.Path[0] == "ToDo" && item.Path[^1] == "Done" &&
        item.Path.Distinct(StringComparer.Ordinal).Count() == item.Path.Count &&
        item.Path.All(Columns.Contains) &&
        item.Path.SequenceEqual(Columns.Where(item.Path.Contains));

    public async Task<IReadOnlyList<TaskTypeResponse>> GetAsync(CancellationToken ct)
    {
        var types = await db.TaskTypeDefinitions.AsNoTracking().OrderBy(x => x.Name).ToListAsync(ct);
        return types.Select(x => new TaskTypeResponse(
            x.Name, x.Color, JsonSerializer.Deserialize<string[]>(x.PathJson)
                ?? throw new InvalidOperationException("Invalid stored task type workflow."))).ToList();
    }

    public async Task<TaskTypeResult> CreateAsync(SaveTaskTypeRequest request, CancellationToken ct)
    {
        if (!Valid(request)) return TaskTypeResult.Invalid;
        var path = JsonSerializer.Serialize(request.Path);
        var inserted = await db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT OR IGNORE INTO "TaskTypeDefinitions" ("Name", "Color", "PathJson")
            VALUES ({request.Name}, {request.Color}, {path});
            """, ct);
        return inserted == 1 ? TaskTypeResult.Success : TaskTypeResult.Duplicate;
    }

    public async Task<TaskTypeResult> UpdateAsync(string name, SaveTaskTypeRequest request, CancellationToken ct)
    {
        if (!Valid(request)) return TaskTypeResult.Invalid;
        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        var existing = await db.TaskTypeDefinitions.FirstOrDefaultAsync(x => x.Name == name, ct);
        if (existing is null) return TaskTypeResult.NotFound;
        if (name != request.Name)
        {
            if (await db.TaskTypeDefinitions.AnyAsync(x => x.Name == request.Name, ct)) return TaskTypeResult.Duplicate;
            db.TaskTypeDefinitions.Add(new TaskTypeDefinition
            {
                Name = request.Name, Color = request.Color, PathJson = JsonSerializer.Serialize(request.Path)
            });
            await db.Tasks.Where(x => x.TaskType == name)
                .ExecuteUpdateAsync(setters => setters.SetProperty(x => x.TaskType, request.Name), ct);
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

    public async Task<TaskTypeResult> DeleteAsync(string name, CancellationToken ct)
    {
        var deleted = await db.Database.ExecuteSqlInterpolatedAsync($"""
            DELETE FROM "TaskTypeDefinitions"
            WHERE "Name" = {name}
              AND (SELECT COUNT(*) FROM "TaskTypeDefinitions") > 1
              AND NOT EXISTS (SELECT 1 FROM "Tasks" WHERE "TaskType" = {name});
            """, ct);
        if (deleted > 0) return TaskTypeResult.Success;
        if (!await db.TaskTypeDefinitions.AnyAsync(x => x.Name == name, ct)) return TaskTypeResult.NotFound;
        if (await db.Tasks.AnyAsync(x => x.TaskType == name, ct)) return TaskTypeResult.InUse;
        return TaskTypeResult.LastType;
    }

    public async Task<TaskTypeResult> ImportAsync(ImportTaskTypesRequest request, CancellationToken ct)
    {
        if (request.Types is null || request.Types.Count == 0 || request.Types.Any(x => !Valid(x)) ||
            request.Types.Select(x => x.Name).Distinct(StringComparer.Ordinal).Count() != request.Types.Count)
            return TaskTypeResult.Invalid;
        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        foreach (var item in request.Types)
        {
            var path = JsonSerializer.Serialize(item.Path);
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO "TaskTypeDefinitions" ("Name", "Color", "PathJson")
                VALUES ({item.Name}, {item.Color}, {path})
                ON CONFLICT ("Name") DO UPDATE SET "Color" = excluded."Color", "PathJson" = excluded."PathJson";
                """, ct);
        }
        await transaction.CommitAsync(ct);
        return TaskTypeResult.Success;
    }
}
