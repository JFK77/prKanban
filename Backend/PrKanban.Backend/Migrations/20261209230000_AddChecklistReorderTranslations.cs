using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using PrKanban.Data;

namespace PrKanban.Migrations;

[DbContext(typeof(PrKanbanContext))]
[Migration("20261209230000_AddChecklistReorderTranslations")]
public sealed class AddChecklistReorderTranslations : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("""
            INSERT OR IGNORE INTO "AppTranslations" ("Key", "Category", "German", "English") VALUES
                ('task.reorderChecklist', 'Task', 'Checkliste per Ziehen verschieben', 'Drag to reorder checklist'),
                ('task.reorderChecklistItem', 'Task', 'Eintrag per Ziehen verschieben', 'Drag to reorder item'),
                ('task.collapseChecklist', 'Task', 'Checkliste einklappen', 'Collapse checklist'),
                ('task.expandChecklist', 'Task', 'Checkliste ausklappen', 'Expand checklist');
            """);
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
    }
}
