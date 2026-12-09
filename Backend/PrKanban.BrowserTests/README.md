# Isolierte Browser-Smokes

Voraussetzungen: Windows, .NET SDK 10, Node.js 24 sowie Zugriff auf nuget.org,
die npm-Registry und die Playwright-Downloadserver. Ein vorbefüllter
Benutzer-NuGet-Cache ist nicht erforderlich. `NuGet.Config` beschränkt den
Restore auf nuget.org. Die Tool- und Paket-Caches liegen unter `.cache`; beim
Test werden das lokale `dotnet-ef`-Tool und die Pakete beider Quellkopien
explizit wiederhergestellt.

CI-Beispiel: Windows-Runner mit bereits bereitgestelltem .NET SDK 10 und
Node 24; PowerShell im Repository-Root:

```powershell
Set-Location Backend\PrKanban.BrowserTests
if (-not $?) { exit 1 }
$cache = Join-Path (Get-Location) '.cache'
$env:DOTNET_CLI_HOME = Join-Path $cache 'dotnet-home'
$env:NUGET_PACKAGES = Join-Path $cache 'nuget'
$env:NUGET_HTTP_CACHE_PATH = Join-Path $cache 'nuget-http'
$env:NUGET_PLUGINS_CACHE_PATH = Join-Path $cache 'nuget-plugins'
$env:NUGET_SCRATCH = Join-Path $cache 'nuget-scratch'
$env:USERPROFILE = Join-Path $cache 'profile'
$env:HOME = $env:USERPROFILE
$env:APPDATA = Join-Path $cache 'appdata'
$env:LOCALAPPDATA = Join-Path $cache 'localappdata'
$env:TEMP = Join-Path $cache 'temp'
$env:TMP = $env:TEMP
$env:TMPDIR = $env:TEMP
$env:npm_config_cache = Join-Path $cache 'npm'
$env:DOTNET_CLI_TELEMETRY_OPTOUT = '1'
$env:DOTNET_SKIP_FIRST_TIME_EXPERIENCE = '1'
$env:DOTNET_GENERATE_ASPNET_CERTIFICATE = 'false'
New-Item -ItemType Directory -Force $env:TEMP | Out-Null
dotnet tool restore --tool-manifest .config\dotnet-tools.json --configfile NuGet.Config
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
npm ci --no-audit --no-fund
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
npm run install-browser
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
npm test
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
```

`npm test -- --grep login` führt beispielsweise nur den Login-Test aus.
Jeder Lauf kopiert den benötigten Quellcode in `.runs`, baut die Kopie und
erstellt darin eine neue SQLite-DB. Der Host bindet selbst an einen freien
Loopback-Port. Nach Start initialisiert er Rollen; `AdminBootstrap` erzeugt ein
neues Konto mit zufälligem Passwort. Testdaten und Host werden nach dem Lauf
entfernt bzw. beendet. Bei einem gewaltsam unterbrochenen Lauf können Reste
unter `.runs` zurückbleiben; nur diese Testverzeichnisse nach Prüfung entfernen.
Paket- und Chromium-Caches bleiben unter `.cache`. Playwright-Fehlerartefakte
unter `test-results` können Testdaten enthalten.

Der Testhost startet mit einer leeren Testdatei und führt beim Start die echten
Migrationen aus. Die kopierte Design-Time-Factory wird vorsorglich auf `:memory:`
gesetzt; es wird kein Design-Time-Datenbankupdate ausgeführt. Reale ältere
Datenbanken werden durch diese leere Testdatenbank nicht abgedeckt.

Die Hierarchie-Fixtures werden über die lokale API angelegt; Login, Taskanlage,
Verschieben per Kartenmenü, Neuladen und Task-Deep-Links vor und nach Login
werden im echten Chromium geprüft. Drag-and-drop wird nicht abgedeckt.
Ein weiterer Test speichert einen Task-Titel mit
XSS-Payload und prüft nach Neuladen die Darstellung als Text auf der Karte.
Externe Browseranfragen werden blockiert; lokale Tailwind- und Font-Awesome-Assets
und der PDF-Export werden im Browser geprüft. Weitere Fälle prüfen unter
anderem Swimlanes und den Logout während
noch laufender Authentifizierungs- und Taskanfragen. Checklisten werden über
Anlegen, Bearbeiten und Neuladen geprüft; Einklappen sowie das Neuanordnen von
Checklisten und Einträgen werden über synthetische Drag-Ereignisse abgedeckt.
Fehler bei der Sitzungsprüfung müssen
sichtbar sein. Ein weiterer Test prüft Auswahl, Speichern und Entfernen von
Anhängen im Task-Editor mit simulierten Anhangs-API-Antworten; er testet weder
Defender noch einen echten Datei-Upload auf dem Server.
Board- und Hierarchieansicht werden mit aktiven Filtern und Archivschalter geprüft;
Filter-Reload, verzögertes Laden und Fehlerzustände werden ebenfalls geprüft.
Die frühere globale Typ- und Tag-Verwaltung einschließlich Import historischer
Tagquellen wurde entfernt. `project-config.spec.mjs` prüft projektbezogene Typen und Tags
mit simulierten API-Antworten, einschließlich gleichnamiger Einträge und lokaler
Workflow-Spalten. Diese Tests benötigen keinen Backend-Host und können mit
vorhandenem Node 24, Playwright und Chromium direkt ausgeführt werden:

```powershell
Set-Location Backend\PrKanban.BrowserTests
$env:PLAYWRIGHT_BROWSERS_PATH = (Resolve-Path .cache\ms-playwright).Path
node node_modules\@playwright\test\cli.js test project-config.spec.mjs
```
