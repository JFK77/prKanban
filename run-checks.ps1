$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
Set-Location -LiteralPath $PSScriptRoot

$nodeVersion = & node --version
if ($LASTEXITCODE -ne 0 -or $nodeVersion -notmatch '^v24\.') {
    throw "Node.js 24 is required; found: $nodeVersion"
}
$efVersion = (& dotnet ef --version | Out-String).Trim()
if ($LASTEXITCODE -ne 0 -or $efVersion -notmatch '\b10\.0\.15\b') {
    throw 'The local dotnet-ef 10.0.15 tool is required. Run dotnet tool restore.'
}

Push-Location Backend\PrKanban.FrontendAssets
try {
    npm run check
    if ($LASTEXITCODE -ne 0) { throw 'Frontend asset verification failed.' }
} finally {
    Pop-Location
}

dotnet build Backend\PrKanban.Backend\PrKanban.Backend.csproj
if ($LASTEXITCODE -ne 0) { throw 'Backend build failed.' }

$dotnetResults = & dotnet test Backend\PrKanban.Backend.Tests\PrKanban.Backend.Tests.csproj 2>&1
$testExit = $LASTEXITCODE
$dotnetResults | ForEach-Object { Write-Host $_ }
$dotnetText = $dotnetResults | Out-String
if ($testExit -ne 0 -or $dotnetText -notmatch 'Total:\s*[1-9]\d*' -or
    $dotnetText -match 'Skipped:\s*[1-9]\d*') {
    throw '.NET tests failed, were skipped, or no tests were reported.'
}

$tests = @(Get-ChildItem -LiteralPath Backend\PrKanban.Backend\tests -Filter '*.test.mjs' |
    ForEach-Object { $_.FullName })
if ($tests.Count -eq 0) { throw 'No Node.js tests were found.' }
$nodeResults = & node --test --test-reporter=tap @tests 2>&1
$testExit = $LASTEXITCODE
$nodeResults | ForEach-Object { Write-Host $_ }
$nodeText = $nodeResults | Out-String
if ($testExit -ne 0 -or $nodeText -notmatch '(?m)^# tests [1-9]\d*\s*$' -or
    $nodeText -match '(?im)#\s*skip(?:ped)?\s+[1-9]\d*|#\s*SKIP\b') {
    throw 'Node.js tests failed, were skipped, or no tests were reported.'
}

dotnet run --project Backend\PrKanban.AttachmentSecurityChecks
if ($LASTEXITCODE -ne 0) { throw 'Attachment security checks failed.' }

Push-Location Backend\PrKanban.BrowserTests
try {
    $browserResults = & npm test 2>&1
    $testExit = $LASTEXITCODE
    $browserResults | ForEach-Object { Write-Host $_ }
    $browserText = $browserResults | Out-String
    if ($testExit -ne 0 -or $browserText -notmatch '\b[1-9]\d* passed\b' -or
        $browserText -match '\b[1-9]\d* skipped\b') {
        throw 'Browser tests failed, were skipped, or no tests were reported.'
    }
} finally {
    Pop-Location
}

Write-Host 'Current checks passed. Real legacy database upgrade and restore remain unverified.'
