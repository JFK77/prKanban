using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using PrKanban.Services;

namespace PrKanban.Controllers;

/// <summary>Read-only project tag definitions used by all clients.</summary>
[ApiController]
[Route("api/v1/tags")]
[Authorize(Roles = "Admin,User")]
public sealed class TagConfigurationsController(ITagConfigurationService tags) : ControllerBase
{
    /// <summary>Gets tag definitions from all projects.</summary>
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

}
