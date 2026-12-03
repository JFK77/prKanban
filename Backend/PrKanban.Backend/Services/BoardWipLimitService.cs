using Microsoft.EntityFrameworkCore;
using PrKanban.Data;
using PrKanban.Models;

namespace PrKanban.Services;

public sealed class BoardWipLimitService(PrKanbanContext db) : IBoardWipLimitService
{
    public async Task<BoardWipLimitsResponse> GetAsync(CancellationToken ct)
    {
        var limits = await db.BoardWipLimits.AsNoTracking().ToDictionaryAsync(x => x.Key, x => x.Limit, ct);
        return new BoardWipLimitsResponse(limits);
    }

    public async Task<bool> UpdateAsync(UpdateBoardWipLimitRequest request, CancellationToken ct)
    {
        if (request.Limit is <= 0 || request.Lane is not ("All" or "Doing" or "Done"))
            return false;

        string key;
        string? projectColumnId = null;
        if (request.ProjectId is null)
        {
            if (!MasterBoardColumns.IsValid(request.ColumnId) ||
                request.ColumnId == MasterBoardColumns.Backlog || request.Lane == "All")
                return false;
            key = request.Lane == "Doing" ? request.ColumnId : $"{request.ColumnId}:Done";
        }
        else
        {
            var column = await db.ProjectBoardColumns.AsNoTracking().FirstOrDefaultAsync(
                x => x.Id == request.ColumnId && x.ProjectId == request.ProjectId, ct);
            if (column is null || (column.ShowSubLanes ? request.Lane == "All" : request.Lane != "All"))
                return false;
            projectColumnId = request.ColumnId;
            key = $"project:{request.ProjectId}:{request.ColumnId}:{request.Lane}";
        }

        await db.Database.ExecuteSqlInterpolatedAsync($"""
            INSERT INTO "BoardWipLimits" ("Key", "ProjectBoardColumnId", "Limit")
            VALUES ({key}, {projectColumnId}, {request.Limit})
            ON CONFLICT ("Key") DO UPDATE SET "Limit" = excluded."Limit";
            """, ct);
        return true;
    }
}
