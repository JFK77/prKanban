# AUDIT_02 — Authentifizierung, Rollen, Entra ID & IIS/HTTPS

> **Umsetzungsstand 06.12.2026:** Öffentliche Registrierung wird serverseitig
> abgelehnt und der bisherige Gast-Login wurde entfernt. Bestehende Gastkonten bleiben
> unverändert. Ein lokales Bootstrap-Werkzeug für Datenbanken ohne aktiven Admin wurde
> ergänzt; Produktivzugang und Deployment sind nicht geprüft. Die Anwendung setzt nun
> `nosniff`, `SAMEORIGIN` und eine Referrer-Policy. Unbehandelte Produktionsfehler
> vor Antwortbeginn werden als generische ProblemDetails ausgegeben. Proxy-,
> Weitere Cookie-Härtung sowie das eigentliche Gast-/Membership-Modell bleiben offen.
> `X-Forwarded-Proto` ist optional für explizit konfigurierte Proxy-IP-Adressen
> aktiviert; die reale IIS-/Proxy-Topologie ist noch nicht geprüft. Die permissive
> localhost-CORS-Policy ist nur noch in Development aktiv; Production erwartet
> Same-Origin-Clients. Beide Umgebungen wurden isoliert getestet.
> Schreibende API-Anfragen benötigen nun ein Antiforgery-Cookie und einen
> benutzergebundenen Header-Token; auch Login und Uploads sind erfasst. Browser-
> und Integrationstests prüfen fehlende, ungültige und gültige Tokens für alle 47
> derzeit in Development-OpenAPI erfassten Schreiboperationen.
> Auch die Minimal-APIs der Zeiterfassung erscheinen nun in diesem Dokument und
> verlangen für Lesen und Schreiben die Rolle Admin oder User. Frühere Gastkonten
> mit User-Rolle bleiben davon unberührt; ein Membership-Schutz ist nicht umgesetzt.
> Die Staging-Prüfung bleibt offen.
> Der nachfolgende Audittext beschreibt die ursprüngliche Bestandsaufnahme.

Stand: 06.12.2026 — geprüft gegen `Backend/PrKanban.Backend/Program.cs`,
`Controllers/AuthController.cs`, `Controllers/*.cs`, `Services/*.cs`, `Services/AccountStatus.cs`.

## 1. Ist-Zustand Authentifizierung

### 1.1 ASP.NET Core Identity (`Program.cs`)

- Identity mit `ApplicationUser`/`IdentityRole` (L33–50): Passwort min. 8 Zeichen + Ziffer,
  kein Großbuchstaben-/Sonderzeichen-Zwang; Lockout 5 Versuche / 15 min; `RequireUniqueEmail`.
- Cookie-Auth (L52–64): `LoginPath=/login`, 30 min Sliding, `HttpOnly`,
  `SecurePolicy = SameAsRequest` (L62), `SameSite = Strict` (L63).
- `ConfigureApplicationCookie` (L66–92): konfiguriert das tatsächlich von `SignInManager`
  ausgestellte `Identity.Application`-Cookie — setzt `HttpOnly` und `SecurePolicy=SameAsRequest`
  (L70), aber **kein `SameSite`** → Identity-Default **Lax** greift. Die `Strict`-Einstellung in
  L63 gilt nur für das (ungenutzte) generische Cookie-Schema.
  API-Pfade erhalten 401/403 statt Redirect (L71–92) — korrekt.
- Deaktivierte Konten: Claim `prkanban:disabled` (`Services/AccountStatus.cs:7–17`); Login prüft
  ihn (`AuthController.cs:120`), zusätzlich Inline-Middleware nach `UseAuthentication`
  (`Program.cs:190–204`), die pro authentifiziertem Request den User aus der DB lädt und ggf.
  aussigned. Funktional korrekt; Kosten: 1 DB-Roundtrip pro Request. Alternative:
  `SecurityStampValidator` mit kurzem `ValidationInterval`.
- Rollen-Seeding: nur `Admin` und `User` (L142) — **`Gast` existiert noch nicht.**

### 1.2 Login/Register-Flows (`AuthController.cs`)

