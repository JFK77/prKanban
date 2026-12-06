# Detailplan: Zugang, Web-Härtung und Projektberechtigungen

[Masterplan und Abhängigkeiten](REFACTORING_MASTERPLAN.md). Standardmäßig wird ein
unbekannter Zugriff verweigert; UI-Sichtbarkeit ersetzt nie eine Serverprüfung.
Autorisierungs-, Authentifizierungs- und Kryptographieentscheidungen verantwortet die
Hauptinstanz; isolierte Testfälle können delegiert werden.

## P01 — Offene Registrierung und alter Gast-Login

**Voraussetzung:** P00; nutzbaren Admin-/Notfallzugang auf Testsystem und für späteren
Produktivrollout nachweisen. **Dateien:** `Controllers/AuthController.cs`,
`wwwroot/index.html`, passende Auth-Tests und Betriebsdoku.

1. Bestehende Registrierung, Rollenvergabe, Login, Account-Deaktivierung und Frontend-Aufrufe
   charakterisieren. `POST` auf den anonymen Registrierungsendpunkt ist unabhängig vom UI
   erreichbar; Registrierung und Gast-Login deshalb serverseitig schließen.
2. Administratives Anlegen/Bereitstellen von Benutzern über vorhandenen geschützten Pfad
   sicherstellen; keinen neuen öffentlichen Bootstrap mit festen Credentials einführen.
   Alt-Clients erhalten einen dokumentierten, expliziten Fehlerstatus.
3. Gast-Login-Button und zugehörigen Registrierungs-/Passwortcode entfernen; zukünftige
   Gastfunktion bis P10 deaktiviert lassen. Existierende Konten mit Testkonto prüfen:
   Inventar/Deaktivierung ehemaliger Gastkonten erfordert Freigabe und eindeutige Kriterien;
   niemals pauschal Benutzer oder Aufgaben löschen.
4. `prkanban:disabled` und bestehende Session-Sperre beibehalten; Admin-Zugänge und
   Recovery dokumentieren.

**Akzeptanz:** Anonyme Registrierung ist über direkten API-Aufruf unmöglich; normaler
Login, Admin-Benutzerverwaltung und deaktivierte Konten funktionieren unverändert.
**Prüfung:** anonyme/direkte API-Aufrufe, Rollentest, bestehende Session nach Deaktivierung,
Frontend-Smoke, Build und vorhandene Auth-Tests.
**Rückfall:** Nur kontrolliert auf vorherige Version mit Netzwerkbeschränkung und
Betreiberfreigabe; offene Registrierung nicht unbemerkt wiederherstellen.

## P06 — IIS, Proxy und Cookies

**Voraussetzung:** P02. **Dateien:** `Program.cs`, Konfiguration, IIS-Betriebsdokumentation
und Integrationstests.

1. Tatsächliche IIS-/Reverse-Proxy-Topologie, TLS-Terminierung, Weiterleitungsketten und
   vertrauenswürdige Proxy-IP/Netze ermitteln. Keine pauschale Vertrauensstellung für
   beliebige `X-Forwarded-*`-Header.
2. Benötigte `ForwardedHeaders` vor HTTPS-Redirect und Authentifizierung verarbeiten;
   vertrauenswürdige Proxys und Forward-Limit explizit konfigurieren. Bei direktem Zugriff
   gefälschte Header nicht übernehmen.
3. Application-/OIDC-Cookies und Login-/Logout-Redirects prüfen: `HttpOnly`, geeignete
   `Secure`-/`SameSite`-Einstellungen je Cookie und korrekter HTTPS-Ursprung. OIDC
   benötigt funktionierende Correlation-/Nonce-Cookies; keine pauschale SameSite-Vorgabe
   ohne Browserprüfung. Lokales HTTP-Verhalten explizit von Produktion trennen.
4. HSTS/HTTPS-Redirect und passende Security-Header inklusive `X-Content-Type-Options`,
   `Referrer-Policy` und Clickjacking-Schutz abstimmen; CSP zunächst mit realen
   Inline-Abhängigkeiten und P15 planen. CORS auf tatsächlich benötigte Origins begrenzen.

