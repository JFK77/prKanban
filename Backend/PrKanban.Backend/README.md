# PrKanban Backend

ASP.NET Core 10 application using SQLite and ASP.NET Core Identity. The backend
also serves the frontend from `wwwroot`.
The main page's custom styles are in `wwwroot/board.css`, the admin page's
styles are in `wwwroot/admin.css`, and the main page's HTML-safety helpers are
in `wwwroot/html-safety.js`; time input helpers are in
`wwwroot/hours.mjs` (including smart clock and duration parsing), task
normalization is in `wwwroot/task-normalization.mjs`,
and the weekly conflict dialog is in `wwwroot/day-conflict-dialog.mjs`.
Weekly labels and booking comments use ISO 8601 calendar weeks.
Application logic is still largely in `wwwroot/board.js`. The
synchronous `wwwroot/theme.js` initializes the theme before the page body is
rendered; `wwwroot/login-modal.js` runs before the main module.

The checked-in local Tailwind, Font Awesome, jsPDF and AutoTable assets are
generated from pinned dependencies in `Backend/PrKanban.FrontendAssets`, with
their licenses alongside them. After changing frontend markup or dependencies,
use Node.js 24 and run `npm ci` followed by `npm run build` in that directory.
`npm run check` rebuilds in a temporary directory and fails if any generated
asset is missing or differs. Install the browser-test dependencies as well,
restore the local .NET tools with `dotnet tool restore`, then run
`.\run-checks.ps1` from the repository root for the current checks. Fresh and
synthetic historical databases are exercised; actual older databases still need
an authorized upgrade and restore test.

## Local development

See the [repository README](../../README.md) for startup and database
configuration. Migrations are applied at startup; do not create a new initial
migration when setting up an existing checkout. The baseline rejects missing
history and some incompatible schemas; it cannot establish that all real legacy
databases are safe to upgrade. See [Known Bugs](../../KNOWN_BUGS.md).

Application-managed writable SQLite connections enable WAL and a 15-second
`busy_timeout` when opened. The default connection string includes
`Default Timeout=15`; any environment or deployment override must include it too.
EF Core's read-only existence probe does not change the journal mode, and
connections opened outside the application's configured DbContext, including the
design-time factory and already-open externally supplied connections, do not get
this interceptor. SQLite's busy handler and provider command timeout interact;
they do not guarantee an exact request duration.

WAL requires local storage and directory permissions for SQLite sidecar files.
Do not copy a live database file by itself: use a consistent SQLite online backup
or stop all writers and follow the backup procedure. Check restore and deployment
on an isolated copy before enabling this change in production.

The API is available at `http://localhost:5000` with the `http` launch profile.
Swagger UI and its document are available only in Development. In Production,
unhandled exceptions before the response starts return generic Problem Details
without exception details; the server logs the underlying error.
Responses also set `X-Content-Type-Options: nosniff`,
`X-Frame-Options: SAMEORIGIN`, and `Referrer-Policy: strict-origin-when-cross-origin`.
Embedding the app in a frame on another origin is therefore not supported.

For TLS termination at a reverse proxy, forwarding is opt-in. Configure exact
trusted proxy IP addresses as `ReverseProxy:TrustedProxies:0`,
`ReverseProxy:TrustedProxies:1`, etc. (environment variables use
`ReverseProxy__TrustedProxies__0`). Only `X-Forwarded-Proto` is processed, for
one hop; forwarded client addresses and hosts are not enabled. The proxy must
replace any client-supplied forwarded headers. Invalid IP addresses prevent
startup; do not list untrusted clients or networks. Verify the actual remote
address, IIS integration, HTTPS redirects and cookie flags in staging before
deployment. Without configured addresses this application does not explicitly
enable forwarded-header middleware; hosting middleware may still apply its own
settings.

The localhost development CORS policy is enabled only in Development.
Production clients must use the app's same origin; cross-origin clients require
an explicitly reviewed deployment change rather than the development policy.

### Deployment smoke (explicitly approved target only)

