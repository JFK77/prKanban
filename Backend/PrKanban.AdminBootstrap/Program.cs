using Microsoft.AspNetCore.Identity;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using PrKanban.Data;
using PrKanban.Models;
using PrKanban.Services;

if (args.Length != 3 || !Path.IsPathFullyQualified(args[0]))
{
    Console.Error.WriteLine("Usage: PrKanban.AdminBootstrap <absolute database path> <email> <display name>");
    return 2;
}

if (!File.Exists(args[0]))
{
    Console.Error.WriteLine("The database must already exist and have an initialized schema and roles.");
    return 2;
}

var email = args[1].Trim();
var name = args[2].Trim();
if (email.Length > 256 || !new System.ComponentModel.DataAnnotations.EmailAddressAttribute().IsValid(email) ||
    string.IsNullOrWhiteSpace(name) || name.Length > 256)
{
    Console.Error.WriteLine("A valid email and a display name of at most 256 characters are required.");
    return 2;
}

try
{
    var connectionString = new SqliteConnectionStringBuilder
    {
        DataSource = args[0],
        Mode = SqliteOpenMode.ReadWrite
    }.ToString();
    var services = new ServiceCollection();
    services.AddLogging();
    services.AddDbContext<PrKanbanContext>(options => options.UseSqlite(connectionString));
    services.AddIdentityCore<ApplicationUser>(options =>
    {
        options.Password.RequiredLength = 8;
        options.Password.RequireDigit = true;
        options.Password.RequireUppercase = false;
        options.Password.RequireNonAlphanumeric = false;
        options.User.RequireUniqueEmail = true;
    }).AddRoles<IdentityRole>().AddEntityFrameworkStores<PrKanbanContext>();

    await using var provider = services.BuildServiceProvider();
    await using var scope = provider.CreateAsyncScope();
    var users = scope.ServiceProvider.GetRequiredService<UserManager<ApplicationUser>>();
    var roles = scope.ServiceProvider.GetRequiredService<RoleManager<IdentityRole>>();
    var database = scope.ServiceProvider.GetRequiredService<PrKanbanContext>();
    var password = ReadPassword("Password: ");
    var confirmation = ReadPassword("Confirm password: ");
    if (password != confirmation)
        throw new InvalidOperationException("Passwords do not match.");

    await using var transaction = await database.Database.BeginTransactionAsync();

    if (!await roles.RoleExistsAsync("Admin") || !await roles.RoleExistsAsync("User"))
        throw new InvalidOperationException("The database is not initialized with the required roles.");

    foreach (var admin in await users.GetUsersInRoleAsync("Admin"))
    {
        if (await AccountStatus.IsActiveAsync(users, admin))
            throw new InvalidOperationException("An active administrator already exists. Use the administrator interface instead.");
    }

    if (await users.FindByEmailAsync(email) is not null)
        throw new InvalidOperationException("An account with this email already exists; no account was changed.");

    var user = new ApplicationUser { UserName = email, Email = email, FullName = name };
    EnsureSuccess(await users.CreateAsync(user, password));
    EnsureSuccess(await users.AddToRolesAsync(user, ["User", "Admin"]));
    await transaction.CommitAsync();
    Console.WriteLine("Administrator created. Use the administration interface to manage additional users.");
    return 0;
}
catch (Exception error)
{
    Console.Error.WriteLine($"Administrator creation failed: {error.Message}");
    return 1;
}

static void EnsureSuccess(IdentityResult result)
{
    if (!result.Succeeded)
        throw new InvalidOperationException(string.Join(" ", result.Errors.Select(error => error.Description)));
}

static string ReadPassword(string prompt)
{
    Console.Error.Write(prompt);
    if (Console.IsInputRedirected)
        return Console.ReadLine() ?? throw new InvalidOperationException("Password input ended unexpectedly.");

    var password = new System.Text.StringBuilder();
    while (true)
    {
        var key = Console.ReadKey(intercept: true);
        if (key.Key == ConsoleKey.Enter)
        {
            Console.Error.WriteLine();
            return password.ToString();
        }
        if (key.Key == ConsoleKey.Backspace && password.Length > 0)
            password.Length--;
        else if (!char.IsControl(key.KeyChar))
            password.Append(key.KeyChar);
    }
}