**Akzeptanz:** HTTPS-Schema und sichere Cookies stimmen hinter freigegebenem Proxy;
fremde Forwarded-Header können sie nicht manipulieren. Lokale Entwicklung bleibt nutzbar.
**Prüfung:** direkte und Proxy-Requests, Redirect-Loop, sichere Cookie-Attribute,
fremder Proxy, lokale HTTP-Entwicklung, Build/Integrationstests. Reale IIS-Prüfung nur
auf freigegebener Umgebung.
**Rückfall:** frühere Konfiguration mit dokumentiertem Schutz durch vertrauenswürdigen
Proxy wiederherstellen; TLS nicht abschalten.

## P07 — Antiforgery und Fehlerbehandlung

**Voraussetzungen:** P02, P06. **Dateien:** `Program.cs`, alle Controller und Minimal-APIs,
`wwwroot`-API-Client/Module, Admin-UI sowie API-/Browser-Tests.

**Teilstand:** Eine mit Development-OpenAPI abgeglichene Matrix prüft die CSRF-
Ablehnung für fehlende und ungültige Tokens auf allen 47 aktuellen Schreiboperationen;
gültige Tokens sind für diese Operationen anhand konkreter Handler-Antworten auf
isolierten Daten geprüft. Minimal-APIs sind jetzt ebenfalls in OpenAPI enthalten.
Die Sitzungsprüfung unterscheidet 401 von Server-/Netzwerkfehlern; letztere
werden im Board sichtbar gemeldet und per Client- und Browsertest geprüft.
Staging und individuelle Fehlerpfade bleiben offen.

1. Alle Cookie-authentifizierten POST/PUT/PATCH/DELETE-Routen inklusive Auth, Admin,
   Hierarchie, Tasks, Zeiterfassung und Multipart inventarisieren. Anonyme Login-/Logout-
   und ggf. technische Integrationen separat beurteilen, keine pauschalen Ausnahmen.
2. Ein Token-Ausgabe-/Abrufverfahren und explizite serverseitige Validierung für Controller,
   Minimal-APIs, JSON und Multipart festlegen; die ASP.NET-Core-Mechanismen tatsächlich für
   jeden Endpoint durchsetzen. Der Browser sendet Token und Cookie über alle Schreibpfade.
   Bei Tokenablauf oder Anmeldung nach anonymer Sitzung erneuten Tokenabruf prüfen.
3. Authentifizierungs- und CSRF-Fehler für APIs als klare 401/403/400 statt HTML-Redirect
   behandeln; Verhalten bestehender UI und Clients verifizieren. Fehlerformat zentral als
   `ProblemDetails` ohne Stacktrace, Pfad, Connection-String oder andere Details ausgeben,
   intern ausreichend loggen. Fallback-/Fehler-Endpunkte und Statuscodes real testen.
4. Swagger/OpenAPI-Oberfläche und Dokument-Endpunkte nur in Development aktivieren und
   beide Pfade in Production explizit testen. Bestehende reale API-Routen beibehalten.

**Akzeptanz:** Jeder schreibende Cookie-Endpunkt lehnt fehlendes/falsches Token ab und
akzeptiert gültiges Token; keine API-Ausnahme liefert interne Details. Die UI inklusive
Uploads funktioniert.
**Prüfung:** Tabelle aller Routen mit Tests für fehlendes/falsches/gültiges Token,
authentifiziert/anon, JSON/Multipart, Sessionwechsel, Login/Logout und Minimal-API;
404/500 und Swagger in beiden Umgebungen; Build/Browser-Gesamtcheck.
**Rückfall:** UI und API atomar zurückrollen; vorübergehende pauschale Deaktivierung des
Schutzes ist kein regulärer Rückfall.

## P08 — Upload-Härtung

**Voraussetzungen:** P02, P07. **Dateien:** `TaskAttachmentsController.cs`,
`TaskAttachmentService.cs`, vorhandener Scanner und
`Backend/PrKanban.AttachmentSecurityChecks/`.