Use the approved HTTPS URL and a dedicated active test account with access to
test data. Verify the certificate and final origin, load the login page, sign
in through the UI, and check that `/api/v1/auth/user` and `/api/v1/tasks`
return 200 and show the expected test account/data. Check that the application
cookie is Secure and HttpOnly and that the browser reports no mixed content;
then sign out. Do not create, edit or delete business data, and do not record
credentials or returned task content in logs. A failed check is not a pass.
Login is not strictly read-only: it updates `LastLoginAt`, and failed attempts
may trigger account lockout. Production requires separate operational approval.
These deployment checks are not part of `run-checks.ps1`.

All API requests other than GET, HEAD and OPTIONS require an ASP.NET Core
antiforgery token, including login, logout and multipart uploads. Same-origin
clients first GET `/api/v1/auth/antiforgery`, retain its HttpOnly cookie and send
the returned `requestToken` in the `X-CSRF-TOKEN` header. Tokens are bound to
the current authenticated identity: obtain a new one after login or logout.
Missing or invalid tokens receive HTTP 400. Existing third-party write clients
must be updated; this is an intentional API compatibility change. The bundled
frontend obtains a fresh token before each write.

Time-entry APIs require the Admin or User role for reads and writes, including
period locking. Accounts without either role can no longer access these routes;
the future guest and project-membership permissions are not yet implemented.

Tasks are assigned to system accounts via nullable `assigneeId`; null means
Not Assigned and does not create an account. `GET /api/v1/assignees` returns
IDs, names and activation status to Admin and User. Deactivated users remain
visible on existing assignments but cannot be newly assigned. Assignment does
not grant permissions, and `userId` remains the task creator. An omitted
`assigneeId` on creation uses the project `defaultAssigneeId`; an explicit
null overrides it. On updates, omission preserves the assignment and null
clears it. Legacy `owner` write/filter parameters and `defaultAssignee` writes
are rejected; API clients must use IDs. Responses retain `owner` as the current
display name.

The assignment migration preserves the historical task Owner and project
DefaultAssignee text in the database. It associates an exact, uniquely matching
full name with the corresponding account, except for unassigned placeholders;
unknown and duplicate names remain unassigned. A matching name is not proof of
identity: review migrated assignments against the preserved values before
relying on them. A deactivated project default must be replaced or explicitly
overridden when creating a task.

Online SQLite backup is disabled until `Backups:Directory` (environment variable
`Backups__Directory`) names an existing absolute directory outside `wwwroot` with
no symbolic-link or junction components. Restrict its OS permissions to the app
identity and authorized backup operators; it must not be exposed by IIS or any
other web server. An authenticated Admin can POST
`/api/v1/admin/database/backups` with a valid antiforgery token. The app creates
a uniquely named SQLite backup there and returns only its filename and creation
time. Only one backup can run per application process; another request receives
409. A missing or invalid configuration returns 503. The application does not
schedule, encrypt, remove or manage retention of backups. Back up application
configuration and Data Protection keys separately and verify restores on an
isolated system. Multiple app processes require external coordination.

WIP limits can be configured by clicking a column or subcolumn count. Main-board
Doing and Done lanes and each project board's columns or sublanes have separate
limits. Limits are shared in the database, refreshed when loading tasks or
switching boards, and warn when exceeded without blocking moves. Admin and User
roles can change them.

Existing browser-local WIP settings are not automatically imported: different
browsers may contain conflicting values. After updating, review and re-enter
the desired shared limits. The previous values remain under the browser's
`kanban_wipLimits` localStorage key. The migration initializes the original
main-board Doing defaults (To Do 5, Analysis 4,
In Progress 3); project-board limits are initially unset.

- `GET /api/v1/board-wip-limits` - Read all shared limits
- `PUT /api/v1/board-wip-limits` - Set or clear one column/lane limit

Task-type names, colors and permitted workflow columns are shared in the
database for all main and project boards. Admins manage them under
**Administration > Task Types**; Admins and Users can read them. Renaming a
type updates its tasks atomically. A type in use cannot be deleted: reassign
its tasks first. Deleting a type never deletes tasks.

The migration retains every existing task type, using a neutral color and full
workflow when no shared configuration exists, and supplies the original default
types. Browser-local task-type configurations are no longer read or imported;
any existing browser storage entries are left untouched.

