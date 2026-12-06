'use strict';

const t = window.i18n.text;
const statusMessage = document.getElementById('status');
const form = document.getElementById('user-form');
const userList = document.getElementById('user-list');
const userPanel = document.getElementById('user-panel');
const panelResizer = document.getElementById('user-panel-resizer');
const panelStatus = document.getElementById('user-panel-status');
let users = [];
let translations = [];
let taskTypes = {};
let tagsConfig = {};
let sharedTags = [];
let legacyTagSources = [];
let legacyTagSourcesError = null;
let legacyTagImportPending = false;
let legacyTagImportNeedsReload = false;
const legacyTagSelections = new Map();
const translationDrafts = new Map();
const pendingTranslations = new Set();
let panelOpener = null;
let activeView = 'users';

class FeatureUnavailableError extends Error {}

async function request(path, options = {}) {
    const response = await window.apiFetch(`/api/v1/admin/${path}`, {
        credentials: 'same-origin',
        ...options,
        headers: options.body ? { 'Content-Type': 'application/json' } : {}
    });
    if (response.redirected || response.status === 401)
        throw new Error(t('admin.signInRequired', 'Bitte als Administrator anmelden.'));
    if (response.status === 403)
        throw new Error(t('admin.adminOnly', 'Nur Administratoren können diesen Bereich öffnen.'));
    if (!response.ok) {
        const contentType = response.headers.get('content-type') || '';
        const error = contentType.includes('json') ? await response.json() : null;
        const validation = error?.errors ? Object.values(error.errors).flat().join(' ') : '';
        throw new Error(error?.detail || validation || t('admin.requestFailed', 'Anfrage fehlgeschlagen (HTTP {status}).', { status: response.status }));
    }
    if (response.status === 204) return null;
    if (!(response.headers.get('content-type') || '').includes('json'))
        throw new FeatureUnavailableError(t('admin.featureUnavailable', 'Diese Funktion ist auf dem laufenden Server noch nicht verfügbar.'));
    return response.json();
}

function showStatus(message, isError = false) {
    statusMessage.textContent = message;
    statusMessage.classList.toggle('text-red-700', isError);
    statusMessage.classList.toggle('hidden', !message);
    panelStatus.textContent = isError ? message : '';
    panelStatus.classList.toggle('hidden', !isError || !message);
}

function closeUserPanel() {
    userPanel.classList.add('hidden');
    userPanel.classList.remove('flex');
    panelResizer.classList.add('hidden');
    if (panelOpener?.isConnected) panelOpener.focus();
    panelOpener = null;
}

function renderUsers() {
    const search = document.getElementById('user-search').value.trim().toLocaleLowerCase();
    const filtered = users.filter(user => [user.name, user.email, user.role].some(value => value.toLocaleLowerCase().includes(search)));
    userList.replaceChildren();
    document.getElementById('empty-users').classList.toggle('hidden', filtered.length !== 0);
    for (const user of filtered) {
        const row = document.createElement('tr');
        row.className = 'border-t border-slate-100';
        const identity = document.createElement('td');
        identity.className = 'p-4';
        const name = document.createElement('div');
        name.className = 'font-semibold';
        name.textContent = user.name;
        const email = document.createElement('div');
        email.className = 'text-xs text-slate-500';
        email.textContent = user.email;
        identity.append(name, email);
        const role = document.createElement('td');
        role.className = 'p-4';
        role.textContent = user.role;
        const active = document.createElement('td');
        active.className = 'p-4';
        active.textContent = user.active ? t('common.active', 'Aktiv') : t('common.inactive', 'Inaktiv');
        const action = document.createElement('td');
        action.className = 'p-4';
        const edit = document.createElement('button');
        edit.type = 'button';
        edit.className = 'text-blue-700 font-semibold hover:underline';
        edit.textContent = t('common.edit', 'Bearbeiten');
        edit.addEventListener('click', () => editUser(user));
        action.append(edit);
        row.append(identity, role, active, action);
        userList.append(row);
    }
}

