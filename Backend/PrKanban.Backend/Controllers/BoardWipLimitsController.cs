using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using PrKanban.Services;

namespace PrKanban.Controllers;

/// <summary>Shared main-board and project-board WIP limits.</summary>
[ApiController]
[Route("api/v1/board-wip-limits")]
[Authorize(Roles = "Admin,User")]
public sealed class BoardWipLimitsController(IBoardWipLimitService limits) : ControllerBase
{
    /// <summary>Gets the shared WIP limits for all boards.</summary>
    [HttpGet]
    public async Task<ActionResult<BoardWipLimitsResponse>> Get(CancellationToken ct) =>
        Ok(await limits.GetAsync(ct));

    /// <summary>Updates or clears one board-column WIP limit.</summary>
    [HttpPut]
    public async Task<IActionResult> Update(UpdateBoardWipLimitRequest request, CancellationToken ct)
    {
        if (!await limits.UpdateAsync(request, ct))
            return BadRequest(new ProblemDetails { Status = 400, Title = "Invalid board, column, lane or WIP limit." });
        return Ok();
    }
}
