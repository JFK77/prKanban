# Architektur – Übersicht für das interne Audit

**Stand:** 9. Dezember 2026

**Gegenstand:** Implementierter Stand im Repository; geplante Erweiterungen sind
nicht Bestandteil dieser Übersicht.

## Systemaufbau

prKanban ist eine Webanwendung mit einem ASP.NET-Core-10-Backend und SQLite.
Das Backend stellt sowohl die HTTP-API als auch die statischen Browserdateien
bereit. Der vorgesehene Windows-Betrieb nutzt IIS und das ASP.NET Core Hosting
Bundle.

```text
Browser: HTML, CSS, JavaScript
          | HTTPS/HTTP, Cookie, JSON
          v
ASP.NET Core: Authentifizierung / API / statische Dateien
          | Controller und Services
          v
EF Core / SQLite: Anwendungsdaten, Identity, Anhänge
```

Die Oberfläche liegt unter [`wwwroot`](./Backend/PrKanban.Backend/wwwroot).
[`board.js`](./Backend/PrKanban.Backend/wwwroot/board.js) koordiniert Board,
Task-Bearbeitung und Ansichten; weitere Module behandeln beispielsweise Filter,
Karten und Zeiteingaben. [`api-client.js`](./Backend/PrKanban.Backend/wwwroot/api-client.js)
kommuniziert mit dem Backend. Tailwind, Font Awesome und PDF-Bibliotheken
werden lokal gebündelt.

Die API besteht aus [Controllern und Zeiterfassungs-Endpunkten](./Backend/PrKanban.Backend/Controllers);
[Services](./Backend/PrKanban.Backend/Services) enthalten unter anderem Logik
für Boards, Aufgabenbewegungen, Zeitbuchung, Anhänge und Backups.
[`PrKanbanContext`](./Backend/PrKanban.Backend/Data/PrKanbanContext.cs)
bildet das Datenmodell und die Identity-Tabellen mit EF Core ab.

## Fachliche Daten und Abläufe

- Die fachliche Hierarchie umfasst Kunde, Projekt, Lieferobjekt und Task.
  Task-Zuordnungen und Boardpositionen werden separat gespeichert;
  historische Tasks können abweichende oder fehlende Zuordnungen haben.
- Projektboards verwalten ihre Spalten, Task-Typen und Tags selbst. Das
  Masterboard zeigt die jeweiligen Projektwerte. Typ-Workflows referenzieren
  Projektspalten; Backlog ist immer zulässig. Projektwechsel werden auf
  kompatible Typen, Tags und Status geprüft.
- Tasks besitzen unter anderem Kommentare, Checklisten, Anhänge und
  Zeitbuchungen. Zeitbuchungen gehören zu einem Task und können für die
  Abrechnung gesperrt werden. WIP-Grenzen werden gemeinsam gespeichert und
  warnen bei Überschreitung, blockieren aber nicht.
- SQLite speichert auch Anhangsdaten als BLOBs. Das Modell und seine Änderungen
  werden über [EF-Migrationen](./Backend/PrKanban.Backend/Migrations) versioniert;
  die Anwendung führt ausstehende Migrationen beim Start aus.

## Sicherheit und Betrieb

ASP.NET Core Identity verwaltet Konten und Cookie-Anmeldung. Öffentliche
Registrierung ist deaktiviert. Die Rollen **Admin** und **User** steuern
API-Zugriffe; Projektboard-Konfiguration bearbeiten Admins oder benannte
Projektboard-Leads. Ein allgemeines Gast-/Projektmitgliedschaftsmodell ist
nicht vollständig umgesetzt. Deaktivierte Konten dürfen sich nicht anmelden.

Schreibende API-Anfragen benötigen ein Antiforgery-Token. Uploads werden vor
der Speicherung durch den konfigurierten Microsoft Defender geprüft; bei
fehlgeschlagener oder nicht verfügbarer Prüfung werden sie abgewiesen.
HTTPS, IIS-Konfiguration, Backup-Rechte und Defender sind im Zielbetrieb
gesondert einzurichten und zu prüfen.

SQLite-Verbindungen der Anwendung verwenden WAL und Busy-Timeout. Ein optionaler
Admin-Endpunkt erstellt konsistente Online-Backups; Aufbewahrung, Verschlüsselung
und externe Sicherung sind betrieblich zu organisieren. Vor Updates sind Backup,
Migration und Restore an einer geeigneten isolierten Datenbankkopie zu prüfen.
Details: [Backend-Dokumentation](./Backend/PrKanban.Backend/README.md),
[Admin-Handover](./ADMIN_HANDOVER.md) und [bekannte Risiken](./KNOWN_BUGS.md).