- `POST api/v1/auth/register` (L37–80): **anonym erreichbar (offene Selbstregistrierung)**;
  legt User an und weist Rolle `User` zu (L52–57). Ergebnis von `AddToRoleAsync` wird nicht
  geprüft (L55). Identity-Fehlertexte gehen an den Client (L67–80) — Validierungsmeldungen,
  kein Stacktrace.
- `POST api/v1/auth/login` (L85–160): Lockout- und Disabled-Prüfung vor
  `PasswordSignInAsync(isPersistent: true, lockoutOnFailure: true)`; generische Fehlermeldungen.
- `POST api/v1/auth/logout` (L171–184): `[Authorize]`, `SignOutAsync`.
- `GET api/v1/auth/user` (L188–211): heutiges „/api/me"-Äquivalent — liefert Id, E-Mail, Name,
  `isAdmin`-Boolean, Sprache. **Keine Rollenliste, keine Projektmitgliedschaften.**

### 1.3 Befund: Selbstregistrierung deaktivieren

Konzept (Reihenfolge = Migrationspfad):

1. Konfig-Schalter `Authentication:AllowSelfRegistration` (Default `false` in `appsettings.json`).
2. `POST register` prüft den Schalter und antwortet sonst `403` + ProblemDetails; alternativ den
   Endpoint auf `[Authorize(Roles="Admin")]` umstellen — Benutzeranlage existiert ohnehin bereits
   als Admin-Funktion (`AdminUsersController.cs`, `POST api/v1/admin/users`).
3. Frontend: Register-Formular/Link ausblenden, wenn `/api/me` → `allowSelfRegistration=false`
   (Flag mit ausliefern).
4. Nach Entra-ID-Umstellung (§3) entfällt der Endpoint vollständig; Provisionierung dann per
   Just-in-Time beim ersten OIDC-Login (mit Default-Rolle `Gast`) oder weiterhin per Admin.

## 2. Middleware-Reihenfolge, IIS & HTTPS

### 2.1 Ist-Reihenfolge (`Program.cs` L171–217)

```text
UseExceptionHandler("/error") + UseHsts (nur !Development)
UseHttpsRedirection          (L177)
UseStaticFiles               (L181)
MapFallbackToFile("index.html") (L184)
UseCors("Development")       (L186)  ← unconditional, auch in Produktion!
UseRouting                   (L187)
UseAuthentication            (L189)
<AccountStatus-Middleware>   (L190–204)
UseAuthorization             (L205)
MapControllers / MapTimeEntryEndpoints (L208–211)
UseSwagger/UI                (nur Development, L214–217)
```

Befunde:

| # | Befund | Schwere |
|---|---|---|
| 1 | **Kein `UseForwardedHeaders`.** Hinter IIS (ARR/Reverse-Proxy mit HTTPS-Terminierung) sieht Kestrel `http` → `UseHttpsRedirection` erzeugt Redirect-Schleifen bzw. Cookies gelten als „nicht sicher". Bei In-Process-Hosting (ANCM) ist das Schema zwar korrekt, der Forwarded-Headers-Support ist für die Ziel-Topologie laut `.kilorules` dennoch Pflicht. | Hoch |
| 2 | `SecurePolicy = SameAsRequest` (L62, L70): Cookie wird über HTTP ohne `Secure`-Flag gesendet. Nach ForwardedHeaders-Fix auf `Always` stellen. | Hoch |
| 3 | `UseCors("Development")` läuft **immer** (L186): erlaubt `AllowCredentials` für localhost-Origins und `file://` auch in Produktion. In `if (app.Environment.IsDevelopment())` kapseln; Produktion ist Same-Origin und braucht kein CORS. | Mittel |
| 4 | `UseExceptionHandler("/error")` (L173) zeigt auf einen **nicht existierenden Endpoint** — der Re-Execute landet im SPA-Fallback (`index.html`, Status 200). Fehler-Endpoint/`IExceptionHandler` mit ProblemDetails ergänzen (siehe AUDIT_03 §3). | Mittel |
| 5 | Keine Security-Header: kein CSP, `X-Content-Type-Options` (nur beim Attachment-Download), `Referrer-Policy`, `X-Frame-Options`/`frame-ancestors`. | Mittel |
| 6 | `MapFallbackToFile` liefert `index.html` für beliebige Pfade inkl. `/api`-Tippfehler (Status 200 statt 404). Fallback mit `Map`-Filter auf Nicht-`/api`-Pfade begrenzen. | Niedrig |

