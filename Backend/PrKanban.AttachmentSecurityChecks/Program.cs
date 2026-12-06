using System.Text;
using Microsoft.AspNetCore.Http;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;
using PrKanban.Data;
using PrKanban.Services;
using ApplicationUser = PrKanban.Models.ApplicationUser;

if (args.Length > 0 && args[0] == "-Scan")
{
    var file = args[Array.IndexOf(args, "-File") + 1];
    await using var stream = new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.ReadWrite);
    using var reader = new StreamReader(stream);
    var contents = await reader.ReadToEndAsync();
    if (contents == "wait")
    {
        var marker = Environment.GetEnvironmentVariable("PRKANBAN_SCANNER_TEST_MARKER")
            ?? throw new InvalidOperationException("Missing scanner test marker.");
        await File.WriteAllTextAsync(marker + ".tmp", file);
        File.Move(marker + ".tmp", marker);
        await Task.Delay(Timeout.InfiniteTimeSpan);
    }
    return contents == "reject" ? 2 : 0;
}

static void Check(bool condition, string message)
{
    if (!condition) throw new InvalidOperationException(message);
}

await using var connection = new SqliteConnection("Data Source=:memory:");
await connection.OpenAsync();
var options = new DbContextOptionsBuilder<PrKanbanContext>().UseSqlite(connection).Options;
await using var db = new PrKanbanContext(options);
await db.Database.EnsureCreatedAsync();
db.Users.Add(new ApplicationUser { Id = "user", UserName = "user" });
db.Tasks.Add(new PrKanban.Models.Task { Id = "task", Title = "Test", UserId = "user" });
await db.SaveChangesAsync();

var scanner = new FakeScanner();
var service = new TaskAttachmentService(db, scanner, NullLogger<TaskAttachmentService>.Instance);
async Task<TaskAttachmentSaveResult> Upload(byte[] bytes, bool inline = false, string fileName = "test.txt") =>
    await service.SaveAsync("task", "user", fileName, bytes.Length,
        new MemoryStream(bytes), inline, CancellationToken.None);

var clean = Encoding.UTF8.GetBytes("clean");
var scannerCalls = scanner.Calls;
await using (var emptyContent = new MemoryStream())
{
    var empty = await service.SaveAsync("task", "user", "test.txt", 0,
        emptyContent, false, CancellationToken.None);
    Check(empty.StatusCode == StatusCodes.Status400BadRequest, "Empty uploads must be rejected.");
    var tooLarge = await service.SaveAsync("task", "user", "test.txt", TaskAttachmentService.MaximumFileSize + 1,
        emptyContent, false, CancellationToken.None);
    Check(tooLarge.StatusCode == StatusCodes.Status413PayloadTooLarge, "Oversized uploads must be rejected.");
    Check(scanner.Calls == scannerCalls, "Invalid sizes must not reach the scanner.");
}
await using (var oversizedContent = new MemoryStream(new byte[1024 * 1024]))
{
    var mismatched = await service.SaveAsync("task", "user", "test.txt", 1,
        oversizedContent, false, CancellationToken.None);
    Check(mismatched.StatusCode == StatusCodes.Status400BadRequest, "Mismatched length must be rejected.");
    Check(oversizedContent.Position == 2, "Reading must stop immediately after the declared length is exceeded.");
    Check(scanner.Calls == scannerCalls, "A length mismatch must not reach the scanner.");
}
await using (var truncatedContent = new MemoryStream(clean))
{
    var truncated = await service.SaveAsync("task", "user", "test.txt", clean.Length + 1,
        truncatedContent, false, CancellationToken.None);
    Check(truncated.StatusCode == StatusCodes.Status400BadRequest, "Truncated content must be rejected.");
    Check(scanner.Calls == scannerCalls, "Truncated content must not reach the scanner.");
}
var saved = await Upload(clean, fileName: @"..\..\test.txt");
Check(saved.StatusCode == StatusCodes.Status201Created, "Clean upload should succeed.");
Check(saved.Attachment!.FileName == "test.txt", "Directory components must not be stored in file names.");
Check((await service.GetFileAsync("task", saved.Attachment!.Id, CancellationToken.None))!.Content.SequenceEqual(clean),
    "Stored bytes must equal scanned bytes.");

scanner.Clean = false;
var rejected = await Upload(Encoding.UTF8.GetBytes("rejected"));
Check(rejected.StatusCode == StatusCodes.Status422UnprocessableEntity, "Rejected scan must reject upload.");
scanner.Fail = true;
var unavailable = await Upload(clean);
Check(unavailable.StatusCode == StatusCodes.Status503ServiceUnavailable, "Unavailable scan must reject upload.");
Check(await db.TaskAttachments.CountAsync() == 1, "Rejected or unavailable scans must not persist content.");

