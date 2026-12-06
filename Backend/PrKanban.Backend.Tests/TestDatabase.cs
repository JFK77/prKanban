using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using PrKanban.Data;
using PrKanban.Models;

namespace PrKanban.Backend.Tests;

internal sealed class TestDatabase : IAsyncDisposable
{
    private readonly SqliteConnection connection = new("Data Source=:memory:");

    public PrKanbanContext Context { get; private set; } = null!;

    public static async Task<TestDatabase> CreateAsync()
    {
        var database = new TestDatabase();
        try
        {
            await database.connection.OpenAsync();
            var options = new DbContextOptionsBuilder<PrKanbanContext>()
                .UseSqlite(database.connection)
                .Options;
            database.Context = new PrKanbanContext(options);
            await database.Context.Database.EnsureCreatedAsync();
            database.Context.Users.Add(new ApplicationUser { Id = "user", UserName = "user", Email = "user@example.test" });
            await database.Context.SaveChangesAsync();
            return database;
        }
        catch
        {
            await database.DisposeAsync();
            throw;
        }
    }

    public async ValueTask DisposeAsync()
    {
        if (Context is not null)
            await Context.DisposeAsync();
        await connection.DisposeAsync();
    }
}
