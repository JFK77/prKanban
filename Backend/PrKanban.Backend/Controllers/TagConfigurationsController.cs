using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using PrKanban.Services;

namespace PrKanban.Controllers;

/// <summary>Shared tag definitions used by all clients.</summary>
[ApiController]
[Route("api/v1/tags")]
[Authorize(Roles = "Admin,User")]
public sealed class TagConfigurationsController(ITagConfigurationService tags) : ControllerBase
{
    /// <summary>Gets all shared tag definitions.</summary>
    [HttpGet]
    public async Task<ActionResult<IReadOnlyList<TagConfigurationResponse>>> Get(CancellationToken ct) =>
        Ok(await tags.GetAsync(ct));

    /// <summary>Gets unmodified historical tag configuration sources for administrative review.</summary>
    [HttpGet("legacy-sources")]
    [Authorize(Roles = "Admin")]
    [ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
    [ProducesResponseType(typeof(IReadOnlyList<LegacyTagSourceResponse>), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status401Unauthorized)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    public async Task<ActionResult<IReadOnlyList<LegacyTagSourceResponse>>> GetLegacySources(CancellationToken ct) =>
        Ok(await tags.GetLegacySourcesAsync(ct));

    /// <summary>Creates a shared tag definition.</summary>
    [HttpPost]
    [Authorize(Roles = "Admin")]
    public async Task<IActionResult> Create(SaveTagConfigurationRequest request, CancellationToken ct)
    {
        var result = await tags.CreateAsync(request, ct);
        return result == TagConfigurationResult.Success
            ? CreatedAtAction(nameof(Get), new { }, request)
            : Failure(result);
    }

    /// <summary>Updates or renames a shared tag definition.</summary>
    [HttpPut]
    [Authorize(Roles = "Admin")]
    public async Task<IActionResult> Update(
        [FromQuery] string name, SaveTagConfigurationRequest request, CancellationToken ct)
    {
        var result = await tags.UpdateAsync(name, request, ct);
        return result == TagConfigurationResult.Success ? Ok() : Failure(result);
    }

    /// <summary>Deletes an unused shared tag definition.</summary>
    [HttpDelete]
    [Authorize(Roles = "Admin")]
    public async Task<IActionResult> Delete([FromQuery] string name, CancellationToken ct)
    {
        var result = await tags.DeleteAsync(name, ct);
        return result == TagConfigurationResult.Success ? NoContent() : Failure(result);
    }

    /// <summary>Imports explicitly selected definitions without overwriting shared conflicts.</summary>
    [HttpPost("import")]
    [Authorize(Roles = "Admin")]
    public async Task<IActionResult> Import(ImportTagConfigurationsRequest request, CancellationToken ct)
    {
        var result = await tags.ImportAsync(request, ct);
        return result.Result == TagConfigurationResult.Success
            ? Ok()
            : Failure(result.Result, result.ConflictingNames);
    }

    private IActionResult Failure(TagConfigurationResult result, IReadOnlyList<string>? conflictingNames = null)
    {
        var status = result switch
        {
            TagConfigurationResult.NotFound => StatusCodes.Status404NotFound,
            TagConfigurationResult.Duplicate or TagConfigurationResult.InUse or TagConfigurationResult.ImportConflict
                => StatusCodes.Status409Conflict,
            _ => StatusCodes.Status400BadRequest
        };
        var problem = new ProblemDetails { Status = status, Title = "Tag configuration operation failed." };
        problem.Extensions["code"] = result.ToString();
        if (conflictingNames is { Count: > 0 })
            problem.Extensions["conflictingNames"] = conflictingNames;
        return StatusCode(status, problem);
    }
}