- `GET /api/v1/task-types` - Read shared definitions
- `POST /api/v1/task-types` - Create a definition (Admin)
- `PUT /api/v1/task-types?name=...` - Update or rename a definition (Admin)
- `DELETE /api/v1/task-types?name=...` - Delete an unused definition (Admin)

Tag names and colors are shared through `/api/v1/tags`. Admins manage them in
Administration; Admins and Users can read them. Used tags cannot be renamed or
deleted until their task assignments are removed. Unknown task tags remain
visible and are retained when tasks are edited. If the API is unavailable, the
board shows an error rather than silently using local configuration.

Browser-local tag configurations are no longer read or imported; existing
browser storage entries are left untouched. Admins can still inspect each
historical `BoardConfigs.TagsConfigJson` source as its original
text and preview valid name/color definitions in Administration. Selected
definitions are imported only after confirmation; a differing name, color or
order causes a 409 and aborts the whole import. Malformed or unsupported sources
cannot be imported. Original data is
never deleted. If the import succeeds but the shared list cannot be reloaded,
the UI reports the partial success and blocks further imports until page reload.

- `GET /api/v1/tags` - Read shared definitions
- `GET /api/v1/tags/legacy-sources` - Inspect historical database sources (Admin)
- `POST /api/v1/tags` - Create a definition (Admin)
- `PUT /api/v1/tags?name=...` - Update or rename an unused tag (Admin)
- `DELETE /api/v1/tags?name=...` - Delete an unused tag (Admin)
- `POST /api/v1/tags/import` - Import without overwriting conflicts (Admin)

The four board columns can be collapsed independently using their side tabs.
Their open/closed state is shared across all visible swimlanes and is retained
while the page remains open. Dragging a task over a permitted collapsed column
opens it so a Doing or Done subcolumn can be selected. The Backlog and board
panels sit side by side; on narrow screens, scroll the board horizontally.
Use **Öffnen** or **Einklappen** in the board controls to open or collapse all
five panels without changing the swimlane grouping.
Swimlanes appear inside the board panels and stay aligned across columns.
Opening or closing a group in any panel applies to all panels; group counts
show the number of tasks in that panel.

The collapsible Backlog on the left holds tasks outside the workflow board.
Create tasks with its `+ Task` button, edit them by selecting a card, and move
them between the Backlog and permitted board columns by drag and drop or the
card's move menu. The task editor keeps Close and Save visible while its
contents scroll. Backlog tasks are stored through the same task API as board tasks.
The Estimate tab stores an optional task billing type (fixed price or T&M).
Existing tasks remain unspecified until a type is selected. This field does not
change billable time entries or billing reports.
Board notifications use green for success, yellow for warnings and red for
failures and deletions.

---

## 📚 IMPLEMENTED ENDPOINTS

### Authentication (AuthController)
- `POST /api/v1/auth/register` - Public registration is disabled (403 for valid requests)
- ✅ `POST /api/v1/auth/login` - Authenticate user
- ✅ `POST /api/v1/auth/logout` - End session
- ✅ `GET /api/v1/auth/user` - Get current user info

Authenticated requests reload local Identity roles before authorization. A role
change therefore applies on the next request even to an existing login cookie;
requests already in progress are not interrupted. The database must remain
available for this check.
An HTTP 401 means the browser is signed out; other current-user failures are
reported rather than silently treated as a successful logout.

### Tasks (TasksController)
- ✅ `GET /api/v1/tasks` - List all tasks visible to Admin and User roles (with filtering)
- ✅ `GET /api/v1/tasks/:id` - Get any task visible to Admin and User roles
- ✅ `POST /api/v1/tasks` - Create task
- ✅ `PUT /api/v1/tasks/:id` - Update task
- ✅ `PUT /api/v1/tasks/:id/position` - Move a task and atomically reorder the destination lane
- ✅ `DELETE /api/v1/tasks/:id` - Delete task
- ✅ `PUT /api/v1/tasks/:id/archive` - Archive task
- ✅ `PUT /api/v1/tasks/:id/restore` - Restore archived task

