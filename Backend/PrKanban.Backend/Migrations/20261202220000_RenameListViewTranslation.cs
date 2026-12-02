using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using PrKanban.Data;

namespace PrKanban.Migrations;

[DbContext(typeof(PrKanbanContext))]
[Migration("20261202220000_RenameListViewTranslation")]
public sealed class RenameListViewTranslation : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("""
            UPDATE "AppTranslations" SET "German" = 'Struktur'
            WHERE "Key" = 'views.list' AND "German" = 'Liste';
            """);
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("""
            UPDATE "AppTranslations" SET "German" = 'Liste'
            WHERE "Key" = 'views.list' AND "German" = 'Struktur';
            """);
    }
}