function renderTranslations() {
    const search = document.getElementById('translation-search').value.trim().toLocaleLowerCase();
    const filtered = translations.filter(item => {
        const draft = translationDrafts.get(item.key) || item;
        return [item.key, draft.category, draft.german, draft.english]
            .some(value => value.toLocaleLowerCase().includes(search));
    });
    const list = document.getElementById('translation-list');
    list.replaceChildren();
    document.getElementById('empty-translations').classList.toggle('hidden', filtered.length !== 0);
    for (const item of filtered) {
        const draft = translationDrafts.get(item.key) || { ...item };
        const row = document.createElement('tr');
        row.className = 'border-t border-slate-100';
        const keyCell = document.createElement('td');
        keyCell.className = 'p-4';
        const key = document.createElement('code');
        key.textContent = item.key;
        const category = document.createElement('input');
        category.value = draft.category;
        category.maxLength = 100;
        category.required = true;
        category.setAttribute('aria-label', `${t('admin.category', 'Kategorie')} ${item.key}`);
        category.className = 'block mt-1 w-full rounded-lg border border-slate-200 px-2 py-1 text-xs';
        keyCell.append(key, category);
        const inputs = {};
        for (const [field, label] of [['german', t('admin.german', 'Deutsch')], ['english', t('admin.english', 'Englisch')]]) {
            const cell = document.createElement('td');
            cell.className = 'p-3';
            const input = document.createElement('input');
            input.value = draft[field];
            input.required = true;
            input.maxLength = 2048;
            input.setAttribute('aria-label', `${label} ${item.key}`);
            input.className = 'w-full min-w-[160px] rounded-lg border border-slate-200 px-2 py-1 text-sm';
            inputs[field] = input;
            input.addEventListener('input', () => {
                draft[field] = input.value;
                translationDrafts.set(item.key, draft);
            });
            cell.append(input);
            row.append(cell);
        }
        row.prepend(keyCell);
        category.addEventListener('input', () => {
            draft.category = category.value;
            translationDrafts.set(item.key, draft);
        });
        const actions = document.createElement('td');
        actions.className = 'p-4 whitespace-nowrap';
        const save = document.createElement('button');
        save.type = 'button';
        save.className = 'text-blue-700 font-semibold hover:underline';
        save.textContent = t('common.save', 'Speichern');
        save.disabled = pendingTranslations.has(item.key);
        save.addEventListener('click', async () => {
            if (![category, inputs.german, inputs.english].every(input => input.reportValidity())) return;
            pendingTranslations.add(item.key);
            save.disabled = true;
            remove.disabled = true;
            const submitted = { category: category.value, german: inputs.german.value, english: inputs.english.value };
            try {
                const updated = await request(`translations/${encodeURIComponent(item.key)}`, {
                    method: 'PUT',
                    body: JSON.stringify(Object.fromEntries(Object.entries(submitted).map(([field, value]) => [field, value.trim()])))
                });
                const current = translations.find(entry => entry.key === item.key);
                if (current) Object.assign(current, updated);
                const currentDraft = translationDrafts.get(item.key);
                if (currentDraft && ['category', 'german', 'english'].every(field => currentDraft[field] === submitted[field]))
                    translationDrafts.delete(item.key);
                renderTranslations();
                showStatus(t('admin.translationSaved', 'Übersetzung gespeichert.'));
            } catch (error) {
                console.error('Übersetzung konnte nicht gespeichert werden:', error);
                showStatus(error.message, true);
            } finally {
                pendingTranslations.delete(item.key);
                renderTranslations();
            }
        });
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.className = 'ml-3 text-red-700 hover:underline';
        remove.textContent = t('common.delete', 'Löschen');
        remove.disabled = pendingTranslations.has(item.key);
        remove.addEventListener('click', async () => {
            if (!window.confirm(t('admin.confirmDeleteKey', 'Schlüssel "{key}" löschen?', { key: item.key }))) return;
            pendingTranslations.add(item.key);
            remove.disabled = true;
            save.disabled = true;
            try {
                await request(`translations/${encodeURIComponent(item.key)}`, { method: 'DELETE' });
                translations = translations.filter(entry => entry.key !== item.key);
                translationDrafts.delete(item.key);
                renderTranslations();
                showStatus(t('admin.translationDeleted', 'Übersetzung gelöscht.'));
            } catch (error) {
                console.error('Übersetzung konnte nicht gelöscht werden:', error);
                showStatus(error.message, true);
            } finally {
                pendingTranslations.delete(item.key);
                renderTranslations();
            }
        });
        actions.append(save, remove);
        row.append(actions);
        list.append(row);
    }
}

function loadLocalTaskTypes() {
    const stored = localStorage.getItem('kanban_workflowPaths');
    const parsed = stored === null ? {} : JSON.parse(stored);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
        throw new Error(t('admin.invalidTaskTypes', 'Die gespeicherte Task-Typ-Konfiguration ist ungültig.'));

    return Object.entries(parsed).map(([name, config]) => ({
        name,
        path: Array.isArray(config?.path) ? config.path : Array.isArray(config) ? config : ['ToDo', 'Done'],
        color: typeof config?.color === 'string' ? config.color : '#64748b'
    }));
}

async function loadTaskTypes() {
    const types = await window.TaskTypeAPI.getTypes();
    taskTypes = Object.fromEntries(types.map(type => [type.name, { path: type.path, color: type.color }]));
}

function showTaskTypeError(error) {
    const messages = {
        InUse: ['types.inUse', 'Dieser Typ wird noch von Tasks verwendet. Bitte zuerst die Tasks einem anderen Typ zuweisen.'],
        LastType: ['types.oneRequired', 'Mindestens ein Task-Typ muss auf dem Board erhalten bleiben!'],
        Duplicate: ['types.duplicateName', 'Typ-Name existiert bereits.']
    };
    const message = messages[error.code];
    showStatus(message ? t(message[0], message[1]) : error.message, true);
}

function saveTaskTypeFilters(renameFrom = null, renameTo = null, remove = null) {
    const stored = localStorage.getItem('kanban_selectedFilterTypes');
    if (stored === null) return;
    const selected = JSON.parse(stored);
    if (!Array.isArray(selected))
        throw new Error(t('admin.invalidTaskTypes', 'Die gespeicherte Task-Typ-Konfiguration ist ungültig.'));
    const updated = selected
        .filter(type => type !== remove)
        .map(type => type === renameFrom ? renameTo : type);
    localStorage.setItem('kanban_selectedFilterTypes', JSON.stringify([...new Set(updated)]));
}

