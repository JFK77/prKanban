using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using PrKanban.Data;

namespace PrKanban.Migrations;

[DbContext(typeof(PrKanbanContext))]
[Migration("20240101000001_ValidatedBaseline")]
public sealed class ValidatedBaseline : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("""
            CREATE TEMP TABLE "__prkanban_baseline_guard" (
                "Valid" INTEGER NOT NULL CONSTRAINT "CK_PrankanbanBaseline_CompatibleSchema" CHECK ("Valid" = 1)
            );
            INSERT INTO "__prkanban_baseline_guard" ("Valid")
            SELECT CASE
                WHEN NOT EXISTS (
                    SELECT 1 FROM sqlite_master WHERE type = 'table'
                      AND name NOT LIKE 'sqlite_%'
                      AND name NOT IN ('__EFMigrationsHistory', '__EFMigrationsLock'))
                  AND NOT EXISTS (SELECT 1 FROM "__EFMigrationsHistory")
                THEN 1
                WHEN (SELECT count(*) FROM sqlite_master WHERE type = 'table' AND name IN (
                    'AspNetRoles', 'AspNetUsers', 'AspNetRoleClaims', 'AspNetUserClaims',
                    'AspNetUserLogins', 'AspNetUserRoles', 'AspNetUserTokens', 'BoardConfigs', 'Tasks')) = 9
                  AND EXISTS (SELECT 1 FROM "__EFMigrationsHistory"
                              WHERE "MigrationId" = '20261115000100_AddTranslations')
                  AND NOT EXISTS (SELECT 1 FROM sqlite_master WHERE type = 'table' AND name IN ('Task', 'BoardConfig'))
                  AND (SELECT count(*) FROM pragma_table_info('AspNetUsers') WHERE name IN (
                    'Id', 'FullName', 'ProfilePictureUrl', 'CreatedAt', 'UpdatedAt', 'LastLoginAt',
                    'UserName', 'NormalizedUserName', 'Email', 'NormalizedEmail', 'EmailConfirmed',
                    'PasswordHash', 'SecurityStamp', 'ConcurrencyStamp', 'PhoneNumber',
                    'PhoneNumberConfirmed', 'TwoFactorEnabled', 'LockoutEnd', 'LockoutEnabled',
                    'AccessFailedCount')) = 20
                  AND (SELECT count(*) FROM pragma_table_info('Tasks') WHERE name IN (
                    'Id', 'Title', 'TaskType', 'Owner', 'Customer', 'Description', 'Tags',
                    'TagsJson', 'ColumnName', 'SubColumnName', 'IsArchived', 'UserId',
                    'CreatedAt', 'UpdatedAt')) = 14
                  AND (SELECT count(*) FROM pragma_table_info('BoardConfigs') WHERE name IN (
                    'Id', 'UserId', 'ColumnOrderJson', 'SubColumnMappingJson', 'WipLimitsJson',
                    'TagsConfigJson', 'Theme', 'CreatedAt', 'UpdatedAt')) = 9
                THEN 1 ELSE 0 END;
            DROP TABLE "__prkanban_baseline_guard";

            CREATE TABLE IF NOT EXISTS "AspNetRoles" (
                "Id" TEXT NOT NULL PRIMARY KEY, "Name" TEXT NULL, "NormalizedName" TEXT NULL,
                "ConcurrencyStamp" TEXT NULL
            );
            CREATE TABLE IF NOT EXISTS "AspNetUsers" (
                "Id" TEXT NOT NULL PRIMARY KEY, "FullName" TEXT NULL, "ProfilePictureUrl" TEXT NULL,
                "CreatedAt" TEXT NOT NULL, "UpdatedAt" TEXT NOT NULL, "LastLoginAt" TEXT NULL,
                "UserName" TEXT NULL, "NormalizedUserName" TEXT NULL, "Email" TEXT NULL,
                "NormalizedEmail" TEXT NULL, "EmailConfirmed" INTEGER NOT NULL,
                "PasswordHash" TEXT NULL, "SecurityStamp" TEXT NULL, "ConcurrencyStamp" TEXT NULL,
                "PhoneNumber" TEXT NULL, "PhoneNumberConfirmed" INTEGER NOT NULL,
                "TwoFactorEnabled" INTEGER NOT NULL, "LockoutEnd" TEXT NULL,
                "LockoutEnabled" INTEGER NOT NULL, "AccessFailedCount" INTEGER NOT NULL
            );
            CREATE TABLE IF NOT EXISTS "AspNetRoleClaims" (
                "Id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT, "RoleId" TEXT NOT NULL,
                "ClaimType" TEXT NULL, "ClaimValue" TEXT NULL,
                FOREIGN KEY ("RoleId") REFERENCES "AspNetRoles" ("Id") ON DELETE CASCADE
            );
            CREATE TABLE IF NOT EXISTS "AspNetUserClaims" (
                "Id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT, "UserId" TEXT NOT NULL,
                "ClaimType" TEXT NULL, "ClaimValue" TEXT NULL,
                FOREIGN KEY ("UserId") REFERENCES "AspNetUsers" ("Id") ON DELETE CASCADE
            );
            CREATE TABLE IF NOT EXISTS "AspNetUserLogins" (
                "LoginProvider" TEXT NOT NULL, "ProviderKey" TEXT NOT NULL,
                "ProviderDisplayName" TEXT NULL, "UserId" TEXT NOT NULL,
                PRIMARY KEY ("LoginProvider", "ProviderKey"),
                FOREIGN KEY ("UserId") REFERENCES "AspNetUsers" ("Id") ON DELETE CASCADE
            );
            CREATE TABLE IF NOT EXISTS "AspNetUserRoles" (
                "UserId" TEXT NOT NULL, "RoleId" TEXT NOT NULL, PRIMARY KEY ("UserId", "RoleId"),
                FOREIGN KEY ("UserId") REFERENCES "AspNetUsers" ("Id") ON DELETE CASCADE,
                FOREIGN KEY ("RoleId") REFERENCES "AspNetRoles" ("Id") ON DELETE CASCADE
            );
            CREATE TABLE IF NOT EXISTS "AspNetUserTokens" (
                "UserId" TEXT NOT NULL, "LoginProvider" TEXT NOT NULL, "Name" TEXT NOT NULL,
                "Value" TEXT NULL, PRIMARY KEY ("UserId", "LoginProvider", "Name"),
                FOREIGN KEY ("UserId") REFERENCES "AspNetUsers" ("Id") ON DELETE CASCADE
            );
            CREATE TABLE IF NOT EXISTS "BoardConfigs" (
                "Id" TEXT NOT NULL PRIMARY KEY, "UserId" TEXT NOT NULL,
                "ColumnOrderJson" TEXT NULL, "SubColumnMappingJson" TEXT NULL, "WipLimitsJson" TEXT NULL,
                "TagsConfigJson" TEXT NULL, "Theme" TEXT NOT NULL DEFAULT 'light',
                "CreatedAt" TEXT NOT NULL, "UpdatedAt" TEXT NOT NULL,
                FOREIGN KEY ("UserId") REFERENCES "AspNetUsers" ("Id") ON DELETE CASCADE
            );
            CREATE TABLE IF NOT EXISTS "Tasks" (
                "Id" TEXT NOT NULL PRIMARY KEY, "Title" TEXT NOT NULL, "TaskType" TEXT NULL,
                "Owner" TEXT NULL, "Customer" TEXT NULL, "Description" TEXT NULL,
                "Tags" TEXT NOT NULL, "TagsJson" TEXT NULL, "ColumnName" TEXT NOT NULL,
                "SubColumnName" TEXT NULL, "IsArchived" INTEGER NOT NULL, "UserId" TEXT NOT NULL,
                "CreatedAt" TEXT NOT NULL, "UpdatedAt" TEXT NOT NULL,
                FOREIGN KEY ("UserId") REFERENCES "AspNetUsers" ("Id") ON DELETE CASCADE
            );
            CREATE INDEX IF NOT EXISTS "IX_AspNetRoleClaims_RoleId" ON "AspNetRoleClaims" ("RoleId");
            CREATE UNIQUE INDEX IF NOT EXISTS "RoleNameIndex" ON "AspNetRoles" ("NormalizedName");
            CREATE INDEX IF NOT EXISTS "IX_AspNetUserClaims_UserId" ON "AspNetUserClaims" ("UserId");
            CREATE INDEX IF NOT EXISTS "IX_AspNetUserLogins_UserId" ON "AspNetUserLogins" ("UserId");
            CREATE INDEX IF NOT EXISTS "IX_AspNetUserRoles_RoleId" ON "AspNetUserRoles" ("RoleId");
            CREATE INDEX IF NOT EXISTS "EmailIndex" ON "AspNetUsers" ("NormalizedEmail");
            CREATE UNIQUE INDEX IF NOT EXISTS "UserNameIndex" ON "AspNetUsers" ("NormalizedUserName");
            CREATE UNIQUE INDEX IF NOT EXISTS "IX_BoardConfigs_UserId" ON "BoardConfigs" ("UserId");
            CREATE INDEX IF NOT EXISTS "IX_Tasks_ColumnName" ON "Tasks" ("ColumnName");
            CREATE INDEX IF NOT EXISTS "IX_Tasks_CreatedAt" ON "Tasks" ("CreatedAt");
            CREATE INDEX IF NOT EXISTS "IX_Tasks_UpdatedAt" ON "Tasks" ("UpdatedAt");
            CREATE INDEX IF NOT EXISTS "IX_Tasks_UserId" ON "Tasks" ("UserId");
            CREATE INDEX IF NOT EXISTS "IX_Tasks_UserId_IsArchived" ON "Tasks" ("UserId", "IsArchived");
            """);
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        throw new NotSupportedException("The baseline may include existing data and cannot be rolled back automatically.");
    }
}
