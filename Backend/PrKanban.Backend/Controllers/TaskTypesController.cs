using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using PrKanban.Services;

namespace PrKanban.Controllers;

/// <summary>Shared task-type definitions.</summary>
[ApiController]
[Route("api/v1/task-types")]
[Authorize(Roles = "Admin,User")]
public sealed class TaskTypesController(ITaskTypeService types) : ControllerBase
{
    /// <summary>Gets all shared task types and their workflows.</summary>
    [HttpGet]
    public async Task<ActionResult<IReadOnlyList<TaskTypeResponse>>> Get(CancellationToken ct) =>
        Ok(await types.GetAsync(ct));

    /// <summary>Creates a shared task type.</summary>
    [HttpPost]
    [Authorize(Roles = "Admin")]
    public async Task<IActionResult> Create(SaveTaskTypeRequest request, CancellationToken ct)
    {
        var result = await types.CreateAsync(request, ct);
        return result == TaskTypeResult.Success
            ? CreatedAtAction(nameof(Get), new { }, request)
            : Failure(result);
    }

    /// <summary>Updates or renames a type and its associated tasks.</summary>
    [HttpPut]
    [Authorize(Roles = "Admin")]
    public async Task<IActionResult> Update([FromQuery] string name, SaveTaskTypeRequest request, CancellationToken ct)
    {
        var result = await types.UpdateAsync(name, request, ct);
        return result == TaskTypeResult.Success ? Ok() : Failure(result);
    }

    /// <summary>Deletes an unused type without deleting tasks.</summary>
    [HttpDelete]
    [Authorize(Roles = "Admin")]
    public async Task<IActionResult> Delete([FromQuery] string name, CancellationToken ct)
    {
        var result = await types.DeleteAsync(name, ct);
        return result == TaskTypeResult.Success ? NoContent() : Failure(result);
    }

    /// <summary>Imports browser-local definitions without removing other shared types.</summary>
    [HttpPost("import")]
    [Authorize(Roles = "Admin")]
    public async Task<IActionResult> Import(ImportTaskTypesRequest request, CancellationToken ct)
    {
        var result = await types.ImportAsync(request, ct);
        return result == TaskTypeResult.Success ? Ok() : Failure(result);
    }

    private IActionResult Failure(TaskTypeResult result)
    {
        var status = result switch
        {
            TaskTypeResult.NotFound => StatusCodes.Status404NotFound,
            TaskTypeResult.Duplicate or TaskTypeResult.InUse or TaskTypeResult.LastType => StatusCodes.Status409Conflict,
            _ => StatusCodes.Status400BadRequest
        };
        var problem = new ProblemDetails { Status = status, Title = "Task type operation failed." };
        problem.Extensions["code"] = result.ToString();
        return StatusCode(status, problem);
    }
}