Admin and User accounts can view, edit, move, archive, restore and delete any
task. "Assigned to" identifies the person responsible for a task; it does not
control permissions. Other roles, including a future Customer role, do not have
task API access unless explicitly authorized.

Tasks are no longer cached in browser localStorage or displayed from a stale
cache when loading fails. Existing `kanban_tasks` entries are left untouched to
avoid deleting potentially unsynchronized legacy data; after reviewing and
backing up anything needed, users can remove them from their browser storage.
These old entries may still contain sensitive information until removed.

Task descriptions and comment bodies are sanitized on write and when returned
by the API, including older stored content. Read-time sanitization does not
alter the stored database values.

The task actions menu is available on Kanban cards, List and Table rows, and
the task editor. Move destinations follow the selected main or project board;
archived tasks can be restored or permanently deleted.

### Task comments

At the bottom of a saved task's **Details**, the Comments section shows shared comments, their authors and
timestamps. Admins and Users can add, edit and delete comments on any task.
The editor supports the same formatting, links, pasted inline images and image
resizing as the task description. Pasted images are uploaded immediately as
task attachments, scanned using the same rules as description images, and
remain attachments if a comment is cancelled or deleted. Removing an
attachment also removes access to any comment image referencing it.
Comment HTML is sanitized server-side and comments are deleted with their task.

- `GET /api/v1/tasks/:id/comments` - List comments
- `GET /api/v1/tasks/:id/comments/:commentId` - Get a comment
- `POST /api/v1/tasks/:id/comments` - Add a comment
- `PUT /api/v1/tasks/:id/comments/:commentId` - Edit a comment
- `DELETE /api/v1/tasks/:id/comments/:commentId` - Delete a comment

### Task attachments

- `GET /api/v1/tasks/:id/attachments` - List attachment metadata
- `GET /api/v1/tasks/:id/attachments/:attachmentId` - Get attachment metadata
- `POST /api/v1/tasks/:id/attachments` - Upload one file (up to 20 MB)
- `GET /api/v1/tasks/:id/attachments/:attachmentId/content` - Download a file or view a validated inline raster image
- `DELETE /api/v1/tasks/:id/attachments/:attachmentId` - Delete an attachment

Attachment contents are stored as SQLite BLOBs. Admins and Users can read,
upload and delete attachments on any task. Task descriptions are sanitized on the server and support
basic formatting, lists, links, and PNG/JPEG/GIF/WebP inline images.
Uploads with a declared length that differs from their content are rejected;
the service reads no more than one byte beyond the declared length.
Select an image and drag a resize handle to change its width while preserving
its aspect ratio. The size is saved with the task description.

New attachments and inline images are scanned locally by Microsoft Defender
before they are saved. Windows and an operational, up-to-date Microsoft
Defender Antivirus are required on the machine running the backend, including
the IIS server. The app finds the latest Defender platform `MpCmdRun.exe`, or
uses the absolute path configured as `AttachmentScanning:DefenderPath`.
The custom scan uses `-DisableRemediation`, which includes archives and ignores
file exclusions. Uploads are rejected if the scan detects a threat or cannot
complete; Defender exit code 2 can mean either a detection or a scan error.
Only two scans run at once, with a 60-second timeout per scan.

Uploads are temporarily written to a private per-scan directory under the
backend account's temporary folder and removed afterward. Ensure that account
has access to its temporary folder and that Defender can scan it. Test uploads
under the actual IIS application-pool identity before deploying; do not grant
the application pool administrator rights merely to enable scanning. A crash
can leave temporary files behind, so administrators should remove abandoned
`prkanban-scan-*` directories from that account's temporary folder.
Before production deployment, verify that a standard EICAR test file is
rejected through the app in a controlled test environment using the same IIS
identity and Defender policies. Such a test can trigger security alerts.

Existing attachments are not automatically scanned or removed. Antivirus
scanning reduces risk but cannot guarantee that a file is safe or detect every
macro, script, encrypted archive, or unknown threat. Review Defender's policies
for cloud-based protection and sample submission according to your data
handling requirements. Test the integration with
`dotnet run --project Backend\PrKanban.AttachmentSecurityChecks` from the
repository root; the checks simulate scanner results and do not test Defender's
malware signatures.