**Teilstand:** Isolierte Multipart-Tests mit Fake-Scanner prüfen die Dateigrenze
bei 20 MiB und 20 MiB + 1 sowie das größere Request-Limit. Überschreitung der
Dateigrenze liefert 413; Kestrel/MVC liefert beim überschrittenen Request-Limit
400 mit Formularfehler. Beide Fälle speichern keinen Anhang. Der echte Defender
und die tatsächliche IIS-Grenze sind damit nicht geprüft.

1. Aktuellen Größenlimit-/Streaming-/Speicherpfad und Defender-Aufruf samt Prozessargumenten
   und Exitcodes erfassen. Grenzen für Request und Datei konsistent und vor teurer Arbeit
   durchsetzen; auf große oder unvollständige Multipart-Requests testen.
2. Temp-Dateien unter kontrolliertem Verzeichnis mit generiertem Namen anlegen und auch bei
   Abbruch, Scanfehler, Timeout und Speicherausnahme gezielt in `finally` entfernen.
   Nutzer-Dateinamen niemals als lokale Pfade verwenden; Download-Header sicher erzeugen.
3. `MpCmdRun.exe` ohne Shell und mit festem, geprüftem Pfad/Argumentliste ausführen,
   Timeouts/Cancellation und Exitcodes explizit auswerten. Scanner nicht verfügbar,
   fehlerhaft oder Timeout: Upload nicht als sauber akzeptieren; bestehende Check-
   Infrastruktur mit Fake-Scanner erweitern.
4. Dateityp-/Inhalts- und Download-Verhalten sowie Attachment-Berechtigung überprüfen;
   Gastzugriff später über P10 absichern.

**Akzeptanz:** Limit, Traversal, schädlicher Inhalt, nicht verfügbarer Scanner und Timeout
führen nicht zu dauerhaft gespeicherten Dateien; vorhandene legitime Uploads funktionieren.
**Prüfung:** vorhandene Security-Checks plus Größen-/Timeout-/Cleanup-/Abbruchtests,
echter Defender optional auf freigegebenem Windows-Testhost, Browser-Multipart mit CSRF.
**Rückfall:** bisherige Funktion nur wiederherstellen, sofern Scanning und Limits weiterhin
wirksam sind; sonst Upload vorübergehend serverseitig sperren.

## P09 — Membership und Berechtigungsmodell

**Voraussetzungen:** P02, P05; Produktfreigabe der Rechte vor Gast-Aktivierung.
**Dateien:** `Models/`, `Data/PrKanbanContext.cs`, neue Migration, Auth-/Projektservices,
Admin-UI und Tests.

**Teilstand:** `ProjectMemberships` ist als inaktives Schema vorhanden: zusammengesetzter
Schlüssel, FKs mit Cascade, Projektindex sowie Datenbank-Constraints für Rollen und
Bereichsflags. Neue Datensätze erhalten standardmäßig `Gast` und `None`; es werden
keine Mitgliedschaften automatisch angelegt. Die Tabelle hat noch keine Auswirkung auf
Berechtigungen, und es gibt weder einen Zugriffsservice noch eine Vergabeoberfläche.
Die Flags sind Datenfelder, keine freigegebenen Berechtigungen. Eine globale Gastrolle
darf vor P10 nicht eingerichtet oder vergeben werden: bestehende `[Authorize]`-Routen
prüfen teilweise nur die Authentifizierung und sperren solche Konten nicht zuverlässig.
Bestehende Admin-/User-Rechte bleiben unverändert.

**Ressourcenpfade für die spätere Prüfung:** Die maßgebliche Task-Zuordnung
verläuft über `TaskDeliverables.TaskId` → `DeliverableId` →
`Deliverables.ProjectId`; fehlende Zuordnung ist kein Gastzugang.
`TimeEntries`, `TaskComments` und `TaskAttachments` führen jeweils über
`TaskId` zum selben Projekt. `ProjectBoardColumns` und `ProjectBoardLeads`
enthalten direkt eine `ProjectId`; bei `ProjectBoardTaskPositions` muss das
Projekt der Spalte zusätzlich mit der Task-Zuordnung übereinstimmen.
`HierarchyPositions` enthält dagegen nur polymorphe Kennungen und ist keine
eigenständige Zugriffsquelle. Ein Kunde kann mehrere Projekte umfassen:
hier sind Listen und Summen vor der Aggregation projektbezogen zu filtern.
Diese Pfade sind ein Implementierungsinventar, keine aktivierte Gastberechtigung.

