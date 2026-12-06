using Microsoft.AspNetCore.Mvc;
using PrKanban.Migrations;
using PrKanban.Services;

namespace PrKanban.Controllers;

/// <summary>Provides the application translation catalogue.</summary>
[ApiController]
[Route("api/v1/translations")]
public sealed class TranslationsController(ITranslationService translations) : ControllerBase
{
    /// <summary>Returns the current texts with defaults for removed built-in keys.</summary>
    [HttpGet]
    [ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
    public async Task<ActionResult<IReadOnlyList<TranslationResponse>>> Get(CancellationToken cancellationToken)
    {
        var catalog = SeedUiTranslations.Entries.ToDictionary(
            item => item.Key,
            item => new TranslationResponse(item.Key, item.Category, item.German, item.English));
        catalog["admin.translationDescription"] = new("admin.translationDescription", "Administration",
            AddLanguageHelp.German, AddLanguageHelp.English);
        catalog["board.noTasks"] = new("board.noTasks", "Board",
            AddLanguageHelp.EmptyBoardGerman, AddLanguageHelp.EmptyBoardEnglish);
        catalog["auth.accountLocked"] = new("auth.accountLocked", "Anmeldung",
            AddLanguageHelp.LockedGerman, AddLanguageHelp.LockedEnglish);
        catalog["auth.accountInactive"] = new("auth.accountInactive", "Anmeldung",
            AddLanguageHelp.InactiveGerman, AddLanguageHelp.InactiveEnglish);
        catalog["auth.sessionUnavailable"] = new("auth.sessionUnavailable", "Anmeldung",
            "Die Anmeldung konnte nicht geprüft werden. Bitte erneut versuchen.",
            "The session could not be verified. Please try again.");
        catalog["tags.databaseSources"] = new("tags.databaseSources", "Tags",
            "Historische Tag-Konfigurationen aus der Datenbank", "Historical tag configurations from the database");
        catalog["tags.databaseSourcesInfo"] = new("tags.databaseSourcesInfo", "Tags",
            "Die Originalwerte bleiben unverändert. Prüfen Sie jede Quelle einzeln; Definitionen werden nur nach Auswahl und Bestätigung importiert. Konflikte verhindern den gesamten Import.",
            "Original values remain unchanged. Review each source separately; definitions are imported only after selection and confirmation. Conflicts reject the entire import.");
        catalog["tags.databaseSourcesEmpty"] = new("tags.databaseSourcesEmpty", "Tags",
            "Keine historischen Quellen vorhanden.", "No historical sources are available.");
        catalog["tags.databaseConfig"] = new("tags.databaseConfig", "Tags", "Konfiguration", "Configuration");
        catalog["tags.databaseUser"] = new("tags.databaseUser", "Tags", "Benutzer", "User");
        catalog["tags.databaseShowOriginal"] = new("tags.databaseShowOriginal", "Tags",
            "Originaldaten anzeigen", "Show original data");
        catalog["tags.databaseInvalidJson"] = new("tags.databaseInvalidJson", "Tags",
            "Ungültiges JSON; Import verweigert.", "Invalid JSON; import refused.");
        catalog["tags.databaseUnsupported"] = new("tags.databaseUnsupported", "Tags",
            "Unbekannte Struktur; erwartet wird ein JSON-Objekt {Tagname: Farbe}. Import verweigert.",
            "Unknown structure; expected a JSON object {Tagname: Color}. Import refused.");
        catalog["tags.databaseInvalidDefinitions"] = new("tags.databaseInvalidDefinitions", "Tags",
            "Ungültige Tag-Namen, Farben oder zu viele Definitionen; Import verweigert.",
            "Invalid tag names, colors, or too many definitions; import refused.");
        catalog["tags.databaseDuplicateDefinitions"] = new("tags.databaseDuplicateDefinitions", "Tags",
            "Doppelte Tag-Namen; Import verweigert.", "Duplicate tag names; import refused.");
        catalog["tags.databaseNoDefinitions"] = new("tags.databaseNoDefinitions", "Tags",
            "Diese Quelle enthält keine importierbaren Tag-Definitionen.",
            "This source contains no importable tag definitions.");
        catalog["tags.databasePreview"] = new("tags.databasePreview", "Tags",
            "Vorschau: {count} Definitionen", "Preview: {count} definitions");
        catalog["tags.databaseConflict"] = new("tags.databaseConflict", "Tags",
            "Konflikt mit gemeinsamem Tag", "Conflict with shared tag");
        catalog["tags.databaseAlreadyShared"] = new("tags.databaseAlreadyShared", "Tags",
            "Bereits gemeinsam vorhanden", "Already shared");
        catalog["tags.databaseNew"] = new("tags.databaseNew", "Tags", "Neu", "New");
        catalog["tags.databaseConflictDetail"] = new("tags.databaseConflictDetail", "Tags",
            "Zentral: {color}, Reihenfolge {order}", "Shared: {color}, order {order}");
        catalog["tags.databaseConflictPreview"] = new("tags.databaseConflictPreview", "Tags",
            "Konflikte mit gemeinsamen Tags: {names}", "Conflicts with shared tags: {names}");
        catalog["tags.databaseConflicts"] = new("tags.databaseConflicts", "Tags",
            "Ausgewählte Konflikte müssen abgewählt werden: {names}",
            "Selected conflicts must be deselected: {names}");
        catalog["tags.databaseImport"] = new("tags.databaseImport", "Tags",
            "Ausgewählte Definitionen importieren", "Import selected definitions");
        catalog["tags.databaseConfirmImport"] = new("tags.databaseConfirmImport", "Tags",
            "Die ausgewählten Definitionen ({names}) aus Konfiguration {configId} importieren? Originalquelle und Task-Tags bleiben unverändert.",
            "Import the selected definitions ({names}) from configuration {configId}? The original source and task tags will remain unchanged.");
        catalog["tags.databaseImportSuccess"] = new("tags.databaseImportSuccess", "Tags",
            "Import abgeschlossen. Die gemeinsame Tag-Liste wurde aktualisiert; Originalquelle und Task-Tags blieben unverändert.",
            "Import completed. The shared tag list was refreshed; the original source and task tags remain unchanged.");
        catalog["tags.databaseReloadRequired"] = new("tags.databaseReloadRequired", "Tags",
            "Der Import war erfolgreich, aber die gemeinsame Tag-Liste ist möglicherweise veraltet. Bitte Seite neu laden; weitere Importe sind bis dahin gesperrt.",
            "The import succeeded, but the shared tag list may be stale. Reload the page; further imports are disabled until then.");
        catalog["tags.databaseImportRefreshFailed"] = new("tags.databaseImportRefreshFailed", "Tags",
            "Import erfolgreich, aber die gemeinsame Tag-Liste konnte nicht aktualisiert werden. Bitte Seite neu laden; weitere Importe sind bis dahin gesperrt.",
            "Import succeeded, but the shared tag list could not be refreshed. Reload the page; further imports are disabled until then.");
        catalog["board.tasksUnavailable"] = new("board.tasksUnavailable", "Board",
            "Tasks konnten nicht geladen werden. Bitte erneut versuchen.",
            "Tasks could not be loaded. Please try again.");
        catalog["table.tasksUnavailable"] = new("table.tasksUnavailable", "Table",
            "Aufgaben konnten nicht geladen werden. Bitte erneut versuchen.",
            "Tasks could not be loaded. Please try again.");
        foreach (var item in await translations.GetAllAsync(cancellationToken))
            catalog[item.Key] = item;
        return Ok(catalog.Values.ToList());
    }
}