function renderTaskTypes() {
    const list = document.getElementById('types-manager-list');
    const entries = Object.entries(taskTypes);
    list.replaceChildren();
    document.getElementById('empty-types').classList.toggle('hidden', entries.length !== 0);

    const workflowColumns = [
        ['ToDo', 'board.todo', 'To Do', true],
        ['Analysis', 'board.analysis', 'Analysis', false],
        ['InProgress', 'board.inProgress', 'In Progress', false],
        ['Done', 'board.done', 'Done', true]
    ];
    for (const [type, config] of entries) {
        const row = document.createElement('div');
        row.className = 'rounded-xl border border-slate-200 bg-white p-4 space-y-2';
        const controls = document.createElement('div');
        controls.className = 'flex flex-wrap items-center gap-3';
        const name = document.createElement('input');
        name.type = 'text';
        name.value = type;
        name.maxLength = 100;
        name.setAttribute('aria-label', t('admin.taskTypeName', 'Task-Typ-Name'));
        name.className = 'min-w-[180px] flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold';
        name.addEventListener('keydown', event => {
            if (event.key === 'Enter') {
                event.preventDefault();
                name.blur();
            }
        });
        name.addEventListener('blur', () => renameTaskType(type, name.value, name));
        const color = document.createElement('input');
        color.type = 'color';
        color.value = config.color;
        color.setAttribute('aria-label', t('common.color', 'Farbe'));
        color.className = 'h-8 w-10 cursor-pointer';
        color.addEventListener('change', () => updateTaskTypeColor(type, color.value));
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.textContent = t('common.delete', 'Löschen');
        remove.className = 'rounded-lg px-3 py-2 text-sm font-semibold text-red-700 hover:bg-red-50';
        remove.addEventListener('click', () => deleteTaskType(type));
        controls.append(name, color, remove);
        const workflow = document.createElement('fieldset');
        workflow.className = 'flex flex-wrap gap-4 text-xs text-slate-600';
        const legend = document.createElement('legend');
        legend.className = 'mb-2 text-xs text-slate-500';
        legend.textContent = t('types.workflowPath', 'Erlaubter Workflow-Pfad (Spalten)');
        workflow.append(legend);
        for (const [column, labelKey, fallback, fixed] of workflowColumns) {
            const label = document.createElement('label');
            label.className = 'inline-flex items-center gap-1.5';
            const checkbox = document.createElement('input');
            checkbox.type = 'checkbox';
            checkbox.dataset.column = column;
            checkbox.checked = fixed || config.path.includes(column);
            checkbox.disabled = fixed;
            checkbox.className = 'accent-blue-600';
            checkbox.addEventListener('change', () => updateTaskTypePath(type, workflow));
            const text = document.createElement('span');
            text.textContent = t(labelKey, fallback);
            label.append(checkbox, text);
            workflow.append(label);
        }
        row.append(controls, workflow);
        list.append(row);
    }
}

async function updateTaskTypePath(type, workflow) {
    const path = [...workflow.querySelectorAll('input[data-column]:checked')]
        .map(checkbox => checkbox.dataset.column);
    try {
        await window.TaskTypeAPI.update(type, { name: type, color: taskTypes[type].color, path });
        await loadTaskTypes();
        showStatus(t('admin.taskTypeSaved', 'Task-Typ gespeichert.'));
    } catch (error) {
        console.error('Task-Typ-Workflow konnte nicht gespeichert werden:', error);
        showTaskTypeError(error);
    }
    renderTaskTypes();
}

function loadLocalTags() {
    const stored = localStorage.getItem('kanban_tagsConfig');
    const parsed = stored === null ? {} : JSON.parse(stored);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
        throw new Error(t('admin.invalidTags', 'Die gespeicherte Tag-Konfiguration ist ungültig.'));
    return Object.entries(parsed).map(([name, color]) => ({ name, color, sortOrder: 0 }));
}

async function loadTags() {
    sharedTags = await window.TagAPI.getTags();
    tagsConfig = Object.fromEntries(sharedTags.map(tag => [tag.name, tag.color]));
}

function showTagError(error) {
    const names = Array.isArray(error.conflictingNames) ? error.conflictingNames.join(', ') : '';
    const messages = {
        InUse: t('tags.inUse', 'Dieser Tag wird noch in Tasks verwendet. Bitte zuerst die Zuweisungen entfernen.'),
        Duplicate: t('tags.duplicateName', 'Tag-Name existiert bereits.'),
        ImportConflict: t('tags.importConflict', 'Konflikte mit gemeinsamen Tags: {names}', {
            names
        })
    };
    showStatus(messages[error.code] || error.message, true);
}

function renderLocalTagPreview() {
    const container = document.getElementById('tags-legacy-import');
    const list = document.getElementById('tags-legacy-preview');
    const button = document.getElementById('tags-import');
    list.replaceChildren();
    container.classList.toggle('hidden', localStorage.getItem('kanban_tagsConfig') === null);
    if (container.classList.contains('hidden')) return;
    try {
        const local = loadLocalTags();
        button.disabled = local.length === 0 || legacyTagImportNeedsReload;
        for (const tag of local) {
            const shared = sharedTags.find(item => item.name === tag.name);
            const conflict = shared && (shared.color !== tag.color || shared.sortOrder !== tag.sortOrder);
            const state = !shared ? t('tags.previewNew', 'neu') :
                conflict ? t('tags.previewConflict', 'Konflikt') : t('tags.previewSame', 'identisch');
            const item = document.createElement('li');
            const sharedDetail = conflict
                ? ` (${t('tags.previewShared', 'zentral: {color}, Reihenfolge {order}', { color: shared.color, order: shared.sortOrder })})`
                : '';
            item.textContent = `${tag.name}: ${String(tag.color)} — ${state}${sharedDetail}`;
            list.append(item);
        }
    } catch (error) {
        button.disabled = true;
        const item = document.createElement('li');
        item.textContent = error.message;
        list.append(item);
    }
}