Für P10 zusätzlich zu beachten: `GET /api/v1/hierarchy` liefert die gesamte
Kunden-/Projekt-/Deliverable-Hierarchie; die Positionsänderung akzeptiert mehrere
Objektarten und muss Quelle und Ziel prüfen. Projektboard-Routen nehmen eine
Projekt-ID entgegen, bei Task-Positionen zusätzlich eine Task-ID. Zeitbuchungen
sind über `/api/tasks/{taskId}/time-entries` erreichbar; die Periodensperre nimmt
mehrere Tasks entgegen und darf bei eingeschränkten Rollen nicht teilweise ungeprüft
wirken. Die beiden Excel-Export-Endpunkte erzeugen Dateien aus vom Client
übergebenen Zeilen und lesen ihre Inhalte nicht selbst aus der Datenbank; die
Quellabfragen und jede künftige serverseitige Aggregation benötigen dennoch Schutz.
Diese Aufzählung ersetzt nicht das vollständige Routen- und Queryinventar.

**Routenübersicht für die Umsetzung (Stand des lokalen Codes):**

| Bereich | Routen und gegenwärtige Grenze | Noch vor Gastfreigabe nachzuweisen |
|---|---|---|
| Tasks | `/api/v1/tasks`: Liste, Einzelobjekt, Anlage, Änderung, Löschen, Position, Archivieren und Wiederherstellen; Admin/User | Membership vor `Count`, Paging und Materialisierung; Ziel-Deliverable sowie bei Verschiebungen alle referenzierten Tasks prüfen. |
| Anhänge/Kommentare | `/api/v1/tasks/{taskId}/attachments` einschließlich Metadaten, Upload und `/content`; `/comments` einschließlich CRUD; Admin/User | Task-Projekt vor jeder Aktion prüfen, verschachtelte IDs an denselben Task binden; Inline-Inhalte und Downloads nicht ausnehmen. |
| Zeit | `/api/tasks/{taskId}/time-entries` einschließlich Einzelbuchung, Woche und Sperre; `/api/time-entries/lock-period`; Admin/User | Task-Projekt und betroffene Buchungen prüfen; bei mehreren Tasks atomare Ablehnung unzulässiger Requests sicherstellen. |
| Hierarchie | `/api/v1/hierarchy`, `/customers`, `/projects`, `/deliverables` und `/{kind}/{id}/position`; Lesen/Position Admin/User, Stammdatenänderungen Admin | Zugriff auf Projekte vor Aufbau der Antwort und Kundensummen filtern; Quell- und Zielobjekte bei Positionsänderungen prüfen. |
| Projektboard | `/api/v1/project-boards/{projectId}` und Unterrouten für Spalten, Reihenfolge, Leads und Task-Position; Admin/User, Leads ändern nur Admin | Projekt, Spalte und Task-Zuordnung konsistent prüfen; bestehende besonderen Lead-Rechte für Spalten bleiben getrennt von Membership. |
| Konfiguration | `/api/v1/tags`, `/task-types`, `/board-wip-limits`; Lesen Admin/User, Verwaltungsrechte je Route | Entscheiden, welche globalen Konfigurationen ein Gast sehen darf; Schreibrechte nicht aus sichtbarer UI ableiten. |
| Export | `POST /api/v1/task-table/export`, `POST /api/v1/billing-report/export`; Admin/User | Client liefert Inhalte; vorgelagerte Datenquellen absichern und Gast-Exportrecht ausdrücklich festlegen. |
| Administration | `/api/v1/admin/users`, `/admin/database`, `/admin/translations`, `/tags/legacy-sources` | Admin-Checks auch nach Rollenentzug beibehalten; keine Gastfreigabe. |
| Sitzung/öffentlich | `/api/v1/auth/*`, `GET /api/v1/translations`, statische Assets | Nur für Auth/Benutzerpräferenzen erforderliche Daten; neue `/api/me`-Antwort auf eigene Identität und Memberships beschränken. |

