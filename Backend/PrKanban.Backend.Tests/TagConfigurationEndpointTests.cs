using System.Net;
using System.Net.Http.Json;
using System.Security.Claims;
using System.Text.Encodings.Web;
using System.Text.Json;
using Microsoft.AspNetCore.Antiforgery;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Hosting.Server;
using Microsoft.AspNetCore.Hosting.Server.Features;
using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using PrKanban.Controllers;
using PrKanban.Data;
using PrKanban.Services;
using Xunit;
using Task = System.Threading.Tasks.Task;

namespace PrKanban.Backend.Tests;

public sealed class TagConfigurationEndpointTests
{
    [Fact]
    public async Task ProjectLeadWritesAndAntiforgeryAreEnforced()
    {
        await using var database = await TestDatabase.CreateAsync();
        const string rawSource = "  {\"legacy\":\"ä\"}\n";
        database.Context.BoardConfigs.Add(new PrKanban.Models.BoardConfig
        {
            Id = "legacy-config", UserId = "user", TagsConfigJson = rawSource
        });
        database.Context.Customers.Add(new PrKanban.Models.Customer { Id = "customer", Name = "Customer" });
        database.Context.Projects.AddRange(
            new PrKanban.Models.Project { Id = "one", Name = "One", CustomerId = "customer" },
            new PrKanban.Models.Project { Id = "two", Name = "Two", CustomerId = "customer" });
        database.Context.ProjectBoardLeads.Add(new PrKanban.Models.ProjectBoardLead { ProjectId = "one", UserId = "user" });
        database.Context.ProjectBoardColumns.Add(new PrKanban.Models.ProjectBoardColumn
        {
            Id = "one-todo", ProjectId = "one", Name = "To Do", MasterColumnName = "ToDo"
        });
        await database.Context.SaveChangesAsync();
        database.Context.ChangeTracker.Clear();
        var builder = WebApplication.CreateSlimBuilder();
        builder.WebHost.UseUrls("http://127.0.0.1:0");
        builder.Services.AddAuthentication("test")
            .AddScheme<AuthenticationSchemeOptions, TestAuthenticationHandler>("test", _ => { });
        builder.Services.AddAuthorization();
        builder.Services.AddAntiforgery(options => options.HeaderName = "X-CSRF-TOKEN");
        builder.Services.AddControllers().AddApplicationPart(typeof(TagConfigurationsController).Assembly);
        builder.Services.AddSingleton<PrKanbanContext>(database.Context);
        builder.Services.AddScoped<ITagConfigurationService, TagConfigurationService>();
        builder.Services.AddScoped<ITaskTypeService, TaskTypeService>();
        builder.Services.AddScoped<ITaskMoveService, TaskMoveService>();
        builder.Services.AddScoped<IProjectBoardService, ProjectBoardService>();

        await using var app = builder.Build();
        app.UseAuthentication();
        app.UseAuthorization();
        app.Use(async (context, next) =>
        {
            if (context.Request.Path.StartsWithSegments("/api") &&
                !HttpMethods.IsGet(context.Request.Method) &&
                !HttpMethods.IsHead(context.Request.Method) &&
                !HttpMethods.IsOptions(context.Request.Method))
            {
                try
                {
                    if (string.IsNullOrEmpty(context.Request.Headers["X-CSRF-TOKEN"]))
                        throw new AntiforgeryValidationException("Missing antiforgery header.");
                    await context.RequestServices.GetRequiredService<IAntiforgery>().ValidateRequestAsync(context);
                }
                catch (AntiforgeryValidationException)
                {
                    await Results.Problem(statusCode: StatusCodes.Status400BadRequest,
                        title: "Invalid or missing antiforgery token.").ExecuteAsync(context);
                    return;
                }
            }
            await next();
        });
        app.MapGet("/test/antiforgery", (HttpContext context, IAntiforgery antiforgery) =>
        {
            var tokens = antiforgery.GetAndStoreTokens(context);
            return Results.Ok(new { requestToken = tokens.RequestToken });
        });
        app.MapControllers();
        await app.StartAsync();

        var address = app.Services.GetRequiredService<IServer>()
            .Features.Get<IServerAddressesFeature>()!.Addresses.Single();
        using var handler = new HttpClientHandler { CookieContainer = new CookieContainer() };
        using var client = new HttpClient(handler) { BaseAddress = new Uri(address) };

        Assert.Equal(HttpStatusCode.Unauthorized, (await client.GetAsync("/api/v1/tags")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await client.GetAsync("/api/v1/tags/legacy-sources")).StatusCode);
        SetRole(client, "Guest");
        Assert.Equal(HttpStatusCode.Forbidden, (await client.GetAsync("/api/v1/tags")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await client.GetAsync("/api/v1/tags/legacy-sources")).StatusCode);
        SetRole(client, "User");
        Assert.Equal(HttpStatusCode.OK, (await client.GetAsync("/api/v1/tags")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await client.GetAsync("/api/v1/tags/legacy-sources")).StatusCode);

        SetRole(client, "Admin");
        using var legacyResponse = await client.GetAsync("/api/v1/tags/legacy-sources");
        Assert.Equal(HttpStatusCode.OK, legacyResponse.StatusCode);
        Assert.True(legacyResponse.Headers.CacheControl?.NoStore);
        Assert.True(legacyResponse.Headers.CacheControl?.NoCache);
        using (var sources = JsonDocument.Parse(await legacyResponse.Content.ReadAsStringAsync()))
        {
            var source = Assert.Single(sources.RootElement.EnumerateArray());
            Assert.Equal(3, source.EnumerateObject().Count());
            Assert.Equal("legacy-config", source.GetProperty("configId").GetString());
            Assert.Equal("user", source.GetProperty("userId").GetString());
            Assert.Equal(rawSource, source.GetProperty("tagsConfigJson").GetString());
        }
        Assert.Equal(rawSource, (await database.Context.BoardConfigs.AsNoTracking().SingleAsync()).TagsConfigJson);
        var create = new SaveTagConfigurationRequest { Name = "Shared", Color = "#123456" };
        Assert.Equal(HttpStatusCode.BadRequest,
            (await client.PostAsJsonAsync("/api/v1/project-boards/one/tags", create)).StatusCode);
        SetRole(client, "User");
        var token = await GetRequestToken(client);
        using var leadWrite = new HttpRequestMessage(HttpMethod.Post, "/api/v1/project-boards/one/tags")
        {
            Content = JsonContent.Create(create)
        };
        leadWrite.Headers.Add("X-CSRF-TOKEN", token);
        var created = await client.SendAsync(leadWrite);
        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        Assert.NotNull(created.Headers.Location);

        token = await GetRequestToken(client);
        using var forbiddenWrite = new HttpRequestMessage(HttpMethod.Post, "/api/v1/project-boards/two/tags")
        {
            Content = JsonContent.Create(create)
        };
        forbiddenWrite.Headers.Add("X-CSRF-TOKEN", token);
        Assert.Equal(HttpStatusCode.Forbidden, (await client.SendAsync(forbiddenWrite)).StatusCode);

        token = await GetRequestToken(client);
        using var createType = new HttpRequestMessage(HttpMethod.Post, "/api/v1/project-boards/one/task-types")
        {
            Content = JsonContent.Create(new SaveTaskTypeRequest
            {
                Name = "Bug", Color = "#123456", Path = ["one-todo"]
            })
        };
        createType.Headers.Add("X-CSRF-TOKEN", token);
        Assert.Equal(HttpStatusCode.Created, (await client.SendAsync(createType)).StatusCode);
        using var typeList = JsonDocument.Parse(await client.GetStringAsync("/api/v1/task-types"));
        var type = Assert.Single(typeList.RootElement.EnumerateArray());
        Assert.Equal("one", type.GetProperty("projectId").GetString());
        Assert.Equal("one-todo", type.GetProperty("path")[0].GetString());

        SetRole(client, "Admin");
        token = await GetRequestToken(client);
        using var globalWrite = new HttpRequestMessage(HttpMethod.Post, "/api/v1/tags")
        {
            Content = JsonContent.Create(create)
        };
        globalWrite.Headers.Add("X-CSRF-TOKEN", token);
        Assert.Equal(HttpStatusCode.MethodNotAllowed, (await client.SendAsync(globalWrite)).StatusCode);

        token = await GetRequestToken(client);
        using var update = new HttpRequestMessage(HttpMethod.Put, "/api/v1/project-boards/one/tags?name=Shared")
        {
            Content = JsonContent.Create(new SaveTagConfigurationRequest
            {
                Name = "Shared", Color = "#654321", SortOrder = 2
            })
        };
        update.Headers.Add("X-CSRF-TOKEN", token);
        Assert.Equal(HttpStatusCode.OK, (await client.SendAsync(update)).StatusCode);

        token = await GetRequestToken(client);
        using var delete = new HttpRequestMessage(HttpMethod.Delete, "/api/v1/project-boards/one/tags?name=Shared");
        delete.Headers.Add("X-CSRF-TOKEN", token);
        Assert.Equal(HttpStatusCode.NoContent, (await client.SendAsync(delete)).StatusCode);
        await app.StopAsync();
    }