### 2.2 Soll-Reihenfolge für Windows IIS

```csharp
builder.Services.Configure<ForwardedHeadersOptions>(o =>
{
    o.ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto;
    // IIS/ARR auf demselben Host: KnownProxies/KnownNetworks entsprechend pflegen;
    // niemals pauschal leeren, wenn der Header von außen erreichbar wäre.
});

var app = builder.Build();
app.UseForwardedHeaders();        // VOR HttpsRedirection, HSTS, Auth
if (!app.Environment.IsDevelopment()) { app.UseExceptionHandler(); app.UseHsts(); }
app.UseHttpsRedirection();
app.UseStaticFiles();
app.UseRouting();
if (app.Environment.IsDevelopment()) app.UseCors("Development");
app.UseAuthentication();
/* AccountStatus-Middleware */
app.UseAuthorization();
app.UseAntiforgery();             // siehe §4
app.MapControllers();
app.MapTimeEntryEndpoints();
app.MapFallbackToFile("index.html"); // Fallback NACH den API-Routen, /api ausnehmen
```

Cookies danach: `SecurePolicy = CookieSecurePolicy.Always`, `SameSite = Lax` (OIDC-kompatibel;
`Strict` bricht den Redirect-Rücksprung von Entra ID) — explizit in `ConfigureApplicationCookie`.

## 3. Microsoft Entra ID (OIDC / `Microsoft.Identity.Web`)

Zielbild laut `.kilorules`: SSO über Entra ID, lokale Identity-Konten mittelfristig ablösen.

**Schritt 1 — Pakete & Registrierung:**

```csharp
// NuGet: Microsoft.Identity.Web
builder.Services.AddAuthentication(OpenIdConnectDefaults.AuthenticationScheme)
    .AddMicrosoftIdentityWebApp(builder.Configuration.GetSection("AzureAd"));
```

`appsettings.json` → `AzureAd`: `Instance`, `TenantId`, `ClientId`, `CallbackPath=/signin-oidc`;
Client-Secret/Zertifikat NICHT in `appsettings` committen (User-Secrets / Umgebungsvariable /
Azure Key Vault).

**Schritt 2 — Koexistenz mit Identity (Migrationsphase):**
Cookie-Schema von Identity bleibt Default-Authenticate-Schema; OIDC wird Challenge-Schema.
Login-Button „Mit Microsoft anmelden" → `Challenge(OpenIdConnectDefaults.AuthenticationScheme)`.
Nach erfolgreichem OIDC-Callback: lokalen `ApplicationUser` per E-Mail bzw. `oid`-Claim
(ObjectId, in neuem Feld `ApplicationUser.EntraObjectId` mit Unique-Index) suchen/anlegen und
per `SignInManager.SignInAsync` das bestehende Identity-Cookie ausstellen — so bleiben alle
vorhandenen `[Authorize(Roles=...)]`-Prüfungen, `UserId`-FKs und die `prkanban:disabled`-Logik
unverändert.

**Schritt 3 — Rollen:** Zuordnung weiterhin über Identity-Rollen (Admin/User/Gast) durch die
Admin-Benutzerverwaltung; optional später App-Rollen aus dem Entra-Token (`roles`-Claim) mappen.

**Schritt 4 — Abschluss:** `POST register` entfernen, Passwort-Login nur noch als
Break-Glass-Admin-Konto oder ganz deaktivieren.

**Voraussetzungen:** ForwardedHeaders (§2.2) und `SameSite=Lax` + `Secure` für das Auth-Cookie,
sonst schlägt der OIDC-Redirect hinter IIS/HTTPS fehl. Redirect-URI in Entra:
`https://<host>/signin-oidc`.

## 4. CSRF / Antiforgery