function renderDatabaseTagSources() {
    const list = document.getElementById('tags-database-sources');
    list.replaceChildren();
    const error = document.getElementById('tags-database-error');
    error.textContent = legacyTagSourcesError || '';
    error.hidden = !legacyTagSourcesError;
    const reloadRequired = document.getElementById('tags-database-reload-required');
    reloadRequired.textContent = legacyTagImportNeedsReload
        ? t('tags.databaseReloadRequired', 'Der Import war erfolgreich, aber die gemeinsame Tag-Liste ist möglicherweise veraltet. Bitte Seite neu laden; weitere Importe sind bis dahin gesperrt.')
        : '';
    reloadRequired.hidden = !legacyTagImportNeedsReload;
    document.getElementById('tags-database-empty').classList.toggle(
        'hidden', legacyTagSourcesError !== null || legacyTagSources.length !== 0);
    for (const source of legacyTagSources) {
        const card = document.createElement('article');
        card.className = 'rounded-lg border border-slate-200 bg-white p-3';
        card.dataset.legacySourceId = source.configId;
        const heading = document.createElement('h3');
        heading.className = 'break-all font-semibold';
        heading.textContent = `${t('tags.databaseConfig', 'Konfiguration')} ${source.configId}, ${t('tags.databaseUser', 'Benutzer')} ${source.userId}`;
        const value = document.createElement('pre');
        value.className = 'mt-2 overflow-auto whitespace-pre-wrap break-all text-xs';
        value.textContent = source.tagsConfigJson;
        const rawDetails = document.createElement('details');
        rawDetails.className = 'mt-2';
        const rawSummary = document.createElement('summary');
        rawSummary.className = 'cursor-pointer text-xs text-slate-600';
        rawSummary.textContent = t('tags.databaseShowOriginal', 'Originaldaten anzeigen');
        rawDetails.append(rawSummary, value);
        card.append(heading, rawDetails);

        const preview = document.createElement('div');
        preview.className = 'mt-3';
        const parsed = parseLegacyTagDefinitions(source.tagsConfigJson);
        if (parsed.error) {
            const invalid = document.createElement('p');
            invalid.role = 'alert';
            invalid.className = 'text-red-700';
            invalid.textContent = t(parsed.error.key, parsed.error.fallback);
            preview.append(invalid);
            card.append(preview);
            list.append(card);
            continue;
        }

        if (!parsed.configurations.length) {
            const empty = document.createElement('p');
            empty.className = 'text-slate-600';
            empty.textContent = t('tags.databaseNoDefinitions', 'Diese Quelle enthält keine importierbaren Tag-Definitionen.');
            preview.append(empty);
            card.append(preview);
            list.append(card);
            continue;
        }

        const previewHeading = document.createElement('p');
        previewHeading.className = 'font-semibold';
        previewHeading.textContent = t('tags.databasePreview', 'Vorschau: {count} Definitionen', {
            count: parsed.configurations.length
        });
        preview.append(previewHeading);
        const rows = document.createElement('ul');
        rows.className = 'mt-2 space-y-1';
        const selected = legacyTagSelections.get(source.configId) || new Set();
        legacyTagSelections.set(source.configId, selected);
        const conflicts = [];
        for (const configuration of parsed.configurations) {
            const existing = sharedTags.find(tag => tag.name === configuration.name);
            const conflict = existing &&
                (existing.color !== configuration.color || existing.sortOrder !== configuration.sortOrder);
            if (conflict) conflicts.push(configuration.name);
            const row = document.createElement('li');
            row.className = 'flex flex-wrap items-center gap-x-2 gap-y-1';
            const label = document.createElement('label');
            label.className = 'flex min-w-0 items-center gap-2';
            const checkbox = document.createElement('input');
            checkbox.type = 'checkbox';
            checkbox.checked = selected.has(configuration.name);
            checkbox.dataset.legacyTagName = configuration.name;
            checkbox.className = 'accent-blue-600';
            const swatch = document.createElement('span');
            swatch.className = 'inline-block h-4 w-4 rounded border border-slate-300';
            swatch.style.backgroundColor = configuration.color;
            swatch.setAttribute('aria-hidden', 'true');
            const name = document.createElement('span');
            name.className = 'break-all';
            name.textContent = `${configuration.name}: ${configuration.color}`;
            label.append(checkbox, swatch, name);
            const state = document.createElement('span');
            state.className = conflict ? 'text-red-700' : existing ? 'text-slate-600' : 'text-green-700';
            state.textContent = conflict
                ? `${t('tags.databaseConflict', 'Konflikt mit gemeinsamem Tag')}: ${t(
                    'tags.databaseConflictDetail', 'Zentral: {color}, Reihenfolge {order}', {
                        color: existing.color,
                        order: existing.sortOrder
                    })}`
                : existing
                    ? t('tags.databaseAlreadyShared', 'Bereits gemeinsam vorhanden')
                    : t('tags.databaseNew', 'Neu');
            checkbox.addEventListener('change', () => {
                if (checkbox.checked) selected.add(configuration.name);
                else selected.delete(configuration.name);
                updateImportButton();
            });
            row.append(label, state);
            rows.append(row);
        }
        preview.append(rows);
        const conflictList = document.createElement('p');
        conflictList.className = 'mt-2 text-red-700';
        conflictList.textContent = conflicts.length
            ? t('tags.databaseConflictPreview', 'Konflikte mit gemeinsamen Tags: {names}', {
                names: conflicts.join(', ')
            })
            : '';
        preview.append(conflictList);
        const importButton = document.createElement('button');
        importButton.type = 'button';
        importButton.dataset.legacyImport = '';
        importButton.className = 'mt-3 rounded-lg bg-blue-600 px-3 py-2 font-semibold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50';
        importButton.textContent = t('tags.databaseImport', 'Ausgewählte Definitionen importieren');
        const updateImportButton = () => {
            const selectedConflicts = parsed.configurations
                .filter(item => selected.has(item.name) && conflicts.includes(item.name))
                .map(item => item.name);
            importButton.disabled = legacyTagImportPending || legacyTagImportNeedsReload ||
                selected.size === 0 || selectedConflicts.length > 0;
            conflictList.textContent = selectedConflicts.length
                ? t('tags.databaseConflicts', 'Ausgewählte Konflikte müssen abgewählt werden: {names}', {
                    names: selectedConflicts.join(', ')
                })
                : conflicts.length
                    ? t('tags.databaseConflictPreview', 'Konflikte mit gemeinsamen Tags: {names}', {
                        names: conflicts.join(', ')
                    })
                    : '';
        };
        updateImportButton();
        importButton.addEventListener('click', async () => {
            if (legacyTagImportPending || legacyTagImportNeedsReload) return;
            const configurations = parsed.configurations.filter(item => selected.has(item.name));
            if (!configurations.length || conflicts.some(name => selected.has(name))) return;
            if (!window.confirm(t('tags.databaseConfirmImport',
                'Die ausgewählten Definitionen ({names}) aus Konfiguration {configId} importieren? Originalquelle und Task-Tags bleiben unverändert.',
                { configId: source.configId, names: configurations.map(item => item.name).join(', ') }))) return;
            legacyTagImportPending = true;
            document.querySelectorAll('[data-legacy-import]').forEach(button => { button.disabled = true; });
            try {
                await window.TagAPI.importTags(configurations);
            } catch (error) {
                legacyTagImportPending = false;
                console.error('Historische Tag-Definitionen konnten nicht importiert werden:', error);
                renderDatabaseTagSources();
                showTagError(error);
                return;
            }

            legacyTagImportPending = false;
            legacyTagImportNeedsReload = true;
            legacyTagSelections.set(source.configId, new Set());
            try {
                await loadTags();
            } catch (error) {
                console.error('Import war erfolgreich, aber gemeinsame Tags konnten nicht aktualisiert werden:', error);
                renderLocalTagPreview();
                renderDatabaseTagSources();
                showStatus(t('tags.databaseImportRefreshFailed',
                    'Import erfolgreich, aber die gemeinsame Tag-Liste konnte nicht aktualisiert werden. Bitte Seite neu laden; weitere Importe sind bis dahin gesperrt.'), true);
                return;
            }

            legacyTagImportNeedsReload = false;
            renderTags();
            renderLocalTagPreview();
            renderDatabaseTagSources();
            showStatus(t('tags.databaseImportSuccess',
                'Import abgeschlossen. Die gemeinsame Tag-Liste wurde aktualisiert; Originalquelle und Task-Tags blieben unverändert.'));
        });
        preview.append(importButton);
        card.append(preview);
        list.append(card);
    }
}