Die Tabelle beschreibt Routenfamilien, nicht bereits durchgesetzte Projektfilter.
Eine finale Matrix muss zusätzlich jede HTTP-Methode, verwendete Query/Service,
Statuscode und einen automatisierten Negativtest einzeln nachweisen.

1. Projekt-/Kunden-/Deliverable-Hierarchie und Tasks ohne Projekt inventarisieren.
   `ProjectMemberships` mit `UserId`, `ProjectId`, projektspezifischer Rolle und
   freigegebenen Bereichen modellieren; eindeutiges User/Project-Paar, FKs und
   Löschverhalten ausdrücklich festlegen. Globale Identity-Rolle und Mitgliedschaft nicht
   verwechseln.
2. Versionierte Rechtematrix erstellen: global `Admin`/`User` behalten aktuelle
   Task-/Attachment-Rechte; `Owner` begründet keine Zugriffsgrenze. Gäste erhalten nur
   explizit zugewiesene Projekte und Bereiche; ohne Mitgliedschaft und für projektlose
   Daten kein Zugriff. Lese-/Schreib- sowie Zeitbuchungs-, Export-, KPI- und
   Hierarchierechte konkret freigeben, bevor Gäste aktiviert werden.
3. Service für zentral prüfbare Ressourcenzuordnung und querybasierte Filterung
   implementieren; keine bloße Filterung nach dem Laden. Für aggregierte Kundendaten
   definieren, wie unberechtigte Projekte/KPIs ausgeschlossen werden, ohne deren
   Existenz über Counts zu verraten.
4. Neue Migration auf frischer und alter isolierter DB testen. Keine stillschweigende
   Vollmitgliedschaft für neue Gäste und keine automatisierte Massenänderung bestehender
   User-Rechte. Admin-Funktion für explizite Vergabe und Entzug inkl. Audit planen.

**Akzeptanz:** Eindeutigkeit, FK-Verhalten und Matrix sind getestet; Bestand ohne
Mitgliedschaft bleibt für etablierte Rollen zugänglich, Gäste bleiben bis P10 gesperrt.
**Prüfung:** Migration/Restore, Duplikate, Entzug, fehlende Hierarchie, projektlose
Tasks und Aggregationsfilter, Build/Gesamtcheck.
**Rückfall:** Gastzugang deaktiviert lassen; Schema-Abwärtsmigration nur nach geprüftem
Backup und Auswertung der verlorenen Mitgliedschaftsdaten.

## P10 — Autorisierung und API me

**Voraussetzungen:** P07, P09. **Dateien:** alle Controller/Minimal-API-Endpunkte,
Projekt-/Task-/Zeit-/Attachment-Services, `/api/me`, Integrationstests.

**Teilstand:** Zeiterfassung einschließlich Periodensperre erfordert für alle
Routen Admin oder User; Rollenlose und reine Gäste werden abgewiesen. Vorhandene
frühere Gastkonten mit User-Rolle bleiben weiterhin User und sind nicht automatisch
gesperrt. Ressourcenbezogener Membership-Schutz und `/api/me` fehlen.
Lokale Identity-Rollen werden vor der Autorisierung bei jeder authentifizierten
Anfrage aus der Datenbank aktualisiert. Eine Änderung gilt damit ab der nächsten
Anfrage auch für bestehende Login-Cookies; laufende Anfragen werden nicht abgebrochen.
Ein Integrationstest prüft Entzug und erneute Vergabe der Adminrolle mit demselben
Cookie. Membership-Entzug ist damit noch nicht implementiert.

