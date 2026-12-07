using Microsoft.EntityFrameworkCore;
using PrKanban.Data;

namespace PrKanban.Services;

public sealed class AssigneeService(PrKanbanContext db) : IAssigneeService
{
    public async Task<IReadOnlyList<AssigneeResponse>> GetAsync(CancellationToken ct) =>
        await db.Users.AsNoTracking()
            .OrderBy(user => user.FullName).ThenBy(user => user.Id)
            .Select(user => new AssigneeResponse(
                user.Id,
                string.IsNullOrWhiteSpace(user.FullName) ? user.Id : user.FullName,
                !db.UserClaims.Any(claim => claim.UserId == user.Id &&
                    claim.ClaimType == AccountStatus.DisabledClaimType && claim.ClaimValue == "true")))
            .ToListAsync(ct);

    public async Task<bool> IsValidAsync(string? userId, string? currentUserId, CancellationToken ct)
    {
        if (userId is null) return true;
        if (string.IsNullOrWhiteSpace(userId)) return false;
        return await db.Users.AnyAsync(user => user.Id == userId &&
            (user.Id == currentUserId || !db.UserClaims.Any(claim => claim.UserId == user.Id &&
                claim.ClaimType == AccountStatus.DisabledClaimType && claim.ClaimValue == "true")), ct);
    }
}
