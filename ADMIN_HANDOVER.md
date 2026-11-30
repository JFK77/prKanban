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
5. Restrict registration before wider access: the current registration endpoint is public, and the `AllowRegistration` setting alone is not enforced by the current code. Change the initial admin password and review access controls, updates and monitoring before internet exposure.

## Backups

- Back up `C:\prkanban`, including production configuration, and IIS site/app-pool settings; keep certificate and renewal configuration securely. On restore, grant the app-pool identity access to the database directory.
- Back up the SQLite database consistently: use the SQLite online backup API, or stop the app pool and any other database writers before copying the database and any associated journal/WAL files. Do not copy a live database file alone.
- Schedule encrypted, access-controlled off-server backups with retention; regularly test restoring the app and database together. Preserve Data Protection keys securely if existing login sessions must survive a restore.

## Azure alternative

Run the same IIS app and SQLite database on a **Windows Azure VM** with managed disks. Use private networking/VPN if public access is unnecessary, configure DNS and HTTPS as above, and enable Azure Backup for the VM and its data disks. Also schedule a SQLite-consistent database backup as above; do not assume a VM snapshot alone guarantees SQLite consistency. Test full VM and database restores. Budget for the VM, storage, backup and networking.

For a more managed setup, consider Azure App Service plus a managed database, but that requires application/database migration: the current app uses SQLite. Microsoft does not recommend Azure Storage mounts for SQLite.

References: [Azure VM backup](https://learn.microsoft.com/en-us/azure/backup/backup-azure-vms-introduction) · [App Service storage mounts](https://learn.microsoft.com/en-us/azure/app-service/configure-connect-to-azure-storage)
