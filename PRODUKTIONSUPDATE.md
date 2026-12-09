# Produktionsupdate

Vor Erstellung des Update-ZIP werden die lokalen Frontend-Assets gemäß
`Backend/PrKanban.Backend/README.md` erzeugt und mit `npm run check` geprüft.
Das veröffentlichte Paket muss `wwwroot/assets` einschließlich Fonts, PDF-
Bibliotheken und Lizenzen sowie `wwwroot/board.css` und `wwwroot/html-safety.js`
und die übrigen Frontend-Module (`board.js`, `board-filters.mjs`, `multi-filter-dropdown.mjs`, `task-card.mjs`, `task-order.mjs`, `swimlanes.mjs`, `task-checklists.mjs`, `task-attachments.mjs`, `theme.js`,
`hours.mjs`) enthalten; auf dem
Server ist kein Node-Build erforderlich. Die bisherigen
Migrationseinschränkungen in `KNOWN_BUGS.md` und die Freigabe-/Restore-Prüfungen
im Masterplan gelten weiterhin.

Dieses Update migriert globale Task-Typen und Tags in projektbezogene
Definitionen. Tasks mit nicht zulässigem Status werden ins Backlog verschoben.
Die Migration läuft beim ersten Start automatisch. Vor dem produktiven Update
eine konsistente Datenbanksicherung erstellen und Migration sowie Wiederherstellung
an einer isolierten Kopie der tatsächlichen Produktionsdatenbank prüfen.

1. Das Update-ZIP auf den Server kopieren und in den **leeren** Ordner
   `C:\Temp\prkanban-update` entpacken. Die Datei
   `C:\Temp\prkanban-update\PrKanban.Backend.dll` muss danach direkt dort liegen.
2. Alle anderen Programme stoppen, die auf die prKanban-Datenbank zugreifen.
3. **Windows PowerShell als Administrator** öffnen und den gesamten Block einfügen:

```powershell
& {
$ErrorActionPreference = 'Stop'
$source = 'C:\Temp\prkanban-update'
$app = 'C:\prkanban'
$db = 'C:\Program Files\prKanban\prkanban.db'
$appcmd = "$env:windir\System32\inetsrv\appcmd.exe"

$missing = @($source, $app, $db, $appcmd) | Where-Object { !(Test-Path -LiteralPath $_) }
if ($missing) {
    throw "Diese Pfade fehlen:`n$($missing -join "`n")"
}
if (!(Test-Path -LiteralPath "$source\PrKanban.Backend.dll") -or
    !(Test-Path -LiteralPath "$source\wwwroot\index.html") -or
    !(Test-Path -LiteralPath "$source\wwwroot\board.js") -or
    !(Test-Path -LiteralPath "$source\wwwroot\board-filters.mjs") -or
    !(Test-Path -LiteralPath "$source\wwwroot\multi-filter-dropdown.mjs") -or
    !(Test-Path -LiteralPath "$source\wwwroot\task-card.mjs") -or
    !(Test-Path -LiteralPath "$source\wwwroot\task-order.mjs") -or
    !(Test-Path -LiteralPath "$source\wwwroot\swimlanes.mjs") -or
    !(Test-Path -LiteralPath "$source\wwwroot\task-checklists.mjs") -or
    !(Test-Path -LiteralPath "$source\wwwroot\task-attachments.mjs")) {
    throw "Kein gültiges prKanban-Update in $source gefunden. ZIP direkt in diesen Ordner entpacken."
}

# IIS-App-Pool stoppen
$state = & $appcmd list apppool 'PrKanban' /text:state
if ($LASTEXITCODE -ne 0) { throw 'IIS-App-Pool nicht gefunden.' }
if ($state -ne 'Stopped') {
    & $appcmd stop apppool 'PrKanban'
    if ($LASTEXITCODE -ne 0) { throw 'IIS-App-Pool konnte nicht gestoppt werden.' }
}
$state = & $appcmd list apppool 'PrKanban' /text:state
if ($LASTEXITCODE -ne 0 -or $state -ne 'Stopped') { throw 'IIS-App-Pool ist nicht gestoppt.' }

# Datenbank und gegebenenfalls zugehörige Journaldateien gemeinsam sichern
$backup = Join-Path 'C:\prkanban-backups' (Get-Date -Format 'yyyyMMdd-HHmmss')
New-Item -ItemType Directory -Path $backup | Out-Null
$files = @($db) + @(@("$db-wal", "$db-shm", "$db-journal") | Where-Object { Test-Path -LiteralPath $_ })
$locks = @()
try {
    foreach ($file in $files) {
        $stream = [System.IO.File]::Open($file, 'Open', 'Read', 'None')
        $locks += @{ Path = $file; Stream = $stream }
    }
    foreach ($item in $locks) {
        $target = Join-Path $backup ([System.IO.Path]::GetFileName($item.Path))
        $output = [System.IO.File]::Open($target, 'CreateNew', 'Write', 'None')
        try { $item.Stream.CopyTo($output) } finally { $output.Dispose() }
    }
} finally {
    foreach ($item in $locks) { $item.Stream.Dispose() }
}

# Bisherige App sichern und neue Dateien kopieren
& robocopy $app "$backup\app" /E /R:2 /W:2 /NFL /NDL /NJH /NJS
if ($LASTEXITCODE -ge 8) { throw "App-Backup fehlgeschlagen: Robocopy $LASTEXITCODE" }
& robocopy $source $app /E /R:2 /W:2 /NFL /NDL /NJH /NJS /XF 'appsettings*.json' 'web.config' '*.db' '*.db-wal' '*.db-shm' '*.db-journal'
if ($LASTEXITCODE -ge 8) { throw "Update fehlgeschlagen: Robocopy $LASTEXITCODE" }

# IIS-App-Pool starten
& $appcmd start apppool 'PrKanban'
if ($LASTEXITCODE -ne 0) { throw 'IIS-App-Pool konnte nicht gestartet werden.' }
Write-Host "Fertig. Backup: $backup"
}
```

Danach `http://10.10.10.21:100/` öffnen und Login sowie Dateiupload testen.
Die Upload-Prüfung benötigt einen aktiven Defender und Zugriff für den IIS-Pool.
Bei einem Fehler nicht weitermachen: Der App-Pool kann gestoppt bleiben. Das
Backup enthält die Datenbank mit möglichen Journaldateien und die alte App.
`appsettings*.json`, `web.config` und Datenbanken werden beim Update nicht
überschrieben.
