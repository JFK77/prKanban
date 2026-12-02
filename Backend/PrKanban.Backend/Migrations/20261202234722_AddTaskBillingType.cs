using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace PrKanban.Backend.Migrations
{
    /// <inheritdoc />
    public partial class AddTaskBillingType : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "BillingType",
                table: "Tasks",
                type: "TEXT",
                maxLength: 32,
                nullable: true);

            migrationBuilder.Sql("""
                INSERT OR IGNORE INTO "AppTranslations" ("Key", "Category", "German", "English") VALUES
                    ('task.billingType', 'Task', 'Abrechnungstyp', 'Billing type'),
                    ('task.billingTypeUnspecified', 'Task', 'Nicht festgelegt', 'Not specified'),
                    ('task.billingTypeFixedPrice', 'Task', 'Fixpreis', 'Fixed price');
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql("""
                DELETE FROM "AppTranslations" WHERE "Key" IN (
                    'task.billingType', 'task.billingTypeUnspecified', 'task.billingTypeFixedPrice');
                """);
            migrationBuilder.DropColumn(
                name: "BillingType",
                table: "Tasks");
        }
    }
}
