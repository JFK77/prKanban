# prKanban

Kanban application with an ASP.NET Core 10 backend, SQLite database and
ASP.NET Core Identity authentication.

## Local development

Install the .NET 10 SDK. Check `ConnectionStrings:DefaultConnection` in
`Backend/PrKanban.Backend/appsettings.json` and configure a local SQLite path
whose parent directory exists. Do not point development at the production
database. Existing EF Core migrations run automatically on application startup;
back up existing data before running a new version.
An empty isolated database and a synthetic older migration state have been tested.
Compatibility with actual older databases is not established; see
[known bugs](KNOWN_BUGS.md) and test an authorized backup before upgrading.

From the repository root:

```powershell
dotnet run --project Backend\PrKanban.Backend\PrKanban.Backend.csproj --launch-profile http
```

Open [http://localhost:5000](http://localhost:5000). Swagger is available at
`http://localhost:5000/swagger` in Development.
Public registration is disabled; administrators create accounts. The
[handover](ADMIN_HANDOVER.md#initial-administrator-and-recovery) describes the
local recovery tool for an initialized database without an active administrator.

## Sharing links

Select a task, customer, project or deliverable and copy the browser address,
or use **Copy link** in its actions menu. Links retain the selected view and
board context. Recipients must sign in and have access to the linked item.

## Table editing

Select a cell to edit it, then use the check mark or Enter to save; Escape or
the cross cancels. The task title opens its details; use **Edit title** in its
actions menu to edit it in the table. Project and deliverable edits choose a destination deliverable. Close
the task editor before editing cells. Estimates and contracted time budgets
accept durations such as `1d 2h`; an empty value clears them.
Select two or more tasks to bulk-edit these durations and the billing type.
Use **Clear duration** or **Not specified** to remove a value from the selection.
The table and task details show the creator and creation date. Use the
**Created by** board filter to filter tasks by creator across views. Creator
identity comes from the existing task account; older tasks without a resolvable
account display a dash. Creation details are read-only.

## Documentation

- [Backend and API](Backend/PrKanban.Backend/README.md)
- [Time tracking user guide](BENUTZERHANDBUCH-ZEITERFASSUNG.md)
- [IIS, HTTPS and backup handover](ADMIN_HANDOVER.md)
- [Historical bug note](KNOWN_BUGS.md)

The application runs from `Backend/PrKanban.Backend/wwwroot`.
