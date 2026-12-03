using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using PrKanban.Services;

namespace PrKanban.Controllers;

/// <summary>Comments on shared tasks.</summary>
[ApiController]
[Route("api/v1/tasks/{taskId}/comments")]
[Authorize(Roles = "Admin,User")]
public sealed class TaskCommentsController(ITaskCommentService comments) : ControllerBase
{
    /// <summary>Lists comments newest first.</summary>
    [HttpGet]
    public async Task<IActionResult> List(string taskId, CancellationToken ct)
    {
        var result = await comments.ListAsync(taskId, ct);
        return result is null ? NotFound() : Ok(result);
    }

    /// <summary>Gets one comment.</summary>
    [HttpGet("{id}")]
    public async Task<IActionResult> Get(string taskId, string id, CancellationToken ct)
    {
        var result = await comments.GetAsync(taskId, id, ct);
        return result is null ? NotFound() : Ok(result);
    }

    /// <summary>Adds a comment.</summary>
    [HttpPost]
    public async Task<IActionResult> Create(string taskId, SaveTaskCommentRequest request, CancellationToken ct)
    {
        var userId = User.FindFirstValue(ClaimTypes.NameIdentifier);
        if (string.IsNullOrEmpty(userId)) return Unauthorized();
        var result = await comments.CreateAsync(taskId, userId, request, ct);
        return result.Status == TaskCommentStatus.Success
            ? CreatedAtAction(nameof(Get), new { taskId, id = result.Comment!.Id }, result.Comment)
            : Failure(result.Status);
    }

    /// <summary>Edits a comment without changing its original author.</summary>
    [HttpPut("{id}")]
    public async Task<IActionResult> Update(string taskId, string id, SaveTaskCommentRequest request, CancellationToken ct)
    {
        var result = await comments.UpdateAsync(taskId, id, request, ct);
        return result.Status == TaskCommentStatus.Success ? Ok(result.Comment) : Failure(result.Status);
    }

    /// <summary>Deletes a comment.</summary>
    [HttpDelete("{id}")]
    public async Task<IActionResult> Delete(string taskId, string id, CancellationToken ct) =>
        await comments.DeleteAsync(taskId, id, ct) ? NoContent() : NotFound();

    private IActionResult Failure(TaskCommentStatus status) => status == TaskCommentStatus.NotFound
        ? NotFound()
        : BadRequest(new ProblemDetails { Status = 400, Title = "A nonempty comment is required." });
}