### Administration
- `GET /api/v1/admin/database` - Read the database provider and location
- `GET /api/v1/admin/users` and `GET /api/v1/admin/users/:id` - List or retrieve accounts
- `POST /api/v1/admin/users` - Create an account with the User or Admin role
- `PUT /api/v1/admin/users/:id` - Update account details, role and active status

These endpoints require an authenticated, active administrator. Deactivation is
stored as an Identity claim; it prevents sign-in and invalidates existing sessions
on their next request. It does not delete the account or its tasks. Administrators
cannot deactivate themselves or remove their own administrator role.

Administrators can create and edit customers, projects and deliverables in
the **Customers and projects** tab next to the Kanban filters, also accessible
from administration. The Kanban tab preserves the current board. The Dashboard
contains Kanban KPIs and Budget KPIs tabs. Kanban KPIs uses the current customer,
project, assignee, type, tag and archive filters for current WIP and flow history.
Master-board column and subcolumn changes are recorded automatically for new and
existing tasks. Existing tasks receive a baseline at migration time, not an
invented historical entry date. Cycle time and lead time are averages of recorded
completions in the last 30 UTC calendar days; throughput counts those completions.
Cycle time requires a known entry into In Progress since the previous completion;
lead time uses task creation. Each subsequent completion of a reopened task counts
again. The CFD shows known daily column states for the same period; control and
scatter charts use known cycle times, with the scatter chart showing the nearest
rank 85th percentile. Aging shows time in the current master column for active
tasks with known entry times. History follows current task attributes and filters,
not historical assignments; deleted tasks and their history are removed.
Select an individual control-chart or scatterplot point, or an Aging WIP bar,
to open its task on the Kanban board with the current filters preserved. When
scatterplot points overlap exactly, select the desired task from the offered list.
Budget KPIs displays budget and time-entry metrics and includes a billing
report assistant.
The **Table** tab shows the same filtered tasks, grouped by status by default
(or project-board column when a project is selected). The grouping selector
also offers assignee, task type, project, deliverable and no grouping. A second
selector adds subgroups; the shared expand and collapse controls affect all
table groups. Column headers sort tasks within each group, and each column has a
text filter; multiple column filters combine with the board filters. Selecting
a task opens the existing editor. The table shows
available task IDs, assignees, types, projects, deliverables and tags.
**Export to Excel** downloads the filtered table as an `.xlsx` file in the
displayed column and row order, including tasks in collapsed groups.
Select two or more tasks to edit their title, status, assignee, task type,
project, deliverable or tags in bulk. Group and header checkboxes select all filtered tasks in their scope,
including collapsed groups; changing filters removes excluded tasks from the
selection. Status options identify the project and its project-board status.
Choosing one changes only selected tasks in that project; selected tasks from
other projects or without a project remain unchanged. Tags are added or removed
without replacing other tags. A project change requires selecting a destination
deliverable; selecting a deliverable in another project moves the tasks there too.
Existing task IDs remain unchanged, and the destination project-board position
is derived from each task's master status. Changes
run one task at a time, and the result lists any failures; they are not an
atomic transaction. Close the task editor before starting bulk edits.
Users can browse the hierarchy and, like Admins, reorder items and move them
between valid parents. Only Admins can create items or edit their fields.
The expandable tree shows tasks under their deliverables, including archived
tasks marked as such. Tasks without a deliverable are not shown in the tree.
Admins and Users can drag customers, projects, deliverables and tasks to reorder
them or move them to another valid parent; the hierarchy order is independent
from Kanban card order.
Every project belongs to one customer;
every deliverable belongs to one project. Customer debtor numbers and CRM URLs,
project CRM links, order numbers and default assignees are optional.
Deliverable estimates and budgets are non-negative hours. The deliverable
overview calculates actual hours from task time entries; exceeding the budget is
allowed.
Each project has a unique, immutable 2–12 character alphanumeric short key,
beginning with a letter. New deliverable and task IDs start with that key.
IDs remain stable when items are reassigned; existing IDs are not changed.
Existing projects need a short key before new deliverables or tasks can be created.
The project's default assignee pre-fills new tasks and can be overridden.
Admins and Users can read the hierarchy and must select a deliverable for new
tasks. Existing unassigned tasks remain available and can be assigned when
edited. Budgets do not restrict task creation or time booking.

