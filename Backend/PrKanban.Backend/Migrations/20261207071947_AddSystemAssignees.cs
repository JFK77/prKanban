using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace PrKanban.Backend.Migrations
{
    /// <inheritdoc />
    public partial class AddSystemAssignees : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "AssigneeId",
                table: "Tasks",
                type: "TEXT",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "DefaultAssigneeId",
                table: "ProjectDetails",
                type: "TEXT",
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "IX_Tasks_AssigneeId",
                table: "Tasks",
                column: "AssigneeId");

            migrationBuilder.CreateIndex(
                name: "IX_ProjectDetails_DefaultAssigneeId",
                table: "ProjectDetails",
                column: "DefaultAssigneeId");

            migrationBuilder.AddForeignKey(
                name: "FK_ProjectDetails_AspNetUsers_DefaultAssigneeId",
                table: "ProjectDetails",
                column: "DefaultAssigneeId",
                principalTable: "AspNetUsers",
                principalColumn: "Id",
                onDelete: ReferentialAction.Restrict);

            migrationBuilder.AddForeignKey(
                name: "FK_Tasks_AspNetUsers_AssigneeId",
                table: "Tasks",
                column: "AssigneeId",
                principalTable: "AspNetUsers",
                principalColumn: "Id",
                onDelete: ReferentialAction.Restrict);

            migrationBuilder.Sql("""
                UPDATE "Tasks"
                SET "AssigneeId" = (SELECT "Id" FROM "AspNetUsers" WHERE "FullName" = "Tasks"."Owner")
                WHERE "Owner" IS NOT NULL AND trim("Owner") <> ''
                  AND trim("Owner") NOT IN ('Not Assigned', 'Unassigned') COLLATE NOCASE
                  AND (SELECT count(*) FROM "AspNetUsers" WHERE "FullName" = "Tasks"."Owner") = 1;
                UPDATE "ProjectDetails"
                SET "DefaultAssigneeId" = (SELECT "Id" FROM "AspNetUsers" WHERE "FullName" = "ProjectDetails"."DefaultAssignee")
                WHERE "DefaultAssignee" IS NOT NULL AND trim("DefaultAssignee") <> ''
                  AND trim("DefaultAssignee") NOT IN ('Not Assigned', 'Unassigned') COLLATE NOCASE
                  AND (SELECT count(*) FROM "AspNetUsers" WHERE "FullName" = "ProjectDetails"."DefaultAssignee") = 1;
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "FK_ProjectDetails_AspNetUsers_DefaultAssigneeId",
                table: "ProjectDetails");

            migrationBuilder.DropForeignKey(
                name: "FK_Tasks_AspNetUsers_AssigneeId",
                table: "Tasks");

            migrationBuilder.DropIndex(
                name: "IX_Tasks_AssigneeId",
                table: "Tasks");

            migrationBuilder.DropIndex(
                name: "IX_ProjectDetails_DefaultAssigneeId",
                table: "ProjectDetails");

            migrationBuilder.DropColumn(
                name: "AssigneeId",
                table: "Tasks");

            migrationBuilder.DropColumn(
                name: "DefaultAssigneeId",
                table: "ProjectDetails");
        }
    }
}
