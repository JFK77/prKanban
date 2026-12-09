# Testsuite – Übersicht für das interne Audit

**Stand:** 9. Dezember 2026

**Gegenstand:** Automatisierte Prüfungen des Repositorys; diese Übersicht ist
kein Testprotokoll und keine Produktionsfreigabe.

## Testebenen und Schwerpunkte

| Ebene | Umsetzung | Beispiele |
|---|---|---|
| Backend | xUnit/.NET 10; zehn Testdateien in [`PrKanban.Backend.Tests`](./Backend/PrKanban.Backend.Tests) | Migration und Wiederherstellung, SQLite-Backup und Verbindungen, Zeitbuchungen, Task-Bewegungen, projektspezifische Typen und Tags. |
| JavaScript | Node.js-Test-Runner; 30 Testdateien in [`tests`](./Backend/PrKanban.Backend/tests) | Filter, Aktionen, Eingaben, API-Clients, Darstellung und XSS-Schutz; zusätzlich HTTP-Integration mit isolierter Datenbank. |
| Browser | Playwright/Chromium; drei Spezifikationen in [`PrKanban.BrowserTests`](./Backend/PrKanban.BrowserTests/tests) | Login, Boards, Filter, Task-Bearbeitung, Konfiguration und Fehlerzustände; teils echter Testhost, teils simulierte API-Antworten. |
| Anhangssicherheit | Eigenständige [.NET-Prüfung](./Backend/PrKanban.AttachmentSecurityChecks/Program.cs) | Dateigrößen, Scannerergebnisse, Fehlerfälle und Speicherung; Scannerverhalten wird teilweise simuliert. |
| Assets | [`FrontendAssets`](./Backend/PrKanban.FrontendAssets) | Reproduzierbarkeit der lokal gebündelten Frontend-Dateien. |

Die HTTP-Integration prüft unter anderem Authentifizierung, Rollen, CSRF,
API-Verhalten und Backup. Migrationsprüfungen verwenden leere und synthetische
Altdatenbanken. Browser-Smokes nutzen isolierte Daten, einen lokalen Host und
ein temporäres Testkonto.

## Ausführung und Nachweis

Der zentrale Prüflauf ist [`run-checks.ps1`](./run-checks.ps1). Er prüft Assets,
baut das Backend und führt .NET-, Node-, Anhangssicherheits- und Browsertests aus.
Das Skript verlangt Node.js 24 und das lokale EF-Werkzeug 10.0.15; weitere
Voraussetzungen und Einrichtung der Browserumgebung stehen in der
[Browser-Testanleitung](./Backend/PrKanban.BrowserTests/README.md).

```powershell
.\run-checks.ps1
```

Der [CI-Workflow](./.github/workflows/checks.yml) führt den Prüflauf bei Push und
Pull Request auf Windows aus. Das Skript meldet Fehler, wenn Tests fehlschlagen,
ausgelassen werden oder keine Testergebnisse vorliegen. Für das Audit sind der
konkrete CI-Lauf, Commit, Zeitpunkt und Ergebnis separat als Nachweis heranzuziehen.

## Grenzen und ergänzende Prüfungen

- Die Tests beweisen keine vollständige Abdeckung und ersetzen kein Security-Audit.
- Browser-Smokes decken Drag-and-drop nicht ab; der Anhangs-UI-Test simuliert die
  Anhangs-API. Ein Test der tatsächlichen Defender-Konfiguration auf dem Server
  bleibt erforderlich.
- Eine leere oder synthetische Datenbank belegt nicht die Kompatibilität aller
  realen Altbestände. Vor einem Update Migration und Restore mit einer
  autorisierten Kopie der Produktionsdaten prüfen.
- HTTPS, IIS-Berechtigungen, Backup-Betrieb und Wiederherstellung müssen in der
  jeweiligen Zielumgebung geprüft werden. Offene Risiken stehen in
  [KNOWN_BUGS.md](./KNOWN_BUGS.md); Betriebsprüfungen im
  [Admin-Handover](./ADMIN_HANDOVER.md).
