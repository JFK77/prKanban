# prKanban: HTTPS and backup handover

## Current server

- IIS site: `C:\prkanban`; current HTTP address: `http://10.10.10.21:100/`.
- Database: `C:\Program Files\prKanban\prkanban.db` (SQLite).
- ASP.NET Core 10 Hosting Bundle is installed. The IIS application pool is `PrKanban`.

## HTTPS and access

1. Choose a DNS name, for example `kanban.example.com`. For VPN-only use, configure internal/VPN DNS to resolve it to `10.10.10.21`; do not expose the site publicly unless required.
2. Obtain a trusted certificate for that name (e.g. company CA or Let's Encrypt). Configure automatic renewal; DNS validation can be used without opening inbound ports.
3. Add an IIS HTTPS binding for the name on TCP 443 and select the certificate. Allow TCP 443 only from approved VPN networks; check VPN routing and firewall rules. Test `https://kanban.example.com/` from a VPN client.
4. After testing, redirect or restrict HTTP, including port 100. Verify login, certificate trust and renewal. If TLS terminates at a proxy instead of IIS, configure trusted forwarded headers and verify secure cookies.
5. Public registration is disabled in this version. Verify an existing active administrator
   can sign in before deployment; review accounts, access controls, updates and monitoring
   before internet exposure. Existing accounts created by the former guest login are not
   automatically disabled: inventory and handle them with the operator's approval.

The application has opt-in one-hop `X-Forwarded-Proto` support using exact IP
addresses in `ReverseProxy:TrustedProxies`. Do not enable it until the real IIS
or proxy topology and remote addresses have been verified. The trusted proxy must
replace client-supplied forwarded headers. Test direct spoofed requests, redirect
behavior and secure cookies in an approved staging environment; IIS hosting may
also configure forwarding independently. See the backend README for configuration.

## Initial administrator and recovery

Additional accounts are created by an active administrator in Administration. If an
**already initialized** database has no active administrator, an operator with authorized
local database access can use the offline bootstrap tool. Back up the database first and
stop the app and other writers. Run from a trusted console in the repository:

```powershell
dotnet run --project Backend\PrKanban.AdminBootstrap\PrKanban.AdminBootstrap.csproj -- "C:\absolute\path\to\prkanban.db" "admin@example.com" "Administrator"
```

Enter and confirm the password at the prompt; do not put it in command arguments, scripts,
logs or source control. The tool requires an existing initialized database and roles,
refuses to create an administrator while another active administrator exists, and never
promotes or replaces an existing account. Restrict access to the database and this tool to
authorized operators. If the server has no SDK, publish the tool on a trusted build machine
with `dotnet publish Backend\PrKanban.AdminBootstrap\PrKanban.AdminBootstrap.csproj -c Release -o <secure-output-directory>`,
transfer the complete output securely, and run its executable with the same three arguments.
The target needs the compatible .NET/ASP.NET Core runtime. The obsolete legacy
`create-admin-user.ps1` was removed; it was not a recovery procedure. For an empty
database, the existing migration-chain issue in
[KNOWN_BUGS.md](KNOWN_BUGS.md) must be resolved before first-time initialization.

## Backups

- A new opt-in admin API can create a consistent online SQLite backup with
  `VACUUM INTO`. Configure `Backups__Directory` to an existing absolute directory
  outside all web-accessible paths, without symlink/junction components. Restrict
  directory access to the app-pool identity and backup operators; test permissions
  and available space in staging. Call `POST /api/v1/admin/database/backups` as an
  Admin using the antiforgery procedure in the backend README. The response names
  the backup file, not its path. This operation is serialized only within one app
  process; coordinate separately if multiple instances use the same database.
  No scheduling, encryption, off-server transfer or retention is provided.
- This version enables SQLite WAL on application-managed writable connections. Keep
  the database on local storage and give the application-pool identity access to
  its directory for the `-wal` and `-shm` sidecars. Add `Default Timeout=15` to any
  production connection-string override. Validate backup and restore with the actual
  deployment configuration before rollout; the change has not been tested on the server.
- Back up `C:\prkanban`, including production configuration, and IIS site/app-pool settings; keep certificate and renewal configuration securely. On restore, grant the app-pool identity access to the database directory.
- Back up the SQLite database consistently: use the SQLite online backup API, or stop the app pool and any other database writers before copying the database and any associated journal/WAL files. Do not copy a live database file alone.
- Schedule encrypted, access-controlled off-server backups with retention; regularly test restoring the app and database together. Preserve Data Protection keys securely if existing login sessions must survive a restore.

## Azure alternative

Run the same IIS app and SQLite database on a **Windows Azure VM** with managed disks. Use private networking/VPN if public access is unnecessary, configure DNS and HTTPS as above, and enable Azure Backup for the VM and its data disks. Also schedule a SQLite-consistent database backup as above; do not assume a VM snapshot alone guarantees SQLite consistency. Test full VM and database restores. Budget for the VM, storage, backup and networking.

For a more managed setup, consider Azure App Service plus a managed database, but that requires application/database migration: the current app uses SQLite. Microsoft does not recommend Azure Storage mounts for SQLite.

References: [Azure VM backup](https://learn.microsoft.com/en-us/azure/backup/backup-azure-vms-introduction) · [App Service storage mounts](https://learn.microsoft.com/en-us/azure/app-service/configure-connect-to-azure-storage)