function parseLegacyTagDefinitions(json) {
    let value;
    try {
        value = JSON.parse(json);
    } catch {
        return { error: { key: 'tags.databaseInvalidJson', fallback: 'Ungültiges JSON; Import verweigert.' } };
    }
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
        return { error: { key: 'tags.databaseUnsupported', fallback: 'Unbekannte Struktur; erwartet wird ein JSON-Objekt {Tagname: Farbe}. Import verweigert.' } };
    }
    if (hasDuplicateLegacyTagNames(json)) {
        return { error: { key: 'tags.databaseDuplicateDefinitions', fallback: 'Doppelte Tag-Namen; Import verweigert.' } };
    }
    const entries = Object.entries(value);
    if (entries.length > 500 || entries.some(([name, color]) =>
        !name.trim() || name.length > 100 || name !== name.trim() ||
        /[\p{Cc}]/u.test(name) || typeof color !== 'string' || !/^#[0-9a-f]{6}$/i.test(color))) {
        return { error: { key: 'tags.databaseInvalidDefinitions', fallback: 'Ungültige Tag-Namen, Farben oder zu viele Definitionen; Import verweigert.' } };
    }
    return {
        configurations: entries.map(([name, color]) => ({ name, color, sortOrder: 0 }))
    };
}

function hasDuplicateLegacyTagNames(json) {
    const names = new Set();
    let depth = 0;
    let inString = false;
    let escaped = false;
    let stringStart = -1;
    for (let index = 0; index < json.length; index++) {
        const character = json[index];
        if (inString) {
            if (escaped) escaped = false;
            else if (character === '\\') escaped = true;
            else if (character === '"') {
                inString = false;
                if (depth !== 1) continue;
                let next = index + 1;
                while (/\s/.test(json[next] || '')) next++;
                if (json[next] !== ':') continue;
                const name = JSON.parse(json.slice(stringStart, index + 1));
                if (names.has(name)) return true;
                names.add(name);
            }
            continue;
        }
        if (character === '"') {
            inString = true;
            stringStart = index;
        } else if (character === '{') depth++;
        else if (character === '}') depth--;
    }
    return false;
}

