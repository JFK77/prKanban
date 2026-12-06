using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using PrKanban.Models;
using PrKanban.Services;

namespace PrKanban.Controllers;

/// <summary>Read-only database information for administrators.</summary>
[ApiController]
[Route("api/v1/admin/database")]
[Authorize]
public sealed class AdminDatabaseController(
    UserManager<ApplicationUser> users,
    IDatabaseInformationService databaseInformation,
    IDatabaseBackupService backups,
    ILogger<AdminDatabaseController> logger) : ControllerBase
{
    /// <summary>Returns the database provider and location.</summary>
    [HttpGet]
    [ProducesResponseType<DatabaseInformationResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    public async Task<IActionResult> Get(CancellationToken cancellationToken)
    {
        var user = await users.GetUserAsync(User);
        if (user is null)
            return Unauthorized();
        if (!await users.IsInRoleAsync(user, "Admin"))
            return StatusCode(StatusCodes.Status403Forbidden);

        return Ok(databaseInformation.GetInformation());
    }

    /// <summary>Creates a consistent SQLite backup in the configured server directory.</summary>
    [HttpPost("backups")]
    [Authorize(Roles = "Admin")]
    [ProducesResponseType<DatabaseBackupResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    [ProducesResponseType(StatusCodes.Status503ServiceUnavailable)]
    public async Task<IActionResult> CreateBackup(CancellationToken cancellationToken)
    {
        var userId = users.GetUserId(User);
        if (userId is null) return Unauthorized();
        try
        {
            var backup = await backups.CreateAsync(userId, cancellationToken);
            return backup is null
                ? Conflict(new ProblemDetails { Status = 409, Title = "A backup is already running." })
                : Ok(backup);
        }
        catch (BackupConfigurationException exception)
        {
            logger.LogError(exception, "Database backup is not available.");
            return StatusCode(503, new ProblemDetails { Status = 503, Title = "Database backup is not configured correctly." });
        }
    }
}
