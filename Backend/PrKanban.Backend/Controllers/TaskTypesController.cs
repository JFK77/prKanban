using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using PrKanban.Services;

namespace PrKanban.Controllers;

/// <summary>Read-only task-type definitions across projects.</summary>
[ApiController]
[Route("api/v1/task-types")]
[Authorize(Roles = "Admin,User")]
public sealed class TaskTypesController(ITaskTypeService types) : ControllerBase
{
    /// <summary>Gets project task types and their workflows.</summary>
    [HttpGet]
    public async Task<ActionResult<IReadOnlyList<TaskTypeResponse>>> Get(CancellationToken ct) =>
        Ok(await types.GetAsync(ct));

}