function renderTags() {
    const list = document.getElementById('tag-manager-list');
    const entries = Object.entries(tagsConfig);
    list.replaceChildren();
    document.getElementById('empty-tags').classList.toggle('hidden', entries.length !== 0);

    for (const [tag, tagColor] of entries) {
        const row = document.createElement('div');
        row.className = 'rounded-xl border border-slate-200 bg-white p-4';
        const controls = document.createElement('div');
        controls.className = 'flex flex-wrap items-center gap-3';
        const name = document.createElement('input');
        name.type = 'text';
        name.value = tag;
        name.maxLength = 100;
        name.setAttribute('aria-label', t('admin.tagName', 'Tag-Name'));
        name.className = 'min-w-[180px] flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold';
        name.addEventListener('keydown', event => {
            if (event.key === 'Enter') {
                event.preventDefault();
                name.blur();
            }
        });
        name.addEventListener('blur', () => renameTag(tag, name.value, name));
        const color = document.createElement('input');
        color.type = 'color';
        color.value = tagColor;
        color.setAttribute('aria-label', t('common.color', 'Farbe'));
        color.className = 'h-8 w-10 cursor-pointer';
        color.addEventListener('change', () => updateTagColor(tag, color.value));
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.textContent = t('common.delete', 'Löschen');
        remove.className = 'rounded-lg px-3 py-2 text-sm font-semibold text-red-700 hover:bg-red-50';
        remove.addEventListener('click', () => deleteTag(tag));
        controls.append(name, color, remove);
        row.append(controls);
        list.append(row);
    }
}

async function updateTagColor(tag, color) {
    try {
        const existing = sharedTags.find(item => item.name === tag);
        await window.TagAPI.update(tag, { ...existing, color });
        await loadTags();
        showStatus(t('admin.tagSaved', 'Tag gespeichert.'));
    } catch (error) {
        console.error('Tag-Farbe konnte nicht gespeichert werden:', error);
        showTagError(error);
    }
    renderTags();
    renderLocalTagPreview();
}

async function renameTag(oldTag, value, input) {
    const newTag = value.trim();
    if (!newTag || newTag === oldTag) {
        input.value = oldTag;
        return;
    }
    if (Object.prototype.hasOwnProperty.call(tagsConfig, newTag)) {
        showStatus(t('tags.duplicateName', 'Tag-Name existiert bereits.'), true);
        input.value = oldTag;
        return;
    }

    try {
        const existing = sharedTags.find(item => item.name === oldTag);
        await window.TagAPI.update(oldTag, { ...existing, name: newTag });
        await loadTags();
        showStatus(t('tags.renamed', 'Tag "{old}" wurde in "{new}" umbenannt.', { old: oldTag, new: newTag }));
    } catch (error) {
        console.error('Tag konnte nicht umbenannt werden:', error);
        showTagError(error);
    }
    renderTags();
    renderLocalTagPreview();
}

async function deleteTag(tag) {
    if (!window.confirm(t('tags.deleteUnusedConfirm', 'Nicht verwendeten Tag "{tag}" löschen?', { tag }))) return;
    try {
        await window.TagAPI.remove(tag);
        await loadTags();
        renderTags();
        renderLocalTagPreview();
        showStatus(t('tags.deletedUnused', 'Tag gelöscht. Task-Zuweisungen bleiben unverändert.'));
    } catch (error) {
        console.error('Tag konnte nicht gelöscht werden:', error);
        showTagError(error);
    }
}

document.getElementById('tag-form').addEventListener('submit', async event => {
    event.preventDefault();
    const nameInput = document.getElementById('new-tag-name');
    const name = nameInput.value.trim();
    if (!name) return;
    if (Object.prototype.hasOwnProperty.call(tagsConfig, name)) {
        showStatus(t('tags.duplicateName', 'Tag-Name existiert bereits.'), true);
        return;
    }
    try {
        await window.TagAPI.create({ name, color: document.getElementById('new-tag-color').value, sortOrder: 0 });
        await loadTags();
        nameInput.value = '';
        renderTags();
        renderLocalTagPreview();
        showStatus(t('admin.tagSaved', 'Tag gespeichert.'));
    } catch (error) {
        console.error('Tag konnte nicht gespeichert werden:', error);
        showTagError(error);
    }
});

document.getElementById('tags-import').addEventListener('click', async () => {
    if (legacyTagImportNeedsReload) return;
    if (!window.confirm(t('tags.importConfirm', 'Lokale Tags aus diesem Browser importieren? Konflikte verhindern den gesamten Import; lokale Daten bleiben erhalten.'))) return;
    try {
        await window.TagAPI.importTags(loadLocalTags());
        await loadTags();
        renderTags();
        renderLocalTagPreview();
        showStatus(t('tags.imported', 'Lokale Tags wurden importiert; die lokalen Daten bleiben erhalten.'));
    } catch (error) {
        console.error('Lokale Tags konnten nicht importiert werden:', error);
        showTagError(error);
    }
});

async function renameTaskType(oldType, value, input) {
    const newType = value.trim();
    if (!newType || newType === oldType) {
        input.value = oldType;
        return;
    }
    if (Object.prototype.hasOwnProperty.call(taskTypes, newType)) {
        showStatus(t('types.duplicateName', 'Typ-Name existiert bereits.'), true);
        input.value = oldType;
        return;
    }

    try {
        await window.TaskTypeAPI.update(oldType, { name: newType, ...taskTypes[oldType] });
        await loadTaskTypes();
        saveTaskTypeFilters(oldType, newType);
        showStatus(t('types.renamed', 'Task-Typ "{old}" wurde in "{new}" umbenannt.', { old: oldType, new: newType }));
    } catch (error) {
        console.error('Task-Typ konnte nicht umbenannt werden:', error);
        showTaskTypeError(error);
    }
    renderTaskTypes();
}

