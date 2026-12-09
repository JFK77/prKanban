using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using PrKanban.Services;

namespace PrKanban.Controllers;

/// <summary>Task types and tags owned by a project board.</summary>
[ApiController]
[Route("api/v1/project-boards/{projectId}")]
[Authorize(Roles = "Admin,User")]
public sealed class ProjectBoardDefinitionsController(
    IProjectBoardService boards, ITaskTypeService types, ITagConfigurationService tags) : ControllerBase
{
    private async Task<IActionResult?> CheckAccessAsync(string projectId, bool manage, CancellationToken ct)
    {
        var userId = User.FindFirstValue(ClaimTypes.NameIdentifier);
        if (string.IsNullOrEmpty(userId)) return Unauthorized();
        var board = await boards.GetAsync(projectId, userId, User.IsInRole("Admin"), ct);
        if (board is null) return NotFound();
        return manage && !board.CanManage ? Forbid() : null;
    }

    /// <summary>Lists a project's task types.</summary>
    [HttpGet("task-types")]
    public async Task<IActionResult> GetTypes(string projectId, CancellationToken ct)
    {
        var failure = await CheckAccessAsync(projectId, false, ct);
        return failure ?? Ok(await types.GetAsync(projectId, ct));
    }

    /// <summary>Creates a task type in a project.</summary>
    [HttpPost("task-types")]
    public async Task<IActionResult> CreateType(string projectId, SaveTaskTypeRequest request, CancellationToken ct)
    {
        var failure = await CheckAccessAsync(projectId, true, ct);
        if (failure is not null) return failure;
        var result = await types.CreateAsync(projectId, request, ct);
        return result == TaskTypeResult.Success
            ? CreatedAtAction(nameof(GetTypes), new { projectId }, request) : TypeFailure(result);
    }

    /// <summary>Updates a project task type.</summary>
    [HttpPut("task-types")]
    public async Task<IActionResult> UpdateType(
        string projectId, [FromQuery] string name, SaveTaskTypeRequest request, CancellationToken ct)
    {
        var failure = await CheckAccessAsync(projectId, true, ct);
        if (failure is not null) return failure;
        var result = await types.UpdateAsync(projectId, name, request, ct);
        return result == TaskTypeResult.Success ? Ok() : TypeFailure(result);
    }

    /// <summary>Deletes an unused project task type.</summary>
    [HttpDelete("task-types")]
    public async Task<IActionResult> DeleteType(string projectId, [FromQuery] string name, CancellationToken ct)
    {
        var failure = await CheckAccessAsync(projectId, true, ct);
        if (failure is not null) return failure;
        var result = await types.DeleteAsync(projectId, name, ct);
        return result == TaskTypeResult.Success ? NoContent() : TypeFailure(result);
    }

    /// <summary>Lists a project's tags.</summary>
    [HttpGet("tags")]
    public async Task<IActionResult> GetTags(string projectId, CancellationToken ct)
    {
        var failure = await CheckAccessAsync(projectId, false, ct);
        return failure ?? Ok(await tags.GetAsync(projectId, ct));
    }

    /// <summary>Creates a tag in a project.</summary>
    [HttpPost("tags")]
    public async Task<IActionResult> CreateTag(
        string projectId, SaveTagConfigurationRequest request, CancellationToken ct)
    {
        var failure = await CheckAccessAsync(projectId, true, ct);
        if (failure is not null) return failure;
        var result = await tags.CreateAsync(projectId, request, ct);
        return result == TagConfigurationResult.Success
            ? CreatedAtAction(nameof(GetTags), new { projectId }, request) : TagFailure(result);
    }

    /// <summary>Updates a project tag.</summary>
    [HttpPut("tags")]
    public async Task<IActionResult> UpdateTag(
        string projectId, [FromQuery] string name, SaveTagConfigurationRequest request, CancellationToken ct)
    {
        var failure = await CheckAccessAsync(projectId, true, ct);
        if (failure is not null) return failure;
        var result = await tags.UpdateAsync(projectId, name, request, ct);
        return result == TagConfigurationResult.Success ? Ok() : TagFailure(result);
    }

    /// <summary>Deletes an unused project tag.</summary>
    [HttpDelete("tags")]
    public async Task<IActionResult> DeleteTag(string projectId, [FromQuery] string name, CancellationToken ct)
    {
        var failure = await CheckAccessAsync(projectId, true, ct);
        if (failure is not null) return failure;
        var result = await tags.DeleteAsync(projectId, name, ct);
        return result == TagConfigurationResult.Success ? NoContent() : TagFailure(result);
    }

    private IActionResult TypeFailure(TaskTypeResult result) => Failure(result.ToString(), result switch
    {
        TaskTypeResult.NotFound => 404,
        TaskTypeResult.Duplicate or TaskTypeResult.InUse or TaskTypeResult.LastType => 409,
        _ => 400
    });

    private IActionResult TagFailure(TagConfigurationResult result) => Failure(result.ToString(), result switch
    {
        TagConfigurationResult.NotFound => 404,
        TagConfigurationResult.Duplicate or TagConfigurationResult.InUse => 409,
        _ => 400
    });

    private IActionResult Failure(string code, int status)
    {
        var problem = new ProblemDetails { Status = status, Title = "Project board configuration operation failed." };
        problem.Extensions["code"] = code;
        return StatusCode(status, problem);
    }
}