**Befund: Es gibt KEINEN CSRF-Schutz.**

- Backend: kein `AddAntiforgery`/`UseAntiforgery`, keine `[ValidateAntiForgeryToken]`-Attribute
  (`Program.cs`, alle Controller).
- Frontend: `api-client.js` sendet `credentials: 'include'`, aber keinerlei CSRF-Header
  (`api-client.js:22–30, 53–61, 84–90`).
- Auth ist Cookie-basiert → alle schreibenden Endpunkte (`POST/PUT/DELETE` auf Tasks, Kommentare,
  Attachments, TimeEntries, Admin-APIs) sind CSRF-relevant.
- Mildernd: `Identity.Application`-Cookie ist faktisch `SameSite=Lax` (§1.1) — das blockt
  Cross-Site-`POST`s moderner Browser, ist aber kein vollwertiger Schutz (ältere Browser,
  Subdomain-Szenarien, zukünftige `SameSite=None`-Anforderungen durch OIDC-Flows).

**Soll-Konzept (Double-Submit über Header, passend zur Fetch-SPA):**

1. `builder.Services.AddAntiforgery(o => o.HeaderName = "X-CSRF-TOKEN");`
2. Endpoint `GET /api/v1/auth/csrf` (oder Token in `/api/me`-Antwort): erzeugt Token via
   `IAntiforgery.GetAndStoreTokens(HttpContext)` und liefert `RequestToken`.
3. `app.UseAntiforgery()` nach `UseAuthorization`; Controller-APIs mit
   `[AutoValidateAntiforgeryToken]` (Controller-Ebene) bzw. Minimal-APIs ohne `DisableAntiforgery`.
4. `api-client.js`: Token beim Start/Login holen und bei jedem `POST/PUT/DELETE` als
   `X-CSRF-TOKEN`-Header senden; bei 400-Antifogery-Fehler Token erneuern.
