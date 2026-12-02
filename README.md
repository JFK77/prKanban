# prKanban

Kanban application with an ASP.NET Core 10 backend, SQLite database and
ASP.NET Core Identity authentication.

## Local development

Install the .NET 10 SDK. Check `ConnectionStrings:DefaultConnection` in
`Backend/PrKanban.Backend/appsettings.json` and configure a local SQLite path
whose parent directory exists. Do not point development at the production
database. Existing EF Core migrations run automatically on application startup;
back up existing data before running a new version.

From the repository root:

```powershell
dotnet run --project Backend\PrKanban.Backend\PrKanban.Backend.csproj --launch-profile http
```

Open [http://localhost:5000](http://localhost:5000). Swagger is available at
`http://localhost:5000/swagger` in Development.

## Documentation

- [Backend and API](Backend/PrKanban.Backend/README.md)
- [Time tracking user guide](BENUTZERHANDBUCH-ZEITERFASSUNG.md)
- [IIS, HTTPS and backup handover](ADMIN_HANDOVER.md)
- [Historical bug note](KNOWN_BUGS.md)

The legacy Firebase files remain in the repository; the application above runs
from `Backend/PrKanban.Backend/wwwroot` without Firebase.