scanner.Fail = false;
var png = new byte[] { 137, 80, 78, 71, 13, 10, 26, 10 };
var before = scanner.Calls;
var rejectedInline = await Upload(png, inline: true);
Check(rejectedInline.StatusCode == StatusCodes.Status422UnprocessableEntity && scanner.Calls == before + 1,
    "Rejected inline images must not be stored.");
Check(await db.TaskAttachments.CountAsync() == 1, "Rejected inline image was stored.");
scanner.Clean = true;
var inline = await Upload(png, inline: true);
Check(inline.StatusCode == StatusCodes.Status201Created, "Clean inline image should be stored.");

if (OperatingSystem.IsWindows())
{
    var processPath = Environment.ProcessPath ?? throw new InvalidOperationException("No test executable path.");
    var config = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>
    {
        ["AttachmentScanning:DefenderPath"] = processPath
    }).Build();
    var processScanner = new AttachmentMalwareScanner(config, NullLogger<AttachmentMalwareScanner>.Instance);
    Check(await processScanner.IsCleanAsync(clean, "clean.txt", CancellationToken.None), "Clean scan failed.");
    Check(!await processScanner.IsCleanAsync(Encoding.UTF8.GetBytes("reject"), "reject.txt", CancellationToken.None),
        "Nonzero scanner exit must reject the file.");

    var missingConfig = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>
    {
        ["AttachmentScanning:DefenderPath"] = Path.Combine(Path.GetTempPath(), Guid.NewGuid().ToString("N"))
    }).Build();
    var missing = new AttachmentMalwareScanner(missingConfig, NullLogger<AttachmentMalwareScanner>.Instance);
    try
    {
        await missing.IsCleanAsync(clean, "clean.txt", CancellationToken.None);
        throw new InvalidOperationException("Missing scanner must fail closed.");
    }
    catch (AttachmentScanException) { }

    async Task CheckInterruptedScan(bool cancel)
    {
        var marker = Path.Combine(Path.GetTempPath(), $"prkanban-scanner-test-{Guid.NewGuid():N}.txt");
        var previousMarker = Environment.GetEnvironmentVariable("PRKANBAN_SCANNER_TEST_MARKER");
        using var cancellation = new CancellationTokenSource();
        try
        {
            Environment.SetEnvironmentVariable("PRKANBAN_SCANNER_TEST_MARKER", marker);
            var scan = processScanner.IsCleanAsync(Encoding.UTF8.GetBytes("wait"), "wait.txt", cancellation.Token);
            try
            {
                var deadline = DateTime.UtcNow.AddSeconds(15);
                while (!File.Exists(marker) && !scan.IsCompleted && DateTime.UtcNow < deadline)
                    await Task.Delay(50);
                Check(File.Exists(marker), "Scanner test process did not start.");
                var scanFile = await File.ReadAllTextAsync(marker);
                var scanDirectory = Path.GetDirectoryName(scanFile)
                    ?? throw new InvalidOperationException("Scanner test path has no parent.");
                if (cancel) cancellation.Cancel();
                try
                {
                    await scan.WaitAsync(TimeSpan.FromSeconds(90));
                    throw new InvalidOperationException("Interrupted scan must not succeed.");
                }
                catch (OperationCanceledException) when (cancel) { }
                catch (AttachmentScanException exception) when (!cancel && exception.Message.Contains("timed out")) { }
                Check(!Directory.Exists(scanDirectory), "Interrupted scan must remove its temporary directory.");
            }
            finally
            {
                cancellation.Cancel();
                if (!scan.IsCompleted)
                {
                    try { await scan; }
                    catch (OperationCanceledException) { }
                }
            }
        }
        finally
        {
            Environment.SetEnvironmentVariable("PRKANBAN_SCANNER_TEST_MARKER", previousMarker);
            File.Delete(marker);
            File.Delete(marker + ".tmp");
        }
    }

    await CheckInterruptedScan(cancel: true);
    await CheckInterruptedScan(cancel: false);
}

Console.WriteLine("Attachment security checks passed.");
return 0;

sealed class FakeScanner : IAttachmentMalwareScanner
{
    public bool Clean { get; set; } = true;
    public bool Fail { get; set; }
    public int Calls { get; private set; }

    public Task<bool> IsCleanAsync(byte[] content, string fileName, CancellationToken cancellationToken)
    {
        Calls++;
        if (Fail) throw new AttachmentScanException("Test scanner unavailable.");
        return Task.FromResult(Clean);
    }
}