1. Vollständiges Routeninventar samt Datenquelle und Filter für Listen, Einzelobjekte,
   Suchen, Hierarchie, Dashboards/KPIs, Export, Anhänge/Downloads, Zeitbuchungen und
   Schreiboperationen erstellen. Auch `/api/tasks/{taskId}/time-entries` und
   `/api/time-entries/lock-period` sowie indirekte IDs und verschachtelte Antworten prüfen.
2. Für jede Route eigene Berechtigung vor Auslesen/Ändern durchsetzen, Queries vor
   Aggregation filtern; Ressourcen-IDs serverseitig zum Projekt auflösen. Gast
   standardmäßig verbieten, wenn eine Route oder Zuordnung nicht eindeutig geschützt ist.
   Status-/Fehlerverhalten und Informationspreisgabe dokumentieren.
3. `/api/me` liefert authentifizierte Identität, globale Rolle(n) sowie tatsächliche
   Projektmitgliedschaften und freigegebene Fähigkeiten ohne sensible Claims.
   Serverseitige Berechtigung bleibt maßgeblich; Änderungen/Entzug wirken auch bei bereits
   eingeloggten Sessions. Deaktivierte Konten weiterhin abweisen.
4. Gast nur hinter expliziter Konfiguration aktivieren, wenn die komplette Routenmatrix
   und die vereinbarten Rechte erfüllt sind. Bestehende `Admin`-/`User`-Verträge testen.

**Akzeptanz:** Keine ungeschützte Daten- oder Schreibroute für Gäste; bekannte IDs,
Deep-Links, Attachments und Querschnittswerte umgehen Membership nicht.
**Prüfung:** Matrix Admin/User/Gast mit zwei Projekten, zugeordnet/nicht zugeordnet,
Entzug nach Login, projektlos, Kunde mit mehreren Projekten, Fremd-ID, Listen/Count,
Export, Upload/Download, Zeiterfassung und direktes API; Build/Gesamtcheck.
**Rückfall:** Gast serverseitig deaktivieren, Admin-/User-Zugriff erhalten.

## P11 — Entra ID

**Voraussetzungen:** P06/P07; freigegebene Test-Tenant-Konfiguration und Recovery.
**Dateien:** `Program.cs`, Auth-/Identity-Konfiguration, Benutzerverwaltung, Test- und
Betriebsdokumentation.

1. OIDC mit `Microsoft.Identity.Web` für freigegebenen Tenant planen; Callback-/Logout-URLs,
   Tokenvalidierung, Scopes, Geheimnisverwaltung, Cookies und HTTPS definieren.
   Keine Secrets in Repo oder Testprotokoll. Lokalen Notfalladmin und Rollenzuweisung
   außerhalb des Gast-Logins absichern.
2. Entra-Identität anhand validierter stabiler Tenant-/Objekt-ID zuordnen; niemals allein
   automatisch anhand einer veränderlichen E-Mail-Adresse mit bestehendem Konto verknüpfen.
   Expliziter, geprüfter Migrations-/Verknüpfungsprozess und Behandlung von Konflikten,
   fremden Tenants und fehlenden Claims sind erforderlich.
3. Nach jedem erfolgreichen OIDC-Login lokale Deaktivierung und Rollenzuordnung prüfen;
   Gastmitgliedschaften aus lokaler Quelle durchsetzen. Gäste bleiben bis zum Abschluss
   von P10 deaktiviert. Session- und Logout-Verhalten
   zwischen Identity-Cookie und OIDC demonstrieren.

**Akzeptanz:** Nur freigegebener Tenant und korrekt zugeordnete, aktive Konten gelangen
in die App; Rollen/Projektzugriff sind nicht durch manipulierbare Claims erweiterbar.
**Prüfung:** automatisierte Auth-Tests mit Test-IdP/Mocks; echter Anmelde-/Logout- und
Cookie-/Proxy-Test in freigegebenem Tenant; fremder Tenant, Konflikt, deaktiviertes Konto,
Notfalllogin. **Rückfall:** Entra-Anmeldung deaktivieren, geprüften lokalen Notfallzugang
erhalten; keine Konten zusammenführen oder löschen.