Each project has its own board. Administrators and assigned project leads can
use **Manage columns** to create, rename, reorder (by dragging the handle or
using the arrow buttons) and delete columns, map each
column to a master-board category, and optionally display Doing/Done subcolumns.
Backlog mappings do not support subcolumns. Columns containing tasks cannot be
remapped or deleted, and each master category must retain at least one mapping.

- `GET /api/v1/hierarchy` — hierarchy for Admin and User
- `POST /api/v1/hierarchy/customers`, `/projects`, `/deliverables` — create (Admin)
- `PUT /api/v1/hierarchy/{customers|projects|deliverables}/:id` — edit (Admin)
- `PUT /api/v1/hierarchy/{customers|projects|deliverables|tasks}/:id/position` — move/reorder (Admin and User)

### Languages and translations

The board language selector is immediately before the theme button. German is
the default; signed-in users' choices are saved with their accounts, while a
signed-out choice lasts for the current page. Administrators can edit German and
English texts in Administration > Translations. Reload the app to pick up saved
changes; deleted built-in keys fall back to their original texts. Text templates
may contain placeholders such as `{count}` which should be retained.

- `GET /api/v1/translations` - Read UI texts and built-in fallbacks
- `PUT /api/v1/auth/language` - Save `{"language":"de"}` or `{"language":"en"}` for the signed-in user
- `GET /api/v1/admin/translations` - List translations (administrator only)
- `GET`, `POST`, `PUT`, `DELETE /api/v1/admin/translations/:key` - Manage a translation (administrator only)

Task positions within columns are saved per task. Existing tasks without a saved
position retain their creation-time ordering until they are reordered.

---

## 🔐 SECURITY FEATURES CONFIGURED

- **ASP.NET Core Identity** - User management with password hashing
- **Cookie Authentication** - Session-based auth (httpOnly, SameSite, Secure on HTTPS)
- **Authorization** - [Authorize] attribute on protected endpoints
- **Password Policy** - 8 char min, digit required
- **Account Lockout** - 5 failed attempts = 15 min lockout
- **HTTPS** - Redirected when an HTTPS port is configured

---

## 🗄️ DATABASE

The SQLite path comes from `ConnectionStrings:DefaultConnection`. Use separate
databases for development and production. See the [IIS handover](../../ADMIN_HANDOVER.md)
for backup guidance.

---

## 📖 TESTING THE API

### 1. Obtain an Account

Public registration is disabled. An existing administrator creates accounts in
Administration. For recovery when no active administrator exists, see the
[IIS handover](../../ADMIN_HANDOVER.md).

### 2. Login
```bash
curl -X POST http://localhost:5000/api/v1/auth/login \
  -H "Content-Type: application/json" \
  -c cookies.txt \
  -d '{
    "email": "test@example.com",
    "password": "SecurePass123"
  }'
```

### 3. Get All Tasks
```bash
curl -X GET "http://localhost:5000/api/v1/tasks?column=todo" \
  -H "Content-Type: application/json" \
  -b cookies.txt
```

---

## 🧪 AUTOMATED CHECKS

Install .NET 10 and use Node.js 24. Restore the project-local EF CLI with
`dotnet tool restore`. Set up the browser tests as described in the
[browser test README](../PrKanban.BrowserTests/README.md). From the repository root, run:

```powershell
.\run-checks.ps1
```

This builds the backend and runs the .NET tests, Node tests, upload security checks,
and browser regression tests. The main integration and browser suites start from
empty temporary databases and apply the actual migrations. Isolated tests also
upgrade and restore a synthetic historical state with an attachment BLOB. A
separate settings test still uses a synthetic ledger; real historical databases
and deployment remain unverified.

---

## 📊 SWAGGER DOCUMENTATION

When running in development, Swagger UI is available at:
```
http://localhost:5000/swagger
```

---

Never commit database files, production configuration or secrets. Use
environment-specific configuration or environment variables as appropriate.
