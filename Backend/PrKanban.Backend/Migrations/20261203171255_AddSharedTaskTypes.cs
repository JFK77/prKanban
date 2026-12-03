using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace PrKanban.Backend.Migrations
{
    /// <inheritdoc />
    public partial class AddSharedTaskTypes : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "TaskTypeDefinitions",
                columns: table => new
                {
                    Name = table.Column<string>(type: "TEXT", maxLength: 100, nullable: false),
                    Color = table.Column<string>(type: "TEXT", maxLength: 7, nullable: false),
                    PathJson = table.Column<string>(type: "TEXT", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_TaskTypeDefinitions", x => x.Name);
                });

            migrationBuilder.Sql("""
                INSERT INTO "TaskTypeDefinitions" ("Name", "Color", "PathJson") VALUES
                    ('Installation', '#10b981', '["ToDo","InProgress","Done"]'),
                    ('Typicals creation', '#f97316', '["ToDo","Analysis","InProgress","Done"]');
                INSERT OR IGNORE INTO "TaskTypeDefinitions" ("Name", "Color", "PathJson")
                SELECT DISTINCT COALESCE(NULLIF("TaskType", ''), 'Task'), '#64748b',
                    '["ToDo","Analysis","InProgress","Done"]'
                FROM "Tasks";
                INSERT OR IGNORE INTO "AppTranslations" ("Key", "Category", "German", "English") VALUES
                    ('types.loadFailed', 'TaskType', 'Task-Typen konnten nicht geladen werden.', 'Could not load task types.'),
                    ('types.inUse', 'TaskType', 'Dieser Typ wird noch von Tasks verwendet. Bitte zuerst die Tasks einem anderen Typ zuweisen.', 'This type is still used by tasks. Reassign those tasks before deleting it.'),
                    ('types.deleteConfirmSafe', 'TaskType', 'Nicht verwendeten Task-Typ "{type}" löschen?', 'Delete unused task type "{type}"?'),
                    ('types.deleteSafe', 'TaskType', 'Task-Typ gelöscht. Es wurden keine Tasks gelöscht.', 'Task type deleted. No tasks were deleted.'),
                    ('types.importLocal', 'TaskType', 'Lokale Task-Typen importieren', 'Import local task types'),
                    ('types.importConfirm', 'TaskType', 'Lokale Typen aus diesem Browser importieren? Gleichnamige zentrale Farben und Workflows werden überschrieben. Andere Typen und Tasks bleiben erhalten.', 'Import local types from this browser? Matching shared colors and workflows will be overwritten. Other types and tasks will remain.'),
                    ('types.imported', 'TaskType', 'Lokale Task-Typen wurden zentral importiert.', 'Local task types were imported centrally.'),
                    ('types.legacyInfo', 'TaskType', 'Lokale Task-Typen werden nicht automatisch übernommen. Bei Bedarf hier importieren.', 'Local task types are not imported automatically. Import them here if needed.');
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql("""
                DELETE FROM "AppTranslations" WHERE "Key" IN
                    ('types.loadFailed', 'types.inUse', 'types.deleteConfirmSafe', 'types.deleteSafe',
                     'types.importLocal', 'types.importConfirm', 'types.imported', 'types.legacyInfo');
                """);
            migrationBuilder.DropTable(
                name: "TaskTypeDefinitions");
        }
    }
}
