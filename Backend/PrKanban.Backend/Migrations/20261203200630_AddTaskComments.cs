using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace PrKanban.Backend.Migrations
{
    /// <inheritdoc />
    public partial class AddTaskComments : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "TaskComments",
                columns: table => new
                {
                    Id = table.Column<string>(type: "TEXT", maxLength: 32, nullable: false),
                    TaskId = table.Column<string>(type: "TEXT", nullable: false),
                    UserId = table.Column<string>(type: "TEXT", nullable: false),
                    Body = table.Column<string>(type: "TEXT", maxLength: 200000, nullable: false),
                    CreatedAt = table.Column<DateTime>(type: "TEXT", nullable: false),
                    UpdatedAt = table.Column<DateTime>(type: "TEXT", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_TaskComments", x => x.Id);
                    table.ForeignKey(
                        name: "FK_TaskComments_AspNetUsers_UserId",
                        column: x => x.UserId,
                        principalTable: "AspNetUsers",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_TaskComments_Tasks_TaskId",
                        column: x => x.TaskId,
                        principalTable: "Tasks",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "IX_TaskComments_TaskId_CreatedAt",
                table: "TaskComments",
                columns: new[] { "TaskId", "CreatedAt" });

            migrationBuilder.CreateIndex(
                name: "IX_TaskComments_UserId",
                table: "TaskComments",
                column: "UserId");

            migrationBuilder.Sql("""
                INSERT OR IGNORE INTO "AppTranslations" ("Key", "Category", "German", "English") VALUES
                    ('comments.title', 'Comments', 'Kommentare', 'Comments'),
                    ('comments.new', 'Comments', 'Kommentar hinzufügen', 'Add a comment'),
                    ('comments.save', 'Comments', 'Kommentar speichern', 'Save comment'),
                    ('comments.empty', 'Comments', 'Noch keine Kommentare.', 'No comments yet.'),
                    ('comments.saveTaskFirst', 'Comments', 'Task zuerst speichern, um Kommentare hinzuzufügen.', 'Save the task before adding comments.'),
                    ('comments.loadFailed', 'Comments', 'Kommentare konnten nicht geladen werden.', 'Could not load comments.'),
                    ('comments.saveFailed', 'Comments', 'Kommentar konnte nicht gespeichert werden.', 'Could not save comment.'),
                    ('comments.deleteFailed', 'Comments', 'Kommentar konnte nicht gelöscht werden.', 'Could not delete comment.'),
                    ('comments.deleteConfirm', 'Comments', 'Kommentar wirklich löschen?', 'Delete this comment?'),
                    ('comments.discardConfirm', 'Comments', 'Nicht gespeicherten Kommentar verwerfen?', 'Discard the unsaved comment?'),
                    ('comments.wait', 'Comments', 'Bitte warten, bis der Kommentar oder das Bild gespeichert ist.', 'Wait until the comment or image has finished saving.'),
                    ('comments.saved', 'Comments', 'Kommentar gespeichert.', 'Comment saved.'),
                    ('comments.deleted', 'Comments', 'Kommentar gelöscht.', 'Comment deleted.'),
                    ('comments.edited', 'Comments', 'bearbeitet', 'edited'),
                    ('comments.pasteHint', 'Comments', 'Bilder können direkt in den Kommentar eingefügt und in der Größe geändert werden.', 'Paste images directly into the comment and resize them.'),
                    ('comments.imageUploading', 'Comments', 'Bild wird hochgeladen …', 'Uploading image…');
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql("""
                DELETE FROM "AppTranslations" WHERE "Key" IN
                    ('comments.title','comments.new','comments.save','comments.empty','comments.saveTaskFirst',
                     'comments.loadFailed','comments.saveFailed','comments.deleteFailed','comments.deleteConfirm','comments.discardConfirm','comments.wait',
                     'comments.saved','comments.deleted','comments.edited','comments.pasteHint','comments.imageUploading');
                """);
            migrationBuilder.DropTable(
                name: "TaskComments");
        }
    }
}