5. CORS-Produktionspolicy entfernen (§2.1 #3), damit `AllowCredentials` nicht fremden Origins
   Requests mit Cookie erlaubt.

## 5. Security-Header (Soll)

Zentral per Middleware (vor `UseStaticFiles`):

| Header | Wert (Startpunkt) |
|---|---|
| `X-Content-Type-Options` | `nosniff` (global, nicht nur Attachment-Download) |
| `X-Frame-Options` / CSP `frame-ancestors` | `DENY` / `'none'` |
| `Referrer-Policy` | `strict-origin-when-cross-origin` |
| `Content-Security-Policy` | erst nach CDN-Entfernung (AUDIT_04 §2) sinnvoll scharf zu stellen; Ziel: `default-src 'self'`; Inline-Skripte in `index.html` erfordern zunächst `'unsafe-inline'` oder Nonce-Umbau |
| `Permissions-Policy` | Minimal-Set (`camera=(), microphone=(), geolocation=()`) |

## 6. IDOR-Audit: Endpunkte ohne Projekt-Mitgliedschaftsprüfung

Es existiert **kein Membership-Konzept** — nur das Board-Lead-Modell (`ProjectBoardLeads`,
`ProjectBoardService.cs:16–32, 250–257`), das ausschließlich die Board-Spaltenverwaltung schützt.
Jeder authentifizierte `Admin`/`User` kann sämtliche Kunden-, Projekt- und Taskdaten lesen und
ändern. Mit Einführung der Rolle `Gast` wird das zur kritischen Lücke (Deep-Links & direkte
API-Calls umgehen jede Frontend-Ausblendung).

**Vollständige Liste der betroffenen Endpunkte:**

| Endpoint | Datei | Heutige Prüfung | IDOR-Risiko für Gast |
|---|---|---|---|
| `GET/POST/PUT/DELETE api/v1/tasks[...]`, `archive`, `restore`, `position` (8 Endpunkte) | `TasksController.cs:38–481` | Rolle `Admin,User` | Vollzugriff auf alle Tasks inkl. User-, Projekt- & Kundendaten |
| `GET api/v1/hierarchy` | `ProjectHierarchyController.cs:21–23` | Rolle `Admin,User` | Gesamte Kunden-/Projekt-/Deliverable-Hierarchie |
| `PUT api/v1/hierarchy/{kind}/{id}/position` | `ProjectHierarchyController.cs:101–111` | Rolle `Admin,User` | Umstrukturieren fremder Projekte |
| `GET api/v1/project-boards/{projectId}` + `columns/{columnId}` | `ProjectBoardsController.cs:15–31`; `ProjectBoardService.cs:10–48` | nur Auth | Boarddaten beliebiger Projekte |
| `PUT api/v1/project-boards/{projectId}/tasks/{taskId}/position` | `ProjectBoardsController.cs:92–99`; Service L184–207 | prüft Task∈Projekt, nicht User∈Projekt | Kartenverschieben überall |
| `GET/POST/PUT/DELETE api/v1/tasks/{taskId}/comments` | `TaskCommentsController.cs:15–51`; `TaskCommentService.cs:55–73` | Rolle; **keine Autorenschafts-Prüfung bei Update/Delete** | Fremde Kommentare editieren/löschen |
| `GET/POST/DELETE api/v1/tasks/{taskId}/attachments` + Download | `TaskAttachmentsController.cs:16–89` | Rolle | Up-/Download/Löschen überall |
| `GET/POST/PUT/DELETE /api/tasks/{taskId}/time-entries`, `lock`, `lock-period` | `TimeEntryEndpoints.cs:19–195`; `TimeEntryService.cs:91–190` | **nur `.RequireAuthorization()`, keine Rollenregel**; keine User-Bindung bei Update/Delete/Lock | Fremde Zeitbuchungen ändern/sperren |
| `GET/PUT api/v1/board-wip-limits` | `BoardWipLimitsController.cs:9–21` | Rolle | Globale/projektweite WIP-Limits ändern |
| `POST api/v1/task-table/export`, `api/v1/billing-report/export` | `TaskTableExportController.cs:15`; `BillingReportExportController.cs:15` | Rolle (exportiert Client-Daten) | gering |
| `GET api/v1/translations` | `TranslationsController.cs:13` | **anonym** | unkritisch (UI-Texte), bewusst dokumentieren |

### 6.1 Modell `ProjectMemberships`

```csharp
public sealed class ProjectMembership
{
    public string UserId { get; set; } = "";        // FK AspNetUsers, Composite-PK
    public string ProjectId { get; set; } = "";     // FK Projects,    Composite-PK
    public ProjectRole Role { get; set; }           // Member | Lead | Gast
    public ProjectAreas AllowedAreas { get; set; }  // Flags, v. a. für Gast relevant
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

public enum ProjectRole { Gast = 0, Member = 1, Lead = 2 }

[Flags]
public enum ProjectAreas
{
    None = 0,
    Board        = 1,   // Kanban-/Projektboard lesen
    TaskDetails  = 2,   // Task-Details & Kommentare lesen
    Comments     = 4,   // Kommentare schreiben
    Attachments  = 8,   // Anhänge herunterladen
    TimeEntries  = 16,  // Zeitbuchungen sehen
    Dashboard    = 32,  // KPIs sehen
}
```

- `OnModelCreating`: Composite-PK `(UserId, ProjectId)`, FKs Cascade, Index auf `ProjectId`.
- Globale Rollen bleiben: `Admin` (alles), `User` (alle Projekte, wie heute — oder optional
  ebenfalls membership-pflichtig), `Gast` (NUR Projekte mit Membership, NUR `AllowedAreas`,
  grundsätzlich read-only außer explizit freigegebener Bereiche wie `Comments`).
- **Durchsetzung auf Query-Ebene** (nicht nur per Attribut): zentrale Hilfe
  `IProjectAccessService.GetAccessibleProjectIdsAsync(user)` + Erweiterung
  `query.WhereVisibleTo(user, projectIds)` in `TasksController`/Services; Einzelzugriffe
  (`GET tasks/{id}`, Attachments, TimeEntries, Comments) lösen die Projekt-ID über
  `TaskDeliverables → Deliverables.ProjectId` auf und prüfen Membership, sonst **404**
  (nicht 403, um Existenz nicht zu leaken).
- Schreiboperationen: Gast generell ablehnen (Policy `RequireWriteAccess`), außer per
  `AllowedAreas` freigegeben.
- Verwaltung: Admin-Endpunkte `GET/PUT api/v1/admin/projects/{projectId}/members`.

### 6.2 `/api/me`-Endpunkt (Frontend-Steuerung)

Neuer Endpoint `GET /api/v1/me` (ersetzt mittelfristig `GET api/v1/auth/user`):

```jsonc
{
  "id": "…",
  "email": "…",
  "fullName": "…",
  "roles": ["User"],              // vollständige Rollenliste statt nur isAdmin
  "isAdmin": false,
  "language": "de",
  "allowSelfRegistration": false,
  "csrfToken": "…",               // optional, siehe §4
  "memberships": [
    { "projectId": "…", "role": "Gast", "allowedAreas": ["Board", "Dashboard"] }
  ]
}
```

Frontend nutzt `memberships`/`roles` zum Ausblenden von Tabs/Buttons/Deep-Link-Zielen
(Details in `AUDIT_04_FRONTEND_AND_MIGRATIONS.md` §4). Maßgeblich bleibt die Backend-Prüfung.

## 7. Zusammenfassung der Befunde

| # | Befund | Schwere |
|---|---|---|
| 1 | Offene Selbstregistrierung (`POST register` anonym) | Hoch |
| 2 | Kein CSRF-/Antiforgery-Schutz bei Cookie-Auth + schreibenden APIs | Hoch |
| 3 | Kein `UseForwardedHeaders` → HTTPS-/Cookie-Probleme hinter IIS, blockiert OIDC | Hoch |
| 4 | Kein Membership-Konzept → IDOR auf alle Projekt-/Task-/Zeit-Daten; `Gast`-Rolle nicht umsetzbar | Hoch |
| 5 | Cookie `SecurePolicy=SameAsRequest`, Application-Cookie ohne explizites `SameSite` | Mittel |
| 6 | CORS-Dev-Policy (inkl. `AllowCredentials`) in Produktion aktiv | Mittel |
| 7 | `UseExceptionHandler("/error")` ohne Endpoint → SPA-Fallback bei Serverfehlern | Mittel |
| 8 | Keine Security-Header (CSP etc.) | Mittel |
| 9 | Kommentare/Zeitbuchungen ohne Autorenschafts-/Ownerprüfung bei Update/Delete | Mittel |
| 10 | TimeEntry-Endpunkte ohne Rollenregel (nur Auth) | Mittel |
| 11 | `AddToRoleAsync`-Ergebnis ungeprüft (`AuthController.cs:55`) | Niedrig |
| 12 | **„Gast-Login"-Button** (`index.html:2043–2062`) legt per offener Registrierung Konten mit festem Passwort `GuestPass123!` (`:2046`) und Rolle `User` an = Authentifizierungs-Umgehung mit Vollzugriff; Handler zusätzlich doppelt gebunden (`:677/680` + `:8644–8645`). Muss unabhängig von der Registrierungs-Abschaltung entfernt werden; Bestandskonten `guest-*@local.dev` prüfen/deaktivieren. Details AUDIT_04 §7.2 | Hoch |
| 13 | `appsettings.json`-Abschnitt `Authentication` (Passwort-/Lockout-/Session-Werte) wird nirgends gelesen; echte Werte hartcodiert in `Program.cs:33–64` → Konfigurationsdrift; `ADMIN_HANDOVER.md:15` verweist auf nicht existierenden Schalter `AllowRegistration` | Niedrig |
| 14 | `create-admin-user.ps1` funktionsunfähig (falsche Routen, kein Admin-Rollen-Grant) — es fehlt ein dokumentierter, sicherer Admin-Bootstrap (z. B. einmaliger Initial-Admin aus Konfiguration/Secret beim Start) | Mittel |
| 15 | `.vscode/settings.json` (versioniert) auto-genehmigt `npx -y firebase-tools@latest` → ungeprüfte Fremdcode-Ausführung | Niedrig–Mittel |