    private static void SetRole(HttpClient client, string role)
    {
        client.DefaultRequestHeaders.Remove("X-Test-Role");
        client.DefaultRequestHeaders.Add("X-Test-Role", role);
    }

    private static async Task<string> GetRequestToken(HttpClient client)
    {
        using var httpResponse = await client.GetAsync("/test/antiforgery");
        var body = await httpResponse.Content.ReadAsStringAsync();
        Assert.True(httpResponse.IsSuccessStatusCode,
            $"Antiforgery endpoint returned {(int)httpResponse.StatusCode}: {body}");
        using var document = JsonDocument.Parse(body);
        var response = document.RootElement;
        return response.GetProperty("requestToken").GetString()!;
    }

    private sealed class TestAuthenticationHandler(
        IOptionsMonitor<AuthenticationSchemeOptions> options, ILoggerFactory logger, UrlEncoder encoder)
        : AuthenticationHandler<AuthenticationSchemeOptions>(options, logger, encoder)
    {
        protected override Task<AuthenticateResult> HandleAuthenticateAsync()
        {
            if (!Request.Headers.TryGetValue("X-Test-Role", out var role))
                return Task.FromResult(AuthenticateResult.NoResult());
            var claims = new[]
            {
                new Claim(ClaimTypes.NameIdentifier, "user"),
                new Claim(ClaimTypes.Role, role.ToString())
            };
            var identity = new ClaimsIdentity(claims, Scheme.Name);
            return Task.FromResult(AuthenticateResult.Success(
                new AuthenticationTicket(new ClaimsPrincipal(identity), Scheme.Name)));
        }
    }
}
