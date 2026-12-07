using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using PrKanban.Services;

namespace PrKanban.Controllers;

/// <summary>System users available for task assignment.</summary>
[ApiController]
[Route("api/v1/assignees")]
[Authorize(Roles = "Admin,User")]
public sealed class AssigneesController(IAssigneeService assignees) : ControllerBase
{
    /// <summary>Returns user IDs, display names and activation status.</summary>
    [HttpGet]
    public async Task<ActionResult<IReadOnlyList<AssigneeResponse>>> Get(CancellationToken ct) =>
        Ok(await assignees.GetAsync(ct));
}