async function updateTaskTypeColor(type, color) {
    try {
        await window.TaskTypeAPI.update(type, { name: type, path: taskTypes[type].path, color });
        await loadTaskTypes();
        showStatus(t('admin.taskTypeSaved', 'Task-Typ gespeichert.'));
    } catch (error) {
        console.error('Task-Typ-Farbe konnte nicht gespeichert werden:', error);
        showTaskTypeError(error);
    }
    renderTaskTypes();
}

async function deleteTaskType(type) {
    if (Object.keys(taskTypes).length <= 1) {
        showStatus(t('types.oneRequired', 'Mindestens ein Task-Typ muss auf dem Board erhalten bleiben!'), true);
        return;
    }
    try {
        if (!window.confirm(t('types.deleteConfirmSafe', 'Nicht verwendeten Task-Typ "{type}" löschen?', { type }))) return;
        await window.TaskTypeAPI.remove(type);
        await loadTaskTypes();
        saveTaskTypeFilters(null, null, type);
        renderTaskTypes();
        showStatus(t('types.deleteSafe', 'Task-Typ gelöscht. Es wurden keine Tasks gelöscht.'));
    } catch (error) {
        console.error('Task-Typ konnte nicht gelöscht werden:', error);
        showTaskTypeError(error);
    }
}

document.getElementById('task-type-form').addEventListener('submit', async event => {
    event.preventDefault();
    const nameInput = document.getElementById('new-type-name');
    const name = nameInput.value.trim();
    if (!name) return;
    if (Object.prototype.hasOwnProperty.call(taskTypes, name)) {
        showStatus(t('types.duplicateName', 'Typ-Name existiert bereits.'), true);
        return;
    }

    const path = ['ToDo'];
    if (document.getElementById('path-analysis').checked) path.push('Analysis');
    if (document.getElementById('path-inprogress').checked) path.push('InProgress');
    path.push('Done');
    try {
        await window.TaskTypeAPI.create({ name, path, color: document.getElementById('new-type-color').value });
        await loadTaskTypes();
        nameInput.value = '';
        renderTaskTypes();
        showStatus(t('admin.taskTypeSaved', 'Task-Typ gespeichert.'));
    } catch (error) {
        console.error('Task-Typ konnte nicht gespeichert werden:', error);
        showTaskTypeError(error);
    }
});

document.getElementById('types-import').addEventListener('click', async () => {
    if (!window.confirm(t('types.importConfirm', 'Lokale Typen aus diesem Browser importieren? Gleichnamige zentrale Farben und Workflows werden überschrieben. Andere Typen und Tasks bleiben erhalten.'))) return;
    try {
        await window.TaskTypeAPI.importTypes(loadLocalTaskTypes());
        await loadTaskTypes();
        renderTaskTypes();
        showStatus(t('types.imported', 'Lokale Task-Typen wurden zentral importiert.'));
    } catch (error) {
        console.error('Lokale Task-Typen konnten nicht importiert werden:', error);
        showTaskTypeError(error);
    }
});

function editUser(user = null) {
    if (userPanel.classList.contains('hidden'))
        panelOpener = document.activeElement;
    showStatus('');
    form.reset();
    form.elements.id.value = user?.id || '';
    form.elements.name.value = user?.name || '';
    form.elements.email.value = user?.email || '';
    form.elements.role.value = user?.role || 'User';
    form.elements.active.checked = user?.active ?? true;
    form.elements.password.required = !user;
    document.getElementById('password-label').classList.toggle('hidden', !!user);
    document.getElementById('active-label').classList.toggle('hidden', !user);
    document.getElementById('form-title').textContent = user ? t('admin.editUser', 'Benutzer bearbeiten') : t('admin.newUser', 'Neuer Benutzer');
    userPanel.classList.remove('hidden');
    userPanel.classList.add('flex');
    panelResizer.classList.remove('hidden');
    form.elements.name.focus();
}

