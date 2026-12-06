using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace PrKanban.Backend.Migrations
{
    /// <inheritdoc />
    public partial class AddTagConfigurations : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "TagConfigurations",
                columns: table => new
                {
                    Name = table.Column<string>(type: "TEXT", maxLength: 100, nullable: false),
                    Color = table.Column<string>(type: "TEXT", maxLength: 7, nullable: false),
                    SortOrder = table.Column<int>(type: "INTEGER", nullable: false),
                    CreatedAt = table.Column<DateTime>(type: "TEXT", nullable: false),
                    UpdatedAt = table.Column<DateTime>(type: "TEXT", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_TagConfigurations", x => x.Name);
                    table.CheckConstraint("CK_TagConfigurations_Color", "length(\"Color\") = 7 AND substr(\"Color\", 1, 1) = '#' AND substr(\"Color\", 2) NOT GLOB '*[^0-9A-Fa-f]*'");
                    table.CheckConstraint("CK_TagConfigurations_Name", "length(\"Name\") BETWEEN 1 AND 100 AND \"Name\" = trim(\"Name\")");
                    table.CheckConstraint("CK_TagConfigurations_SortOrder", "\"SortOrder\" >= 0");
                });
            migrationBuilder.Sql("""
                INSERT OR IGNORE INTO "AppTranslations" ("Key", "Category", "German", "English") VALUES
                    ('tags.descriptionShared', 'Tags', 'Gemeinsame Tags und Farben verwalten. Verwendete Tags können erst nach Entfernen aller Task-Zuweisungen umbenannt oder gelöscht werden.', 'Manage shared tags and colors. Tags in use cannot be renamed or deleted until all task assignments are removed.'),
                    ('tags.localPreview', 'Tags', 'Lokale Tags aus diesem Browser (werden beim Import nicht gelöscht):', 'Local tags from this browser (not deleted on import):'),
                    ('tags.importLocal', 'Tags', 'Lokale Tags importieren', 'Import local tags'),
                    ('tags.previewNew', 'Tags', 'neu', 'new'),
                    ('tags.previewSame', 'Tags', 'identisch', 'identical'),
                    ('tags.previewConflict', 'Tags', 'Konflikt', 'conflict'),
                    ('tags.previewShared', 'Tags', 'zentral: {color}, Reihenfolge {order}', 'shared: {color}, order {order}'),
                    ('tags.inUse', 'Tags', 'Dieser Tag wird noch in Tasks verwendet. Bitte zuerst die Zuweisungen entfernen.', 'This tag is still used by tasks. Remove its assignments first.'),
                    ('tags.importConflict', 'Tags', 'Konflikte mit gemeinsamen Tags: {names}', 'Conflicts with shared tags: {names}'),
                    ('tags.deleteUnusedConfirm', 'Tags', 'Nicht verwendeten Tag "{tag}" löschen?', 'Delete unused tag "{tag}"?'),
                    ('tags.deletedUnused', 'Tags', 'Tag gelöscht. Task-Zuweisungen bleiben unverändert.', 'Tag deleted. Task assignments remain unchanged.'),
                    ('tags.importConfirm', 'Tags', 'Lokale Tags aus diesem Browser importieren? Konflikte verhindern den gesamten Import; lokale Daten bleiben erhalten.', 'Import local tags from this browser? Conflicts prevent the entire import; local data is retained.'),
                    ('tags.imported', 'Tags', 'Lokale Tags wurden importiert; die lokalen Daten bleiben erhalten.', 'Local tags were imported; the local data is retained.'),
                    ('tags.loadFailed', 'Tags', 'Tags konnten nicht geladen werden.', 'Could not load tags.'),
                    ('tags.legacyNotice', 'Tags', 'Lokale Tags werden nicht automatisch verwendet. Ein Administrator kann sie in diesem Browser prüfen und importieren.', 'Local tags are not used automatically. An administrator can review and import them in this browser.'),
                    ('tags.unavailable', 'Tags', 'Gemeinsame Tags sind nicht verfügbar. Bestehende Task-Tags bleiben erhalten; bitte erneut laden.', 'Shared tags are unavailable. Existing task tags are retained; please reload.');
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "TagConfigurations");
        }
    }
}
