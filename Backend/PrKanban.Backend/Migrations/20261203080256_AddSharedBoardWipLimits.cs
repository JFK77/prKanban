using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace PrKanban.Backend.Migrations
{
    /// <inheritdoc />
    public partial class AddSharedBoardWipLimits : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "BoardWipLimits",
                columns: table => new
                {
                    Key = table.Column<string>(type: "TEXT", maxLength: 800, nullable: false),
                    ProjectBoardColumnId = table.Column<string>(type: "TEXT", nullable: true),
                    Limit = table.Column<int>(type: "INTEGER", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_BoardWipLimits", x => x.Key);
                    table.CheckConstraint("CK_BoardWipLimits_Limit", "\"Limit\" IS NULL OR \"Limit\" > 0");
                    table.ForeignKey(
                        name: "FK_BoardWipLimits_ProjectBoardColumns_ProjectBoardColumnId",
                        column: x => x.ProjectBoardColumnId,
                        principalTable: "ProjectBoardColumns",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "IX_BoardWipLimits_ProjectBoardColumnId",
                table: "BoardWipLimits",
                column: "ProjectBoardColumnId");

            migrationBuilder.Sql("""
                INSERT INTO "BoardWipLimits" ("Key", "Limit") VALUES
                    ('ToDo', 5), ('Analysis', 4), ('InProgress', 3);
                INSERT OR IGNORE INTO "AppTranslations" ("Key", "Category", "German", "English") VALUES
                    ('wip.loadFailed', 'WIP', 'WIP-Limits konnten nicht geladen werden.', 'Could not load WIP limits.'),
                    ('wip.saveFailed', 'WIP', 'WIP-Limit konnte nicht gespeichert werden.', 'Could not save the WIP limit.'),
                    ('wip.unavailable', 'WIP', 'WIP nicht verfügbar', 'WIP unavailable'),
                    ('wip.legacyNotice', 'WIP', 'Bisherige lokale WIP-Limits werden nicht automatisch übernommen. Bitte prüfen und erneut einstellen.', 'Previous local WIP limits are not imported automatically. Please review and set them again.');
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql("""
                DELETE FROM "AppTranslations" WHERE "Key" IN
                    ('wip.loadFailed', 'wip.saveFailed', 'wip.unavailable', 'wip.legacyNotice');
                """);
            migrationBuilder.DropTable(
                name: "BoardWipLimits");
        }
    }
}
