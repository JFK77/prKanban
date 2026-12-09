using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace PrKanban.Backend.Migrations;

public partial class ProjectScopedTaskTypesAndTags : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("""
            ALTER TABLE "TaskTypeDefinitions" RENAME TO "__LegacyTaskTypeDefinitions";
            ALTER TABLE "TagConfigurations" RENAME TO "__LegacyTagConfigurations";
            CREATE TABLE "TaskTypeDefinitions" (
                "ProjectId" TEXT NOT NULL, "Name" TEXT NOT NULL, "Color" TEXT NOT NULL, "PathJson" TEXT NOT NULL,
                CONSTRAINT "PK_TaskTypeDefinitions" PRIMARY KEY ("ProjectId", "Name"),
                CONSTRAINT "FK_TaskTypeDefinitions_Projects_ProjectId" FOREIGN KEY ("ProjectId") REFERENCES "Projects" ("Id") ON DELETE CASCADE
            );
            CREATE TABLE "TagConfigurations" (
                "ProjectId" TEXT NOT NULL, "Name" TEXT NOT NULL, "Color" TEXT NOT NULL,
                "SortOrder" INTEGER NOT NULL, "CreatedAt" TEXT NOT NULL, "UpdatedAt" TEXT NOT NULL,
                CONSTRAINT "PK_TagConfigurations" PRIMARY KEY ("ProjectId", "Name"),
                CONSTRAINT "FK_TagConfigurations_Projects_ProjectId" FOREIGN KEY ("ProjectId") REFERENCES "Projects" ("Id") ON DELETE CASCADE,
                CONSTRAINT "CK_TagConfigurations_Name" CHECK (length("Name") BETWEEN 1 AND 100 AND "Name" = trim("Name")),
                CONSTRAINT "CK_TagConfigurations_Color" CHECK (length("Color") = 7 AND substr("Color", 1, 1) = '#' AND substr("Color", 2) NOT GLOB '*[^0-9A-Fa-f]*'),
                CONSTRAINT "CK_TagConfigurations_SortOrder" CHECK ("SortOrder" >= 0)
            );
            INSERT INTO "TaskTypeDefinitions" ("ProjectId", "Name", "Color", "PathJson")
            SELECT project."Id", definition."Name", definition."Color",
                (SELECT json_group_array("Id") FROM (
                    SELECT column."Id" FROM json_each(CASE WHEN json_valid(definition."PathJson") THEN definition."PathJson" ELSE '[]' END) path
                    JOIN "ProjectBoardColumns" column ON column."ProjectId" = project."Id" AND column."MasterColumnName" = path.value
                    WHERE path.type = 'text' AND column."MasterColumnName" <> 'Backlog'
                    GROUP BY column."Id" ORDER BY min(CAST(path.key AS INTEGER)), column."SortOrder", column."Id"
                ))
            FROM "Projects" project CROSS JOIN "__LegacyTaskTypeDefinitions" definition;
            INSERT INTO "TagConfigurations" ("ProjectId", "Name", "Color", "SortOrder", "CreatedAt", "UpdatedAt")
            SELECT project."Id", tag."Name", tag."Color", tag."SortOrder", tag."CreatedAt", tag."UpdatedAt"
            FROM "Projects" project CROSS JOIN "__LegacyTagConfigurations" tag;

            UPDATE "Tasks" SET "TaskType" = 'task'
            WHERE ("TaskType" IS NULL OR trim("TaskType") = '')
              AND EXISTS (SELECT 1 FROM "TaskDeliverables" a JOIN "Deliverables" d ON d."Id" = a."DeliverableId" WHERE a."TaskId" = "Tasks"."Id");
            INSERT OR IGNORE INTO "TaskTypeDefinitions" ("ProjectId", "Name", "Color", "PathJson")
            SELECT DISTINCT deliverable."ProjectId", task."TaskType", '#64748b',
                (SELECT json_group_array("Id") FROM (
                    SELECT column."Id" FROM "ProjectBoardColumns" column
                    WHERE column."ProjectId" = deliverable."ProjectId" AND column."MasterColumnName" <> 'Backlog'
                    ORDER BY column."SortOrder", column."Id"
                ))
            FROM "Tasks" task JOIN "TaskDeliverables" assignment ON assignment."TaskId" = task."Id"
            JOIN "Deliverables" deliverable ON deliverable."Id" = assignment."DeliverableId";

            -- Invalid legacy names and malformed JSON remain unchanged on tasks but cannot satisfy the existing tag constraints.
            INSERT OR IGNORE INTO "TagConfigurations" ("ProjectId", "Name", "Color", "SortOrder", "CreatedAt", "UpdatedAt")
            SELECT DISTINCT deliverable."ProjectId", tag.value, '#64748b', 0,
                strftime('%Y-%m-%d %H:%M:%f', 'now'), strftime('%Y-%m-%d %H:%M:%f', 'now')
            FROM "Tasks" task JOIN "TaskDeliverables" assignment ON assignment."TaskId" = task."Id"
            JOIN "Deliverables" deliverable ON deliverable."Id" = assignment."DeliverableId"
            JOIN json_each(CASE WHEN json_valid(task."TagsJson") THEN task."TagsJson" ELSE '[]' END) tag
            WHERE tag.type = 'text' AND length(tag.value) BETWEEN 1 AND 100 AND tag.value = trim(tag.value);

            CREATE TABLE "__ProjectWorkflowMissingPositions" (
                "TaskId" TEXT PRIMARY KEY, "ProjectId" TEXT NOT NULL, "ColumnId" TEXT
            );
            INSERT INTO "__ProjectWorkflowMissingPositions"
            SELECT task."Id", deliverable."ProjectId",
                (SELECT column."Id" FROM "ProjectBoardColumns" column
                 WHERE column."ProjectId" = deliverable."ProjectId"
                   AND column."MasterColumnName" = CASE lower(trim(task."ColumnName"))
                       WHEN 'backlog' THEN 'Backlog'
                       WHEN 'analysis' THEN 'Analysis'
                       WHEN 'inprogress' THEN 'InProgress'
                       WHEN 'in progress' THEN 'InProgress'
                       WHEN 'done' THEN 'Done'
                       ELSE 'ToDo' END
                   AND (column."MasterColumnName" = 'Backlog' OR EXISTS
                       (SELECT 1 FROM json_each(type."PathJson") path WHERE path.value = column."Id"))
                 ORDER BY column."SortOrder", column."Id" LIMIT 1)
            FROM "Tasks" task JOIN "TaskDeliverables" assignment ON assignment."TaskId" = task."Id"
            JOIN "Deliverables" deliverable ON deliverable."Id" = assignment."DeliverableId"
            JOIN "TaskTypeDefinitions" type ON type."ProjectId" = deliverable."ProjectId" AND type."Name" = task."TaskType"
            WHERE NOT EXISTS (SELECT 1 FROM "ProjectBoardTaskPositions" position WHERE position."TaskId" = task."Id");

            CREATE TABLE "__ProjectWorkflowMoves" ("TaskId" TEXT PRIMARY KEY, "ProjectId" TEXT NOT NULL);
            INSERT INTO "__ProjectWorkflowMoves"
            SELECT task."Id", deliverable."ProjectId"
            FROM "Tasks" task JOIN "TaskDeliverables" assignment ON assignment."TaskId" = task."Id"
            JOIN "Deliverables" deliverable ON deliverable."Id" = assignment."DeliverableId"
            JOIN "ProjectBoardTaskPositions" position ON position."TaskId" = task."Id"
            JOIN "ProjectBoardColumns" column ON column."Id" = position."ProjectBoardColumnId"
            JOIN "TaskTypeDefinitions" type ON type."ProjectId" = deliverable."ProjectId" AND type."Name" = task."TaskType"
            WHERE column."ProjectId" <> deliverable."ProjectId"
               OR column."MasterColumnName" <> CASE lower(trim(task."ColumnName"))
                    WHEN 'backlog' THEN 'Backlog'
                    WHEN 'analysis' THEN 'Analysis'
                    WHEN 'inprogress' THEN 'InProgress'
                    WHEN 'in progress' THEN 'InProgress'
                    WHEN 'done' THEN 'Done'
                    ELSE 'ToDo' END
               OR (column."MasterColumnName" <> 'Backlog' AND NOT EXISTS
                    (SELECT 1 FROM json_each(type."PathJson") path WHERE path.value = column."Id"));
            INSERT INTO "__ProjectWorkflowMoves"
            SELECT "TaskId", "ProjectId" FROM "__ProjectWorkflowMissingPositions" WHERE "ColumnId" IS NULL;
            INSERT INTO "ProjectBoardColumns" ("Id", "ProjectId", "Name", "MasterColumnName", "SortOrder", "ShowSubLanes")
            SELECT lower(hex(randomblob(16))), project."Id", 'Backlog', 'Backlog', 0, 0
            FROM "Projects" project WHERE EXISTS (SELECT 1 FROM "__ProjectWorkflowMoves" move WHERE move."ProjectId" = project."Id")
              AND NOT EXISTS (SELECT 1 FROM "ProjectBoardColumns" column WHERE column."ProjectId" = project."Id" AND column."MasterColumnName" = 'Backlog');
            INSERT INTO "TaskStatusEvents" ("TaskId", "ColumnName", "SubColumnName", "OccurredAt", "IsBaseline")
            SELECT task."Id", 'Backlog', 'Backlog', strftime('%Y-%m-%d %H:%M:%f+00:00', 'now'), 0
            FROM "Tasks" task JOIN "__ProjectWorkflowMoves" move ON move."TaskId" = task."Id"
            WHERE lower(trim(task."ColumnName")) <> 'backlog' OR task."SubColumnName" IS NOT 'Backlog';
            UPDATE "Tasks" SET "ColumnName" = 'Backlog', "SubColumnName" = 'Backlog'
            WHERE "Id" IN (SELECT "TaskId" FROM "__ProjectWorkflowMoves");
            WITH targets AS (
                SELECT move."TaskId", (SELECT column."Id" FROM "ProjectBoardColumns" column
                    WHERE column."ProjectId" = move."ProjectId" AND column."MasterColumnName" = 'Backlog'
                    ORDER BY column."SortOrder", column."Id" LIMIT 1) AS "ColumnId",
                    row_number() OVER (PARTITION BY move."ProjectId" ORDER BY move."TaskId") AS "Rank"
                FROM "__ProjectWorkflowMoves" move
            )
            UPDATE "ProjectBoardTaskPositions" SET
                "SortOrder" = coalesce((SELECT max(existing."SortOrder") FROM "ProjectBoardTaskPositions" existing
                    WHERE existing."ProjectBoardColumnId" = targets."ColumnId"), 0) + targets."Rank" * 1024.0,
                "ProjectBoardColumnId" = targets."ColumnId"
            FROM targets WHERE "ProjectBoardTaskPositions"."TaskId" = targets."TaskId";
            WITH targets AS (
                SELECT missing."TaskId", coalesce(missing."ColumnId",
                    (SELECT column."Id" FROM "ProjectBoardColumns" column
                     WHERE column."ProjectId" = missing."ProjectId" AND column."MasterColumnName" = 'Backlog'
                     ORDER BY column."SortOrder", column."Id" LIMIT 1)) AS "ColumnId"
                FROM "__ProjectWorkflowMissingPositions" missing
            ),
            ranked AS (
                SELECT targets."TaskId", targets."ColumnId",
                    row_number() OVER (PARTITION BY targets."ColumnId" ORDER BY targets."TaskId") AS "Rank"
                FROM targets
            )
            INSERT INTO "ProjectBoardTaskPositions" ("TaskId", "ProjectBoardColumnId", "SortOrder")
            SELECT ranked."TaskId", ranked."ColumnId",
                coalesce((SELECT max(existing."SortOrder") FROM "ProjectBoardTaskPositions" existing
                    WHERE existing."ProjectBoardColumnId" = ranked."ColumnId"), 0) + ranked."Rank" * 1024.0
            FROM ranked;
            DROP TABLE "__ProjectWorkflowMoves";
            DROP TABLE "__ProjectWorkflowMissingPositions";
            """);
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("""
            CREATE TABLE "__DowngradeTypes" ("ProjectId" TEXT NOT NULL, "Name" TEXT NOT NULL, "Color" TEXT NOT NULL, "PathJson" TEXT NOT NULL);
            INSERT INTO "__DowngradeTypes"
            SELECT definition."ProjectId", definition."Name", definition."Color",
                (SELECT json_group_array("MasterColumnName") FROM (
                    SELECT column."MasterColumnName" FROM json_each(CASE WHEN json_valid(definition."PathJson") THEN definition."PathJson" ELSE '[]' END) path
                    JOIN "ProjectBoardColumns" column ON column."Id" = path.value AND column."ProjectId" = definition."ProjectId"
                    WHERE path.type = 'text' AND column."MasterColumnName" <> 'Backlog'
                    GROUP BY column."MasterColumnName" ORDER BY min(CAST(path.key AS INTEGER))
                )) FROM "TaskTypeDefinitions" definition;
            CREATE TABLE "__DowngradeGuard" ("Value" INTEGER NOT NULL CONSTRAINT "CK_ProjectDefinitions_DowngradeWouldLoseData" CHECK ("Value" = 0));
            INSERT INTO "__DowngradeGuard" VALUES (CASE WHEN
                EXISTS (SELECT 1 FROM "__DowngradeTypes" GROUP BY "Name" HAVING count(DISTINCT "Color") > 1 OR count(DISTINCT "PathJson") > 1)
                OR EXISTS (SELECT 1 FROM "TagConfigurations" GROUP BY "Name" HAVING count(DISTINCT "Color") > 1 OR count(DISTINCT "SortOrder") > 1 OR count(DISTINCT "CreatedAt") > 1 OR count(DISTINCT "UpdatedAt") > 1)
                OR EXISTS (SELECT 1 FROM "TaskTypeDefinitions" definition
                    JOIN "__DowngradeTypes" downgraded ON downgraded."ProjectId" = definition."ProjectId" AND downgraded."Name" = definition."Name"
                    WHERE NOT json_valid(definition."PathJson") OR definition."PathJson" <> (SELECT json_group_array("Id") FROM (
                        SELECT column."Id" FROM json_each(downgraded."PathJson") path
                        JOIN "ProjectBoardColumns" column ON column."ProjectId" = definition."ProjectId" AND column."MasterColumnName" = path.value
                        GROUP BY column."Id" ORDER BY min(CAST(path.key AS INTEGER)), column."SortOrder", column."Id"
                    )))
                THEN 1 ELSE 0 END);
            DROP TABLE "__DowngradeGuard";
            INSERT OR REPLACE INTO "__LegacyTaskTypeDefinitions" ("Name", "Color", "PathJson")
            SELECT "Name", min("Color"), min("PathJson") FROM "__DowngradeTypes" GROUP BY "Name";
            INSERT OR REPLACE INTO "__LegacyTagConfigurations" ("Name", "Color", "SortOrder", "CreatedAt", "UpdatedAt")
            SELECT "Name", min("Color"), min("SortOrder"), min("CreatedAt"), min("UpdatedAt") FROM "TagConfigurations" GROUP BY "Name";
            DROP TABLE "__DowngradeTypes";
            DROP TABLE "TaskTypeDefinitions";
            DROP TABLE "TagConfigurations";
            ALTER TABLE "__LegacyTaskTypeDefinitions" RENAME TO "TaskTypeDefinitions";
            ALTER TABLE "__LegacyTagConfigurations" RENAME TO "TagConfigurations";
            """);
    }
}
