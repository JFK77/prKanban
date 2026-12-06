using System.Net;
using System.Net.Http.Json;
using System.Security.Claims;
using System.Text.Encodings.Web;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Hosting.Server;
using Microsoft.AspNetCore.Hosting.Server.Features;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using PrKanban.Controllers;
using PrKanban.Data;
using PrKanban.Models;
using PrKanban.Services;
using Xunit;
using BoardTask = PrKanban.Models.Task;
using Task = System.Threading.Tasks.Task;

namespace PrKanban.Backend.Tests;

public sealed class WeekTimeEntryEndpointTests
{
    [Fact]
    public async Task WeekRouteUsesClaimsAcceptsFrontendJsonAndMapsResults()
    {
        await using var db = await TestDatabase.CreateAsync();
        db.Context.Tasks.Add(new BoardTask { Id = "task", Title = "Task", UserId = "user" });
        db.Context.Users.Add(new ApplicationUser { Id = "other", UserName = "other" });
        var existing = new TimeEntry
        {
            Id = "existing", TaskId = "task", UserId = "other",
            StartTime = new DateTime(2026, 11, 2, 0, 0, 0, DateTimeKind.Utc),
            UpdatedAt = new DateTime(2026, 11, 2, 10, 0, 0, DateTimeKind.Utc), DurationHours = 1
        };
        db.Context.TimeEntries.Add(existing);
        await db.Context.SaveChangesAsync();
        db.Context.ChangeTracker.Clear();

        var builder = WebApplication.CreateSlimBuilder();
        builder.WebHost.UseUrls("http://127.0.0.1:0");
        builder.Services.AddAuthentication("test").AddScheme<AuthenticationSchemeOptions, TestAuthenticationHandler>("test", _ => { });
        builder.Services.AddAuthorization();
        builder.Services.AddSingleton<PrKanbanContext>(db.Context);
        builder.Services.AddScoped<ITimeEntryService, TimeEntryService>();
        await using var app = builder.Build();
        app.UseAuthentication();
        app.UseAuthorization();
        app.MapTimeEntryEndpoints();
        await app.StartAsync();
        var address = app.Services.GetRequiredService<IServer>().Features.Get<IServerAddressesFeature>()!.Addresses.Single();
        using var client = new HttpClient { BaseAddress = new Uri(address) };
        const string path = "/api/tasks/task/time-entries/week";
        const string json = """
            {"entries":[{"startTime":"2026-11-02T07:00:00Z","endTime":"2026-11-02T08:30:00Z","durationHours":1.5,"userId":"other"}],
             "replaceDays":["2026-11-02"],"expectedEntries":[{"id":"existing","updatedAt":"2026-11-02T10:00:00Z"}]}
            """;
        static StringContent Json(string text) => new(text, System.Text.Encoding.UTF8, "application/json");

        Assert.Equal(HttpStatusCode.Unauthorized, (await client.PostAsync(path, Json(json))).StatusCode);
        client.DefaultRequestHeaders.Add("X-Test-User", "user");
        client.DefaultRequestHeaders.Add("X-Test-Role", "Guest");
        foreach (var (method, route) in new (HttpMethod, string)[]
        {
            (HttpMethod.Get, "/api/tasks/task/time-entries"),
            (HttpMethod.Get, "/api/tasks/task/time-entries/existing"),
            (HttpMethod.Post, "/api/tasks/task/time-entries"),
            (HttpMethod.Post, path),
            (HttpMethod.Put, "/api/tasks/task/time-entries/existing"),
            (HttpMethod.Put, "/api/tasks/task/time-entries/existing/lock"),
            (HttpMethod.Delete, "/api/tasks/task/time-entries/existing"),
            (HttpMethod.Post, "/api/time-entries/lock-period")
        })
        {
            using var request = new HttpRequestMessage(method, route);
            if (method == HttpMethod.Post || method == HttpMethod.Put) request.Content = Json("{}");
            Assert.Equal(HttpStatusCode.Forbidden, (await client.SendAsync(request)).StatusCode);
        }
        client.DefaultRequestHeaders.Remove("X-Test-Role");
        Assert.Equal(HttpStatusCode.Forbidden, (await client.GetAsync("/api/tasks/task/time-entries")).StatusCode);
        client.DefaultRequestHeaders.Add("X-Test-Role", "Admin");
        Assert.Equal(HttpStatusCode.OK, (await client.GetAsync("/api/tasks/task/time-entries")).StatusCode);
        client.DefaultRequestHeaders.Remove("X-Test-Role");
        client.DefaultRequestHeaders.Add("X-Test-Role", "User");
        Assert.Equal(HttpStatusCode.OK, (await client.GetAsync("/api/tasks/task/time-entries")).StatusCode);
        var response = await client.PostAsync(path, Json(json));
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal(1, (await response.Content.ReadFromJsonAsync<CreateWeekTimeEntriesResponse>())!.CreatedCount);
        db.Context.ChangeTracker.Clear();
        var created = await db.Context.TimeEntries.SingleAsync();
        Assert.Equal("user", created.UserId);
        Assert.Equal(new DateTime(2026, 11, 2, 7, 0, 0), created.StartTime);

        Assert.Equal(HttpStatusCode.Conflict, (await client.PostAsync(path, Json(json))).StatusCode);
        created.Locked = true;
        await db.Context.SaveChangesAsync();
        var lockedPayload = new CreateWeekTimeEntriesRequest
        {
            Entries = [new CreateTimeEntryRequest { StartTime = new DateTimeOffset(2026, 11, 2, 7, 0, 0, TimeSpan.Zero), DurationHours = 1 }],
            ReplaceDays = ["2026-11-02"],
            ExpectedEntries = [new ExpectedTimeEntry { Id = created.Id, UpdatedAt = new DateTimeOffset(DateTime.SpecifyKind(created.UpdatedAt, DateTimeKind.Utc)) }]
        };
        Assert.Equal(HttpStatusCode.Conflict, (await client.PostAsJsonAsync(path, lockedPayload)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await client.PostAsync(path, Json("""{"entries":[],"replaceDays":[],"expectedEntries":[]}"""))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await client.PostAsync(path, Json("""{"entries":[]}"""))).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await client.PostAsync("/api/tasks/missing/time-entries/week",
            Json("""{"entries":[{"startTime":"2026-11-02T07:00:00Z","durationHours":1}],"replaceDays":[],"expectedEntries":[]}"""))).StatusCode);
        await app.StopAsync();
    }

    private sealed class TestAuthenticationHandler(
        IOptionsMonitor<AuthenticationSchemeOptions> options, ILoggerFactory logger, UrlEncoder encoder)
        : AuthenticationHandler<AuthenticationSchemeOptions>(options, logger, encoder)
    {
        protected override Task<AuthenticateResult> HandleAuthenticateAsync()
        {
            if (!Request.Headers.TryGetValue("X-Test-User", out var user))
                return Task.FromResult(AuthenticateResult.NoResult());
            var claims = new List<Claim> { new("sub", user.ToString()) };
            if (Request.Headers.TryGetValue("X-Test-Role", out var role))
                claims.Add(new Claim(ClaimTypes.Role, role.ToString()));
            var identity = new ClaimsIdentity(claims, Scheme.Name);
            return Task.FromResult(AuthenticateResult.Success(new AuthenticationTicket(new ClaimsPrincipal(identity), Scheme.Name)));
        }
    }
}