async function showView(view) {
    showStatus(t('admin.loading', 'Informationen werden geladen …'));
    try {
        if (view === 'users') {
            users = await request('users');
            renderUsers();
        } else if (view === 'translations') {
            translations = await request('translations');
            renderTranslations();
        } else if (view === 'types') {
            await request('users');
            await loadTaskTypes();
            document.getElementById('types-legacy-import').classList.toggle(
                'hidden', localStorage.getItem('kanban_workflowPaths') === null);
            renderTaskTypes();
        } else if (view === 'tags') {
            await request('users');
            await loadTags();
            try {
                legacyTagSources = await window.TagAPI.getLegacySources();
                legacyTagSourcesError = null;
            } catch (error) {
                console.error('Historische Tag-Konfigurationen konnten nicht geladen werden:', error);
                legacyTagSources = [];
                legacyTagSourcesError = error.message || t('admin.requestFailed', 'Anfrage fehlgeschlagen (HTTP {status}).', { status: '?' });
            }
            renderTags();
            renderLocalTagPreview();
            renderDatabaseTagSources();
        } else {
            const database = await request('database');
            document.getElementById('provider').textContent = database.provider;
            document.getElementById('location').textContent = database.location;
        }
        document.querySelectorAll('[data-view]').forEach(button => {
            const selected = button.dataset.view === view;
            button.classList.toggle('bg-blue-50', selected);
            button.classList.toggle('text-blue-700', selected);
            button.setAttribute('aria-current', selected ? 'page' : 'false');
        });
        document.getElementById('users-view').classList.toggle('hidden', view !== 'users');
        document.getElementById('types-view').classList.toggle('hidden', view !== 'types');
        document.getElementById('tags-view').classList.toggle('hidden', view !== 'tags');
        document.getElementById('database-view').classList.toggle('hidden', view !== 'database');
        document.getElementById('translations-view').classList.toggle('hidden', view !== 'translations');
        activeView = view;
        closeUserPanel();
        showStatus('');
        return true;
    } catch (error) {
        console.error('Administration konnte nicht geladen werden:', error);
        document.getElementById('users-view').classList.add('hidden');
        document.getElementById('types-view').classList.add('hidden');
        document.getElementById('tags-view').classList.add('hidden');
        document.getElementById('database-view').classList.add('hidden');
        document.getElementById('translations-view').classList.add('hidden');
        closeUserPanel();
        showStatus(error.message, true);
        return false;
    }
}

form.addEventListener('submit', async event => {
    event.preventDefault();
    const id = form.elements.id.value;
    const body = {
        name: form.elements.name.value.trim(),
        email: form.elements.email.value.trim(),
        role: form.elements.role.value
    };
    if (id) {
        body.active = form.elements.active.checked;
        if (!body.active && !window.confirm(t('admin.confirmDeactivate', 'Konto deaktivieren? Die zugehörigen Tasks bleiben erhalten.'))) return;
    } else {
        body.password = form.elements.password.value;
    }
    const submit = document.getElementById('save-user');
    submit.disabled = true;
    try {
        await request(id ? `users/${encodeURIComponent(id)}` : 'users', {
            method: id ? 'PUT' : 'POST',
            body: JSON.stringify(body)
        });
        if (await showView('users'))
            showStatus(t('admin.userSaved', 'Benutzer gespeichert.'));
    } catch (error) {
        console.error('Benutzer konnte nicht gespeichert werden:', error);
        showStatus(error.message, true);
    } finally {
        submit.disabled = false;
    }
});

document.querySelectorAll('[data-view]').forEach(button => button.addEventListener('click', () => showView(button.dataset.view)));
document.getElementById('user-search').addEventListener('input', renderUsers);
document.getElementById('translation-search').addEventListener('input', renderTranslations);
window.addEventListener('languagechange', () => {
    if (activeView === 'types') renderTaskTypes();
    if (activeView === 'tags') {
        renderTags();
        renderLocalTagPreview();
        renderDatabaseTagSources();
    }
});
window.addEventListener('beforeunload', event => {
    if (translationDrafts.size) {
        event.preventDefault();
        event.returnValue = '';
    }
});
document.getElementById('translation-form').addEventListener('submit', async event => {
    event.preventDefault();
    const target = event.currentTarget;
    const key = target.elements.key.value.trim();
    const body = {
        category: target.elements.category.value.trim(),
        german: target.elements.german.value.trim(),
        english: target.elements.english.value.trim()
    };
    const submit = target.querySelector('[type=submit]');
    submit.disabled = true;
    try {
        await request(`translations/${encodeURIComponent(key)}`, { method: 'POST', body: JSON.stringify(body) });
        target.reset();
        if (await showView('translations')) showStatus(t('admin.keyAdded', 'Schlüssel hinzugefügt.'));
    } catch (error) {
        console.error('Schlüssel konnte nicht hinzugefügt werden:', error);
        showStatus(error.message, true);
    } finally { submit.disabled = false; }
});
document.getElementById('new-user').addEventListener('click', () => editUser());
document.getElementById('cancel-user').addEventListener('click', closeUserPanel);
document.getElementById('close-user-panel').addEventListener('click', closeUserPanel);
document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !userPanel.classList.contains('hidden'))
        closeUserPanel();
});

function setPanelWidth(width) {
    const limited = Math.max(350, Math.min(800, width));
    userPanel.style.width = `${limited}px`;
    panelResizer.setAttribute('aria-valuenow', limited);
}

panelResizer.addEventListener('mousedown', event => {
    event.preventDefault();
    document.body.classList.add('is-resizing');
    const resize = moveEvent => setPanelWidth(window.innerWidth - moveEvent.clientX);
    const stop = () => {
        document.body.classList.remove('is-resizing');
        document.removeEventListener('mousemove', resize);
        document.removeEventListener('mouseup', stop);
    };
    document.addEventListener('mousemove', resize);
    document.addEventListener('mouseup', stop);
});
panelResizer.addEventListener('keydown', event => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    setPanelWidth(parseInt(userPanel.style.width, 10) + (event.key === 'ArrowLeft' ? 20 : -20));
});
async function initializeAdmin() {
    await window.i18n.ready;
    if (!await showView('users')) return;
    try {
        await request('translations');
        document.querySelector('[data-view="translations"]').classList.remove('hidden');
    } catch (error) {
        console.warn('Übersetzungsverwaltung ist auf diesem Server nicht verfügbar:', error);
        if (!(error instanceof FeatureUnavailableError))
            showStatus(`Übersetzungsverwaltung konnte nicht geladen werden: ${error.message}`, true);
    }
}
initializeAdmin();
