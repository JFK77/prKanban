        import { createToast } from './toast.js?v=1';
        import { calculateKanbanKpis, renderTaskDistribution, renderFlowChart } from './kanban-kpis.js?v=8';
        import { aggregateBudgetKpis, renderBudgetKpis as renderBudgetKpisView, openBillingReportModal } from './budget-kpis.js?v=task-titles-1';
        import { parseHoursInput, formatHoursValue, parseTableHoursInput, toMinutes, fromMinutes, parseSmartTime, parseDurationToMinutes, parseWeekDuration, getMonday, getWeekInfo, formatDate } from './hours.mjs?v=3';
        import { normalizeTaskPayload, formatTaskCreationDate, normalizeTaskFromAPI, normalizeColumnName } from './task-normalization.mjs?v=2';
        import { groupTasksForTable, filterTasksForTable, compareTasksForTable, tableExportRows, executeTableBulk, projectStatusTargets, partitionTasksByProject, hierarchyBulkTargets } from './task-table.js?v=11';
        import { readDeepLink, deepLinkUrl } from './deep-links.js?v=1';
        import { escapeHtml, safeTagColor, safeExternalUrl } from './html-safety.js?v=1';
        import { showDayConflictDialog } from './day-conflict-dialog.mjs?v=1';
        import { sortTasksByPriority, computeNewOrder } from './task-order.mjs?v=1';
        import { primarySwimlaneId, secondarySwimlaneId, buildSwimlaneRows as groupSwimlaneRows } from './swimlanes.mjs?v=2';
        import { createTaskChecklists } from './task-checklists.mjs?v=1';
        import { createTaskAttachments } from './task-attachments.mjs?v=1';
        import { filterBoardTasks, getContextTasks as getBoardContextTasks, matchesBoardFilters } from './board-filters.mjs?v=project-config-1';
        import { createTaskCardRenderer } from './task-card.mjs?v=project-config-1';
        import { createMultiFilterDropdown } from './multi-filter-dropdown.mjs?v=2';
        import { assigneeLabel, assigneeOptions, validateAssigneeList } from './assignee-options.mjs?v=1';
        const t = window.i18n.text;
        const taskChecklists = createTaskChecklists(t);
        window.currentUser = null;
        let selectedDescriptionImage = null;
        let selectedImageEditor = null;
        let descriptionImageObserver = null;
        function ensureAuthenticatedOrToast(operationName) {
            if (window.currentUser) return true;
            showToast(t('auth.required', 'Bitte zuerst einloggen, um {operation} auszuführen.', { operation: operationName }), 'warning');
            return false;
        }

        function positionDescriptionImageResizer() {
            const editor = selectedImageEditor;
            const overlay = editor?.parentElement.querySelector('.rich-image-resizer');
            if (!editor || !overlay) return;
            if (!selectedDescriptionImage || !editor.contains(selectedDescriptionImage)) {
                selectDescriptionImage(null);
                return;
            }
            const imageRect = selectedDescriptionImage.getBoundingClientRect();
            const containerRect = editor.parentElement.getBoundingClientRect();
            overlay.style.left = `${imageRect.left - containerRect.left}px`;
            overlay.style.top = `${imageRect.top - containerRect.top}px`;
            overlay.style.width = `${imageRect.width}px`;
            overlay.style.height = `${imageRect.height}px`;
        }

        function selectDescriptionImage(image, editor = null) {
            if (selectedDescriptionImage) descriptionImageObserver?.unobserve(selectedDescriptionImage);
            if (selectedImageEditor)
                selectedImageEditor.parentElement.querySelector('.rich-image-resizer').hidden = true;
            selectedDescriptionImage = image;
            selectedImageEditor = image ? editor : null;
            if (image) {
                selectedImageEditor.parentElement.querySelector('.rich-image-resizer').hidden = false;
                descriptionImageObserver?.observe(image);
                positionDescriptionImageResizer();
            }
        }

        function setDescriptionImageWidth(width) {
            if (!selectedDescriptionImage) return;
            const editor = selectedImageEditor;
            const style = window.getComputedStyle(editor);
            const availableWidth = editor.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
            const maxWidth = Math.max(1, Math.floor(availableWidth));
            const minWidth = Math.min(32, maxWidth);
            selectedDescriptionImage.setAttribute('width', String(Math.round(Math.min(maxWidth, Math.max(minWidth, width)))));
            selectedDescriptionImage.removeAttribute('height');
            positionDescriptionImageResizer();
        }

        function updateConnectionUI() {
            const projectPill = document.getElementById('auth-project-pill');
            const userPill = document.getElementById('auth-user-pill');
            const statusBox = document.getElementById('auth-connection-status');
            const loginBtn = document.getElementById('auth-login');
            const logoutBtn = document.getElementById('auth-logout');
            document.getElementById('admin-link').classList.toggle('hidden', !window.currentUser?.isAdmin);
            const projectText = `API: REST (ASP.NET Core)`;

            projectPill.textContent = projectText;

            if (window.currentUser) {
                const userLabel = `User: ${window.currentUser.email || window.currentUser.username}`;
                userPill.textContent = userLabel;
                statusBox.classList.remove('hidden');
                loginBtn.classList.add('hidden');
                logoutBtn.classList.remove('hidden');
            } else {
                userPill.textContent = t('auth.notSignedIn', 'User: Nicht angemeldet');
                statusBox.classList.remove('hidden');
                loginBtn.classList.remove('hidden');
                logoutBtn.classList.add('hidden');
            }
            window.dispatchEvent(new CustomEvent('app-auth-changed', { detail: window.currentUser }));
            window.refreshProjectBoardOptions?.();
        }

        async function initAuth() {
            const revision = ++authLoadRevision;
            try {
                await window.i18n.ready;
                const user = await window.AuthAPI.getCurrentUser();
                if (revision !== authLoadRevision) return;
                window.currentUser = user;
                updateConnectionUI();

                if (window.currentUser) {
                    await loadAssignees();
                    await loadTasksFromCloud();
                } else {
                    ++assigneeLoadRevision;
                    assignees = [];
                    assigneesAvailable = false;
                    assigneesLoadError = null;
                    assigneesForUser = null;
                    renderAssigneeUnavailableNotice();
                    ++taskLoadRevision;
                    taskDataStatus = 'signedOut';
                    tasks = [];
                    updateAllDropdowns();
                    renderBoard();
                }
            } catch (error) {
                if (revision !== authLoadRevision) return;
                console.error('Authentication initialization failed:', error);
                ++taskLoadRevision;
                window.currentUser = null;
                assignees = [];
                assigneesAvailable = false;
                assigneesForUser = null;
                taskDataStatus = 'error';
                tasks = [];
                updateConnectionUI();
                renderAssigneeUnavailableNotice();
                updateAllDropdowns();
                renderBoard();
                showToast(t('auth.sessionUnavailable', 'Die Anmeldung konnte nicht geprüft werden. Bitte erneut versuchen.'), 'error');
            }
        }
        
        // Export immediately after definition
        window.initAuth_internal = initAuth;
        window.setAuthenticatedUser = user => {
            ++authLoadRevision;
            window.currentUser = user;
        };

        function openLogin() {
            showLoginModal();
        }

        async function logout() {
            if (window.viewTabs?.current() === 'list' && !window.hierarchyView.leave()) return;
            if (!closeHierarchyEntityPanel()) return;
            if (!closeTaskEditorForAction(selectedTaskId)) return;
            try {
                await window.AuthAPI.logout();
                ++authLoadRevision;
                ++taskLoadRevision;
                window.currentUser = null;
                window.i18n.setUser(null);
                ++assigneeLoadRevision;
                assignees = [];
                assigneesAvailable = false;
                assigneesLoadError = null;
                assigneesForUser = null;
                renderAssigneeUnavailableNotice();
                ++wipLoadRevision;
                wipLimits = {};
                wipLimitsAvailable = false;
                ++taskTypeLoadRevision;
                workflowPaths = Object.create(null);
                taskTypesAvailable = false;
                resetSharedTags();
                projectBoardsById.clear();
                updateConnectionUI();
                tasks = [];
                taskDataStatus = 'signedOut';
                activeProjectBoardId = '';
                activeProjectBoard = null;
                updateProjectBoardControls();
                updateAllDropdowns();
                renderBoard();
                showToast(t('auth.loggedOut', 'Abgemeldet.'), 'success');
            } catch (error) {
                console.error('Logout failed:', error);
                showToast(t('auth.logoutFailed', 'Logout fehlgeschlagen.'));
            }
        }

        // --- LOCAL STORAGE HELPERS ---
        function loadFromStorage(key, defaultValue) {
            const data = localStorage.getItem(key);
            if (data === null) return defaultValue;
            try {
                return JSON.parse(data);
            } catch (error) {
                console.warn(`Could not parse localStorage key "${key}". Resetting it.`);
                return defaultValue;
            }
        }

        function saveToStorage(key, value) {
            try {
                localStorage.setItem(key, JSON.stringify(value));
            } catch (error) {
                console.warn(`Could not save "${key}" to localStorage:`, error);
            }
        }

        function getTaskTypeColor(taskType, projectId) {
            const color = projectTypes(projectId)[taskType]?.color;
            return color ? safeTagColor(color) : '#64748b';
        }

        // --- REST API INTEGRATION ---
        async function loadTasksFromCloud() {
            const revision = ++taskLoadRevision;
            const userId = window.currentUser?.userId;
            const isCurrentLoad = () => revision === taskLoadRevision && window.currentUser?.userId === userId;
            if (!window.currentUser) {
                ++assigneeLoadRevision;
                assignees = [];
                assigneesAvailable = false;
                assigneesLoadError = null;
                assigneesForUser = null;
                renderAssigneeUnavailableNotice();
                taskDataStatus = 'signedOut';
                taskTypeLoadRevision++;
                taskTypesAvailable = false;
                workflowPaths = Object.create(null);
                resetSharedTags();
                projectBoardsById.clear();
                tasks = [];
                activeProjectBoardId = '';
                activeProjectBoard = null;
                updateProjectBoardControls();
                updateAllDropdowns();
                renderBoard();
                return;
            }
            taskDataStatus = 'loading';
            if (assigneesForUser !== userId) {
                await loadAssignees();
                if (!isCurrentLoad()) return;
            }
            await Promise.all([loadSharedWipLimits(), loadSharedTaskTypes(), loadSharedTags()]);
            if (!isCurrentLoad()) return;
            try {
                const apiTasks = [];
                let total;
                do {
                    const response = await window.TaskAPI.getTasks({ skip: apiTasks.length, take: 100 });
                    if (!Array.isArray(response.tasks) || !Number.isInteger(response.pagination?.total))
                        throw new Error('Invalid task page');
                    total = response.pagination.total;
                    if (!response.tasks.length && apiTasks.length < total)
                        throw new Error('Incomplete task list');
                    apiTasks.push(...response.tasks);
                } while (apiTasks.length < total);
                if (!isCurrentLoad()) return;
                const cloudTasks = apiTasks.map(t => normalizeTaskFromAPI(t));

                const projectIds = [...new Set(cloudTasks.map(task => task.projectId).filter(Boolean))];
                await Promise.all(projectIds.map(async id => {
                    try {
                        const board = await window.ProjectBoardAPI.getBoard(id);
                        if (isCurrentLoad() && board.projectId === id && Array.isArray(board.columns))
                            projectBoardsById.set(id, board);
                    } catch (error) {
                        if (isCurrentLoad()) projectBoardsById.delete(id);
                        console.warn('Could not load workflow columns for project:', id, error);
                    }
                }));
                if (!isCurrentLoad()) return;
                tasks = cloudTasks;
                taskDataStatus = 'ready';
                updateAllDropdowns();
                renderBoard();
            } catch (error) {
                if (!isCurrentLoad()) return;
                console.error("Error loading tasks from API:", error);
                taskDataStatus = 'error';
                tasks = [];
                activeProjectBoardId = '';
                activeProjectBoard = null;
                updateProjectBoardControls();
                showToast(t('board.tasksUnavailable', 'Tasks konnten nicht geladen werden. Bitte erneut versuchen.'), 'warning');
                updateAllDropdowns();
                renderBoard();
            }
        }

        async function addTaskToCloud(taskData) {
            if (!ensureAuthenticatedOrToast(t('auth.operationCreateTasks', 'Tasks zu erstellen'))) return null;
            try {
                const payload = normalizeTaskPayload(taskData, false);
                const newTask = await window.TaskAPI.createTask(payload);
                // Convert API response back to frontend format
                const normalizedNewTask = normalizeTaskFromAPI(newTask);
                tasks = [...tasks, normalizedNewTask];
                console.log("Task added with ID: ", normalizedNewTask.id);
                return newTask.id;
            } catch (e) {
                console.error("Error adding task: ", e);
                showToast(t('task.saveFailed', 'Task konnte nicht gespeichert werden.'));
                return null;
            }
        }

        async function updateTaskInCloud(taskId, taskData) {
            if (!ensureAuthenticatedOrToast(t('auth.operationSaveTasks', 'Tasks zu speichern'))) return false;
            try {
                const payload = normalizeTaskPayload(taskData, true);
                await window.TaskAPI.updateTask(taskId, payload);

                // Normalize the payload back to frontend format for local state update
                const frontendPayload = {
                    ...taskData, // Keep the original frontend format fields
                    updatedAt: payload.updatedAt // But update the timestamp
                };

                const taskIndex = tasks.findIndex((task) => task.id === taskId);
                if (taskIndex !== -1) {
                    tasks[taskIndex] = { ...tasks[taskIndex], ...frontendPayload };
                }
                console.log(`Task ${taskId} updated.`);
                return true;
            } catch (e) {
                console.error("Error updating task: ", e);
                showToast(t('task.saveFailed', 'Task konnte nicht gespeichert werden.'));
                return false;
            }
        }

        async function deleteTaskFromCloud(taskId) {
            if (!ensureAuthenticatedOrToast(t('auth.operationDeleteTasks', 'Tasks zu löschen'))) return false;
            try {
                await window.TaskAPI.deleteTask(taskId);
                tasks = tasks.filter((task) => task.id !== taskId);
                console.log(`Task ${taskId} deleted.`);
                return true;
            } catch (e) {
                console.error("Error deleting task: ", e);
                showToast(t('task.deleteFailed', 'Task konnte nicht gelöscht werden.'));
                return false;
            }
        }

        // --- GLOBAL STATE & CONFIGURATION ---
        let tasks = [];
        let authLoadRevision = 0;
        let taskLoadRevision = 0;
        let taskDataStatus = 'loading';
        let selectedModalTags = [];
        let selectedFilterAssignees = loadFromStorage('kanban_selectedAssigneeIds', []);
        let selectedFilterCreators = loadFromStorage('kanban_selectedFilterCreators', []);
        let selectedFilterTypes = loadFromStorage('kanban_selectedFilterTypes', []);
        let selectedFilterTags = loadFromStorage('kanban_selectedFilterTags', []);
        let draggedTaskId = null;
        let selectedTaskId = null;
        let newTaskColumn = "ToDo";
        let newTaskProjectColumnId = "";
        let newTaskInheritedProjectId = "";
        let activeProjectBoardId = loadFromStorage('kanban_activeProjectBoard', '');
        let activeCustomerId = loadFromStorage('kanban_activeCustomer', '');
        let activeProjectBoard = null;
        let projectBoardRequest = 0;
        let projectBoardOptions = [];
        let boardCustomers = [];
        let dragDropState = null;
        const collapsedSwimlanes = new Set();
        const collapsedBoardColumns = new Set();
        const collapsedProjectBoardColumns = new Set();
        const collapsedTableGroups = new Set();
        const selectedTableTasks = new Set();
        let tableBulkBusy = false;
        let tableInlineBusy = false;
        let tableInlineDraft = null;
        let tableSelectionUser = null;
        let tableSelectionContext = null;
        const tableFilters = {};

        document.addEventListener('click', event => {
            const draft = tableInlineDraft;
            if (!draft || draft.cell.contains(event.target)) return;
            if (tableInlineBusy) {
                event.preventDefault();
                event.stopImmediatePropagation();
                showToast(t('tableBulk.working', 'Bearbeitung läuft …'), 'warning');
                return;
            }
            if (draft.editor.value !== draft.initial && !confirm(t('table.inlineDiscard', document.documentElement.lang === 'en'
                ? 'Discard the unsaved table edit?' : 'Ungespeicherte Tabellenänderung verwerfen?'))) {
                event.preventDefault();
                event.stopImmediatePropagation();
                draft.editor.focus();
                return;
            }
            draft.restore();
        }, true);
        window.addEventListener('beforeunload', event => {
            if (tableInlineDraft && tableInlineDraft.editor.value !== tableInlineDraft.initial) {
                event.preventDefault();
                event.returnValue = '';
            }
        });
        let tableSort = null;
        const boardColumns = ["ToDo", "Analysis", "InProgress", "Done"];

        let assignees = [];
        let assigneesAvailable = false;
        let assigneesLoadError = null;
        let assigneeLoadRevision = 0;
        let assigneesForUser = null;
        let taskHierarchy = { customers: [], projects: [], deliverables: [] };
        let taskHierarchyRequest = 0;
        let lastProjectDefaultAssignee = '';

        function projectBoardLabel(project) {
            return project.customerName ? `${project.customerName} / ${project.name}` : project.name;
        }

        function addContextOption(list, id, label, shortKey, selectedId, onSelect) {
            const button = document.createElement('button');
            button.type = 'button';
            button.setAttribute('role', 'option');
            button.setAttribute('aria-selected', String(id === selectedId));
            button.className = 'flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-sm text-slate-800 hover:bg-slate-100 focus:bg-slate-100 focus:outline-none dark:text-slate-100 dark:hover:bg-slate-700 dark:focus:bg-slate-700';
            if (id === selectedId) button.classList.add('bg-blue-50', 'dark:bg-slate-700');
            const name = document.createElement('span');
            name.textContent = label;
            button.append(name);
            if (shortKey) {
                const key = document.createElement('span');
                key.className = 'shrink-0 text-xs text-slate-500 dark:text-slate-400';
                key.textContent = shortKey;
                button.append(key);
            }
            button.addEventListener('click', onSelect);
            list.append(button);
        }

        function renderCustomerOptions() {
            const list = document.getElementById('board-customer-options');
            const query = document.getElementById('board-customer-search').value.trim().toLocaleLowerCase();
            const allCustomersLabel = t('board.allCustomers', 'Alle Kunden');
            list.replaceChildren();
            function addOption(id, label) {
                addContextOption(list, id, label, '', activeCustomerId, () => {
                    closeCustomerDropdown();
                    document.getElementById('board-customer-select').focus();
                    window.selectBoardCustomer(id);
                });
            }
            if (!query || allCustomersLabel.toLocaleLowerCase().includes(query)) addOption('', allCustomersLabel);
            boardCustomers.filter(customer => customer.name.toLocaleLowerCase().includes(query))
                .forEach(customer => addOption(customer.id, customer.name));
            document.getElementById('board-customer-no-results').classList.toggle('hidden', list.childElementCount > 0);
        }

        function renderProjectBoardOptions() {
            const list = document.getElementById('project-board-options');
            const query = document.getElementById('project-board-search').value.trim().toLocaleLowerCase();
            const masterLabel = t('projectBoard.allProjects', 'Alle Projekte');
            const matches = projectBoardOptions.filter(project =>
                (!activeCustomerId || project.customerId === activeCustomerId) &&
                [project.name, project.shortKey, project.customerName].some(value =>
                    (value || '').toLocaleLowerCase().includes(query)));
            list.replaceChildren();

            function addOption(id, label, shortKey) {
                addContextOption(list, id, label, shortKey, activeProjectBoardId, () => {
                    closeProjectBoardDropdown();
                    document.getElementById('project-board-select').focus();
                    if (id !== activeProjectBoardId) window.selectProjectBoard(id);
                });
            }

            if (!query || masterLabel.toLocaleLowerCase().includes(query)) addOption('', masterLabel);
            matches.forEach(project => addOption(project.id, activeCustomerId ? project.name : projectBoardLabel(project), project.shortKey));
            document.getElementById('project-board-no-results').classList.toggle('hidden', list.childElementCount > 0);
        }

        function setupContextDropdown(prefix, renderOptions) {
            const selector = document.getElementById(`${prefix}-selector`);
            const trigger = document.getElementById(`${prefix}-select`);
            const dropdown = document.getElementById(`${prefix}-dropdown`);
            const search = document.getElementById(`${prefix}-search`);
            const list = document.getElementById(`${prefix}-options`);
            function close() {
                dropdown.classList.add('hidden');
                trigger.setAttribute('aria-expanded', 'false');
            }
            trigger.addEventListener('click', () => {
                if (!dropdown.classList.contains('hidden')) {
                    close();
                    return;
                }
                search.value = '';
                renderOptions();
                dropdown.classList.remove('hidden');
                trigger.setAttribute('aria-expanded', 'true');
                fitFilterDropdown(dropdown);
                search.focus();
            });
            trigger.addEventListener('keydown', event => {
                if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && dropdown.classList.contains('hidden')) {
                    event.preventDefault();
                    event.stopPropagation();
                    trigger.click();
                }
            });
            search.addEventListener('input', renderOptions);
            selector.addEventListener('keydown', event => {
                if (event.key === 'Escape') {
                    event.preventDefault();
                    close();
                    trigger.focus();
                    return;
                }
                if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
                const options = [...list.querySelectorAll('[role="option"]')];
                if (!options.length) return;
                const index = options.indexOf(document.activeElement);
                const next = event.key === 'ArrowDown'
                    ? Math.min(index + 1, options.length - 1)
                    : index < 0 ? options.length - 1 : Math.max(index - 1, 0);
                event.preventDefault();
                options[next].focus();
            });
            selector.addEventListener('focusout', event => {
                if (!selector.contains(event.relatedTarget)) close();
            });
            document.addEventListener('click', event => {
                if (!selector.contains(event.target)) close();
            });
            return close;
        }
        const closeCustomerDropdown = setupContextDropdown('board-customer', renderCustomerOptions);
        const closeProjectBoardDropdown = setupContextDropdown('project-board', renderProjectBoardOptions);
        window.addEventListener('languagechange', () => {
            updateProjectBoardControls();
            renderProjectBoardOptions();
        });

        function updateProjectBoardControls() {
            const manageButton = document.getElementById('project-board-manage-button');
            document.getElementById('project-board-manage-label').textContent =
                t('projectBoard.manageSettings', document.documentElement.lang === 'en' ? 'Manage project board' : 'Projektboard verwalten');
            const backlog = document.getElementById('backlog-panel');
            if (manageButton)
                manageButton.classList.toggle('hidden', !activeProjectBoardId || !activeProjectBoard?.canManage);
            const project = projectBoardOptions.find(item => item.id === activeProjectBoardId);
            document.getElementById('project-board-selected-label').textContent =
                project ? project.name : t('projectBoard.allProjects', 'Alle Projekte');
            const customer = boardCustomers.find(item => item.id === activeCustomerId);
            document.getElementById('board-customer-selected-label').textContent =
                customer ? customer.name : t('board.allCustomers', 'Alle Kunden');
            renderCustomerOptions();
            renderProjectBoardOptions();
            if (backlog)
                backlog.classList.toggle('hidden', !!activeProjectBoardId || window.viewTabs?.current() === 'list');
        }

        async function loadProjectBoard(projectId) {
            const request = ++projectBoardRequest;
            try {
                const board = await window.ProjectBoardAPI.getBoard(projectId);
                if (request !== projectBoardRequest) return true;
                activeProjectBoardId = projectId;
                activeProjectBoard = board;
                projectBoardsById.set(projectId, board);
                saveToStorage('kanban_activeProjectBoard', projectId);
                updateProjectBoardControls();
                renderBoard();
                return true;
            } catch (error) {
                if (request !== projectBoardRequest) return true;
                console.error('Could not load project board:', error);
                activeProjectBoardId = '';
                activeProjectBoard = null;
                saveToStorage('kanban_activeProjectBoard', '');
                updateProjectBoardControls();
                renderBoard();
                showToast(t('projectBoard.loadFailed', 'Projektboard konnte nicht geladen werden: {error}', {
                    error: error.message || t('common.unknownError', 'Unbekannter Fehler')
                }));
                return false;
            }
        }

        async function loadProjectBoardOptions() {
            if (!window.currentUser) {
                ++projectBoardRequest;
                activeProjectBoardId = '';
                activeProjectBoard = null;
                projectBoardOptions = [];
                boardCustomers = [];
                activeCustomerId = '';
                updateProjectBoardControls();
                return;
            }

            try {
                const hierarchy = await window.TaskAPI.getHierarchy();
                taskHierarchy = hierarchy;
                boardCustomers = hierarchy.customers;
                const requestedProjectId = activeProjectBoardId || loadFromStorage('kanban_activeProjectBoard', '');
                const requestedCustomerId = activeCustomerId || loadFromStorage('kanban_activeCustomer', '');
                projectBoardOptions = hierarchy.projects.map(project => {
                    const customer = hierarchy.customers.find(item => item.id === project.customerId);
                    return { id: project.id, name: project.name, shortKey: project.shortKey, customerId: project.customerId, customerName: customer?.name };
                });

                activeProjectBoardId = hierarchy.projects.some(project => project.id === requestedProjectId)
                    ? requestedProjectId
                    : '';
                const selectedProject = projectBoardOptions.find(project => project.id === activeProjectBoardId);
                activeCustomerId = selectedProject?.customerId ||
                    (boardCustomers.some(customer => customer.id === requestedCustomerId) ? requestedCustomerId : '');
                saveToStorage('kanban_activeCustomer', activeCustomerId);
                saveToStorage('kanban_activeProjectBoard', activeProjectBoardId);
                if (activeProjectBoardId)
                    await loadProjectBoard(activeProjectBoardId);
                else {
                    activeProjectBoard = null;
                    updateProjectBoardControls();
                    renderBoard();
                }
            } catch (error) {
                console.error('Could not load project boards:', error);
                showToast(t('projectBoard.loadFailed', 'Projektboards konnten nicht geladen werden: {error}', {
                    error: error.message || t('common.unknownError', 'Unbekannter Fehler')
                }));
            }
        }

        window.updateProjectBoardControls = updateProjectBoardControls;
        window.refreshProjectBoardOptions = loadProjectBoardOptions;
        window.selectBoardCustomer = function(customerId) {
            if (customerId === activeCustomerId) return;
            activeCustomerId = customerId;
            saveToStorage('kanban_activeCustomer', activeCustomerId);
            return window.selectProjectBoard('');
        };
        window.selectProjectBoard = async function(projectId) {
            const request = ++projectBoardRequest;
            await loadSharedWipLimits();
            if (request !== projectBoardRequest) return false;
            activeProjectBoardId = projectId || '';
            const project = projectBoardOptions.find(item => item.id === activeProjectBoardId);
            if (project) {
                activeCustomerId = project.customerId;
                saveToStorage('kanban_activeCustomer', activeCustomerId);
            }
            activeProjectBoard = null;
            saveToStorage('kanban_activeProjectBoard', activeProjectBoardId);
            updateProjectBoardControls();
            renderBoard();
            const loaded = !activeProjectBoardId || await loadProjectBoard(activeProjectBoardId);
            if (loaded) {
                if (selectedTaskId && !document.getElementById('task-details-panel').classList.contains('hidden'))
                    window.deepLinks.set('task', selectedTaskId);
                else if (!hierarchySidePanel.classList.contains('hidden')) {
                    const link = readDeepLink(window.location.href);
                    if (link) window.deepLinks.set(link.kind, link.id);
                }
                else if (activeProjectBoardId)
                    window.deepLinks.set('project', activeProjectBoardId);
                else if (activeCustomerId)
                    window.deepLinks.set('customer', activeCustomerId);
                else
                    window.deepLinks.set(null, null);
            }
            return loaded;
        };

        function hierarchyOptions(select, items, selected) {
            select.replaceChildren(new Option(t('hierarchy.select', 'Bitte auswählen'), ''));
            items.forEach(item => select.add(new Option(item.name, item.id)));
            select.value = items.some(item => item.id === selected) ? selected : '';
        }

        function renderTaskDeliverables(selected = '') {
            const projectId = document.getElementById('modal-project').value;
            hierarchyOptions(document.getElementById('modal-deliverable'),
                taskHierarchy.deliverables.filter(item => item.projectId === projectId), selected);
        }

        function renderTaskProjects(project = '', deliverable = '') {
            const customerId = document.getElementById('modal-customer').value;
            hierarchyOptions(document.getElementById('modal-project'),
                taskHierarchy.projects.filter(item => item.customerId === customerId), project);
            renderTaskDeliverables(deliverable);
        }

        async function loadTaskHierarchy(deliverableId = '', selectedProjectId = '') {
            const request = ++taskHierarchyRequest;
            const relationshipSelects = ['modal-customer', 'modal-project', 'modal-deliverable']
                .map(id => document.getElementById(id));
            relationshipSelects.forEach(select => { select.disabled = false; });
            taskHierarchy = { customers: [], projects: [], deliverables: [] };
            document.getElementById('hierarchy-setup-required').classList.add('hidden');
            hierarchyOptions(document.getElementById('modal-customer'), [], '');
            renderTaskProjects();
            try {
                const data = await window.TaskAPI.getHierarchy();
                if (request !== taskHierarchyRequest) return;
                taskHierarchy = data;
                document.getElementById('hierarchy-setup-required').classList.toggle('hidden', data.deliverables.length > 0);
                if (!data.deliverables.length) document.getElementById('task-hierarchy-section').open = true;
                const deliverable = data.deliverables.find(item => item.id === deliverableId);
                const project = data.projects.find(item => item.id === (deliverable?.projectId || selectedProjectId));
                hierarchyOptions(document.getElementById('modal-customer'), data.customers, project?.customerId);
                renderTaskProjects(project?.id, deliverable?.id);
                updateConfiguredDropdowns();
                renderModalTagsSelection();
                if (!document.getElementById('modal-task-id').value) {
                    lastProjectDefaultAssignee = activeProjectDefaultAssigneeId(project) || '';
                    populateAssigneeSelect(document.getElementById('modal-assigneeId'),
                        activeProjectDefaultAssigneeId(project));
                }
                const inheritedFromTree = !!deliverable && window.viewTabs?.current() === 'list';
                const inheritedFromBoard = !!selectedProjectId && window.viewTabs?.current() !== 'list';
                relationshipSelects.forEach((select, index) => {
                    select.disabled = inheritedFromTree || (inheritedFromBoard && index < 2);
                });
            } catch (error) {
                if (request !== taskHierarchyRequest) return;
                console.error('Error loading task hierarchy:', error);
                showToast(t('hierarchy.loadFailed', 'Struktur konnte nicht geladen werden.'));
            }
        }
        let tagsConfig = Object.create(null);
        let projectTagLists = Object.create(null);
        const projectBoardsById = new Map();
        const projectTypes = projectId => workflowPaths[projectId] || {};
        const projectTags = projectId => tagsConfig[projectId] || {};
        const orderedProjectTags = projectId => projectTagLists[projectId] || [];
        const configKey = (projectId, name) => JSON.stringify([projectId || '', name]);
        const configLabel = key => {
            try {
                const [id, name] = JSON.parse(key);
                const project = projectBoardOptions.find(item => item.id === id);
                return `${name} — ${project?.name || id || '—'}`;
            } catch { return key; }
        };
        function masterTargetId(task, masterColumn) {
            const board = projectBoardsById.get(task.projectId);
            if (!board) return task.column === masterColumn ? task.projectBoardColumnId : undefined;
            const path = projectTypes(task.projectId)[task.taskType]?.path || [];
            const candidates = board.columns.filter(column => column.masterColumnName === masterColumn &&
                (masterColumn === 'Backlog' || path.includes(column.id)))
                .sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));
            return candidates.find(column => column.id === task.projectBoardColumnId)?.id || candidates[0]?.id;
        }
        function typeAllows(task, type, projectColumnId) {
            const path = projectTypes(task.projectId)[type]?.path;
            const board = projectBoardsById.get(task.projectId);
            const backlog = (task.column === 'Backlog' && task.projectBoardColumnId === projectColumnId) ||
                board?.columns.some(column => column.id === projectColumnId && column.masterColumnName === 'Backlog');
            return !!path && (backlog || !projectColumnId || path.includes(projectColumnId));
        }
        let tagsAvailable = false;
        let tagLoadRevision = 0;

        function resetSharedTags() {
            tagLoadRevision++;
            tagsAvailable = false;
            tagsConfig = Object.create(null);
            projectTagLists = Object.create(null);
            document.getElementById('tags-unavailable-notice').classList.add('hidden');
        }

        function renderAssigneeUnavailableNotice() {
            const notice = document.getElementById('assignees-unavailable-notice');
            notice.hidden = !window.currentUser || assigneesAvailable;
            notice.textContent = assigneesLoadError
                ? t('task.assigneesUnavailable', document.documentElement.lang === 'en'
                    ? 'Assignees could not be loaded. Assignment changes are disabled.' :
                      'Zugewiesene Personen konnten nicht geladen werden. Zuweisungen können nicht geändert werden.')
                : t('common.loading', 'Lädt...');
        }

        function populateAssigneeSelect(select, selectedId = null, selectedName = null) {
            select.replaceChildren();
            const notAssigned = t('task.notAssigned', document.documentElement.lang === 'en'
                ? 'Not Assigned' : 'Nicht zugewiesen');
            for (const item of assigneeOptions(assignees, selectedId, notAssigned)) {
                const option = new Option(item.label, item.id);
                option.disabled = !item.active;
                select.add(option);
            }
            if (selectedId && !assignees.some(item => item.id === selectedId)) {
                const unavailable = new Option(selectedName || selectedId, selectedId, true, true);
                unavailable.disabled = true;
                select.add(unavailable);
            }
            select.value = selectedId || '';
            select.disabled = !assigneesAvailable;
            select.setAttribute('aria-describedby', 'assignees-unavailable-notice');
        }

        function notAssignedLabel() {
            return t('task.notAssigned', document.documentElement.lang === 'en'
                ? 'Not Assigned' : 'Nicht zugewiesen');
        }

        function getTaskAssigneeLabel(task) {
            if (!task?.assigneeId) return notAssignedLabel();
            return assignees.some(assignee => assignee.id === task.assigneeId)
                ? assigneeLabel(assignees, task.assigneeId, notAssignedLabel())
                : task.owner || task.assigneeId;
        }

        function activeProjectDefaultAssigneeId(project) {
            const id = project?.defaultAssigneeId;
            return assignees.some(assignee => assignee.id === id && assignee.active) ? id : null;
        }

        async function loadAssignees() {
            const revision = ++assigneeLoadRevision;
            const user = window.currentUser;
            assigneesAvailable = false;
            assigneesLoadError = null;
            assigneesForUser = null;
            assignees = [];
            renderAssigneeUnavailableNotice();
            const select = document.getElementById('modal-assigneeId');
            if (select) populateAssigneeSelect(select, select.value || null);
            try {
                const loaded = validateAssigneeList(await window.AssigneeAPI.getAssignees());
                if (revision !== assigneeLoadRevision || window.currentUser !== user) return;
                assignees = loaded;
                assigneesAvailable = true;
                assigneesForUser = user?.userId || user?.id || null;
                renderAssigneeUnavailableNotice();
                if (select) populateAssigneeSelect(select, select.value || null);
                renderOwnerFilterDropdown();
                renderBoard();
            } catch (error) {
                if (revision !== assigneeLoadRevision || window.currentUser !== user) return;
                console.error('Could not load assignees:', error);
                assignees = [];
                assigneesLoadError = error;
                assigneesAvailable = false;
                assigneesForUser = user?.userId || user?.id || null;
                renderAssigneeUnavailableNotice();
                if (select) populateAssigneeSelect(select, select.value || null);
                renderOwnerFilterDropdown();
                renderBoard();
            }
        }

        async function loadSharedTags() {
            if (!window.currentUser) return;
            const user = window.currentUser;
            const revision = ++tagLoadRevision;
            try {
                const tags = await window.TagAPI.getTags();
                if (revision !== tagLoadRevision || window.currentUser !== user) return;
                if (tags.some(tag => typeof tag.projectId !== 'string' || !tag.projectId))
                    throw new Error('Invalid project tag configuration');
                tagsConfig = Object.create(null);
                projectTagLists = Object.create(null);
                for (const tag of tags) {
                    (tagsConfig[tag.projectId] ||= Object.create(null))[tag.name] = tag.color;
                    (projectTagLists[tag.projectId] ||= []).push(tag);
                }
                for (const list of Object.values(projectTagLists))
                    list.sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
                tagsAvailable = true;
                document.getElementById('tags-unavailable-notice').classList.add('hidden');
            } catch (error) {
                if (revision !== tagLoadRevision || window.currentUser !== user) return;
                console.error('Could not load shared tags:', error);
                tagsConfig = Object.create(null);
                projectTagLists = Object.create(null);
                tagsAvailable = false;
                document.getElementById('tags-unavailable-notice').classList.remove('hidden');
                showToast(t('tags.loadFailed', 'Tags konnten nicht geladen werden.'), 'warning');
            }
        }

        let workflowPaths = Object.create(null);
        let taskTypesAvailable = false;
        let taskTypeLoadRevision = 0;

        async function loadSharedTaskTypes() {
            if (!window.currentUser) return;
            const user = window.currentUser;
            const revision = ++taskTypeLoadRevision;
            taskTypesAvailable = false;
            try {
                const types = await window.TaskTypeAPI.getTypes();
                if (revision !== taskTypeLoadRevision || window.currentUser !== user) return;
                if (types.some(type => !type || typeof type.name !== 'string' ||
                    typeof type.projectId !== 'string' || !type.projectId ||
                    typeof type.color !== 'string' || !Array.isArray(type.path) ||
                    type.path.some(id => typeof id !== 'string')))
                    throw new Error('Invalid task type configuration');
                workflowPaths = Object.create(null);
                for (const type of types) (workflowPaths[type.projectId] ||= Object.create(null))[type.name] = { color: type.color, path: type.path };
                taskTypesAvailable = true;
                window.dispatchEvent(new Event('tasktypecolorschanged'));
            } catch (error) {
                if (revision !== taskTypeLoadRevision || window.currentUser !== user) return;
                console.error('Could not load shared task types:', error);
                workflowPaths = Object.create(null);
                taskTypesAvailable = false;
                showToast(t('types.loadFailed', 'Task-Typen konnten nicht geladen werden.'), 'warning');
            }
        }

        window.getTaskTypeColor = getTaskTypeColor;
        window.dispatchEvent(new Event('tasktypecolorschanged'));
        
        let wipLimits = {};
        let wipLimitsAvailable = false;
        let wipLoadRevision = 0;

        async function loadSharedWipLimits() {
            if (!window.currentUser) return;
            const user = window.currentUser;
            const revision = ++wipLoadRevision;
            try {
                const limits = await window.BoardWipLimitsAPI.getLimits();
                if (revision !== wipLoadRevision || window.currentUser !== user) return;
                wipLimits = limits;
                wipLimitsAvailable = true;
                if (localStorage.getItem('kanban_wipLimits') &&
                    !localStorage.getItem('kanban_sharedWipNoticeShown')) {
                    const notice = document.getElementById('wip-legacy-notice');
                    notice.classList.remove('hidden');
                    notice.classList.add('flex');
                }
            } catch (error) {
                if (revision !== wipLoadRevision || window.currentUser !== user) return;
                console.error('Could not load shared WIP limits:', error);
                wipLimits = {};
                wipLimitsAvailable = false;
                showToast(t('wip.loadFailed', 'WIP-Limits konnten nicht geladen werden.'), 'warning');
            }
        }

        document.getElementById('wip-legacy-dismiss').addEventListener('click', () => {
            saveToStorage('kanban_sharedWipNoticeShown', true);
            const notice = document.getElementById('wip-legacy-notice');
            notice.classList.add('hidden');
            notice.classList.remove('flex');
        });

        function getWipLimitKey(column, subColumn) {
            return subColumn === "Doing" ? column : `${column}:Done`;
        }

        function getProjectWipLimitKey(projectId, columnId, subColumn = null) {
            return `project:${projectId}:${columnId}:${subColumn || 'All'}`;
        }

        function getWipTaskCount(column, subColumn) {
            return tasks.filter(t => t.column === column && t.subColumn === subColumn && !t.isArchived).length;
        }

        function getProjectWipTaskCount(projectId, columnId, subColumn = null) {
            return tasks.filter(task =>
                task.projectId === projectId &&
                task.projectBoardColumnId === columnId &&
                (subColumn === null || task.subColumn === subColumn) &&
                !task.isArchived).length;
        }

        function createProjectWipLimitButton(column, subColumn, count) {
            const key = getProjectWipLimitKey(activeProjectBoardId, column.id, subColumn);
            const limit = wipLimits[key];
            const isOverWip = limit !== null && limit !== undefined && count > limit;
            const button = document.createElement('button');
            button.type = 'button';
            button.className = limit !== null && limit !== undefined
                ? `px-1.5 py-0.5 rounded border text-[9px] font-bold cursor-pointer ${isOverWip
                    ? 'bg-red-600 text-white border-red-700 dark:bg-red-500/20 dark:text-red-300 dark:border-red-500/40 animate-pulse hover:bg-red-700 dark:hover:bg-red-500/30'
                    : 'bg-slate-200 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border-slate-300 dark:border-slate-700/50 hover:bg-slate-300 dark:hover:bg-slate-700'}`
                : 'bg-slate-200 dark:bg-slate-800 text-[9px] text-slate-500 hover:text-slate-600 dark:hover:text-slate-300 px-1.5 py-0.5 rounded border border-slate-300 dark:border-slate-700/50 font-bold cursor-pointer hover:bg-slate-300 dark:hover:bg-slate-700';
            const subColumnLabel = subColumn === 'Doing'
                ? t('board.doing', 'Doing')
                : subColumn === 'Done' ? t('board.done', 'Done') : '';
            const actionLabel = t('board.changeWip', 'Klicken, um WIP Limit anzupassen');
            if (!wipLimitsAvailable) {
                button.disabled = true;
                button.textContent = t('wip.unavailable', 'WIP nicht verfügbar');
                return { button, isOverWip: false };
            }
            button.title = actionLabel;
            button.setAttribute('aria-label', `${actionLabel}: ${column.name}${subColumnLabel ? ` (${subColumnLabel})` : ''}`);
            if (isOverWip) {
                const warning = document.createElement('i');
                warning.className = 'fa-solid fa-triangle-exclamation mr-1 text-white dark:text-red-400';
                warning.setAttribute('aria-hidden', 'true');
                button.appendChild(warning);
            }
            button.appendChild(document.createTextNode(
                limit !== null && limit !== undefined
                    ? `${count}/${limit} WIP`
                    : `${count} (${t('board.noLimit', 'Kein Limit')})`));
            button.addEventListener('click', () =>
                window.configureWipLimit(column.masterColumnName, subColumn, column.id));
            return { button, isOverWip };
        }

        // --- UI ELEMENT SELECTORS ---
        const filterOwnerTrigger = document.getElementById('filter-owner-trigger');
        const filterOwnerDropdown = document.getElementById('filter-owner-dropdown');
        const filterCreatorTrigger = document.getElementById('filter-creator-trigger');
        const filterCreatorDropdown = document.getElementById('filter-creator-dropdown');
        const filterTypeTrigger = document.getElementById('filter-type-trigger');
        const filterTypeDropdown = document.getElementById('filter-type-dropdown');
        const filterTagsTrigger = document.getElementById('filter-tags-trigger');
        const filterTagsDropdown = document.getElementById('filter-tags-dropdown');
        const groupPrimary = document.getElementById('group-primary');
        const groupSecondary = document.getElementById('group-secondary');
        const tableGrouping = document.getElementById('table-grouping');
        const tableSubgrouping = document.getElementById('table-subgrouping');
        tableGrouping.value = loadFromStorage('kanban_tableGrouping', 'status');
        if (!tableGrouping.value) tableGrouping.value = 'status';
        tableSubgrouping.value = loadFromStorage('kanban_tableSubgrouping', 'none');
        if (!tableSubgrouping.value || tableGrouping.value === 'none' || tableSubgrouping.value === tableGrouping.value)
            tableSubgrouping.value = 'none';

        // --- UI HELPER FUNCTIONS ---
        const showToast = createToast(document.getElementById('toast'));
        const taskAttachments = createTaskAttachments({
            t,
            showToast,
            getSelectedDescriptionImage: () => selectedDescriptionImage,
            clearSelectedDescriptionImage: () => selectDescriptionImage(null)
        });

        function getColLabel(col) {
            const labels = { ToDo: ['board.todo', 'To Do'], Analysis: ['board.analysis', 'Analysis'], InProgress: ['board.inProgress', 'In Progress'], Done: ['board.done', 'Done'], Backlog: ['board.backlog', 'Backlog'] };
            return labels[col] ? t(...labels[col]) : col;
        }

        function sanitizeSelectedFilterTags() {
            if (!tagsAvailable || taskDataStatus !== 'ready') return;
            const validTags = new Set(availableFilterTags());
            selectedFilterTags = selectedFilterTags.filter(tag => validTags.has(tag));
            saveToStorage('kanban_selectedFilterTags', selectedFilterTags);
        }

        function availableFilterTags() {
            return [...new Set([...Object.entries(tagsConfig).flatMap(([id, tags]) =>
                Object.keys(tags).map(tag => configKey(id, tag))),
                ...tasks.flatMap(task => (Array.isArray(task.tags) ? task.tags : []).map(tag => configKey(task.projectId, tag)))])].sort();
        }

        function sanitizeArrayFilter(selection, validValues, storageKey) {
            const valid = new Set(validValues);
            const sanitized = selection.filter(item => valid.has(item));
            saveToStorage(storageKey, sanitized);
            return sanitized;
        }

        const renderMultiFilterDropdown = createMultiFilterDropdown({ document, t, fitFilterDropdown });

        function closeAllFilterDropdowns() {
            filterOwnerDropdown.classList.add('hidden');
            filterCreatorDropdown.classList.add('hidden');
            filterTypeDropdown.classList.add('hidden');
            filterTagsDropdown.classList.add('hidden');
        }

        function fitFilterDropdown(dropdown) {
            if (dropdown.classList.contains('hidden')) return;
            dropdown.style.left = '0px';
            const overflow = dropdown.getBoundingClientRect().right - (window.innerWidth - 16);
            if (overflow > 0) dropdown.style.left = `${-overflow}px`;
        }

        function closeSelectDropdowns() {
            [groupPrimary, groupSecondary, tableGrouping, tableSubgrouping, document.getElementById('language-selector')].forEach(select => {
                document.getElementById(`${select.id}-dropdown`).classList.add('hidden');
                document.getElementById(`${select.id}-trigger`).setAttribute('aria-expanded', 'false');
            });
        }

        function setupStyledSelect(select) {
            const container = document.getElementById(`${select.id}-container`);
            const trigger = document.getElementById(`${select.id}-trigger`);
            const label = document.getElementById(`${select.id}-label`);
            const dropdown = document.getElementById(`${select.id}-dropdown`);
            const buttons = Array.from(select.options, option => {
                const button = document.createElement('button');
                button.type = 'button';
                button.tabIndex = -1;
                button.setAttribute('role', 'option');
                button.className = 'w-full text-left px-3 py-2 text-sm text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 focus:outline-none focus:bg-slate-100 dark:focus:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed';
                button.textContent = option.textContent;
                button.addEventListener('click', () => {
                    if (select.value !== option.value) {
                        select.value = option.value;
                        select.dispatchEvent(new Event('change'));
                    }
                    closeSelectDropdowns();
                    trigger.focus();
                });
                dropdown.appendChild(button);
                return button;
            });

            function sync() {
                label.textContent = select.selectedOptions[0].textContent;
                trigger.disabled = select.disabled;
                buttons.forEach((button, index) => {
                    button.textContent = select.options[index].textContent;
                    const selected = select.options[index].selected;
                    button.disabled = select.options[index].disabled;
                    button.setAttribute('aria-selected', String(selected));
                    button.classList.toggle('bg-blue-50', selected);
                    button.classList.toggle('dark:bg-blue-900/30', selected);
                });
                if (select.disabled) closeSelectDropdowns();
            }

            function open() {
                closeSelectDropdowns();
                closeAllFilterDropdowns();
                dropdown.classList.remove('hidden');
                trigger.setAttribute('aria-expanded', 'true');
                fitFilterDropdown(dropdown);
                (buttons.find(button => button.getAttribute('aria-selected') === 'true' && !button.disabled)
                    || buttons.find(button => !button.disabled)).focus();
            }

            trigger.addEventListener('click', event => {
                event.stopPropagation();
                if (dropdown.classList.contains('hidden')) open();
                else closeSelectDropdowns();
            });
            trigger.addEventListener('keydown', event => {
                if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                    event.preventDefault();
                    open();
                }
            });
            dropdown.addEventListener('keydown', event => {
                const enabled = buttons.filter(button => !button.disabled);
                const index = enabled.indexOf(document.activeElement);
                let next;
                if (event.key === 'ArrowDown') next = enabled[Math.min(index + 1, enabled.length - 1)];
                else if (event.key === 'ArrowUp') next = enabled[Math.max(index - 1, 0)];
                else if (event.key === 'Home') next = enabled[0];
                else if (event.key === 'End') next = enabled[enabled.length - 1];
                else if (event.key === 'Escape') {
                    event.preventDefault();
                    closeSelectDropdowns();
                    trigger.focus();
                    return;
                }
                if (next) {
                    event.preventDefault();
                    next.focus();
                }
            });
            dropdown.addEventListener('click', event => event.stopPropagation());
            container.addEventListener('focusout', event => {
                if (!container.contains(event.relatedTarget)) {
                    dropdown.classList.add('hidden');
                    trigger.setAttribute('aria-expanded', 'false');
                }
            });
            select.hidden = true;
            trigger.classList.remove('hidden');
            sync();
            return sync;
        }

        function renderOwnerFilterDropdown() {
            if (taskDataStatus === 'ready' && assigneesAvailable)
                selectedFilterAssignees = sanitizeArrayFilter(
                    selectedFilterAssignees,
                    [...assignees.map(assignee => assignee.id), ''],
                    'kanban_selectedAssigneeIds');
            const notAssigned = t('task.notAssigned', document.documentElement.lang === 'en'
                ? 'Not Assigned' : 'Nicht zugewiesen');
            renderMultiFilterDropdown({
                dropdownEl: filterOwnerDropdown,
                selectedItems: selectedFilterAssignees,
                options: [
                    { value: '', label: notAssigned },
                    ...assignees.map(assignee => ({
                        value: assignee.id,
                        label: assigneeLabel(assignees, assignee.id, notAssigned)
                    }))
                ],
                onReset: () => window.resetOwnerFilterToAll(),
                onToggle: value => window.toggleFilterOwner(value),
                resetLabel: t('board.showAllOwners', 'Alle Zugewiesenen anzeigen'),
                labelId: 'filter-owner-label',
                allLabel: t('board.allOwners', 'Alle Zugewiesenen'),
                singularSuffix: t('board.assignee', 'Zugewiesene Person'),
                pluralSuffix: t('board.assignees', 'Zugewiesene Personen'),
                labelForValue: value => value ? assigneeLabel(assignees, value, notAssigned) : notAssigned
            });
        }

        function renderCreatorFilterDropdown() {
            const english = document.documentElement.lang === 'en';
            const unknown = t('task.unknownCreator', english ? 'Unknown' : 'Unbekannt');
            const creators = new Map(tasks.filter(task => task.userId).map(task => [task.userId, task.createdBy || unknown]));
            const allLabel = t('board.allCreators', english ? 'All creators' : 'Alle Ersteller');
            document.getElementById('filter-creator-description').textContent =
                t('board.filterCreator', english ? 'Filter created by:' : 'Ersteller filtern:');
            const label = document.getElementById('filter-creator-label');
            label.textContent = selectedFilterCreators.length === 0 ? allLabel
                : selectedFilterCreators.length === 1 ? creators.get(selectedFilterCreators[0]) || unknown
                : `${selectedFilterCreators.length} ${english ? 'creators' : 'Ersteller'}`;
            filterCreatorDropdown.replaceChildren();
            const reset = document.createElement('button');
            reset.type = 'button';
            reset.className = 'w-full text-left px-3 py-2 text-sm hover:bg-slate-100 dark:hover:bg-slate-800 border-b border-slate-200 dark:border-slate-700';
            reset.textContent = t('board.showAllCreators', english ? 'Show all creators' : 'Alle Ersteller anzeigen');
            reset.addEventListener('click', () => {
                selectedFilterCreators = [];
                saveToStorage('kanban_selectedFilterCreators', selectedFilterCreators);
                renderCreatorFilterDropdown();
                renderBoard();
            });
            filterCreatorDropdown.append(reset);
            for (const [id, name] of [...creators].sort((a, b) => a[1].localeCompare(b[1]))) {
                const option = document.createElement('label');
                option.className = 'w-full px-3 py-2 text-sm hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2 cursor-pointer';
                const checkbox = document.createElement('input');
                checkbox.type = 'checkbox';
                checkbox.checked = selectedFilterCreators.includes(id);
                checkbox.addEventListener('change', () => {
                    selectedFilterCreators = checkbox.checked
                        ? [...selectedFilterCreators, id] : selectedFilterCreators.filter(item => item !== id);
                    saveToStorage('kanban_selectedFilterCreators', selectedFilterCreators);
                    renderCreatorFilterDropdown();
                    renderBoard();
                });
                const text = document.createElement('span');
                text.textContent = name;
                option.append(checkbox, text);
                filterCreatorDropdown.append(option);
            }
            fitFilterDropdown(filterCreatorDropdown);
        }

        function renderTypeFilterDropdown() {
            const typeOptions = [...new Set([...Object.entries(workflowPaths).flatMap(([id, types]) =>
                Object.keys(types).map(type => configKey(id, type))),
                ...tasks.map(task => configKey(task.projectId, task.taskType))])].sort();
            if (taskTypesAvailable)
                selectedFilterTypes = sanitizeArrayFilter(selectedFilterTypes, typeOptions, 'kanban_selectedFilterTypes');
            renderMultiFilterDropdown({
                dropdownEl: filterTypeDropdown,
                selectedItems: selectedFilterTypes,
                options: typeOptions.map(value => ({ value, label: configLabel(value) })),
                labelForValue: configLabel,
                onReset: () => window.resetTypeFilterToAll(),
                onToggle: value => window.toggleFilterType(value),
                resetLabel: t('board.showAllTypes', 'Alle Typen anzeigen'),
                labelId: 'filter-type-label',
                allLabel: t('board.allTypes', 'Alle Typen'),
                singularSuffix: t('board.type', 'Typ'),
                pluralSuffix: t('board.types', 'Typen')
            });
        }

        function renderTagFilterDropdown() {
            if (!filterTagsDropdown) return;
            sanitizeSelectedFilterTags();
            renderMultiFilterDropdown({
                dropdownEl: filterTagsDropdown,
                selectedItems: selectedFilterTags,
                options: availableFilterTags().map(value => ({ value, label: configLabel(value) })),
                labelForValue: configLabel,
                onReset: () => window.resetTagFilterToAll(),
                onToggle: value => window.toggleFilterTag(value),
                resetLabel: t('board.showAllTags', 'Alle Tags anzeigen'),
                emptyLabel: t('board.noTags', 'Keine Tags vorhanden'),
                labelId: 'filter-tags-label',
                allLabel: t('board.allTags', 'Alle Tags'),
                singularSuffix: t('board.tag', 'Tag'),
                pluralSuffix: t('board.tags', 'Tags')
            });
        }

        window.toggleFilterTag = function(tag) {
            if (selectedFilterTags.includes(tag)) {
                selectedFilterTags = selectedFilterTags.filter(t => t !== tag);
            } else {
                selectedFilterTags.push(tag);
            }
            selectedFilterTags = [...new Set(selectedFilterTags)];
            saveToStorage('kanban_selectedFilterTags', selectedFilterTags);
            renderTagFilterDropdown();
            renderBoard();
        }

        window.toggleFilterOwner = function(owner) {
            if (selectedFilterAssignees.includes(owner)) {
                selectedFilterAssignees = selectedFilterAssignees.filter(item => item !== owner);
            } else {
                selectedFilterAssignees.push(owner);
            }
            selectedFilterAssignees = [...new Set(selectedFilterAssignees)];
            saveToStorage('kanban_selectedAssigneeIds', selectedFilterAssignees);
            renderOwnerFilterDropdown();
            renderBoard();
        }

        window.resetOwnerFilterToAll = function() {
            selectedFilterAssignees = [];
            saveToStorage('kanban_selectedAssigneeIds', selectedFilterAssignees);
            renderOwnerFilterDropdown();
            renderBoard();
        }

        window.toggleFilterType = function(type) {
            if (selectedFilterTypes.includes(type)) {
                selectedFilterTypes = selectedFilterTypes.filter(item => item !== type);
            } else {
                selectedFilterTypes.push(type);
            }
            selectedFilterTypes = [...new Set(selectedFilterTypes)];
            saveToStorage('kanban_selectedFilterTypes', selectedFilterTypes);
            renderTypeFilterDropdown();
            renderBoard();
        }

        window.resetTypeFilterToAll = function() {
            selectedFilterTypes = [];
            saveToStorage('kanban_selectedFilterTypes', selectedFilterTypes);
            renderTypeFilterDropdown();
            renderBoard();
        }

        window.resetTagFilterToAll = function() {
            selectedFilterTags = [];
            saveToStorage('kanban_selectedFilterTags', selectedFilterTags);
            renderTagFilterDropdown();
            renderBoard();
        }

        function getLaneTasks(mainCol, subCol, excludeTaskId = null, projectBoardColumnId = null, projectSubColumn = null) {
            if (activeProjectBoardId) {
                return tasks
                    .filter(task => task.projectId === activeProjectBoardId &&
                        task.projectBoardColumnId === (projectBoardColumnId || subCol) &&
                        (!projectSubColumn || task.subColumn === projectSubColumn) &&
                        task.id !== excludeTaskId)
                    .sort((a, b) => {
                        const aOrder = typeof a.projectBoardSortOrder === 'number' ? a.projectBoardSortOrder : Number.POSITIVE_INFINITY;
                        const bOrder = typeof b.projectBoardSortOrder === 'number' ? b.projectBoardSortOrder : Number.POSITIVE_INFINITY;
                        return aOrder - bOrder || sortTasksByPriority(a, b);
                    });
            }
            return tasks
                .filter(task => task.column === mainCol && task.subColumn === subCol && task.id !== excludeTaskId)
                .sort(sortTasksByPriority);
        }

        function getTaskById(taskId) {
            return tasks.find(task => task.id === taskId) || null;
        }

        function getDropIndicator() {
            let indicator = document.getElementById('drop-position-indicator');
            if (!indicator) {
                indicator = document.createElement('div');
                indicator.id = 'drop-position-indicator';
            }
            return indicator;
        }

        function getBeforeCardForY(dropzone, clientY, excludeTaskId) {
            const cards = [...dropzone.querySelectorAll('[data-task-id]')]
                .filter(card => card.getAttribute('data-task-id') !== excludeTaskId);

            for (const card of cards) {
                const rect = card.getBoundingClientRect();
                if (clientY < rect.top + rect.height / 2) {
                    return card;
                }
            }

            return null;
        }

        function getBeforeTaskIdFromIndicator(indicator) {
            if (!indicator) return null;
            let sibling = indicator.nextElementSibling;
            while (sibling) {
                if (sibling.hasAttribute && sibling.hasAttribute('data-task-id')) {
                    return sibling.getAttribute('data-task-id');
                }
                sibling = sibling.nextElementSibling;
            }
            return null;
        }

        function clearDropIndicators() {
            document.querySelectorAll('.column-disabled, .column-allowed, .drag-over').forEach(el => {
                el.classList.remove('column-disabled', 'column-allowed', 'drag-over');
            });
            const indicator = document.getElementById('drop-position-indicator');
            if (indicator) indicator.remove();
            dragDropState = null;
        }

        function cleanupDraggingCards() {
            document.querySelectorAll('.dragging-card').forEach((card) => {
                card.classList.remove('dragging-card');
                card.style.display = '';
            });
        }

        function getDropzoneFromEvent(e) {
            const target = e.target;
            if (!target) return null;
            if (target.id === 'drop-position-indicator') {
                return target.parentElement?.closest('[data-main]') || null;
            }
            return target.closest('[data-main]');
        }

        function getInsertIndexFromDropzone(dropzone, draggedId, beforeTaskId) {
            const lane = getLaneTasks(
                dropzone.dataset.main,
                dropzone.dataset.sub,
                draggedId,
                dropzone.dataset.projectBoardColumnId,
                dropzone.dataset.subColumnName);
            if (!beforeTaskId) return lane.length;
            const index = lane.findIndex(task => task.id === beforeTaskId);
            return index === -1 ? lane.length : index;
        }

        async function reorderTaskAndPersist(
            taskId, targetMain, targetSub, beforeTaskId, projectBoardColumnId = null, projectSubColumn = null) {
            if (!getTaskById(taskId)) return false;
            if (!ensureAuthenticatedOrToast(t('auth.operationSavePriorities', 'Prioritäten zu speichern'))) return false;
            try {
                if (activeProjectBoardId)
                    await window.ProjectBoardAPI.moveTask(
                        activeProjectBoardId, taskId, projectBoardColumnId || targetSub, beforeTaskId, projectSubColumn);
                else
                    await window.TaskAPI.moveTask(taskId, targetMain, targetSub, beforeTaskId);
                await loadTasksFromCloud();
                if (window.viewTabs?.current() === 'list') await window.hierarchyView.refreshTasks();
                return true;
            } catch (error) {
                console.error("Error moving task:", error);
                showToast(t('board.prioritySaveFailed', 'Priorisierung konnte nicht gespeichert werden.'));
                await loadTasksFromCloud();
                return false;
            }
        }

        // --- RENDER FUNCTIONS ---
        function renderBacklog(filteredTasks) {
            const backlogTasks = filteredTasks.filter(task => task.column === "Backlog").sort(sortTasksByPriority);
            const container = document.getElementById('backlog-tasks');
            container.innerHTML = '';
            document.getElementById('backlog-count').textContent = `(${backlogTasks.length})`;
            document.getElementById('backlog-toggle-count').textContent = backlogTasks.length;
            if (backlogTasks.length === 0) {
                const empty = document.createElement('p');
                empty.className = "text-xs text-slate-500 dark:text-slate-400";
                empty.textContent = t('board.emptyBacklog', 'Keine Aufgaben im Backlog.');
                container.appendChild(empty);
            } else {
                backlogTasks.forEach(task => container.appendChild(createCard(task)));
            }
        }

        function renderBoard() {
            const container = document.getElementById('board-container');
            if (!container) return;
            container.innerHTML = "";
            updateBoardContainerFlex();
            updateProjectBoardControls();

            const currentView = window.viewTabs?.current() || 
                (document.getElementById('table-panel')?.classList.contains('hidden') === false ? 'table' : 
                 document.getElementById('dashboard-panel')?.classList.contains('hidden') === false ? 'dashboard' :
                 'kanban');

            if (currentView === 'list') {
                window.hierarchyView.render();
                return;
            }
            const filteredTasks = getFilteredTasks();
            if (currentView === 'table') {
                renderTaskTable(filteredTasks);
                return;
            }
            if (currentView === 'dashboard') {
                renderKanbanKpis(filteredTasks);
                renderBudgetKpisPanel(filteredTasks);
                return;
            }
            if (activeProjectBoardId) {
                if (!activeProjectBoard) {
                    const loading = document.createElement('p');
                    loading.className = 'p-6 text-sm text-slate-500';
                    loading.textContent = t('common.loading', 'Lädt...');
                    container.appendChild(loading);
                    return;
                }
            }
            if (activeProjectBoardId) {
                renderProjectBoard(filteredTasks);
                return;
            }
            renderBacklog(filteredTasks);
            const activeTasks = filteredTasks.filter(task => task.column !== "Backlog");
            const boardTasks = getContextTasks().filter(task => task.column !== "Backlog");
            const rows = buildSwimlaneRows(activeTasks, boardTasks);
            container.appendChild(createBoardStructure(activeTasks, rows));
        }

        function tableUserId(user = window.currentUser) {
            return user?.userId || user?.id || user?.email || null;
        }

        window.addEventListener('app-auth-changed', event => {
            const userId = tableUserId(event.detail);
            if (userId !== tableSelectionUser) {
                selectedTableTasks.clear();
                tableSelectionUser = userId;
                document.getElementById('task-table-bulk-result').hidden = true;
            }
        });
        window.addEventListener('board-view-changed', event => {
            if (event.detail !== 'table') selectedTableTasks.clear();
        });

        function closeTableBulkFlyouts() {
            document.querySelectorAll('.task-table-bulk-menu').forEach(menu => { menu.hidden = true; });
            document.querySelectorAll('.task-table-bulk-trigger').forEach(button => button.setAttribute('aria-expanded', 'false'));
        }

        document.addEventListener('click', event => {
            if (!event.composedPath().includes(document.getElementById('task-table-bulk-toolbar'))) closeTableBulkFlyouts();
        });
        document.addEventListener('keydown', event => {
            if (event.key !== 'Escape') return;
            const open = document.querySelector('.task-table-bulk-trigger[aria-expanded="true"]');
            if (open) {
                closeTableBulkFlyouts();
                open.focus();
            }
        });

        function renderTableBulkToolbar() {
            const toolbar = document.getElementById('task-table-bulk-toolbar');
            toolbar.replaceChildren();
            toolbar.hidden = selectedTableTasks.size < 2;
            if (toolbar.hidden) return;
            toolbar.setAttribute('aria-label', t('tableBulk.title', 'Mehrfachbearbeitung'));
            toolbar.setAttribute('aria-busy', String(tableBulkBusy));
            const count = document.createElement('span');
            count.className = 'task-table-bulk-count';
            count.textContent = tableBulkBusy
                ? t('tableBulk.working', 'Bearbeitung läuft …')
                : t('tableBulk.selected', '{count} ausgewählt', { count: selectedTableTasks.size });
            toolbar.append(count);

            const selectedProjects = [...new Set(tasks.filter(task => selectedTableTasks.has(task.id)).map(task => task.projectId))];
            const commonNames = source => selectedProjects.length
                ? Object.keys(source(selectedProjects[0])).filter(name => selectedProjects.every(id => Object.hasOwn(source(id), name)))
                : [];
            const fields = [
                { key: 'title', label: t('task.title', 'Titel der Aufgabe'), options: [] },
                { key: 'status', label: t('table.status', 'Status'), options: [] },
                { key: 'owner', label: t('board.owner', 'Zugewiesen an'), options: [
                    { label: t('task.notAssigned', document.documentElement.lang === 'en'
                        ? 'Not Assigned' : 'Nicht zugewiesen'), value: '' },
                    ...assignees.filter(assignee => assignee.active).map(assignee => ({
                        label: assigneeLabel(assignees, assignee.id, ''),
                        value: assignee.id
                    }))
                ] },
                { key: 'taskType', label: t('board.taskType', 'Task Typ'), options: commonNames(projectTypes).map(value => ({ label: value, value })) },
                { key: 'project', label: t('hierarchy.project', 'Projekt'), options: [] },
                { key: 'deliverable', label: t('hierarchy.deliverable', 'Lieferobjekt'), options: [] },
                { key: 'tags', label: t('tableBulk.tags', 'Tags'), options: commonNames(projectTags).map(value => ({ label: value, value })) },
                { key: 'estimatedHours', label: t('task.estimatedHours', document.documentElement.lang === 'en' ? 'Estimate' : 'Geschätzter Aufwand (Stunden)'), options: [] },
                { key: 'budgetHours', label: t('task.budgetHours', document.documentElement.lang === 'en' ? 'Contracted time budget' : 'Zeitbudget laut Auftrag'), options: [] },
                { key: 'billingType', label: t('task.billingType', document.documentElement.lang === 'en' ? 'Billing type' : 'Abrechnungstyp'), options: [
                    { label: t('task.billingTypeUnspecified', document.documentElement.lang === 'en' ? 'Not specified' : 'Nicht festgelegt'), value: '' },
                    { label: t('task.billingTypeFixedPrice', document.documentElement.lang === 'en' ? 'Fixed price' : 'Fixpreis'), value: 'fixedPrice' },
                    { label: 'T&M', value: 'timeAndMaterials' }
                ] }
            ];
            for (const field of fields) {
                const wrapper = document.createElement('div');
                wrapper.className = 'task-table-bulk-field';
                const trigger = document.createElement('button');
                trigger.type = 'button';
                trigger.className = 'task-table-bulk-trigger';
                trigger.disabled = tableBulkBusy || taskDataStatus !== 'ready' ||
                    (field.key === 'owner' && !assigneesAvailable);
                trigger.textContent = `${field.label} ▾`;
                trigger.setAttribute('aria-expanded', 'false');
                trigger.setAttribute('aria-haspopup', 'dialog');
                const menu = document.createElement('div');
                menu.className = 'task-table-bulk-menu';
                menu.hidden = true;
                menu.setAttribute('role', 'dialog');
                menu.setAttribute('aria-label', field.label);
                if (['status', 'project', 'deliverable'].includes(field.key)) {
                    menu.classList.add('task-table-bulk-menu--wide');
                }
                if (field.key === 'status' || field.key === 'project' || field.key === 'deliverable' || field.key === 'title') {
                    const context = document.createElement('p');
                    context.className = 'task-table-bulk-context';
                    const english = document.documentElement.lang === 'en';
                    context.textContent = field.key === 'status'
                        ? t('tableBulk.projectStatusScope', english
                            ? 'Only selected tasks from the chosen project will be changed.'
                            : 'Nur ausgewählte Aufgaben des gewählten Projekts werden geändert.')
                        : field.key === 'title'
                            ? t('tableBulk.titleScope', english
                                ? 'All selected tasks will receive the same title.'
                                : 'Alle ausgewählten Aufgaben erhalten denselben Titel.')
                            : t('tableBulk.destinationScope', english
                                ? 'Choose a destination deliverable. All selected tasks will move to its project.'
                                : 'Ziel-Lieferobjekt auswählen. Alle ausgewählten Aufgaben wechseln in dessen Projekt.');
                    menu.append(context);
                }
                const search = document.createElement('input');
                const isHours = field.key === 'estimatedHours' || field.key === 'budgetHours';
                search.type = field.key === 'title' || isHours ? 'text' : 'search';
                search.placeholder = isHours
                    ? t('task.hoursPlaceholder', document.documentElement.lang === 'en' ? 'e.g. 4h, 0.5d or 1d 2h' : 'z. B. 4h, 0,5d oder 1d 2h')
                    : field.key === 'title'
                    ? t('tableBulk.newTitle', document.documentElement.lang === 'en' ? 'New title' : 'Neuer Titel')
                    : t('table.filterPlaceholder', 'Suchen …');
                search.setAttribute('aria-label', isHours ? field.label : field.key === 'title' ? search.placeholder
                    : t('tableBulk.searchField', '{field} suchen', { field: field.label }));
                const options = document.createElement('div');
                options.className = 'task-table-bulk-options';
                let statusLoading = false;
                let statusErrors = [];
                let statusLoadRequest = 0;
                let chosenProject = null;
                function projectLabel(project) {
                    const name = project.shortKey ? `${project.name} (${project.shortKey})` : project.name;
                    return project.customerName ? `${name} — ${project.customerName}` : name;
                }
                function destinationOption(project, deliverable) {
                    const projectName = projectLabel(project);
                    return {
                        label: t('tableBulk.destinationOption', document.documentElement.lang === 'en'
                            ? 'Project: {project} | Deliverable: {deliverable}'
                            : 'Projekt: {project} | Lieferobjekt: {deliverable}',
                        { project: projectName, deliverable: deliverable.name }),
                        value: { projectId: project.id, deliverableId: deliverable.id }
                    };
                }
                function showOptions() {
                    options.replaceChildren();
                    if (statusLoading) {
                        const loading = document.createElement('p');
                        loading.textContent = t('common.loading', 'Lädt...');
                        options.append(loading);
                        return;
                    }
                    for (const message of statusErrors) {
                        const error = document.createElement('p');
                        error.setAttribute('role', 'alert');
                        error.textContent = message;
                        options.append(error);
                    }
                    if (field.key === 'title' || isHours) {
                        const row = document.createElement('div');
                        row.className = 'task-table-bulk-option';
                        const action = document.createElement('button');
                        action.type = 'button';
                        action.textContent = isHours
                            ? t('tableBulk.applyHours', document.documentElement.lang === 'en' ? 'Apply duration' : 'Dauer übernehmen')
                            : t('tableBulk.applyTitle', document.documentElement.lang === 'en' ? 'Apply title' : 'Titel übernehmen');
                        action.disabled = !search.value.trim();
                        action.addEventListener('click', () => {
                            if (!isHours) {
                                return applyTableBulk('title', search.value.trim());
                            }
                            const hours = parseTableHoursInput(search.value);
                            if (hours === null) {
                                showToast(t('table.inlineInvalidHours', document.documentElement.lang === 'en'
                                    ? 'Enter a valid duration, for example 1d 2h.' : 'Bitte eine gültige Dauer eingeben, z. B. 1d 2h.'), 'warning');
                                search.focus();
                                return;
                            }
                            return applyTableBulk(field.key, hours);
                        });
                        row.append(action);
                        if (isHours) {
                            const clear = document.createElement('button');
                            clear.type = 'button';
                            clear.textContent = t('tableBulk.clearHours', document.documentElement.lang === 'en' ? 'Clear duration' : 'Dauer löschen');
                            clear.addEventListener('click', () => applyTableBulk(field.key, 0));
                            row.append(clear);
                        }
                        options.append(row);
                        return;
                    }
                    if (field.key === 'project' && chosenProject) {
                        const back = document.createElement('button');
                        back.type = 'button';
                        back.className = 'task-table-bulk-back';
                        back.textContent = t('tableBulk.backToProjects', document.documentElement.lang === 'en' ? '← Choose another project' : '← Anderes Projekt wählen');
                        back.addEventListener('click', () => {
                            chosenProject = null;
                            search.value = '';
                            search.setAttribute('aria-label', t('tableBulk.searchField', '{field} suchen', { field: field.label }));
                            showOptions();
                            search.focus();
                        });
                        options.append(back);
                    }
                    const query = search.value.trim().toLocaleLowerCase();
                    const sourceOptions = field.key === 'project' && chosenProject
                        ? chosenProject.deliverables.map(deliverable => destinationOption(chosenProject, deliverable))
                        : field.options;
                    const matches = sourceOptions.filter(option => option.label.toLocaleLowerCase().includes(query));
                    for (const option of matches) {
                        const row = document.createElement('div');
                        row.className = 'task-table-bulk-option';
                        if (field.key === 'tags') {
                            const label = document.createElement('span');
                            label.textContent = option.label;
                            row.append(label);
                            for (const operation of ['add', 'remove']) {
                                const action = document.createElement('button');
                                action.type = 'button';
                                action.textContent = operation === 'add'
                                    ? t('tableBulk.add', 'Hinzufügen') : t('tableBulk.remove', 'Entfernen');
                                action.setAttribute('aria-label', `${action.textContent}: ${option.label}`);
                                action.addEventListener('click', () => applyTableBulk(field.key, option.value, operation));
                                row.append(action);
                            }
                        } else {
                            const action = document.createElement('button');
                            action.type = 'button';
                            action.textContent = option.label;
                            action.addEventListener('click', () => {
                                if (field.key === 'project' && !chosenProject) {
                                    chosenProject = option.value;
                                    search.value = '';
                                    search.setAttribute('aria-label', t('tableBulk.searchField', '{field} suchen',
                                        { field: t('hierarchy.deliverable', 'Lieferobjekt') }));
                                    showOptions();
                                    search.focus();
                                } else {
                                    return applyTableBulk(field.key, option.value);
                                }
                            });
                            row.append(action);
                        }
                        options.append(row);
                    }
                    if (!matches.length) {
                        const empty = document.createElement('p');
                        empty.textContent = field.key === 'project' && chosenProject && !chosenProject.deliverables.length
                            ? t('tableBulk.noDeliverables', document.documentElement.lang === 'en'
                                ? 'This project has no deliverables.' : 'Dieses Projekt hat keine Lieferobjekte.')
                            : t('tableBulk.noOptions', 'Keine Treffer');
                        options.append(empty);
                    }
                }
                search.addEventListener('input', showOptions);
                search.addEventListener('keydown', event => {
                    if ((field.key === 'title' || isHours) && event.key === 'Enter' && !event.isComposing && search.value.trim()) {
                        event.preventDefault();
                        options.querySelector('button')?.click();
                    }
                });
                trigger.addEventListener('click', async () => {
                    const opening = menu.hidden;
                    closeTableBulkFlyouts();
                    if (opening) {
                        menu.hidden = false;
                        trigger.setAttribute('aria-expanded', 'true');
                        search.value = '';
                        if (field.key === 'project')
                            search.setAttribute('aria-label', t('tableBulk.searchField', '{field} suchen', { field: field.label }));
                        if (field.key === 'project' || field.key === 'deliverable') {
                            const request = ++statusLoadRequest;
                            statusLoading = true;
                            statusErrors = [];
                            field.options = [];
                            chosenProject = null;
                            showOptions();
                            search.focus();
                            try {
                                const hierarchy = await window.TaskAPI.getHierarchy();
                                if (!menu.isConnected || menu.hidden || request !== statusLoadRequest) return;
                                const destinationProjects = hierarchyBulkTargets(hierarchy);
                                field.options = field.key === 'project'
                                    ? destinationProjects.map(project => ({ label: projectLabel(project), value: project }))
                                    : destinationProjects.flatMap(project => project.deliverables.map(deliverable => destinationOption(project, deliverable)));
                            } catch (error) {
                                if (!menu.isConnected || menu.hidden || request !== statusLoadRequest) return;
                                console.error('Could not load bulk destinations:', error);
                                statusErrors = [t('tableBulk.destinationsFailed', document.documentElement.lang === 'en'
                                    ? 'Could not load destinations: {error}' : 'Ziele konnten nicht geladen werden: {error}',
                                { error: error.message || t('common.unknownError', 'Unbekannter Fehler') })];
                            }
                            statusLoading = false;
                        } else if (field.key === 'status') {
                            const request = ++statusLoadRequest;
                            statusLoading = true;
                            statusErrors = [];
                            field.options = [];
                            showOptions();
                            search.focus();
                            const selected = tasks.filter(task => selectedTableTasks.has(task.id));
                            const projectIds = [...new Set(selected.map(task => task.projectId).filter(Boolean))];
                            const results = await Promise.all(projectIds.map(async id => {
                                try {
                                    const board = await window.ProjectBoardAPI.getBoard(id);
                                    if (board.projectId !== id || !Array.isArray(board.columns))
                                        throw new Error(t('tableBulk.invalidBoard', document.documentElement.lang === 'en'
                                            ? 'Invalid project board response.' : 'Ungültige Projektboard-Antwort.'));
                                    return { id, board };
                                } catch (error) {
                                    console.error('Could not load bulk status options for project:', id, error);
                                    return { id, error };
                                }
                            }));
                            if (!menu.isConnected || menu.hidden || request !== statusLoadRequest) return;
                            const labels = new Map(projectIds.map(id => {
                                const project = projectBoardOptions.find(item => item.id === id);
                                const board = results.find(item => item.id === id)?.board;
                                const name = board?.projectName || project?.name ||
                                    selected.find(task => task.projectId === id)?.projectName || id;
                                return [id, project?.shortKey ? `${name} (${project.shortKey})` : name];
                            }));
                            statusErrors = results.filter(result => result.error).map(result =>
                                t('tableBulk.projectStatusesFailed', document.documentElement.lang === 'en'
                                    ? 'Could not load statuses for {project}: {error}'
                                    : 'Status für {project} konnten nicht geladen werden: {error}', {
                                    project: labels.get(result.id),
                                    error: result.error?.message || t('common.unknownError', 'Unbekannter Fehler')
                                }));
                            const withoutProject = selected.filter(task => !task.projectId).length;
                            if (withoutProject) statusErrors.push(t('tableBulk.noProjectTasks', document.documentElement.lang === 'en'
                                ? '{count} selected tasks have no project and cannot use a project status.'
                                : '{count} ausgewählte Aufgaben haben kein Projekt und können keinen Projektstatus erhalten.', { count: withoutProject }));
                            field.options = projectStatusTargets(results.filter(result => result.board).map(result => result.board))
                                .map(target => {
                                    const projectLabel = labels.get(target.projectId);
                                    const status = target.subColumn
                                        ? `${target.columnLabel} / ${target.subColumn === 'Doing' ? t('board.doing', 'Doing') : t('board.done', 'Done')}`
                                        : target.columnLabel;
                                    const count = selected.filter(task => task.projectId === target.projectId).length;
                                    return {
                                        label: t('tableBulk.projectStatusOption', document.documentElement.lang === 'en'
                                            ? 'Project: {project} | Status: {status} ({count} selected)'
                                            : 'Projekt: {project} | Status: {status} ({count} ausgewählt)',
                                        { project: projectLabel, status, count }),
                                        value: { ...target, projectLabel }
                                    };
                                });
                            statusLoading = false;
                        }
                        showOptions();
                        search.focus();
                    }
                });
                menu.append(search, options);
                wrapper.append(trigger, menu);
                toolbar.append(wrapper);
            }
            const clear = document.createElement('button');
            clear.type = 'button';
            clear.className = 'task-table-bulk-clear';
            clear.disabled = tableBulkBusy;
            clear.textContent = '×';
            clear.setAttribute('aria-label', t('tableBulk.clear', 'Auswahl aufheben'));
            clear.addEventListener('click', () => {
                selectedTableTasks.clear();
                renderBoard();
            });
            toolbar.append(clear);
        }

        async function applyTableBulk(field, value, operation) {
            if (tableBulkBusy || tableInlineBusy || selectedTableTasks.size < 2 || taskDataStatus !== 'ready') return;
            if (!ensureAuthenticatedOrToast(t('auth.operationSaveTasks', 'Tasks zu speichern'))) return;
            if (!document.getElementById('task-details-panel').classList.contains('hidden')) {
                showToast(t('tableBulk.closeEditor', 'Bitte zuerst den Task-Editor schließen, um ungespeicherte Änderungen zu schützen.'), 'warning');
                return;
            }
            const userId = tableUserId();
            const viewProjectId = activeProjectBoardId;
            const selection = [...selectedTableTasks].map(id => {
                const task = tasks.find(item => item.id === id);
                return { id, label: task?.taskNumber || id, projectId: task?.projectId };
            });
            const scope = field === 'status'
                ? partitionTasksByProject(selection, value.projectId) : { included: selection, excluded: [] };
            const items = scope.included;
            if (!items.length) {
                showToast(t('tableBulk.contextChanged', 'Auswahl oder Ansicht wurde geändert; nicht bearbeitet.'), 'warning');
                return;
            }
            const excluded = scope.excluded.length;
            const resultNode = document.getElementById('task-table-bulk-result');
            resultNode.hidden = true;
            tableBulkBusy = true;
            renderBoard();
            const assertContext = item => {
                if (tableUserId() !== userId || activeProjectBoardId !== viewProjectId ||
                    window.viewTabs?.current() !== 'table' || !selectedTableTasks.has(item.id))
                    throw new Error(t('tableBulk.contextChanged', 'Auswahl oder Ansicht wurde geändert; nicht bearbeitet.'));
            };
            const result = await executeTableBulk(items, async item => {
                assertContext(item);
                const current = normalizeTaskFromAPI(await window.TaskAPI.getTask(item.id));
                assertContext(item);
                const index = tasks.findIndex(task => task.id === item.id);
                if (index < 0) throw new Error(t('hierarchy.taskNotFound', 'Task konnte im Kanban nicht gefunden werden.'));
                tasks[index] = current;
                if (field === 'project' || field === 'deliverable') {
                    const hierarchy = await window.TaskAPI.getHierarchy();
                    assertContext(item);
                    if (!hierarchy.deliverables.some(deliverable =>
                        deliverable.id === value.deliverableId && deliverable.projectId === value.projectId))
                        throw new Error(t('tableBulk.destinationChanged', document.documentElement.lang === 'en'
                            ? 'The destination changed or no longer exists. Choose it again.'
                            : 'Das Ziel wurde geändert oder existiert nicht mehr. Bitte erneut auswählen.'));
                    if (current.deliverableId === value.deliverableId) return false;
                    const updated = await window.TaskAPI.updateTask(item.id, { deliverableId: value.deliverableId });
                    tasks[index] = normalizeTaskFromAPI(updated);
                    return true;
                }
                if (field === 'status') {
                    if (current.projectId !== value.projectId)
                        throw new Error(t('tableBulk.contextChanged', 'Auswahl oder Ansicht wurde geändert; nicht bearbeitet.'));
                    const same = current.projectBoardColumnId === value.projectColumnId &&
                        (!value.subColumn || current.subColumn === value.subColumn);
                    if (same) return false;
                    if (!validateWorkflowMove(item.id, value.column, value.subColumn, value.projectColumnId,
                        value.subColumn, value.projectId, value.projectBoard))
                        throw new Error(t('tableBulk.invalidStatus', 'Status ist für diesen Task-Typ nicht zulässig.'));
                    await window.ProjectBoardAPI.moveTask(value.projectId, item.id, value.projectColumnId, null, value.subColumn);
                    current.column = value.column;
                    current.subColumn = value.column === 'Backlog' ? 'Backlog' : (value.subColumn || (current.subColumn === 'Backlog' ? 'Doing' : current.subColumn));
                    current.projectBoardColumnId = value.projectColumnId || current.projectBoardColumnId;
                    return true;
                }
                if (field === 'taskType' && !typeAllows(current, value, current.projectBoardColumnId))
                    throw new Error(t('tableBulk.invalidType', 'Der Task-Typ ist für den aktuellen Status nicht zulässig.'));
                if (field === 'tags') {
                    if (!Object.hasOwn(projectTags(current.projectId), value))
                        throw new Error(t('projectBoard.tagUnavailable', document.documentElement.lang === 'en' ? 'The tag is not available in this project.' : 'Der Tag ist in diesem Projekt nicht verfügbar.'));
                    const hasTag = current.tags.includes(value);
                    if (hasTag === (operation === 'add')) return false;
                    const tags = operation === 'add' ? [...current.tags, value] : current.tags.filter(tag => tag !== value);
                    await window.TaskAPI.updateTask(item.id, { tags });
                    current.tags = tags;
                    return true;
                }
                if (field === 'owner') {
                    if (!assigneesAvailable) throw new Error(t('task.assigneesUnavailable', 'Zugewiesene Personen konnten nicht geladen werden.'));
                    const assigneeId = value || null;
                    if ((current.assigneeId || null) === assigneeId) return false;
                    await window.TaskAPI.updateTask(item.id, { assigneeId });
                    return true;
                }
                if ((field === 'estimatedHours' || field === 'budgetHours' ? (current[field] || 0)
                    : field === 'billingType' ? (current[field] || '') : current[field]) === value) return false;
                await window.TaskAPI.updateTask(item.id, { [field]: value });
                current[field] = value;
                return true;
            });
            if (tableUserId() === userId) {
                for (const completed of result.completed) selectedTableTasks.delete(completed.item.id);
            }
            await loadTasksFromCloud();
            tableBulkBusy = false;
            renderBoard();
            if (tableUserId() !== userId) {
                for (const failure of result.failed) console.error('Bulk edit failed for task:', failure.item.id, failure.error);
                return;
            }
            const changed = result.completed.filter(item => item.changed).length;
            const unchanged = result.completed.length - changed;
            const summary = document.createElement('p');
            summary.textContent = t('tableBulk.result', '{changed} geändert, {unchanged} unverändert, {failed} fehlgeschlagen.', {
                changed, unchanged, failed: result.failed.length
            });
            const resultHeader = document.createElement('div');
            resultHeader.className = 'task-table-bulk-result-header';
            const dismiss = document.createElement('button');
            dismiss.type = 'button';
            dismiss.textContent = '×';
            dismiss.setAttribute('aria-label', t('tableBulk.dismiss', 'Ergebnis schließen'));
            dismiss.addEventListener('click', () => { resultNode.hidden = true; });
            resultHeader.append(summary, dismiss);
            resultNode.replaceChildren(resultHeader);
            if (field === 'status') {
                const scope = document.createElement('p');
                scope.textContent = t('tableBulk.projectScopeResult', document.documentElement.lang === 'en'
                    ? 'Project: {project}. {excluded} selected tasks from other projects or without a project were not changed.'
                    : 'Projekt: {project}. {excluded} ausgewählte Aufgaben anderer Projekte oder ohne Projekt wurden nicht geändert.',
                { project: value.projectLabel, excluded });
                resultNode.append(scope);
            }
            if (result.failed.length) {
                const list = document.createElement('ul');
                for (const failure of result.failed) {
                    console.error('Bulk edit failed for task:', failure.item.id, failure.error);
                    const entry = document.createElement('li');
                    entry.textContent = `${failure.item.label}: ${failure.error?.message || t('common.unknownError', 'Unbekannter Fehler')}`;
                    list.append(entry);
                }
                resultNode.append(list);
            }
            resultNode.hidden = false;
        }

        let tableExportBusy = false;
        let tableExportRowCount = 0;

        async function exportTaskTable(headers, rows) {
            if (tableExportBusy || tableBulkBusy || taskDataStatus !== 'ready' || !rows.length) return;
            tableExportBusy = true;
            const button = document.getElementById('task-table-export');
            button.disabled = true;
            try {
                const response = await window.apiFetch('/api/v1/task-table/export', {
                    method: 'POST',
                    credentials: 'same-origin',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ headers, rows })
                });
                if (!response.ok || response.redirected) throw new Error(`HTTP ${response.status}`);
                if (!(response.headers.get('content-type') || '').includes('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'))
                    throw new Error('Invalid workbook response');
                const url = URL.createObjectURL(await response.blob());
                const link = document.createElement('a');
                link.href = url;
                link.download = 'tasks.xlsx';
                document.body.append(link);
                link.click();
                link.remove();
                setTimeout(() => URL.revokeObjectURL(url), 60000);
            } catch (error) {
                console.error('Excel export failed:', error);
                showToast(t('table.exportFailed', document.documentElement.lang === 'en'
                    ? 'Excel export failed: {error}' : 'Excel-Export fehlgeschlagen: {error}',
                { error: error.message || t('common.unknownError', 'Unbekannter Fehler') }));
            } finally {
                tableExportBusy = false;
                button.disabled = tableBulkBusy || taskDataStatus !== 'ready' || !tableExportRowCount;
            }
        }

        function renderTaskTable(filteredTasks) {
            const root = document.getElementById('task-table-content');
            const exportButton = document.getElementById('task-table-export');
            if (tableInlineDraft) {
                if (tableInlineDraft.editor.value !== tableInlineDraft.initial)
                    showToast(t('table.inlineDiscarded', document.documentElement.lang === 'en'
                        ? 'The unsaved table edit was discarded.' : 'Die ungespeicherte Tabellenänderung wurde verworfen.'), 'warning');
                tableInlineDraft = null;
            }
            exportButton.disabled = true;
            tableExportRowCount = 0;
            exportButton.textContent = t('table.exportExcel', document.documentElement.lang === 'en'
                ? 'Export to Excel' : 'Excel exportieren');
            root.replaceChildren();
            const context = JSON.stringify([tableUserId(), activeProjectBoardId]);
            if (context !== tableSelectionContext) {
                selectedTableTasks.clear();
                tableSelectionContext = context;
            }
            if (!window.currentUser || taskDataStatus !== 'ready') selectedTableTasks.clear();
            renderTableBulkToolbar();
            const notice = document.createElement('p');
            notice.className = 'p-6 text-sm text-slate-500 dark:text-slate-400';
            notice.setAttribute('role', 'status');
            if (!window.currentUser || taskDataStatus === 'signedOut')
                notice.textContent = t('table.signIn', 'Bitte anmelden, um Aufgaben zu sehen.');
            else if (taskDataStatus === 'loading' || (activeProjectBoardId && !activeProjectBoard))
                notice.textContent = t('kpi.loading', 'Aufgaben werden geladen …');
            else if (taskDataStatus === 'error')
                notice.textContent = t('table.tasksUnavailable', 'Aufgaben konnten nicht geladen werden. Bitte erneut versuchen.');
            if (notice.textContent) root.append(notice);
            if (!window.currentUser || taskDataStatus === 'loading' || (activeProjectBoardId && !activeProjectBoard)) return;
            const isProject = !!activeProjectBoardId;
            const columns = isProject
                ? [...activeProjectBoard.columns].sort((a, b) => a.sortOrder - b.sortOrder)
                    .map(column => ({ key: column.id, label: column.name }))
                : ['Backlog', ...boardColumns].map(column => ({ key: column, label: getColLabel(column) }));
            const statusLabels = new Map(columns.map(column => [column.key, column.label]));
            const tableColumns = [
                { key: 'taskNumber', label: t('table.taskId', 'Task-ID') },
                { key: 'title', label: t('task.title', 'Titel der Aufgabe') },
                { key: 'owner', label: t('board.owner', 'Zugewiesen an') },
                { key: 'status', label: t('table.status', 'Status') },
                { key: 'taskType', label: t('board.taskType', 'Task Typ') },
                { key: 'project', label: t('hierarchy.project', 'Projekt') },
                { key: 'deliverable', label: t('hierarchy.deliverable', 'Lieferobjekt') },
                { key: 'tags', label: t('tableBulk.tags', 'Tags') },
                { key: 'estimatedHours', label: t('task.estimatedHours', document.documentElement.lang === 'en' ? 'Estimate' : 'Geschätzter Aufwand (Stunden)') },
                { key: 'budgetHours', label: t('task.budgetHours', document.documentElement.lang === 'en' ? 'Contracted time budget' : 'Zeitbudget laut Auftrag') },
                { key: 'billingType', label: t('task.billingType', document.documentElement.lang === 'en' ? 'Billing type' : 'Abrechnungstyp') },
                { key: 'createdBy', label: t('task.createdBy', document.documentElement.lang === 'en' ? 'Created by' : 'Erstellt von') },
                { key: 'createdAt', label: t('task.createdAt', document.documentElement.lang === 'en' ? 'Create Date' : 'Erstellungsdatum') }
            ];
            function getValues(task) {
                const subColumn = task.subColumn === 'Doing' ? t('board.doing', 'Doing')
                    : task.subColumn === 'Done' ? t('board.done', 'Done') : task.subColumn;
                const statusKey = isProject ? task.projectBoardColumnId : task.column;
                const statusLabel = statusLabels.get(statusKey) ??
                    (isProject ? t('table.unassigned', 'Nicht zugeordnet') : getColLabel(statusKey));
                return {
                    taskNumber: task.taskNumber || '—',
                    title: task.title || '—',
                    owner: getTaskAssigneeLabel(task),
                    status: subColumn && subColumn !== 'Backlog' ? `${statusLabel} / ${subColumn}` : statusLabel,
                    taskType: task.taskType || '—',
                    project: task.projectName || '—',
                    deliverable: task.deliverableName || '—',
                    tags: Array.isArray(task.tags) && task.tags.length ? task.tags.join(', ') : '—',
                    estimatedHours: formatHoursValue(task.estimatedHours) || '—',
                    budgetHours: formatHoursValue(task.budgetHours) || '—',
                    createdBy: task.createdBy || '—',
                    createdAt: formatTaskCreationDate(task.createdAt),
                    billingType: task.billingType === 'fixedPrice'
                        ? t('task.billingTypeFixedPrice', document.documentElement.lang === 'en' ? 'Fixed price' : 'Fixpreis')
                        : task.billingType === 'timeAndMaterials' ? 'T&M'
                        : t('task.billingTypeUnspecified', document.documentElement.lang === 'en' ? 'Not specified' : 'Nicht festgelegt')
                };
            }

            let editingCell = null;
            function editableCell(cell, task, field, value, label) {
                const edit = document.createElement('button');
                edit.type = 'button';
                edit.className = 'task-table-edit';
                if (field === 'tags' && task.tags.length) {
                    const tags = document.createElement('span');
                    tags.className = 'task-table-tags';
                    for (const tag of task.tags) {
                        const badge = document.createElement('span');
                        const color = safeTagColor(projectTags(task.projectId)[tag]);
                        badge.className = 'task-table-tag';
                        badge.textContent = tag;
                        badge.style.color = color;
                        badge.style.backgroundColor = `${color}20`;
                        badge.style.borderColor = `${color}40`;
                        tags.append(badge);
                    }
                    edit.append(tags);
                } else {
                    edit.textContent = value;
                }
                edit.disabled = tableBulkBusy || taskDataStatus !== 'ready' ||
                    (field === 'owner' && !assigneesAvailable);
                edit.setAttribute('aria-label', t('table.editCell', document.documentElement.lang === 'en'
                    ? 'Edit {field} for {task}' : '{field} für {task} bearbeiten',
                { field: label, task: task.taskNumber || task.title }));
                edit.addEventListener('click', () => startEdit(cell, task, field, label));
                cell.append(edit);
            }

            async function startEdit(cell, task, field, label) {
                if (editingCell || tableBulkBusy || tableInlineBusy || taskDataStatus !== 'ready') return;
                if (!ensureAuthenticatedOrToast(t('auth.operationSaveTasks', 'Tasks zu speichern'))) return;
                if (!document.getElementById('task-details-panel').classList.contains('hidden')) {
                    showToast(t('tableBulk.closeEditor', 'Bitte zuerst den Task-Editor schließen, um ungespeicherte Änderungen zu schützen.'), 'warning');
                    return;
                }
                editingCell = cell;
                const original = [...cell.childNodes];
                const restore = () => {
                    editingCell = null;
                    if (tableInlineDraft?.cell === cell) tableInlineDraft = null;
                    cell.replaceChildren(...original);
                };
                const editor = document.createElement(field === 'status' || field === 'project' ||
                    field === 'deliverable' || field === 'taskType' || field === 'billingType' || field === 'owner'
                    ? 'select' : 'input');
                editor.className = 'task-table-editor';
                editor.setAttribute('aria-label', label);
                const save = document.createElement('button');
                save.type = 'button';
                save.className = 'task-table-edit-save';
                save.textContent = '✓';
                save.setAttribute('aria-label', t('common.save', document.documentElement.lang === 'en' ? 'Save' : 'Speichern'));
                const cancel = document.createElement('button');
                cancel.type = 'button';
                cancel.className = 'task-table-edit-cancel';
                cancel.textContent = '×';
                cancel.setAttribute('aria-label', t('common.cancel', document.documentElement.lang === 'en' ? 'Cancel' : 'Abbrechen'));
                const container = document.createElement('div');
                container.className = 'task-table-edit-container';
                container.append(editor, save, cancel);
                cell.replaceChildren(container);
                cancel.addEventListener('click', () => { restore(); editFocus(); });
                function editFocus() {
                    original.find(node => node.classList?.contains('task-table-edit') ||
                        node.classList?.contains('task-table-title'))?.focus();
                }
                editor.addEventListener('keydown', event => {
                    if (event.key === 'Escape') { event.preventDefault(); restore(); editFocus(); }
                    if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); save.click(); }
                });
                let choices = [];
                function addOption(optionValue, text) {
                    const option = document.createElement('option');
                    option.value = optionValue;
                    option.textContent = text;
                    editor.append(option);
                    return option;
                }
                try {
                    if (field === 'status') {
                        if (isProject) {
                            editor.disabled = save.disabled = true;
                            const board = await window.ProjectBoardAPI.getBoard(task.projectId);
                            if (!cell.isConnected || editingCell !== cell) return;
                            if (board.projectId !== task.projectId || !Array.isArray(board.columns))
                                throw new Error(t('tableBulk.invalidBoard', 'Ungültige Projektboard-Antwort.'));
                            choices = projectStatusTargets([board]);
                        } else {
                            choices = [
                                { column: 'Backlog', columnLabel: getColLabel('Backlog'), subColumn: 'Backlog' },
                                ...boardColumns.flatMap(column => ['Doing', 'Done'].map(subColumn => ({
                                    column, columnLabel: getColLabel(column), subColumn
                                })))
                            ];
                        }
                        choices.forEach((choice, index) => addOption(String(index),
                            choice.subColumn && choice.subColumn !== 'Backlog' ? `${choice.columnLabel} / ${choice.subColumn}` : choice.columnLabel));
                        const index = choices.findIndex(choice => isProject
                            ? choice.projectColumnId === task.projectBoardColumnId && (!choice.subColumn || choice.subColumn === task.subColumn)
                            : choice.column === task.column && choice.subColumn === task.subColumn);
                        if (index < 0) addOption('', getValues(task).status);
                        editor.value = index < 0 ? '' : String(index);
                    } else if (field === 'project' || field === 'deliverable') {
                        editor.disabled = save.disabled = true;
                        const hierarchy = await window.TaskAPI.getHierarchy();
                        if (!cell.isConnected || editingCell !== cell) return;
                        choices = hierarchyBulkTargets(hierarchy).flatMap(project => project.deliverables.map(deliverable => ({
                            projectId: project.id, deliverableId: deliverable.id,
                            label: `${project.name}${project.shortKey ? ` (${project.shortKey})` : ''}${project.customerName ? ` — ${project.customerName}` : ''} / ${deliverable.name}`
                        })));
                        choices.forEach((choice, index) => addOption(String(index), choice.label));
                        const index = choices.findIndex(choice => choice.deliverableId === task.deliverableId);
                        if (index < 0) addOption('', getValues(task)[field]);
                        editor.value = index < 0 ? '' : String(index);
                    } else if (field === 'taskType') {
                        for (const type of Object.keys(projectTypes(task.projectId))) addOption(type, type);
                        if (!projectTypes(task.projectId)[task.taskType]) addOption(task.taskType, task.taskType);
                        editor.value = task.taskType;
                    } else if (field === 'billingType') {
                        addOption('', t('task.billingTypeUnspecified', document.documentElement.lang === 'en' ? 'Not specified' : 'Nicht festgelegt'));
                        addOption('fixedPrice', t('task.billingTypeFixedPrice', document.documentElement.lang === 'en' ? 'Fixed price' : 'Fixpreis'));
                        addOption('timeAndMaterials', 'T&M');
                        editor.value = task.billingType || '';
                    } else if (field === 'owner') {
                        if (!assigneesAvailable) throw new Error(t('task.assigneesUnavailable', 'Zugewiesene Personen konnten nicht geladen werden.'));
                        const notAssigned = t('task.notAssigned', document.documentElement.lang === 'en'
                            ? 'Not Assigned' : 'Nicht zugewiesen');
                        for (const option of assigneeOptions(assignees, task.assigneeId, notAssigned)) {
                            addOption(option.id, option.label).disabled = !option.active;
                        }
                        editor.value = task.assigneeId || '';
                    } else {
                        editor.type = 'text';
                        editor.value = field === 'tags' ? task.tags.join(', ')
                            : field === 'estimatedHours' || field === 'budgetHours' ? formatHoursValue(task[field])
                            : task[field] || '';
                    }
                    editor.disabled = save.disabled = false;
                    tableInlineDraft = { cell, editor, initial: editor.value, restore };
                    editor.focus();
                } catch (error) {
                    if (!cell.isConnected || editingCell !== cell) return;
                    console.error('Could not load table editor options:', error);
                    showToast(t('table.inlineLoadFailed', document.documentElement.lang === 'en'
                        ? 'Could not load editing options: {error}' : 'Bearbeitungsoptionen konnten nicht geladen werden: {error}',
                    { error: error.message }), 'error');
                    restore();
                    editFocus();
                    return;
                }
                save.addEventListener('click', async () => {
                    if (save.disabled) return;
                    const english = document.documentElement.lang === 'en';
                    let value = editor.value.trim();
                    if (field === 'title') {
                        if (!value) {
                            showToast(t('table.inlineRequired', english ? 'A value is required.' : 'Ein Wert ist erforderlich.'), 'warning');
                            editor.focus();
                            return;
                        }
                    } else if (field === 'estimatedHours' || field === 'budgetHours') {
                        value = parseTableHoursInput(value);
                        if (value === null) {
                            showToast(t('table.inlineInvalidHours', english ? 'Enter a valid duration, for example 1d 2h.' : 'Bitte eine gültige Dauer eingeben, z. B. 1d 2h.'), 'warning');
                            editor.focus();
                            return;
                        }
                    } else if (field === 'tags') {
                        value = [...new Set(value.split(',').map(tag => tag.trim()).filter(Boolean))];
                    } else if (field === 'status' || field === 'project' || field === 'deliverable') {
                        value = editor.value === '' ? null : choices[Number(editor.value)];
                        if (!value) { restore(); return; }
                    }
                    if (!document.getElementById('task-details-panel').classList.contains('hidden')) {
                        showToast(t('tableBulk.closeEditor', 'Bitte zuerst den Task-Editor schließen, um ungespeicherte Änderungen zu schützen.'), 'warning');
                        return;
                    }
                    save.disabled = cancel.disabled = editor.disabled = true;
                    tableInlineBusy = true;
                    const userId = tableUserId();
                    const projectId = activeProjectBoardId;
                    try {
                        const current = normalizeTaskFromAPI(await window.TaskAPI.getTask(task.id));
                        if (!cell.isConnected || window.viewTabs?.current() !== 'table' ||
                            tableUserId() !== userId || activeProjectBoardId !== projectId ||
                            !document.getElementById('task-details-panel').classList.contains('hidden'))
                            throw new Error(t('tableBulk.contextChanged', 'Auswahl oder Ansicht wurde geändert; nicht bearbeitet.'));
                        const originalValue = field === 'status' ? [task.projectId, task.projectBoardColumnId, task.column, task.subColumn]
                            : field === 'project' || field === 'deliverable' ? task.deliverableId : task[field];
                        const currentValue = field === 'status' ? [current.projectId, current.projectBoardColumnId, current.column, current.subColumn]
                            : field === 'project' || field === 'deliverable' ? current.deliverableId : current[field];
                        const originalFieldValue = field === 'owner' ? task.assigneeId || null : originalValue;
                        const currentFieldValue = field === 'owner' ? current.assigneeId || null : currentValue;
                        if (JSON.stringify(originalFieldValue) !== JSON.stringify(currentFieldValue))
                            throw new Error(t('table.inlineConflict', english
                                ? 'This field changed elsewhere. Reload and try again.'
                                : 'Dieses Feld wurde inzwischen geändert. Bitte neu laden und erneut versuchen.'));
                        const unchanged = field === 'status'
                            ? (isProject
                                ? current.projectBoardColumnId === value.projectColumnId && (!value.subColumn || current.subColumn === value.subColumn)
                                : current.column === value.column && current.subColumn === value.subColumn)
                            : field === 'project' || field === 'deliverable' ? current.deliverableId === value.deliverableId
                            : field === 'estimatedHours' || field === 'budgetHours' ? (current[field] || 0) === value
                            : field === 'billingType' ? (current.billingType || '') === value
                            : field === 'owner' ? (current.assigneeId || null) === (value || null)
                            : JSON.stringify(current[field]) === JSON.stringify(value);
                        if (unchanged) {
                            restore();
                            editFocus();
                            return;
                        }
                        if (field === 'status') {
                            if (isProject && current.projectId !== value.projectId)
                                throw new Error(t('tableBulk.contextChanged', 'Auswahl oder Ansicht wurde geändert; nicht bearbeitet.'));
                            const index = tasks.findIndex(item => item.id === task.id);
                            if (index < 0) throw new Error(t('hierarchy.taskNotFound', 'Task konnte im Kanban nicht gefunden werden.'));
                            tasks[index] = current;
                            if (!validateWorkflowMove(task.id, value.column, value.subColumn, value.projectColumnId,
                                value.subColumn, isProject ? value.projectId : '', value.projectBoard))
                                throw new Error(t('tableBulk.invalidStatus', 'Status ist für diesen Task-Typ nicht zulässig.'));
                            if (isProject)
                                await window.ProjectBoardAPI.moveTask(value.projectId, task.id, value.projectColumnId, null, value.subColumn);
                            else
                                await window.TaskAPI.moveTask(task.id, value.column, value.subColumn, null);
                        } else {
                            if (field === 'taskType' && !typeAllows(current, value, current.projectBoardColumnId))
                                throw new Error(t('tableBulk.invalidType', 'Der Task-Typ ist für den aktuellen Status nicht zulässig.'));
                            if (field === 'tags' && value.some(tag => !current.tags.includes(tag) && !Object.hasOwn(projectTags(current.projectId), tag)))
                                throw new Error(t('projectBoard.tagUnavailable', document.documentElement.lang === 'en' ? 'The tag is not available in this project.' : 'Der Tag ist in diesem Projekt nicht verfügbar.'));
                            const update = field === 'project' || field === 'deliverable'
                                ? { deliverableId: value.deliverableId }
                                : field === 'owner' ? { assigneeId: value || null } : { [field]: value };
                            await window.TaskAPI.updateTask(task.id, update);
                        }
                        editingCell = null;
                        tableInlineDraft = null;
                        await loadTasksFromCloud();
                    } catch (error) {
                        console.error('Inline task update failed:', error);
                        showToast(t('table.inlineSaveFailed', english
                            ? 'Could not save: {error}' : 'Speichern fehlgeschlagen: {error}', { error: error.message }), 'error');
                        save.disabled = cancel.disabled = editor.disabled = false;
                    } finally {
                        tableInlineBusy = false;
                    }
                });
            }

            const table = document.createElement('table');
            table.className = 'task-table';
            const thead = document.createElement('thead');
            const headingRow = document.createElement('tr');
            const headers = [];
            const selectHeading = document.createElement('th');
            selectHeading.className = 'task-table-select';
            const selectAll = document.createElement('input');
            selectAll.type = 'checkbox';
            selectAll.setAttribute('aria-label', t('tableBulk.selectAll', 'Alle gefilterten Aufgaben auswählen'));
            selectHeading.append(selectAll);
            headingRow.append(selectHeading);
            for (const column of tableColumns) {
                const th = document.createElement('th');
                th.scope = 'col';
                const sortButton = document.createElement('button');
                sortButton.type = 'button';
                sortButton.className = 'task-table-sort';
                sortButton.setAttribute('aria-label', t('table.sortBy', 'Sortieren nach {column}', { column: column.label }));
                const title = document.createElement('span');
                title.textContent = column.label;
                const icon = document.createElement('i');
                icon.setAttribute('aria-hidden', 'true');
                sortButton.append(title, icon);
                sortButton.addEventListener('click', () => {
                    tableSort = {
                        key: column.key,
                        direction: tableSort?.key === column.key && tableSort.direction === 'asc' ? 'desc' : 'asc'
                    };
                    updateSortHeaders();
                    renderRows();
                });
                const filter = document.createElement('input');
                filter.type = 'search';
                filter.className = 'task-table-filter';
                filter.value = tableFilters[column.key] || '';
                filter.placeholder = t('table.filterPlaceholder', 'Suchen …');
                filter.setAttribute('aria-label', t('table.filterColumn', 'In {column} suchen', { column: column.label }));
                function applyFilter() {
                    tableFilters[column.key] = filter.value;
                    renderRows();
                }
                filter.addEventListener('input', event => { if (!event.isComposing) applyFilter(); });
                filter.addEventListener('compositionend', applyFilter);
                th.append(sortButton, filter);
                headingRow.append(th);
                headers.push({ th, icon, key: column.key });
            }
            thead.append(headingRow);
            table.append(thead);

            function updateSortHeaders() {
                for (const header of headers) {
                    const active = tableSort?.key === header.key;
                    header.th.setAttribute('aria-sort', active
                        ? (tableSort.direction === 'asc' ? 'ascending' : 'descending') : 'none');
                    header.icon.className = active
                        ? `fa-solid fa-sort-${tableSort.direction === 'asc' ? 'up' : 'down'}`
                        : 'fa-solid fa-sort';
                }
            }
            const empty = document.createElement('p');
            empty.className = 'p-6 text-sm text-slate-500 dark:text-slate-400';
            empty.setAttribute('role', 'status');
            function renderRows(focusGroupKey = null) {
                if (tableInlineDraft && table.contains(tableInlineDraft.cell)) {
                    if (tableInlineDraft.editor.value !== tableInlineDraft.initial)
                        showToast(t('table.inlineDiscarded', document.documentElement.lang === 'en'
                            ? 'The unsaved table edit was discarded.' : 'Die ungespeicherte Tabellenänderung wurde verworfen.'), 'warning');
                    tableInlineDraft = null;
                }
                editingCell = null;
                table.querySelectorAll('tbody').forEach(body => body.remove());
                const visibleTasks = filterTasksForTable(filteredTasks, tableFilters, getValues);
                const visibleIds = new Set(visibleTasks.map(task => task.id));
                for (const id of selectedTableTasks) {
                    if (!visibleIds.has(id)) selectedTableTasks.delete(id);
                }
                const groupChecks = [];
                const rowChecks = [];
                function updateSelectionChecks() {
                    const count = visibleTasks.filter(task => selectedTableTasks.has(task.id)).length;
                    selectAll.checked = count > 0 && count === visibleTasks.length;
                    selectAll.indeterminate = count > 0 && count < visibleTasks.length;
                    selectAll.disabled = !visibleTasks.length || tableBulkBusy || taskDataStatus !== 'ready';
                    for (const { checkbox, tasks: groupTasks } of groupChecks) {
                        const selected = groupTasks.filter(task => selectedTableTasks.has(task.id)).length;
                        checkbox.checked = selected === groupTasks.length;
                        checkbox.indeterminate = selected > 0 && selected < groupTasks.length;
                    }
                    for (const { checkbox, row, id } of rowChecks) {
                        checkbox.checked = selectedTableTasks.has(id);
                        row.classList.toggle('is-selected', checkbox.checked);
                    }
                    renderTableBulkToolbar();
                }
                selectAll.onchange = () => {
                    for (const task of visibleTasks) {
                        if (selectAll.checked) selectedTableTasks.add(task.id);
                        else selectedTableTasks.delete(task.id);
                    }
                    updateSelectionChecks();
                };
                const groups = groupTasksForTable(visibleTasks, columns, isProject, getColLabel,
                    t('table.unassigned', 'Nicht zugeordnet'), tableGrouping.value, getTaskAssigneeLabel);
                const exportGroups = [];
                let focusToggle = null;
                empty.hidden = visibleTasks.length > 0;
                empty.textContent = filteredTasks.length
                    ? t('table.noMatches', 'Keine Aufgaben entsprechen den Spaltenfiltern.')
                    : t('board.noTasks', 'Keine Aufgaben');
                for (const group of groups) {
                    const body = document.createElement('tbody');
                    const groupKey = JSON.stringify([activeProjectBoardId || 'master', tableGrouping.value, group.key]);
                    const collapsed = tableGrouping.value !== 'none' && collapsedTableGroups.has(groupKey);
                    function addGroupHeading(item, key, subgroup, hidden) {
                        const groupRow = document.createElement('tr');
                        groupRow.className = subgroup ? 'task-table-group task-table-subgroup' : 'task-table-group';
                        groupRow.hidden = hidden;
                        const groupHeading = document.createElement('th');
                        groupHeading.colSpan = tableColumns.length + 1;
                        groupHeading.scope = 'rowgroup';
                        const groupSelect = document.createElement('input');
                        groupSelect.type = 'checkbox';
                        groupSelect.className = 'task-table-group-select';
                        groupSelect.disabled = tableBulkBusy || taskDataStatus !== 'ready';
                        groupSelect.setAttribute('aria-label', t('tableBulk.selectGroup', 'Gruppe {group} auswählen', { group: item.label }));
                        groupSelect.addEventListener('change', () => {
                            for (const task of item.tasks) {
                                if (groupSelect.checked) selectedTableTasks.add(task.id);
                                else selectedTableTasks.delete(task.id);
                            }
                            updateSelectionChecks();
                        });
                        groupChecks.push({ checkbox: groupSelect, tasks: item.tasks });
                        const toggle = document.createElement('button');
                        toggle.type = 'button';
                        toggle.dataset.tableGroupKey = key;
                        const itemCollapsed = collapsedTableGroups.has(key);
                        toggle.setAttribute('aria-expanded', String(!itemCollapsed));
                        const icon = document.createElement('i');
                        icon.className = `fa-solid fa-chevron-${itemCollapsed ? 'right' : 'down'}`;
                        icon.setAttribute('aria-hidden', 'true');
                        const label = document.createElement('span');
                        label.className = 'task-table-status';
                        label.textContent = item.label;
                        const count = document.createElement('span');
                        count.className = 'task-table-count';
                        count.textContent = String(item.tasks.length);
                        toggle.append(icon, label, count);
                        toggle.addEventListener('click', () => {
                            if (collapsedTableGroups.has(key)) collapsedTableGroups.delete(key);
                            else collapsedTableGroups.add(key);
                            renderRows(key);
                        });
                        if (key === focusGroupKey) focusToggle = toggle;
                        groupHeading.append(groupSelect, toggle);
                        groupRow.append(groupHeading);
                        body.append(groupRow);
                    }
                    if (tableGrouping.value !== 'none') addGroupHeading(group, groupKey, false, false);
                    const compareDefault = (a, b) => {
                        if (isProject) {
                            const aOrder = typeof a.projectBoardSortOrder === 'number' ? a.projectBoardSortOrder : Infinity;
                            const bOrder = typeof b.projectBoardSortOrder === 'number' ? b.projectBoardSortOrder : Infinity;
                            return aOrder - bOrder || sortTasksByPriority(a, b);
                        }
                        return sortTasksByPriority(a, b);
                    };
                    const hasSubgroups = tableGrouping.value !== 'none' && tableSubgrouping.value !== 'none';
                    const subgroups = hasSubgroups
                        ? groupTasksForTable(group.tasks, columns, isProject, getColLabel,
                            t('table.unassigned', 'Nicht zugeordnet'), tableSubgrouping.value, getTaskAssigneeLabel)
                        : [group];
                    for (const subgroup of subgroups) {
                        const subgroupKey = JSON.stringify([activeProjectBoardId || 'master', tableGrouping.value,
                            group.key, tableSubgrouping.value, subgroup.key]);
                        if (hasSubgroups) addGroupHeading(subgroup, subgroupKey, true, collapsed);
                        subgroup.tasks.sort((a, b) => compareTasksForTable(a, b, tableSort, getValues, compareDefault));
                        exportGroups.push(subgroup);
                        for (const task of subgroup.tasks) {
                            const values = getValues(task);
                            const row = document.createElement('tr');
                            row.className = hasSubgroups ? 'task-table-row task-table-row-subgroup' : 'task-table-row';
                            row.dataset.taskId = task.id;
                            row.hidden = collapsed || (hasSubgroups && collapsedTableGroups.has(subgroupKey));
                            const selectionCell = document.createElement('td');
                            selectionCell.className = 'task-table-select';
                            const checkbox = document.createElement('input');
                            checkbox.type = 'checkbox';
                            checkbox.disabled = tableBulkBusy || taskDataStatus !== 'ready';
                            checkbox.setAttribute('aria-label', t('tableBulk.selectTask', 'Task {task} auswählen', { task: values.taskNumber === '—' ? values.title : values.taskNumber }));
                            checkbox.addEventListener('change', () => {
                                if (checkbox.checked) selectedTableTasks.add(task.id);
                                else selectedTableTasks.delete(task.id);
                                updateSelectionChecks();
                            });
                            rowChecks.push({ checkbox, row, id: task.id });
                            selectionCell.append(checkbox);
                            row.append(selectionCell);
                            const taskNumber = document.createElement('td');
                            taskNumber.textContent = values.taskNumber;
                            row.append(taskNumber);
                            const title = document.createElement('td');
                            const titleContent = document.createElement('div');
                            titleContent.className = 'task-table-title-content';
                            const open = document.createElement('button');
                            open.type = 'button';
                            open.className = 'task-table-title';
                            open.textContent = values.title;
                            open.addEventListener('click', () => window.selectTask(task.id));
                            titleContent.append(open);
                            titleContent.append(createTaskActionsButton(task.id,
                                () => startEdit(titleContent, task, 'title', tableColumns[1].label)));
                            title.append(titleContent);
                            row.append(title);
                            for (const field of ['owner', 'status', 'taskType', 'project', 'deliverable', 'tags', 'estimatedHours', 'budgetHours', 'billingType']) {
                                const cell = document.createElement('td');
                                editableCell(cell, task, field, values[field], tableColumns.find(column => column.key === field).label);
                                row.append(cell);
                            }
                            for (const field of ['createdBy', 'createdAt']) {
                                const cell = document.createElement('td');
                                cell.textContent = values[field];
                                row.append(cell);
                            }
                            body.append(row);
                        }
                    }
                    table.append(body);
                }
                const exportRows = tableExportRows(exportGroups, tableColumns, getValues);
                tableExportRowCount = exportRows.length;
                exportButton.disabled = tableExportBusy || tableBulkBusy || taskDataStatus !== 'ready' || !tableExportRowCount;
                exportButton.onclick = () => exportTaskTable(tableColumns.map(column => column.label), exportRows);
                updateSelectionChecks();
                if (focusToggle) focusToggle.focus();
            }
            updateSortHeaders();
            root.append(table, empty);
            renderRows();
        }

        function buildSwimlaneRows(activeTasks, boardTasks) {
            return groupSwimlaneRows(activeTasks, boardTasks, groupPrimary.value, groupSecondary.value, collapsedSwimlanes,
                swimlaneGroupKey, (task, group, key) => group === 'owner'
                    ? getTaskAssigneeLabel(task || { assigneeId: key })
                    : key ?? '');
        }

        function swimlaneGroupKey(task, group) {
            return group === 'owner' ? task.assigneeId || '' : task[group];
        }

        function renderProjectBoard(projectTasks) {
            const container = document.getElementById('board-container');
            const grid = document.createElement('div');
            grid.className = 'project-board-grid p-3';
            const boardTasks = tasks.filter(task => task.projectId === activeProjectBoardId);
            const rows = buildSwimlaneRows(projectTasks, boardTasks);
            const ungrouped = groupPrimary.value === 'NONE';
            grid.style.gridTemplateRows = [
                'max-content',
                ...rows.map(row => row.type === 'lane' ? (ungrouped ? 'minmax(160px, 1fr)' : 'minmax(160px, max-content)') : 'max-content'),
                ...(ungrouped ? [] : ['minmax(0, 1fr)'])
            ].join(' ');
            const columns = [...activeProjectBoard.columns].sort((a, b) => a.sortOrder - b.sortOrder);
            grid.style.gridTemplateColumns = columns.map(column =>
                collapsedProjectBoardColumns.has(column.id) ? '48px' : 'minmax(250px, 1fr)').join(' ');
            if (!columns.length) {
                const empty = document.createElement('p');
                empty.className = 'text-sm text-slate-500';
                empty.textContent = t('projectBoard.noColumns', 'Dieses Projekt hat noch keine Spalten.');
                container.appendChild(empty);
                return;
            }

            columns.forEach((column, columnIndex) => {
                const columnPanel = document.createElement('section');
                columnPanel.className = 'board-column-panel project-board-column';
                columnPanel.style.gridColumn = String(columnIndex + 1);
                columnPanel.dataset.projectBoardColumn = column.id;
                const collapsed = collapsedProjectBoardColumns.has(column.id);
                columnPanel.classList.toggle('is-collapsed', collapsed);
                const toggle = document.createElement('button');
                toggle.type = 'button';
                toggle.className = 'board-column-toggle';
                toggle.setAttribute('aria-expanded', String(!collapsed));
                toggle.setAttribute('aria-label', t('board.column', 'Spalte {column}', { column: column.name }));
                toggle.title = t('board.toggleColumn', 'Spalte auf- oder zuklappen');
                toggle.innerHTML = `<i class="fa-solid fa-chevron-right board-column-chevron" aria-hidden="true"></i><span class="board-column-toggle-label">${escapeHtml(column.name)}</span><span class="board-column-toggle-count"></span>`;
                toggle.addEventListener('click', () =>
                    setProjectBoardColumnCollapsed(column.id, !collapsedProjectBoardColumns.has(column.id)));

                const columnBody = document.createElement('div');
                columnBody.className = 'board-column-body project-board-column-body';
                columnBody.hidden = collapsed;
                const header = document.createElement('div');
                header.className = 'board-column-header flex items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-700';
                header.style.gridRow = '1';
                const title = document.createElement('div');
                title.className = 'min-w-0';
                const name = document.createElement('h2');
                name.className = 'text-xs font-bold uppercase tracking-wide text-slate-700 dark:text-slate-200 truncate';
                name.textContent = column.name;
                const mapping = document.createElement('p');
                mapping.className = 'text-[10px] text-slate-500 dark:text-slate-400 mt-1';
                const masterColumn = activeProjectBoard.masterColumns.find(item => item.name === column.masterColumnName);
                mapping.textContent = t('projectBoard.mapsTo', 'Zuordnung: {column}', {
                    column: masterColumn?.label || column.masterColumnName
                });
                title.append(name, mapping);
                const laneTasks = projectTasks
                    .filter(task => task.projectBoardColumnId === column.id)
                    .sort((a, b) => {
                        const aOrder = typeof a.projectBoardSortOrder === 'number' ? a.projectBoardSortOrder : Number.POSITIVE_INFINITY;
                        const bOrder = typeof b.projectBoardSortOrder === 'number' ? b.projectBoardSortOrder : Number.POSITIVE_INFINITY;
                        return aOrder - bOrder || sortTasksByPriority(a, b);
                    });
                let count;
                let singleLaneOverWip = false;
                if (column.showSubLanes) {
                    count = document.createElement('span');
                    count.className = 'shrink-0 rounded-full bg-slate-200 dark:bg-slate-800 px-2 py-1 text-[10px] text-slate-600 dark:text-slate-300';
                    count.textContent = String(laneTasks.length);
                } else {
                    const wipCount = getProjectWipTaskCount(activeProjectBoardId, column.id);
                    const wipLimit = createProjectWipLimitButton(column, null, wipCount);
                    count = wipLimit.button;
                    singleLaneOverWip = wipLimit.isOverWip;
                    count.classList.add('shrink-0');
                }
                toggle.querySelector('.board-column-toggle-count').textContent = String(laneTasks.length);
                const add = document.createElement('button');
                add.type = 'button';
                add.className = 'text-blue-600 hover:text-blue-500 dark:text-blue-400 px-1';
                add.setAttribute('aria-label', t('projectBoard.addTaskToColumn', 'Task zu {column} hinzufügen', { column: column.name }));
                add.title = add.getAttribute('aria-label');
                add.innerHTML = '<i class="fa-solid fa-plus" aria-hidden="true"></i>';
                add.addEventListener('click', () =>
                    window.openAddTaskModal(column.masterColumnName, '', column.id));
                header.append(title, count, add);
                columnBody.append(header);

                rows.forEach((row, rowIndex) => {
                    if (row.type === 'group') {
                        const groupHeader = createSwimlaneHeader(row, column.id, true);
                        groupHeader.style.gridRow = String(rowIndex + 2);
                        columnBody.append(groupHeader);
                        return;
                    }
                    const rowTaskIds = new Set(row.tasks.map(task => task.id));
                    const rowLaneTasks = laneTasks.filter(task => rowTaskIds.has(task.id));
                    if (column.showSubLanes) {
                        const lanes = document.createElement('div');
                        lanes.className = 'board-lane grid grid-cols-2 gap-2 p-2 flex-1 min-h-0';
                        lanes.style.gridRow = String(rowIndex + 2);
                        ['Doing', 'Done'].forEach(subColumn => {
                            const subColumnTasks = rowLaneTasks.filter(task => task.subColumn === subColumn);
                            const dropzone = document.createElement('div');
                            dropzone.className = 'board-subcolumn border rounded-xl p-2 flex flex-col gap-2 min-h-[140px] transition-all';
                            dropzone.dataset.main = column.masterColumnName;
                            dropzone.dataset.sub = subColumn;
                            dropzone.dataset.projectBoardColumnId = column.id;
                            dropzone.dataset.subColumnName = subColumn;
                            dropzone.addEventListener('dragover', handleDragOver);
                            dropzone.addEventListener('dragleave', handleDragLeave);
                            dropzone.addEventListener('drop', event => handleDrop(event, column.masterColumnName, subColumn));

                            const subColumnHeader = document.createElement('div');
                            subColumnHeader.className = 'flex items-center justify-between gap-2 text-[10px] pb-1 border-b border-slate-200 dark:border-slate-800';
                            const badge = document.createElement('span');
                            badge.className = subColumn === 'Doing'
                                ? 'px-1.5 py-0.5 rounded border font-semibold bg-amber-500 text-white border-amber-600 dark:bg-amber-500/10 dark:text-amber-400 dark:border-amber-500/20'
                                : 'px-1.5 py-0.5 rounded border font-semibold bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-400 dark:border-emerald-500/20';
                            badge.textContent = t(subColumn === 'Doing' ? 'board.doing' : 'board.done', subColumn);
                            const wipCount = getProjectWipTaskCount(activeProjectBoardId, column.id, subColumn);
                            const wipLimit = createProjectWipLimitButton(column, subColumn, wipCount);
                            if (wipLimit.isOverWip) {
                                dropzone.className += ' is-over-wip border-red-500/50 bg-red-50/50 dark:bg-red-950/10 shadow-lg shadow-red-950/20';
                            }
                            subColumnHeader.append(badge, wipLimit.button);
                            dropzone.append(subColumnHeader);
                            subColumnTasks.forEach(task => dropzone.appendChild(createCard(task)));
                            lanes.appendChild(dropzone);
                        });
                        columnBody.append(lanes);
                    } else {
                        const dropzone = document.createElement('div');
                        dropzone.className = 'board-subcolumn flex-1 p-3 flex flex-col gap-2 min-h-[140px]';
                        dropzone.style.gridRow = String(rowIndex + 2);
                        if (singleLaneOverWip) {
                            dropzone.className += ' is-over-wip border-red-500/50 bg-red-50/50 dark:bg-red-950/10 shadow-lg shadow-red-950/20';
                        }
                        dropzone.dataset.main = column.masterColumnName;
                        dropzone.dataset.sub = column.id;
                        dropzone.dataset.projectBoardColumnId = column.id;
                        dropzone.addEventListener('dragover', handleDragOver);
                        dropzone.addEventListener('dragleave', handleDragLeave);
                        dropzone.addEventListener('drop', event => handleDrop(event, column.masterColumnName, column.id));
                        rowLaneTasks.forEach(task => dropzone.appendChild(createCard(task)));
                        columnBody.appendChild(dropzone);
                    }
                });

                columnPanel.append(toggle, columnBody);
                grid.appendChild(columnPanel);
            });
            container.appendChild(grid);
        }

        function boardGridColumns() {
            return boardColumns.map(col => collapsedBoardColumns.has(col) ? "48px" : "minmax(250px, 1fr)").join(" ");
        }

        function updateBoardContainerFlex() {
            const container = document.getElementById('board-container');
            if (activeProjectBoardId || window.viewTabs?.current() === 'list') {
                container.style.flexGrow = '1';
                container.style.flexBasis = '0';
                return;
            }
            container.style.flexGrow = boardColumns.length - collapsedBoardColumns.size;
            container.style.flexBasis = `calc(${collapsedBoardColumns.size * 48}px + var(--board-grid-gaps))`;
        }

        function setBoardColumnCollapsed(column, collapsed) {
            if (collapsed) collapsedBoardColumns.add(column);
            else collapsedBoardColumns.delete(column);

            updateBoardContainerFlex();
            document.querySelectorAll('.board-grid').forEach(grid => {
                grid.style.setProperty('--board-columns', boardGridColumns());
            });
            document.querySelectorAll('[data-board-column]').forEach(panel => {
                if (panel.dataset.boardColumn !== column) return;
                panel.classList.toggle('is-collapsed', collapsed);
                panel.querySelector('.board-column-toggle').setAttribute('aria-expanded', String(!collapsed));
                panel.querySelector('.board-column-body').hidden = collapsed;
            });
        }

        function setProjectBoardColumnCollapsed(columnId, collapsed) {
            if (collapsed) collapsedProjectBoardColumns.add(columnId);
            else collapsedProjectBoardColumns.delete(columnId);

            const columns = [...activeProjectBoard.columns].sort((a, b) => a.sortOrder - b.sortOrder);
            const grid = document.querySelector('.project-board-grid');
            if (grid)
                grid.style.gridTemplateColumns = columns.map(column =>
                    collapsedProjectBoardColumns.has(column.id) ? '48px' : 'minmax(250px, 1fr)').join(' ');
            const panel = [...document.querySelectorAll('.project-board-column')]
                .find(item => item.dataset.projectBoardColumn === columnId);
            if (!panel) return;
            panel.classList.toggle('is-collapsed', collapsed);
            panel.querySelector('.board-column-toggle').setAttribute('aria-expanded', String(!collapsed));
            panel.querySelector('.board-column-body').hidden = collapsed;
        }

        function createSwimlaneHeader(row, column, projectBoard = false) {
            const button = document.createElement('button');
            const collapsed = collapsedSwimlanes.has(row.id);
            button.type = 'button';
            button.className = `board-swimlane-header text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800 ${row.level === 2 ? 'is-secondary' : ''}`;
            button.dataset.swimlaneId = row.id;
            button.setAttribute('aria-expanded', String(!collapsed));
            button.addEventListener('click', () => {
                window.toggleSwimlane(row.id);
                const panel = [...document.querySelectorAll(projectBoard ? '[data-project-board-column]' : '[data-board-column]')]
                    .find(item => (projectBoard ? item.dataset.projectBoardColumn : item.dataset.boardColumn) === column);
                const replacement = [...(panel?.querySelectorAll('.board-swimlane-header') || [])]
                    .find(header => header.dataset.swimlaneId === row.id);
                replacement?.focus({ preventScroll: true });
            });

            const icon = document.createElement('i');
            icon.className = `fa-solid ${collapsed ? 'fa-chevron-right' : 'fa-chevron-down'} text-[10px]`;
            icon.setAttribute('aria-hidden', 'true');
            const label = document.createElement('span');
            label.className = 'board-swimlane-label';
            const groupLabels = { customer: ['board.customer', 'Kunde'], taskType: ['board.taskType', 'Task Typ'], owner: ['board.owner', 'Zugewiesen an'] };
            const groupLabel = groupLabels[row.group] ? t(...groupLabels[row.group]) : row.group;
            label.textContent = `${groupLabel.toUpperCase()}: ${row.value}`;
            const count = document.createElement('span');
            count.className = 'text-[10px] text-slate-500';
            count.textContent = t('board.taskCount', '({count} Tasks)', {
                count: row.tasks.filter(task => (projectBoard ? task.projectBoardColumnId : task.column) === column).length
            });
            button.append(icon, label, count);
            return button;
        }

        function createBoardStructure(boardTasks, rows) {
            const boardGrid = document.createElement('div');
            boardGrid.className = "board-grid";
            boardGrid.style.setProperty('--board-columns', boardGridColumns());
            const ungrouped = groupPrimary.value === 'NONE';
            boardGrid.style.gridTemplateRows = [
                'max-content',
                ...rows.map(row => row.type === 'lane' ? (ungrouped ? 'minmax(160px, 1fr)' : 'minmax(160px, max-content)') : 'max-content'),
                ...(ungrouped ? [] : ['minmax(0, 1fr)'])
            ].join(' ');

            boardColumns.forEach((col, columnIndex) => {
                const colWrapper = document.createElement('div');
                const collapsed = collapsedBoardColumns.has(col);
                colWrapper.className = "board-column-panel";
                colWrapper.style.gridColumn = String(columnIndex + 1);
                colWrapper.dataset.boardColumn = col;
                colWrapper.classList.toggle('is-collapsed', collapsed);
                
                const globalTotalCount = boardTasks.filter(t => t.column === col).length;

                const toggle = document.createElement('button');
                toggle.type = 'button';
                toggle.className = 'board-column-toggle';
                toggle.setAttribute('aria-expanded', String(!collapsed));
                toggle.setAttribute('aria-label', t('board.column', 'Spalte {column}', { column: getColLabel(col) }));
                toggle.title = t('board.toggleColumn', 'Spalte auf- oder zuklappen');
                toggle.innerHTML = `<i class="fa-solid fa-chevron-right board-column-chevron" aria-hidden="true"></i><span class="board-column-toggle-label">${escapeHtml(getColLabel(col))}</span><span class="board-column-toggle-count">${globalTotalCount}</span>`;
                toggle.addEventListener('click', () => setBoardColumnCollapsed(col, !collapsedBoardColumns.has(col)));
                toggle.addEventListener('dragenter', () => {
                    const task = getTaskById(draggedTaskId);
                    if (task && collapsedBoardColumns.has(col) && typeAllows(task, task.taskType, masterTargetId(task, col))) {
                        setBoardColumnCollapsed(col, false);
                    }
                });
                colWrapper.appendChild(toggle);

                const colBody = document.createElement('div');
                colBody.className = 'board-column-body';
                colBody.hidden = collapsed;
                const header = document.createElement('div');
                header.className = 'board-column-header flex justify-between items-center gap-2';
                header.style.gridRow = '1';
                header.innerHTML = `
                        <span class="text-xs font-bold text-slate-600 dark:text-slate-200 tracking-wide uppercase">${escapeHtml(getColLabel(col))}</span>
                        <span class="bg-slate-200 dark:bg-slate-900/80 text-[10px] text-slate-500 dark:text-slate-400 px-2.5 py-1 rounded-full border border-slate-300 dark:border-slate-800/50 font-medium">${escapeHtml(t('board.total', 'Gesamt: {count}', { count: globalTotalCount }))}</span>
                `;
                colBody.appendChild(header);

                rows.forEach((row, rowIndex) => {
                    if (row.type === 'group') {
                        const groupHeader = createSwimlaneHeader(row, col);
                        groupHeader.style.gridRow = String(rowIndex + 2);
                        colBody.appendChild(groupHeader);
                        return;
                    }

                    const subColsContainer = document.createElement('div');
                    subColsContainer.className = "board-lane grid grid-cols-2 gap-2";
                    subColsContainer.style.gridRow = String(rowIndex + 2);

                    ["Doing", "Done"].forEach(subCol => {
                        const subColBox = document.createElement('div');
                        const globalSubCount = getWipTaskCount(col, subCol);
                        const limit = wipLimits[getWipLimitKey(col, subCol)];
                        const isOverWip = (limit !== null && limit !== undefined && globalSubCount > limit);

                        let subColBaseClass = "board-subcolumn border rounded-xl p-2 flex flex-col gap-2 min-h-[140px] transition-all ";
                        subColBaseClass += isOverWip ? "is-over-wip border-red-500/50 bg-red-50/50 dark:bg-red-950/10 shadow-lg shadow-red-950/20" : "";

                        subColBox.className = subColBaseClass;
                        subColBox.setAttribute('data-main', col);
                        subColBox.setAttribute('data-sub', subCol);

                        subColBox.addEventListener('dragover', handleDragOver);
                        subColBox.addEventListener('dragleave', handleDragLeave);
                        subColBox.addEventListener('drop', (e) => handleDrop(e, col, subCol));

                        const badgeColor = subCol === "Doing"
                            ? 'bg-amber-500 text-white border-amber-600 dark:bg-amber-500/10 dark:text-amber-400 dark:border-amber-500/20'
                            : 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-400 dark:border-emerald-500/20';
                        const subColLabel = subCol === 'Doing' ? t('board.doing', 'Doing') : t('board.done', 'Done');
                        const badgeInner = `<span class="px-1.5 py-0.5 rounded border font-semibold ${badgeColor}">${escapeHtml(subColLabel)}</span>`;

                        let wipLimitPill = '';
                        if (!wipLimitsAvailable) {
                            wipLimitPill = `<span class="text-[9px] text-slate-500">${escapeHtml(t('wip.unavailable', 'WIP nicht verfügbar'))}</span>`;
                        } else if (limit !== null && limit !== undefined) {
                            const pillClass = isOverWip
                                ? 'bg-red-600 text-white border-red-700 dark:bg-red-500/20 dark:text-red-300 dark:border-red-500/40 animate-pulse cursor-pointer hover:bg-red-700 dark:hover:bg-red-500/30'
                                : 'bg-slate-200 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border-slate-300 dark:border-slate-700/50 cursor-pointer hover:bg-slate-300 dark:hover:bg-slate-700';
                            const warnIcon = isOverWip ? `<i class="fa-solid fa-triangle-exclamation mr-1 text-white dark:text-red-400"></i>` : '';
                            wipLimitPill = `<button type="button" data-global-wip-edit="${subCol}" class="px-1.5 py-0.5 rounded border text-[9px] font-bold ${pillClass}" title="${escapeHtml(t('board.changeWip', 'Klicken, um WIP Limit anzupassen'))}" aria-label="${escapeHtml(t('board.changeWip', 'Klicken, um WIP Limit anzupassen'))}: ${escapeHtml(getColLabel(col))} (${escapeHtml(subColLabel)})">${warnIcon}${globalSubCount}/${escapeHtml(limit)} WIP</button>`;
                        } else {
                            wipLimitPill = `<button type="button" data-global-wip-edit="${subCol}" class="bg-slate-200 dark:bg-slate-800 text-[9px] text-slate-500 hover:text-slate-600 dark:hover:text-slate-300 px-1.5 py-0.5 rounded border border-slate-300 dark:border-slate-700/50 font-bold cursor-pointer hover:bg-slate-300 dark:hover:bg-slate-700" title="${escapeHtml(t('board.changeWip', 'Klicken, um WIP Limit anzupassen'))}" aria-label="${escapeHtml(t('board.changeWip', 'Klicken, um WIP Limit anzupassen'))}: ${escapeHtml(getColLabel(col))} (${escapeHtml(subColLabel)})">${globalSubCount} (${escapeHtml(t('board.noLimit', 'Kein Limit'))})</button>`;
                        }

                        const subColBadgeHtml = `<div class="flex items-center gap-1.5 justify-between w-full">${badgeInner} ${wipLimitPill}</div>`;
                        subColBox.innerHTML = `<div class="flex justify-between items-center text-[10px] pb-1 border-b border-slate-200 dark:border-slate-800 mb-1">${subColBadgeHtml}</div>`;
                        subColBox.querySelector('[data-global-wip-edit]')?.addEventListener('click',
                            () => window.configureWipLimit(col, subCol));

                        const targetTasks = row.tasks
                            .filter(t => t.column === col && t.subColumn === subCol)
                            .sort(sortTasksByPriority);
                        targetTasks.forEach(task => subColBox.appendChild(createCard(task)));
                        subColsContainer.appendChild(subColBox);
                    });
                    colBody.appendChild(subColsContainer);
                });

                colWrapper.appendChild(colBody);
                boardGrid.appendChild(colWrapper);
            });

            return boardGrid;
        }

        const createCard = createTaskCardRenderer({
            document,
            getTaskTypeColor,
            safeTagColor,
            escapeHtml,
            safeExternalUrl,
            t,
            getAssigneeLabel: getTaskAssigneeLabel,
            handleDragStart,
            handleDragEnd,
            selectTask: (taskId, event) => window.selectTask(taskId, event),
            createTaskActionsButton,
            getTagsConfig: projectTags
        });

        function highlightSelectedCard() {
            document.querySelectorAll('.card-selected').forEach(c => c.classList.remove('card-selected'));
            if (selectedTaskId) {
                const card = document.querySelector(`[data-task-id="${selectedTaskId}"]`);
                if (card) card.classList.add('card-selected');
            }
        }

        function getContextTasks() {
            return getBoardContextTasks(
                tasks,
                activeProjectBoardId,
                activeCustomerId,
                projectBoardOptions
            );
        }

        function getBoardFilterState() {
            return {
                selectedFilterAssignees,
                selectedFilterCreators,
                selectedFilterTypes,
                selectedFilterTags,
                showArchived: document.getElementById('filter-archived').checked
            };
        }

        function getFilteredTasks() {
            return filterBoardTasks(tasks, {
                activeProjectBoardId,
                activeCustomerId,
                projectBoardOptions
            }, getBoardFilterState());
        }

        function renderKanbanKpis(filteredTasks) {
            const root = document.getElementById('kanban-kpis');
            root.replaceChildren();

            function section(title) {
                const container = document.createElement('section');
                const heading = document.createElement('h3');
                heading.className = 'mb-3 text-base font-semibold text-slate-800 dark:text-slate-100';
                heading.textContent = title;
                container.append(heading);
                root.append(container);
                return container;
            }

            function card(title, value, description, noteText) {
                const container = document.createElement('article');
                container.className = 'rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900';
                const heading = document.createElement('h4');
                heading.className = 'text-sm font-semibold text-slate-700 dark:text-slate-200';
                heading.textContent = title;
                const number = document.createElement('p');
                number.className = 'mt-2 text-2xl font-bold text-slate-900 dark:text-slate-100';
                number.textContent = value;
                const explanation = document.createElement('p');
                explanation.className = `mt-2 text-xs text-slate-500 dark:text-slate-400${value ? ' italic' : ''}`;
                explanation.textContent = description;
                let note;
                if (noteText) {
                    note = document.createElement('p');
                    note.className = 'mt-2 text-xs text-slate-500 dark:text-slate-400';
                    note.textContent = noteText;
                }
                if (value) {
                    const header = document.createElement('div');
                    header.className = 'flex items-start justify-between gap-3';
                    const labels = document.createElement('div');
                    labels.className = 'min-w-0 flex-1';
                    labels.append(heading);
                    if (note) labels.append(note);
                    number.className = 'max-w-[50%] break-words text-right text-3xl font-bold text-slate-900 dark:text-slate-100';
                    header.append(labels, number);
                    container.append(header, explanation);
                } else {
                    container.append(heading, number, explanation);
                    if (note) container.append(note);
                }
                return container;
            }

            let status = '';
            if (!window.currentUser || taskDataStatus === 'signedOut')
                status = t('kpi.signIn', 'Bitte anmelden, um die Kennzahlen zu sehen.');
            else if (taskDataStatus === 'loading')
                status = t('kpi.loading', 'Aufgaben werden geladen …');
            else if (taskDataStatus === 'error')
                status = t('kpi.loadFailed', 'Kennzahlen nicht verfügbar: Aufgaben konnten nicht geladen werden.');
            if (status) {
                const notice = document.createElement('p');
                notice.className = 'text-sm text-slate-600 dark:text-slate-400';
                notice.setAttribute('role', 'status');
                notice.textContent = status;
                root.append(notice);
            }

            const metrics = section(t('kpi.flowMetrics', 'Flow-Kennzahlen'));
            const metricGrid = document.createElement('div');
            metricGrid.className = 'grid gap-3 sm:grid-cols-2 xl:grid-cols-4';
            const wip = filteredTasks.filter(task => task.column === 'InProgress').length;
            const historyUnavailable = filteredTasks.some(task => {
                if (!Array.isArray(task.statusHistory) || task.statusHistory.length === 0) return true;
                const latest = task.statusHistory.reduce((a, b) => a.id > b.id ? a : b);
                return normalizeColumnName(latest.columnName) !== task.column;
            });
            const data = status || historyUnavailable ? null : calculateKanbanKpis(filteredTasks);
            const days = t('kpi.days', 'Tage');
            const period = t('kpi.last30Days', 'Letzte 30 Kalendertage (UTC).');
            const meanPeriod = t('kpi.meanPeriod', 'Durchschnitt der Abschlüsse der letzten 30 Kalendertage (UTC).');
            const noCompleted = t('kpi.noCompletedData', 'Keine vollständig erfassten Abschlüsse im Zeitraum.');
            const formatDays = value => value === null ? '—' : `${value.toFixed(1)} ${days}`;
            metricGrid.append(
                card(t('kpi.wip', 'Work in Progress (WIP)'), status ? '—' : String(wip),
                    t('kpi.wipExplanation', 'Die Anzahl der Aufgaben, die sich aktuell gleichzeitig in Bearbeitung befinden. Ein hoher WIP führt oft zu Kontextwechseln und längeren Durchlaufzeiten (Little’s Law).'),
                    t('kpi.wipDescription', 'Tasks in der Spalte In Progress, einschließlich ihrer Unterspalten.')),
                card(t('kpi.cycleTime', 'Cycle Time'), data ? formatDays(data.cycle) : '—',
                    t('kpi.cycleTimeExplanation', 'Die Zeit, die eine Aufgabe benötigt, ab dem Moment, in dem aktiv daran gearbeitet wird (In Progress), bis zur Fertigstellung (Done). Sie misst die reine Arbeitsgeschwindigkeit des Teams.'), data?.cycle === null ? noCompleted : meanPeriod),
                card(t('kpi.leadTime', 'Lead Time'), data ? formatDays(data.lead) : '—',
                    t('kpi.leadTimeExplanation', 'Die gesamte Zeit von der Erstellung eines Tickets (Kundenwunsch im Backlog) bis zur Auslieferung (Done). Sie spiegelt die Wartezeit aus Kundensicht wider.'), data?.lead === null ? noCompleted : meanPeriod),
                card(t('kpi.throughput', 'Throughput'), data ? String(data.throughput) : '—',
                    t('kpi.throughputExplanation', 'Die Anzahl der abgeschlossenen Aufgaben innerhalb eines definierten Zeitraums (z. B. Tickets pro Woche). Dient als Basis für Kapazitätsprognosen.'), period)
            );
            metrics.append(metricGrid);
            if (!status && historyUnavailable) {
                const notice = document.createElement('p');
                notice.className = 'mt-3 text-xs text-amber-700 dark:text-amber-300';
                notice.setAttribute('role', 'status');
                notice.textContent = t('kpi.historyUnavailable', 'Statusverläufe fehlen für mindestens eine Aufgabe. Bitte Serverversion und Datenmigration prüfen.');
                metrics.append(notice);
            }
            const coverage = document.createElement('p');
            coverage.className = 'mt-3 text-xs text-slate-500 dark:text-slate-400';
            coverage.textContent = t('kpi.coverage', 'Auswertung nach aktuellen Filtern. Statusverläufe bestehender Aufgaben beginnen erst mit der Aktivierung; unbekannte Zeiten werden nicht geschätzt. Wiedereröffnete Aufgaben zählen bei jedem erneuten Abschluss.');
            metrics.append(coverage);

            const distribution = section(t('kpi.currentDistribution', 'Aktuelle Aufgabenverteilung'));
            const distributionNote = document.createElement('p');
            distributionNote.className = 'mb-3 text-xs text-slate-500 dark:text-slate-400';
            distributionNote.textContent = t('kpi.currentDistributionNote', 'Aktueller Stand nach Master-Board-Spalte; kein zeitlicher Verlauf.');
            distribution.append(distributionNote);
            if (!status) {
                const distributionGrid = document.createElement('div');
                distributionGrid.className = 'grid gap-3 sm:grid-cols-2 xl:grid-cols-4';
                distributionGrid.append(renderTaskDistribution(filteredTasks, t, getColLabel));
                distribution.append(distributionGrid);
            }

            const charts = section(t('kpi.flowCharts', 'Verlaufsdiagramme'));
            const chartGrid = document.createElement('div');
            chartGrid.className = 'grid gap-3 sm:grid-cols-2 xl:grid-cols-4';
            [
                ['cfd', 'kpi.cfd', 'Cumulative Flow Diagram', 'kpi.cfdExplanation', 'Zeigt die Verteilung der Aufgaben über alle Board-Spalten im Zeitverlauf. Laufend breiter werdende Bänder weisen direkt auf einen Engpass (Bottleneck) hin.'],
                ['control', 'kpi.controlChart', 'Control Chart', 'kpi.controlChartExplanation', 'Stellt die Cycle Time jeder einzelnen Aufgabe als Punkt dar. Hilft dabei, Ausreißer (ungewöhnlich lange Tasks) zu identifizieren und die Prozessstabilität zu bewerten.'],
                ['aging', 'kpi.agingWip', 'Aging WIP Chart', 'kpi.agingWipExplanation', 'Zeigt an, wie lange sich aktuell laufende Aufgaben bereits in einer Spalte befinden. Warnt proaktiv vor Aufgaben, die liegen bleiben, noch bevor sie abgeschlossen sind.'],
                ['scatter', 'kpi.scatterplot', 'Cycle Time Scatterplot', 'kpi.scatterplotExplanation', 'Ähnlich wie das Control Chart, ergänzt um Perzentil-Linien (z. B. 85 %). Damit lassen sich verlässliche Aussagen treffen (z. B. "85 % aller Aufgaben erledigen wir in unter 6 Tagen").']
            ].forEach(([kind, key, fallback, descriptionKey, description]) => {
                const chart = card(t(key, fallback), '', t(descriptionKey, description), kind === 'aging' ? '' : period);
                if (data) chart.append(renderFlowChart(kind, data, t, getColLabel, openKpiTask));
                chartGrid.append(chart);
            });
            charts.append(chartGrid);
        }

        function openKpiTask(taskId) {
            const task = getFilteredTasks().find(item => item.id === taskId);
            if (!task) {
                showToast(t('hierarchy.taskNotFound', 'Task konnte im Kanban nicht gefunden werden.'));
                return;
            }
            if (groupPrimary.value !== 'NONE') {
                const primaryId = primarySwimlaneId(groupPrimary.value, swimlaneGroupKey(task, groupPrimary.value));
                collapsedSwimlanes.delete(primaryId);
                if (groupSecondary.value !== 'NONE' && groupSecondary.value !== groupPrimary.value)
                    collapsedSwimlanes.delete(secondarySwimlaneId(
                        primaryId, groupSecondary.value, swimlaneGroupKey(task, groupSecondary.value)));
            }
            if (activeProjectBoardId) collapsedProjectBoardColumns.delete(task.projectBoardColumnId);
            else collapsedBoardColumns.delete(task.column);
            if (!window.viewTabs.show('kanban')) return;
            if (!activeProjectBoardId && task.column === 'Backlog') {
                const toggle = document.getElementById('backlog-toggle');
                if (toggle.getAttribute('aria-expanded') !== 'true') toggle.click();
            }
            window.selectTask(taskId);
            const card = [...document.querySelectorAll('#kanban-panel [data-task-id]')]
                .find(element => element.dataset.taskId === taskId);
            if (card) card.scrollIntoView({ block: 'nearest', inline: 'nearest' });
            else showToast(t('hierarchy.taskNotFound', 'Task konnte im Kanban nicht gefunden werden.'));
        }

        window.getHierarchyBoardView = () => ({
            customerId: activeCustomerId,
            projectId: activeProjectBoardId,
            matchesTask: task => matchesBoardFilters(normalizeTaskFromAPI(task), getBoardFilterState()),
            rows: tasks => {
                const normalized = tasks.map(task => ({ ...task, ...normalizeTaskFromAPI(task) }));
                return buildSwimlaneRows(normalized, normalized);
            },
            isCollapsed: id => collapsedSwimlanes.has(id)
        });

        // --- BUDGET KPIS TAB ---
        let budgetBillableOnly = false;
        let budgetRenderToken = 0;
        let hierarchyCache = null;                 // { time, data }
        const budgetTimeEntryCache = new Map();    // taskId -> { time, entries }
        const BUDGET_CACHE_TTL = 60000;

        async function fetchHierarchySnapshot() {
            if (hierarchyCache && Date.now() - hierarchyCache.time < BUDGET_CACHE_TTL) return hierarchyCache.data;
            const response = await fetch('/api/v1/hierarchy', { credentials: 'same-origin' });
            if (!response.ok) throw new Error(`Hierarchy load failed (HTTP ${response.status})`);
            const data = await response.json();
            hierarchyCache = { time: Date.now(), data };
            return data;
        }

        async function fetchBudgetTimeEntries(tasksInScope) {
            const entriesByTask = new Map();
            await Promise.all(tasksInScope.map(async task => {
                const cached = budgetTimeEntryCache.get(task.id);
                if (cached && Date.now() - cached.time < BUDGET_CACHE_TTL) {
                    entriesByTask.set(task.id, cached.entries);
                    return;
                }
                const response = await fetch(`/api/tasks/${encodeURIComponent(task.id)}/time-entries`, { credentials: 'same-origin' });
                const entries = response.ok ? (await response.json()).entries || [] : [];
                budgetTimeEntryCache.set(task.id, { time: Date.now(), entries });
                entriesByTask.set(task.id, entries);
            }));
            return entriesByTask;
        }

        async function renderBudgetKpisPanel(filteredTasks) {
            const root = document.getElementById('budget-kpis');
            if (!root) return;
            const token = ++budgetRenderToken;
            let statusText = '';
            if (!window.currentUser || taskDataStatus === 'signedOut')
                statusText = t('kpi.signIn', 'Bitte anmelden, um die Kennzahlen zu sehen.');
            else if (taskDataStatus === 'loading')
                statusText = t('kpi.loading', 'Aufgaben werden geladen …');
            else if (taskDataStatus === 'error')
                statusText = t('kpi.loadFailed', 'Kennzahlen nicht verfügbar: Aufgaben konnten nicht geladen werden.');
            const context = {
                t,
                openTask: openKpiTask,
                billableOnly: budgetBillableOnly,
                onBillableToggle: value => {
                    budgetBillableOnly = value;
                    renderBudgetKpisPanel(getFilteredTasks());
                },
                onOpenReport: null,
                statusText
            };
            if (statusText) {
                renderBudgetKpisView(root, null, context);
                return;
            }
            context.statusText = t('kpi.loading', 'Aufgaben werden geladen …');
            renderBudgetKpisView(root, null, context);
            try {
                const [hierarchy, entriesByTask] = await Promise.all([
                    fetchHierarchySnapshot(),
                    fetchBudgetTimeEntries(filteredTasks)
                ]);
                if (token !== budgetRenderToken) return;
                const model = aggregateBudgetKpis({
                    tasks: filteredTasks,
                    deliverables: hierarchy.deliverables || [],
                    entriesByTask,
                    billableOnly: budgetBillableOnly
                });
                context.statusText = '';
                context.onOpenReport = () => openBillingReportModal({
                    t,
                    currentUser: window.currentUser?.email || '',
                    hierarchy,
                    tasks: tasks.filter(task => !task.isArchived),
                    fetchEntries: fetchBudgetTimeEntries,
                    clearEntryCache: () => budgetTimeEntryCache.clear(),
                    defaults: {
                        customerId: activeCustomerId || '',
                        projectId: activeProjectBoardId || '',
                        includeNonBillable: !budgetBillableOnly
                    },
                    onLocksChanged: () => renderBudgetKpisPanel(getFilteredTasks())
                });
                renderBudgetKpisView(root, model, context);
            } catch (error) {
                console.error('Budget KPIs failed:', error);
                if (token !== budgetRenderToken) return;
                context.statusText = t('kpi.loadFailed', 'Kennzahlen nicht verfügbar: Aufgaben konnten nicht geladen werden.');
                renderBudgetKpisView(root, null, context);
            }
        }

        // --- EVENT HANDLERS & MODAL LOGIC ---
        // Note: Functions called by `onclick` are attached to `window`
        window.toggleSwimlane = function(swimlaneId) {
            if (collapsedSwimlanes.has(swimlaneId)) {
                collapsedSwimlanes.delete(swimlaneId);
            } else {
                collapsedSwimlanes.add(swimlaneId);
            }
            renderBoard();
        }

        const wipDialog = document.getElementById('wip-dialog');
        const wipInput = document.getElementById('wip-input');
        let wipTarget = null;

        window.configureWipLimit = function(col, subCol, projectColumnId = null) {
            if (!ensureAuthenticatedOrToast(t('auth.operationChangeWip', 'WIP Limits zu ändern'))) return;
            if (!wipLimitsAvailable) {
                showToast(t('wip.loadFailed', 'WIP-Limits konnten nicht geladen werden.'), 'warning');
                return;
            }
            const projectColumn = projectColumnId
                ? activeProjectBoard?.columns.find(column => column.id === projectColumnId)
                : null;
            if (projectColumnId && !projectColumn) return;
            const key = projectColumn
                ? getProjectWipLimitKey(activeProjectBoardId, projectColumn.id, subCol)
                : getWipLimitKey(col, subCol);
            const displayColumn = projectColumn?.name || getColLabel(col);
            const displaySubColumn = projectColumn && !subCol
                ? (document.documentElement.lang === 'en' ? 'All' : 'Gesamt')
                : subCol;
            wipTarget = {
                col, subCol, key, displayColumn, displaySubColumn,
                projectId: projectColumn ? activeProjectBoardId : null,
                columnId: projectColumn ? projectColumn.id : col,
                lane: projectColumn ? (subCol || 'All') : subCol
            };
            const prompt = projectColumn && !subCol
                ? (document.documentElement.lang === 'en'
                    ? 'Set the WIP limit for project column "{column}" (blank or 0 disables it):'
                    : 'WIP Limit für Projektspalte "{column}" eingeben (leer oder 0 deaktiviert es):')
                : 'Neues WIP Limit für die Subspalte "{column} ({subcolumn})" eingeben (Leer oder 0 zum Deaktivieren):';
            document.getElementById('wip-dialog-label').textContent = t(
                projectColumn && !subCol ? 'wip.projectColumnPrompt' : 'wip.prompt',
                prompt,
                { column: displayColumn, subcolumn: displaySubColumn });
            wipInput.value = wipLimits[key] ?? '';
            wipDialog.showModal();
            wipInput.focus();
            wipInput.select();
        };

        document.getElementById('wip-cancel').addEventListener('click', () => wipDialog.close());
        wipDialog.addEventListener('keydown', (event) => {
            if (event.key === 'Escape') {
                event.preventDefault();
                wipDialog.close();
            }
        });
        document.getElementById('wip-form').addEventListener('submit', async (event) => {
            event.preventDefault();
            if (!wipTarget || !ensureAuthenticatedOrToast(t('auth.operationChangeWip', 'WIP Limits zu ändern'))) return;
            const target = wipTarget;
            const { subCol, key } = target;
            const num = wipInput.valueAsNumber;
            if (wipInput.value !== '' && (!Number.isInteger(num) || num < 0)) {
                showToast(t('wip.invalid', 'Bitte eine positive ganze Zahl, 0 oder ein leeres Feld eingeben.'), 'warning');
                return;
            }
            const limit = wipInput.value === "" || num === 0 ? null : num;
            const submit = event.currentTarget.querySelector('button[type="submit"]');
            const user = window.currentUser;
            submit.disabled = true;
            try {
                await window.BoardWipLimitsAPI.updateLimit(target.projectId, target.columnId, target.lane, limit);
                if (window.currentUser !== user) return;
                ++wipLoadRevision;
                wipLimits[key] = limit;
                wipDialog.close();
                renderBoard();
            } catch (error) {
                console.error('Could not save WIP limit:', error);
                showToast(t('wip.saveFailed', 'WIP-Limit konnte nicht gespeichert werden.'), 'warning');
                return;
            } finally {
                submit.disabled = false;
            }
            if (limit === null) {
                showToast(t('wip.removed', 'WIP Limit für "{column} ({subcolumn})" wurde aufgehoben.', {
                    column: target.displayColumn,
                    subcolumn: target.displaySubColumn || subCol
                }), 'success');
            } else {
                showToast(t('wip.changed', 'WIP Limit für "{column} ({subcolumn})" auf {limit} gesetzt.', {
                    column: target.displayColumn,
                    subcolumn: target.displaySubColumn || subCol,
                    limit: num
                }), 'success');
            }
        });

        function validateWorkflowMove(taskId, targetColumn, targetSubColumn, projectBoardColumnId = null,
            projectSubColumn = null, targetProjectId = activeProjectBoardId, targetProjectBoard = activeProjectBoard) {
            const task = tasks.find(t => t.id === taskId);
            if (!task) return false;

            const targetId = targetProjectId ? projectBoardColumnId : masterTargetId(task, targetColumn);
            const boardKnown = !!projectBoardsById.get(task.projectId);
            if (!typeAllows(task, task.taskType, targetId) || (!targetId && boardKnown)) {
                showToast(t('task.invalidMove', 'Fehler: Der Typ "{type}" darf die Spalte "{column}" nicht nutzen!', { type: task.taskType, column: getColLabel(targetColumn) }));
                return false;
            }
            if (targetProjectId) {
                const projectColumn = targetProjectBoard?.columns.find(column => column.id === projectBoardColumnId);
                if (projectColumn) {
                    const targetLane = projectColumn.showSubLanes ? projectSubColumn : null;
                    const key = getProjectWipLimitKey(targetProjectId, projectColumn.id, targetLane);
                    const limit = wipLimits[key];
                    const isSameLane = task.projectBoardColumnId === projectColumn.id &&
                        (!projectColumn.showSubLanes || task.subColumn === targetLane);
                    if (limit != null && !isSameLane &&
                        getProjectWipTaskCount(targetProjectId, projectColumn.id, targetLane) >= limit) {
                        showToast(t('wip.exceeded', 'Achtung: WIP Limit für "{column} ({subcolumn})" ({limit}) wird überschritten!', {
                            column: projectColumn.name,
                            subcolumn: targetLane || (document.documentElement.lang === 'en' ? 'All' : 'Gesamt'),
                            limit
                        }), 'warning');
                    }
                }
                return true;
            }

            const limit = targetColumn === "Backlog" ? null : wipLimits[getWipLimitKey(targetColumn, targetSubColumn)];
            if ((task.column !== targetColumn || task.subColumn !== targetSubColumn) && limit != null) {
                if (getWipTaskCount(targetColumn, targetSubColumn) >= limit) {
                    showToast(t('wip.exceeded', 'Achtung: WIP Limit für "{column} ({subcolumn})" ({limit}) wird überschritten!', { column: getColLabel(targetColumn), subcolumn: targetSubColumn, limit }), 'warning');
                }
            }
            return true;
        }

        window.toggleArchiveTask = async function(taskId, shouldArchive) {
            const taskTitle = tasks.find(t => t.id === taskId)?.title || 'diesen Task';
            const actionText = shouldArchive ? 'archivieren' : 'wiederherstellen';

            if (confirm(shouldArchive
                ? t('task.confirmArchive', 'Möchten Sie "{title}" wirklich archivieren?', { title: taskTitle })
                : t('task.confirmRestore', 'Möchten Sie "{title}" wirklich wiederherstellen?', { title: taskTitle }))) {
                if (!ensureAuthenticatedOrToast(shouldArchive
                    ? t('auth.operationArchiveTasks', 'Tasks zu archivieren')
                    : t('auth.operationRestoreTasks', 'Tasks zu wiederherstellen'))) return;
                if (!closeTaskEditorForAction(taskId)) return;
                try {
                    if (shouldArchive) {
                        await window.TaskAPI.archiveTask(taskId);
                    } else {
                        await window.TaskAPI.restoreTask(taskId);
                    }
                } catch (error) {
                    console.error(`Error during task ${actionText}:`, error);
                    const errorMessage = error.message || t('common.unknownError', 'Unbekannter Fehler');
                    showToast(shouldArchive
                        ? t('task.archiveFailed', 'Task konnte nicht archiviert werden: {error}', { error: errorMessage })
                        : t('task.restoreFailed', 'Task konnte nicht wiederhergestellt werden: {error}', { error: errorMessage }));
                    return;
                }
                showToast(shouldArchive ? t('task.archived', 'Task wurde archiviert.') : t('task.restored', 'Task wurde wiederhergestellt.'), 'success');
                await loadTasksFromCloud();
                if (window.viewTabs?.current() === 'list') await window.hierarchyView.refreshTasks();
            }
        }

        window.deleteTask = async function(taskId) {
            const taskTitle = tasks.find(t => t.id === taskId)?.title || 'diesen Task';
            if (!confirm(t('task.confirmDelete', 'Möchten Sie "{title}" endgültig löschen?', { title: taskTitle }))) {
                return;
            }
            if (!closeTaskEditorForAction(taskId)) return;

            const success = await deleteTaskFromCloud(taskId);
            if (!success) return;
            showToast(t('task.deleted', 'Task wurde endgültig gelöscht.'));
            await loadTasksFromCloud();
            if (window.viewTabs?.current() === 'list') await window.hierarchyView.refreshTasks();
        }
        // Drag & Drop Handlers
        function handleDragStart(e, taskId) {
            draggedTaskId = taskId;
            e.dataTransfer.effectAllowed = "move";
            e.dataTransfer.setData('text/plain', taskId);
            e.target.classList.add('dragging-card');

            // Hide original card after drag starts so insertion positions are calculated against the real remaining list.
            setTimeout(() => {
                const cardEl = document.querySelector(`[data-task-id="${taskId}"]`);
                if (cardEl) cardEl.style.display = 'none';
            }, 0);
            
            const task = tasks.find(t => t.id === taskId);
            if (task) {
                document.querySelectorAll('[data-main]').forEach(el => {
                    const targetId = el.dataset.projectBoardColumnId || masterTargetId(task, el.dataset.main);
                    if (typeAllows(task, task.taskType, targetId) && (targetId || !projectBoardsById.has(task.projectId))) {
                        el.classList.add('column-allowed');
                    } else {
                        el.classList.add('column-disabled');
                    }
                });
            }
        }

        function handleDragEnd(e) {
            cleanupDraggingCards();
            clearDropIndicators();
            draggedTaskId = null;
        }

        function handleDragOver(e) {
            if (e.target.closest('.column-disabled')) return;
            e.preventDefault();
            const dropzone = getDropzoneFromEvent(e);
            if (!dropzone || !draggedTaskId) return;

            dropzone.classList.add('drag-over');
            const indicator = getDropIndicator();
            const beforeCard = getBeforeCardForY(dropzone, e.clientY, draggedTaskId);

            if (beforeCard) {
                dropzone.insertBefore(indicator, beforeCard);
            } else {
                dropzone.appendChild(indicator);
            }

            dragDropState = {
                mainCol: dropzone.dataset.main,
                subCol: dropzone.dataset.sub,
                projectBoardColumnId: dropzone.dataset.projectBoardColumnId || null,
                subColumnName: dropzone.dataset.subColumnName || null,
                beforeTaskId: beforeCard ? beforeCard.getAttribute('data-task-id') : null
            };
        }

        function handleDragLeave(e) {
            const dropzone = getDropzoneFromEvent(e);
            if (!dropzone) return;
            const related = e.relatedTarget;
            if (related && dropzone.contains(related)) return;

            // Ignore synthetic dragleave events fired when pointer moves over child nodes.
            const pointerX = e.clientX;
            const pointerY = e.clientY;
            const pointerElement = document.elementFromPoint(pointerX, pointerY);
            if (pointerElement && dropzone.contains(pointerElement)) return;

            dropzone.classList.remove('drag-over');

            if (dragDropState && dragDropState.mainCol === dropzone.dataset.main && dragDropState.subCol === dropzone.dataset.sub) {
                dragDropState = null;
            }

            const indicator = document.getElementById('drop-position-indicator');
            if (indicator && dropzone.contains(indicator)) {
                indicator.remove();
            }
        }

        window.handleDrop = async function(e, mainCol, subCol) {
            e.preventDefault();
            if (!draggedTaskId) return;

            const indicator = document.getElementById('drop-position-indicator');
            const indicatorDropzone = indicator?.closest('[data-main]') || null;
            const eventDropzone = getDropzoneFromEvent(e);
            const effectiveDropzone = indicatorDropzone || eventDropzone;

            if (!effectiveDropzone) {
                cleanupDraggingCards();
                clearDropIndicators();
                draggedTaskId = null;
                return;
            }

            const targetMain = effectiveDropzone?.dataset.main || dragDropState?.mainCol || mainCol;
            const targetSub = effectiveDropzone?.dataset.sub || dragDropState?.subCol || subCol;
            const projectBoardColumnId = effectiveDropzone?.dataset.projectBoardColumnId ||
                dragDropState?.projectBoardColumnId || null;
            const projectSubColumn = effectiveDropzone?.dataset.subColumnName ||
                dragDropState?.subColumnName || null;
            let beforeTaskId = getBeforeTaskIdFromIndicator(indicator);

            if (!beforeTaskId && effectiveDropzone) {
                const fallbackBeforeCard = getBeforeCardForY(effectiveDropzone, e.clientY, draggedTaskId);
                beforeTaskId = fallbackBeforeCard ? fallbackBeforeCard.getAttribute('data-task-id') : null;
            }

            const fallbackIndex = getInsertIndexFromDropzone(effectiveDropzone, draggedTaskId, beforeTaskId);
            const lane = getLaneTasks(
                targetMain, targetSub, draggedTaskId, projectBoardColumnId, projectSubColumn);
            if (beforeTaskId === null && fallbackIndex < lane.length) {
                beforeTaskId = lane[fallbackIndex]?.id || null;
            }

            cleanupDraggingCards();
            clearDropIndicators();

            if (validateWorkflowMove(
                draggedTaskId, targetMain, targetSub, projectBoardColumnId, projectSubColumn)) {
                const success = await reorderTaskAndPersist(
                    draggedTaskId, targetMain, targetSub, beforeTaskId, projectBoardColumnId, projectSubColumn);
                if (!success) {
                    draggedTaskId = null;
                    return;
                }
            }
            draggedTaskId = null;
        }

        window.manualMoveTask = async function(taskId, mainCol, subCol) {
            if (validateWorkflowMove(taskId, mainCol, subCol)) {
                await reorderTaskAndPersist(taskId, mainCol, subCol, null);
            }
        }

        window.manualMoveProjectTask = async function(taskId, projectBoardColumnId, subColumnName = null) {
            const column = activeProjectBoard?.columns.find(item => item.id === projectBoardColumnId);
            const task = getTaskById(taskId);
            if (!column || !activeProjectBoardId || task?.projectId !== activeProjectBoardId) {
                showToast(t('tableBulk.contextChanged', 'Auswahl oder Ansicht wurde geändert; nicht bearbeitet.'), 'warning');
                return;
            }
            if (validateWorkflowMove(
                taskId, column.masterColumnName, projectBoardColumnId, projectBoardColumnId, subColumnName)) {
                await reorderTaskAndPersist(
                    taskId, column.masterColumnName, projectBoardColumnId, null, projectBoardColumnId, subColumnName);
            }
        }

        function closeTaskEditorForAction(taskId) {
            if (selectedTaskId !== taskId ||
                document.getElementById('task-details-panel').classList.contains('hidden')) return true;
            const prompt = document.documentElement.lang === 'en'
                ? 'Close the task editor? Unsaved task changes will be lost.'
                : 'Task-Editor schließen? Ungespeicherte Task-Änderungen gehen verloren.';
            if (!window.confirm(prompt)) return false;
            return closeDetailsPanel() !== false;
        }

        let deepLinkPending = new URL(window.location.href).searchParams.has('item') ||
            new URL(window.location.href).searchParams.has('id');
        let restoringDeepLink = false;
        let deepLinkRestorePromise = null;

        function currentDeepLinkUrl(kind, id) {
            return deepLinkUrl(window.location.href, {
                kind, id, view: window.viewTabs?.current() || 'kanban',
                customer: activeCustomerId, project: activeProjectBoardId
            });
        }

        async function copyDeepLink(kind, id) {
            const url = currentDeepLinkUrl(kind, id);
            try {
                if (navigator.clipboard?.writeText) {
                    await navigator.clipboard.writeText(url);
                } else {
                    const input = document.createElement('textarea');
                    input.value = url;
                    input.style.position = 'fixed';
                    input.style.opacity = '0';
                    document.body.append(input);
                    let copied;
                    try {
                        input.select();
                        copied = document.execCommand('copy');
                    } finally {
                        input.remove();
                    }
                    if (!copied) throw new Error('Clipboard copy was rejected');
                }
                showToast(t('link.copied', document.documentElement.lang === 'en'
                    ? 'Link copied to clipboard.' : 'Link in die Zwischenablage kopiert.'), 'success');
            } catch (error) {
                console.error('Could not copy link:', error);
                showToast(t('link.copyFailed', document.documentElement.lang === 'en'
                    ? 'Could not copy the link. Select the item and copy the browser address.'
                    : 'Link konnte nicht kopiert werden. Element auswählen und Browseradresse kopieren.'), 'warning');
            }
        }

        window.deepLinks = {
            set(kind, id) {
                if (restoringDeepLink || deepLinkPending) return;
                window.history.replaceState(window.history.state, '', currentDeepLinkUrl(kind, id));
            },
            copy: copyDeepLink,
            restore: restoreDeepLink
        };

        const hierarchyEditor = document.getElementById('hierarchy-entity-editor');
        const hierarchyEditorHome = hierarchyEditor.parentElement;
        const hierarchySidePanel = document.createElement('aside');
        hierarchySidePanel.id = 'hierarchy-side-panel';
        hierarchySidePanel.className = 'hidden flex-none overflow-y-auto bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 p-4';
        hierarchySidePanel.style.width = 'min(450px, 100%)';
        const hierarchyActions = document.createElement('button');
        hierarchyActions.type = 'button';
        hierarchyActions.className = 'task-actions-trigger float-right';
        hierarchyActions.setAttribute('aria-haspopup', 'menu');
        hierarchyActions.setAttribute('aria-expanded', 'false');
        hierarchyActions.innerHTML = '<i class="fa-solid fa-ellipsis-vertical" aria-hidden="true"></i>';
        const updateHierarchyActionLabels = () => {
            hierarchyActions.setAttribute('aria-label', t('hierarchy.actions', document.documentElement.lang === 'en'
                ? 'More actions' : 'Weitere Aktionen'));
            hierarchyClose.setAttribute('aria-label', t('common.close', 'Schließen'));
        };
        hierarchyActions.addEventListener('click', event => {
            event.stopPropagation();
            if (taskActionsTrigger === hierarchyActions) {
                closeTaskActionsMenu();
                return;
            }
            closeTaskActionsMenu();
            const link = readDeepLink(window.location.href);
            if (!link || link.kind === 'task') {
                showToast(t('link.openFailed', document.documentElement.lang === 'en'
                    ? 'The linked item could not be opened. Check the link and your access.'
                    : 'Das verknüpfte Element konnte nicht geöffnet werden. Link und Zugriff prüfen.'), 'warning');
                return;
            }
            const menu = document.createElement('div');
            menu.className = 'task-actions-menu';
            menu.setAttribute('role', 'menu');
            const item = document.createElement('button');
            item.type = 'button';
            item.className = 'task-actions-item';
            item.setAttribute('role', 'menuitem');
            item.textContent = t('link.copy', document.documentElement.lang === 'en' ? 'Copy Link' : 'Link kopieren');
            item.addEventListener('click', () => {
                closeTaskActionsMenu();
                window.deepLinks.copy(link.kind, link.id);
            });
            menu.append(item);
            document.body.append(menu);
            taskActionsMenu = menu;
            taskActionsTrigger = hierarchyActions;
            hierarchyActions.setAttribute('aria-expanded', 'true');
            positionTaskActionsMenu();
            item.focus({ preventScroll: true });
        });
        const hierarchyClose = document.createElement('button');
        hierarchyClose.type = 'button';
        hierarchyClose.className = 'float-right text-slate-500 hover:text-slate-800 dark:hover:text-white';
        hierarchyClose.textContent = '×';
        hierarchyClose.addEventListener('click', () => {
            if (!closeHierarchyEntityPanel()) return;
            window.deepLinks.set(null, null);
        });
        hierarchySidePanel.append(hierarchyClose, hierarchyActions);
        updateHierarchyActionLabels();
        window.addEventListener('languagechange', updateHierarchyActionLabels);

        function showHierarchyEntityPanel() {
            const view = window.viewTabs.current();
            if (view !== 'kanban' && view !== 'table') return;
            document.getElementById(`${view}-panel`).append(hierarchySidePanel);
            hierarchySidePanel.append(hierarchyEditor);
            hierarchyEditor.classList.remove('hidden');
            hierarchySidePanel.classList.remove('hidden');
        }

        function closeHierarchyEntityPanel() {
            if (hierarchySidePanel.classList.contains('hidden')) return true;
            if (!window.hierarchyView.leave()) return false;
            closeTaskActionsMenu();
            hierarchyEditorHome.insertBefore(hierarchyEditor, document.getElementById('hierarchy-task-panel-slot'));
            hierarchySidePanel.classList.add('hidden');
            return true;
        }

        let preserveHierarchyOnListSwitch = false;
        window.beforeBoardViewChange = view => {
            preserveHierarchyOnListSwitch = false;
            if (hierarchySidePanel.classList.contains('hidden')) return true;
            if (view === 'dashboard') {
                if (!closeHierarchyEntityPanel()) return false;
                window.deepLinks.set(null, null);
                return true;
            }
            if (view === 'list') {
                hierarchyEditorHome.insertBefore(hierarchyEditor, document.getElementById('hierarchy-task-panel-slot'));
                hierarchySidePanel.classList.add('hidden');
                preserveHierarchyOnListSwitch = true;
            }
            return true;
        };

        function restoreDeepLink() {
            if (!deepLinkPending || !window.currentUser) return Promise.resolve();
            if (readDeepLink(window.location.href)?.kind === 'task' && taskDataStatus !== 'ready')
                return Promise.resolve();
            if (deepLinkRestorePromise) return deepLinkRestorePromise;
            deepLinkRestorePromise = (async () => {
                restoringDeepLink = true;
                try {
                    const link = readDeepLink(window.location.href);
                    if (!link) return;
                    await loadProjectBoardOptions();
                    if (link.customer && !boardCustomers.some(customer => customer.id === link.customer))
                        throw new Error('Customer context not found');
                    if (link.project && !projectBoardOptions.some(project => project.id === link.project))
                        throw new Error('Project context not found');
                    await window.selectBoardCustomer(link.customer);
                    if (!await window.selectProjectBoard(link.project))
                        throw new Error('Project board could not be loaded');
                    if (link.kind === 'task' && window.viewTabs.current() !== 'list') {
                        const task = tasks.find(item => item.id === link.id);
                        if (!task) throw new Error('Task not found');
                        document.getElementById('filter-archived').checked = !!task.isArchived;
                        renderBoard();
                        window.selectTask(link.id);
                    } else {
                        if (!await window.hierarchyView.openDeepLink(link.kind, link.id, {
                            preserveBoardContext: window.viewTabs.current() !== 'list'
                        }))
                            throw new Error('Linked item not found');
                        if (link.kind !== 'task' && window.viewTabs.current() !== 'list')
                            showHierarchyEntityPanel();
                    }
                } catch (error) {
                    console.error('Could not open deep link:', error);
                    showToast(t('link.openFailed', document.documentElement.lang === 'en'
                        ? 'The linked item could not be opened. Check the link and your access.'
                        : 'Das verknüpfte Element konnte nicht geöffnet werden. Link und Zugriff prüfen.'), 'warning');
                } finally {
                    restoringDeepLink = false;
                    deepLinkPending = false;
                }
            })().finally(() => { deepLinkRestorePromise = null; });
            return deepLinkRestorePromise;
        }

        let taskActionsMenu = null;
        let taskActionsTrigger = null;

        function closeTaskActionsMenu(restoreFocus = false) {
            if (!taskActionsMenu) return;
            taskActionsMenu.remove();
            taskActionsTrigger?.setAttribute('aria-expanded', 'false');
            if (restoreFocus && taskActionsTrigger?.isConnected) taskActionsTrigger.focus();
            taskActionsMenu = null;
            taskActionsTrigger = null;
        }

        function positionTaskActionsMenu() {
            if (!taskActionsMenu || !taskActionsTrigger) return;
            if (!taskActionsTrigger.isConnected) {
                closeTaskActionsMenu();
                return;
            }
            const triggerRect = taskActionsTrigger.getBoundingClientRect();
            const menuRect = taskActionsMenu.getBoundingClientRect();
            const left = Math.max(4, Math.min(triggerRect.right - menuRect.width, window.innerWidth - menuRect.width - 4));
            const below = triggerRect.bottom + 4;
            const top = below + menuRect.height <= window.innerHeight - 4
                ? below : Math.max(4, triggerRect.top - menuRect.height - 4);
            taskActionsMenu.style.left = `${left}px`;
            taskActionsMenu.style.top = `${top}px`;
        }

        function createTaskActionsButton(taskId, editTitle = null) {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'task-actions-trigger';
            const label = t('task.actions', document.documentElement.lang === 'en' ? 'Task actions' : 'Task-Aktionen');
            const title = getTaskById(taskId)?.title;
            button.setAttribute('aria-label', title ? `${label}: ${title}` : label);
            button.setAttribute('aria-haspopup', 'menu');
            button.setAttribute('aria-expanded', 'false');
            button.innerHTML = '<i class="fa-solid fa-ellipsis-vertical" aria-hidden="true"></i>';
            button.addEventListener('click', event => {
                event.stopPropagation();
                if (taskActionsTrigger === button) {
                    closeTaskActionsMenu();
                    return;
                }
                closeTaskActionsMenu();
                const task = getTaskById(taskId);
                if (!task) {
                    showToast(t('hierarchy.taskNotFound', 'Task konnte im Kanban nicht gefunden werden.'), 'warning');
                    return;
                }
                const menu = document.createElement('div');
                menu.className = 'task-actions-menu';
                menu.setAttribute('role', 'menu');
                const addAction = (label, action, style = '') => {
                    const item = document.createElement('button');
                    item.type = 'button';
                    item.className = `task-actions-item ${style}`;
                    item.setAttribute('role', 'menuitem');
                    item.textContent = label;
                    item.addEventListener('click', () => {
                        closeTaskActionsMenu();
                        action();
                    });
                    menu.append(item);
                };
                const separator = () => {
                    const line = document.createElement('div');
                    line.className = 'task-actions-separator';
                    menu.append(line);
                };
                if (editTitle) {
                    addAction(t('table.editTitle', document.documentElement.lang === 'en'
                        ? 'Edit title' : 'Titel bearbeiten'), editTitle);
                    separator();
                }
                if (!task.isArchived && (!activeProjectBoardId ||
                    (activeProjectBoard && task.projectId === activeProjectBoardId))) {
                    const label = document.createElement('div');
                    label.className = 'task-actions-heading';
                    label.textContent = t('task.moveTo', 'Verschieben nach:');
                    menu.append(label);
                    const allowedCols = boardColumns.filter(column => {
                        const id = masterTargetId(task, column);
                        return typeAllows(task, task.taskType, id) && (id || !projectBoardsById.has(task.projectId));
                    });
                    if (activeProjectBoardId) {
                        for (const column of activeProjectBoard.columns) {
                            if (!typeAllows(task, task.taskType, column.id)) continue;
                            if (column.showSubLanes) {
                                for (const lane of ['Doing', 'Done']) {
                                    if (column.id === task.projectBoardColumnId && lane === task.subColumn) continue;
                                    const laneLabel = t(lane === 'Doing' ? 'board.doing' : 'board.done', lane);
                                    addAction(`${column.name} (${laneLabel})`, () => window.manualMoveProjectTask(task.id, column.id, lane));
                                }
                            } else if (column.id !== task.projectBoardColumnId) {
                                addAction(column.name, () => window.manualMoveProjectTask(task.id, column.id));
                            }
                        }
                    } else {
                        if (task.column !== 'Backlog' && typeAllows(task, task.taskType, masterTargetId(task, 'Backlog')) &&
                            (masterTargetId(task, 'Backlog') || !projectBoardsById.has(task.projectId)))
                            addAction(t('board.backlog', 'Backlog'), () => window.manualMoveTask(task.id, 'Backlog', 'Backlog'));
                        for (const column of allowedCols) {
                            for (const lane of ['Doing', 'Done']) {
                                if (task.column === column && task.subColumn === lane) continue;
                                const laneLabel = t(lane === 'Doing' ? 'board.doing' : 'board.done', lane);
                                addAction(`${getColLabel(column)} (${laneLabel})`, () => window.manualMoveTask(task.id, column, lane));
                            }
                        }
                    }
                    separator();
                } else if (!task.isArchived && activeProjectBoardId) {
                    const notice = document.createElement('div');
                    notice.className = 'task-actions-heading';
                    notice.textContent = document.documentElement.lang === 'en'
                        ? "Select this task's project board to move it."
                        : 'Projektboard dieses Tasks auswählen, um ihn zu verschieben.';
                    menu.append(notice);
                    separator();
                }
                addAction(t('link.copy', document.documentElement.lang === 'en' ? 'Copy Link' : 'Link kopieren'),
                    () => window.deepLinks.copy('task', task.id));
                separator();
                addAction(task.isArchived ? t('task.restore', 'Wiederherstellen') : t('task.archive', 'Archivieren'),
                    () => window.toggleArchiveTask(task.id, !task.isArchived));
                separator();
                addAction(t('task.deletePermanently', 'Endgültig Löschen'), () => window.deleteTask(task.id), 'is-destructive');
                document.body.append(menu);
                taskActionsMenu = menu;
                taskActionsTrigger = button;
                button.setAttribute('aria-expanded', 'true');
                positionTaskActionsMenu();
                menu.addEventListener('keydown', event => {
                    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
                    event.preventDefault();
                    const items = [...menu.querySelectorAll('[role="menuitem"]')];
                    const index = items.indexOf(document.activeElement);
                    const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1
                        : (index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
                    items[next]?.focus();
                });
                menu.querySelector('[role="menuitem"]')?.focus({ preventScroll: true });
            });
            return button;
        }
        window.createTaskActionsButton = createTaskActionsButton;

        document.addEventListener('keydown', event => {
            if (event.key === 'Escape' && taskActionsMenu) {
                event.preventDefault();
                closeTaskActionsMenu(true);
            }
        });
        window.addEventListener('scroll', event => {
            if (taskActionsMenu && (!(event.target instanceof Node) || !taskActionsMenu.contains(event.target)))
                positionTaskActionsMenu();
        }, true);
        window.addEventListener('resize', positionTaskActionsMenu);

        // Form & Modal Handlers
        window.handleFormSubmit = async function(e) {
            e.preventDefault();
            if (!taskTypesAvailable) {
                showToast(t('types.loadFailed', 'Task-Typen konnten nicht geladen werden.'), 'warning');
                return;
            }
            const form = e.target;
            let taskId = form.querySelector('#modal-task-id').value;
            const isNewTask = !taskId;
            const taskData = {
                title: form.querySelector('#modal-title').value.trim(),
                taskType: form.querySelector('#modal-type').value,
                deliverableId: form.querySelector('#modal-deliverable').value,
                d365Link: form.querySelector('#modal-d365-link').value,
                timeLink: form.querySelector('#modal-time-link').value,
                description: form.querySelector('#modal-description').innerHTML,
                tags: [...selectedModalTags],
                checklists: taskChecklists.serialize(),
                estimatedHours: parseHoursInput(document.getElementById('task-estimated-hours')?.value) || 0,
                budgetHours: parseHoursInput(document.getElementById('task-budget-hours')?.value) || 0,
                billingType: document.getElementById('task-billing-type').value
            };
            if (assigneesAvailable) {
                const assigneeId = form.querySelector('#modal-assigneeId').value || null;
                const currentAssigneeId = tasks.find(task => task.id === taskId)?.assigneeId || null;
                if (isNewTask || assigneeId !== currentAssigneeId) taskData.assigneeId = assigneeId;
            }

            const refreshHierarchy = window.viewTabs?.current() === 'list';
            const selectedProjectId = form.querySelector('#modal-project').value;
            const existingTask = tasks.find(task => task.id === taskId);
            if (!Object.hasOwn(projectTypes(selectedProjectId), taskData.taskType) &&
                !(existingTask && existingTask.projectId === selectedProjectId && existingTask.taskType === taskData.taskType)) {
                showToast(t('projectBoard.typeRequired', document.documentElement.lang === 'en' ? 'Select a task type for this project.' : 'Bitte einen Task-Typ dieses Projekts auswählen.'), 'warning');
                return;
            }
            if (isNewTask) {
                if (newTaskProjectColumnId)
                    taskData.projectBoardColumnId = newTaskProjectColumnId;
                const project = taskHierarchy.projects.find(item => item.id === form.querySelector('#modal-project').value);
                if (!project?.shortKey) {
                    showToast(t('hierarchy.projectKeyRequired', 'Bitte zuerst in Kunden und Projekte ein Projektkürzel hinterlegen.'), 'warning');
                    return;
                }
                if (!newTaskProjectColumnId) {
                    try {
                        const board = await window.ProjectBoardAPI.getBoard(selectedProjectId);
                        if (board.projectId !== selectedProjectId || !Array.isArray(board.columns))
                            throw new Error('Invalid project board response');
                        projectBoardsById.set(selectedProjectId, board);
                        const targetId = masterTargetId({ projectId: selectedProjectId, taskType: taskData.taskType, column: '' }, newTaskColumn);
                        if (!targetId || !typeAllows({ projectId: selectedProjectId }, taskData.taskType, targetId)) {
                            showToast(t('tableBulk.invalidType', 'Der Task-Typ ist für den aktuellen Status nicht zulässig.'), 'warning');
                            return;
                        }
                    } catch (error) {
                        showToast(t('projectBoard.loadFailed', 'Projektboard konnte nicht geladen werden: {error}', { error: error.message }), 'warning');
                        return;
                    }
                }
            }
            if (taskId) {
                const task = tasks.find(t => t.id === taskId);
                if (task && task.projectId === selectedProjectId && task.taskType !== taskData.taskType) {
                    if (!typeAllows(task, taskData.taskType, task.projectBoardColumnId)) {
                        showToast(t('task.invalidTypeChange', 'Änderung des Typs verweigert: Die aktuelle Spalte "{column}" ist für den neuen Typ nicht zulässig!', { column: getColLabel(task.column) }));
                        return;
                    }
                }
                const success = await updateTaskInCloud(taskId, taskData);
                if (!success) return;
            } else {
                if (newTaskProjectColumnId && activeProjectBoardId) {
                    if (!typeAllows({ projectId: selectedProjectId }, taskData.taskType, newTaskProjectColumnId)) {
                        showToast(t('tableBulk.invalidType', 'Der Task-Typ ist für den aktuellen Status nicht zulässig.'), 'warning');
                        return;
                    }
                    const projectColumn = activeProjectBoard?.columns.find(column => column.id === newTaskProjectColumnId);
                    if (projectColumn) {
                        const targetLane = projectColumn.showSubLanes ? 'Doing' : null;
                        const limit = wipLimits[getProjectWipLimitKey(
                            activeProjectBoardId, projectColumn.id, targetLane)];
                        if (limit != null &&
                            getProjectWipTaskCount(activeProjectBoardId, projectColumn.id, targetLane) >= limit) {
                            showToast(t('wip.exceeded', 'Achtung: WIP Limit für "{column} ({subcolumn})" ({limit}) wird überschritten!', {
                                column: projectColumn.name,
                                subcolumn: targetLane || (document.documentElement.lang === 'en' ? 'All' : 'Gesamt'),
                                limit
                            }), 'warning');
                        }
                    }
                } else if (newTaskColumn === "ToDo" && wipLimits["ToDo"] !== null) {
                    const currentGlobalCount = getWipTaskCount("ToDo", "Doing");
                    if (currentGlobalCount >= wipLimits["ToDo"]) {
                        showToast(t('wip.newTaskExceeded', 'Achtung: WIP Limit für "To Do (Doing)" wird durch den neuen Task überschritten!'), 'warning');
                    }
                }
                taskData.column = newTaskColumn;
                taskData.isArchived = false;
                taskData.subColumn = newTaskColumn === "Backlog" ? "Backlog" : "Doing";
                taskData.order = computeNewOrder(getLaneTasks(taskData.column, taskData.subColumn), null);
                const newId = await addTaskToCloud(taskData);
                if (!newId) return;
                taskId = newId;
                taskAttachments.setPendingUploadTaskId(taskId);
                form.querySelector('#modal-task-id').value = taskId;
            }

            taskAttachments.prepareUpload(taskId);
            const uploadResult = await taskAttachments.uploadPendingTaskAttachments(taskId);
            if (!uploadResult.success) return;
            if (uploadResult.uploadedInlineImage) {
                taskData.description = form.querySelector('#modal-description').innerHTML;
                if (!await updateTaskInCloud(taskId, taskData)) return;
            }

            if (isNewTask) {
                showToast(t('task.created', 'Task {id}... wurde in {column} erstellt.', {
                    id: taskId.slice(0, 8), column: getColLabel(newTaskColumn)
                }), 'success');
            } else {
                showToast(t('task.updated', 'Task {id}... wurde aktualisiert.', { id: taskId.slice(0, 8) }), 'success');
            }
            closeAddTaskModal();
            await loadTasksFromCloud();
            if (refreshHierarchy && window.viewTabs?.current() === 'list')
                await window.hierarchyView.refreshTasks();
        }

        function renderTaskPanelHeading(taskId, title = '') {
            const heading = document.getElementById('panel-heading');
            const icon = document.createElement('i');
            icon.className = taskId ? 'fa-solid fa-pen-to-square text-blue-500' : 'fa-solid fa-square-plus text-blue-500';
            const content = document.createElement('span');
            content.className = 'min-w-0 flex-1';
            if (taskId) {
                const id = document.createElement('span');
                id.className = 'block break-all';
                id.textContent = tasks.find(task => task.id === taskId)?.taskNumber || '—';
                const taskTitle = document.createElement('span');
                taskTitle.className = 'block break-words';
                taskTitle.style.overflowWrap = 'anywhere';
                taskTitle.textContent = title;
                content.append(id, taskTitle);
            } else {
                content.textContent = newTaskColumn === 'Backlog'
                    ? t('task.createBacklog', 'Neuen Backlog-Task erstellen')
                    : t('task.create', 'Neuen Task erstellen');
            }
            heading.replaceChildren(icon, content);
        }

        function renderTaskCreationInfo(task) {
            const info = document.getElementById('task-creation-info');
            info.classList.toggle('hidden', !task);
            if (!task) return;
            const english = document.documentElement.lang === 'en';
            document.getElementById('task-created-by-label').textContent = t('task.createdBy', english ? 'Created by' : 'Erstellt von');
            document.getElementById('task-created-at-label').textContent = t('task.createdAt', english ? 'Create Date' : 'Erstellungsdatum');
            document.getElementById('task-created-by').textContent = task.createdBy || '—';
            document.getElementById('task-created-at').textContent = formatTaskCreationDate(task.createdAt);
        }

        window.openAddTaskModal = async function(column = "ToDo", deliverableId = '', projectBoardColumnId = '') {
            if (!canLeaveComment()) return;
            if (!closeHierarchyEntityPanel()) return;
            closeModalTagsDropdown();
            window.deepLinks.set(null, null);
            selectDescriptionImage(null);
            newTaskColumn = column;
            newTaskProjectColumnId = '';
            const isProjectBoardContext = !!activeProjectBoardId &&
                !!activeProjectBoard &&
                window.viewTabs?.current() !== 'list' &&
                !deliverableId;
            newTaskInheritedProjectId = isProjectBoardContext ? activeProjectBoardId : '';
            if (isProjectBoardContext) {
                const projectColumn = activeProjectBoard.columns.find(item =>
                    item.id === projectBoardColumnId ||
                    (!projectBoardColumnId && item.masterColumnName === normalizeColumnName(column))
                ) || activeProjectBoard.columns[0];
                if (projectColumn) {
                    newTaskProjectColumnId = projectColumn.id;
                    newTaskColumn = projectColumn.masterColumnName;
                }
            }
            renderTaskPanelHeading('');
            renderTaskCreationInfo(null);
            document.getElementById('task-form').reset();
            document.getElementById('task-hierarchy-section').open = window.viewTabs?.current() !== 'kanban';
            document.getElementById('task-estimated-hours').value = "";
            document.getElementById('task-budget-hours').value = "";
            document.getElementById('task-billing-type').value = "";
            populateAssigneeSelect(document.getElementById('modal-assigneeId'));
            lastProjectDefaultAssignee = '';
            document.getElementById('modal-task-id').value = "";
            document.getElementById('task-panel-actions').replaceChildren();
            resetComments('');
            selectedTaskId = null;
            taskAttachments.resetForNewTask();
            document.getElementById('modal-description').innerHTML = "";
            selectedModalTags = [];
            taskChecklists.reset();
            updateAllDropdowns();
            renderModalTagsSelection();
            openDetailsPanel();
            await loadTaskHierarchy(deliverableId, newTaskInheritedProjectId);
        }

        window.openEditTaskModal = async function(taskId, event) {
            if (event && event.target.closest('button, a')) return;
            const task = tasks.find(t => t.id === taskId);
            if (!task) return;
            closeModalTagsDropdown();
            selectDescriptionImage(null);
            taskAttachments.openTask(taskId);

            const form = document.getElementById('task-form');
            document.getElementById('task-hierarchy-section').open = window.viewTabs?.current() !== 'kanban';
            form.querySelector('#modal-task-id').value = task.id;
            document.getElementById('task-panel-actions').replaceChildren(createTaskActionsButton(task.id));
            resetComments(task.id);
            form.querySelector('#modal-title').value = task.title;
            renderTaskPanelHeading(task.id, task.title);
            renderTaskCreationInfo(task);
            form.querySelector('#modal-type').value = task.taskType;
            populateAssigneeSelect(form.querySelector('#modal-assigneeId'), task.assigneeId, task.owner);
            form.querySelector('#modal-d365-link').value = task.d365Link || "";
            form.querySelector('#modal-time-link').value = task.timeLink || "";
            form.querySelector('#modal-description').innerHTML = task.description || "";
            document.getElementById('task-estimated-hours').value = formatHoursValue(task.estimatedHours);
            document.getElementById('task-budget-hours').value = formatHoursValue(task.budgetHours);
            document.getElementById('task-billing-type').value = task.billingType || "";
            updateEstimateDisplay();
            
            selectedModalTags = task.tags ? [...task.tags] : [];
            taskChecklists.reset(task.checklists);
            updateAllDropdowns();
            renderModalTagsSelection();
            await loadTaskHierarchy(task.deliverableId);
            form.querySelector('#modal-type').value = task.taskType;
        }

        window.selectTask = function(taskId, event) {
            if (event && event.target.closest('button, a')) return;
            if (!canLeaveComment()) return;
            if (!closeHierarchyEntityPanel()) return;
            if (tableBulkBusy || tableInlineBusy) {
                showToast(t('tableBulk.working', 'Bearbeitung läuft …'), 'warning');
                return;
            }
            
            selectedTaskId = taskId;
            highlightSelectedCard();
            openEditTaskModal(taskId, event); // Re-use the logic to fill the form
            openDetailsPanel();
            window.deepLinks.set('task', taskId);
        }

        window.openHierarchyTask = async function(taskId) {
            if (!tasks.some(task => task.id === taskId)) await loadTasksFromCloud();
            if (tasks.some(task => task.id === taskId)) {
                window.selectTask(taskId);
                return;
            }
            showToast(t('hierarchy.taskNotFound', 'Task konnte im Kanban nicht gefunden werden.'));
        }

        window.syncMovedHierarchyTask = async function(apiTask) {
            const updatedTask = normalizeTaskFromAPI(apiTask);
            const index = tasks.findIndex(task => task.id === updatedTask.id);
            if (index < 0) tasks.push(updatedTask);
            else tasks[index] = updatedTask;
            renderBoard();
            if (selectedTaskId === updatedTask.id && window.viewTabs?.current() === 'list' &&
                !document.getElementById('task-details-panel').classList.contains('hidden'))
                await loadTaskHierarchy(updatedTask.deliverableId);
        }

        window.openHierarchyNewTask = async function(deliverableId) {
            await window.openAddTaskModal('Backlog', deliverableId);
        }

        function openDetailsPanel() {
            const panel = document.getElementById('task-details-panel');
            panel.classList.remove('hidden');
            panel.classList.add('flex');
            updateTimeNowButtons();
            if (window.viewTabs?.current() === 'list') {
                document.getElementById('hierarchy-task-panel-slot').classList.remove('hidden');
                document.getElementById('hierarchy-entity-editor').classList.add('hidden');
                document.getElementById('details-resizer').classList.add('hidden');
                document.body.classList.remove('details-panel-open');
            } else {
                document.body.classList.add('details-panel-open');
                document.getElementById('details-resizer').classList.remove('hidden');
            }
            highlightSelectedCard();
        }

        window.closeDetailsPanel = function() {
            if (!canLeaveComment()) return false;
            closeModalTagsDropdown();
            window.deepLinks.set(null, null);
            selectDescriptionImage(null);
            resetComments('');
            closeTaskActionsMenu();
            document.getElementById('task-panel-actions').replaceChildren();
            taskHierarchyRequest++;
            document.body.classList.remove('details-panel-open');
            const panel = document.getElementById('task-details-panel');
            panel.classList.add('hidden');
            panel.classList.remove('flex');
            document.getElementById('details-resizer').classList.add('hidden');
            if (window.viewTabs?.current() === 'list') {
                document.getElementById('hierarchy-task-panel-slot').classList.add('hidden');
                document.getElementById('hierarchy-entity-editor').classList.remove('hidden');
                window.hierarchyView.returnFromTaskEditor();
            }
            taskAttachments.clearPendingTaskUploads();
            selectedTaskId = null;
            highlightSelectedCard();
            return true;
        }

        // Expose time-tracking functions to window for inline onclick handlers
        window.toMinutes = toMinutes;
        window.fromMinutes = fromMinutes;
        window.parseSmartTime = parseSmartTime;
        window.updateDurationDisplay = updateDurationDisplay;
        window.handleTimeBlur = handleTimeBlur;
        window.handleTimeKeydown = handleTimeKeydown;
        window.quickAddMinutes = quickAddMinutes;
        window.addTimeEntry = addTimeEntry;
        window.loadTimeEntries = loadTimeEntries;
        window.deleteTimeEntry = deleteTimeEntry;
        window.toggleTimeEntryLock = toggleTimeEntryLock;
        window.updateEstimateDisplay = updateEstimateDisplay;

        window.closeAddTaskModal = function() {
            // This function now closes the panel
            closeDetailsPanel();
        }

        window.formatDoc = function(command, value = null) {
            document.execCommand(command, false, value);
        }

        window.insertDescriptionLink = function(editorId = 'modal-description') {
            const editor = document.getElementById(editorId);
            const selection = window.getSelection();
            const selectedRange = selection?.rangeCount && editor.contains(selection.anchorNode)
                ? selection.getRangeAt(0).cloneRange()
                : null;
            const selectedText = selectedRange?.toString() || '';
            const enteredUrl = window.prompt(t('task.insertLink', 'Link einfügen'));
            if (!enteredUrl?.trim()) return;

            try {
                let url = enteredUrl.trim();
                if (!/^[a-z][a-z\d+.-]*:/i.test(url) && !url.startsWith('/') && !url.startsWith('#'))
                    url = url.includes('@') && !url.includes('/') ? `mailto:${url}` : `https://${url}`;
                const parsed = new URL(url, window.location.origin);
                if (!['http:', 'https:', 'mailto:'].includes(parsed.protocol)) throw new Error('Unsupported URL scheme');

                editor.focus();
                if (selectedRange) {
                    selection.removeAllRanges();
                    selection.addRange(selectedRange);
                }

                if (selectedRange && !selectedRange.collapsed) {
                    document.execCommand('createLink', false, parsed.href);
                } else {
                    const link = document.createElement('a');
                    link.href = parsed.href;
                    link.textContent = selectedText || enteredUrl.trim();
                    if (selectedRange) {
                        selectedRange.deleteContents();
                        selectedRange.insertNode(link);
                        selectedRange.setStartAfter(link);
                        selectedRange.collapse(true);
                        selection.removeAllRanges();
                        selection.addRange(selectedRange);
                    } else {
                        editor.append(link);
                    }
                }
            } catch {
                showToast(t('task.invalidLink', 'Bitte eine gültige HTTP-, HTTPS- oder E-Mail-Adresse eingeben.'), 'warning');
            }
        }

        function setProjectBoardModalError(message = '') {
            const error = document.getElementById('project-board-modal-error');
            error.textContent = message;
            error.classList.toggle('hidden', !message);
        }

        let managedTypes = [];
        let managedTags = [];
        let projectConfigBusy = false;
        let projectConfigLoaded = false;
        const managerText = (de, en) => document.documentElement.lang === 'en' ? en : de;
        function projectConfigurationError(error) {
            const messages = {
                Duplicate: ['Dieser Name ist im Projekt bereits vergeben.', 'This name already exists in the project.'],
                InUse: ['Der Eintrag wird verwendet oder eine belegte Spalte aus dem Workflow entfernt.', 'The entry is in use or an occupied column was removed from its workflow.'],
                LastType: ['Der letzte Task-Typ des Projekts kann nicht gelöscht werden.', 'The last task type in the project cannot be deleted.'],
                Invalid: ['Die Projektkonfiguration ist ungültig. Namen, Farbe, Reihenfolge und Spalten prüfen.', 'The project configuration is invalid. Check the name, color, sort order and columns.'],
                NotFound: ['Der Eintrag wurde nicht gefunden. Bitte die Verwaltung erneut öffnen.', 'The entry was not found. Reopen the manager.']
            };
            const message = messages[error.code];
            if (message) return managerText(...message);
            if (error.status === 403) return managerText('Nur Administratoren und Projektleiter dürfen diese Konfiguration ändern.', 'Only administrators and project leads can change this configuration.');
            return error.message || t('common.unknownError', 'Unbekannter Fehler');
        }
        function translateProjectConfiguration() {
            const labels = {
                name: ['Name', 'Name'], color: ['Farbe', 'Color'], order: ['Reihenfolge', 'Sort order'],
                allowed: ['Zulässige Spalten', 'Allowed columns'], create: ['Erstellen', 'Create'],
                save: ['Speichern', 'Save'], cancel: ['Abbrechen', 'Cancel'], delete: ['Löschen', 'Delete'],
                backlogNote: [' (immer erlaubt)', ' (always allowed)']
            };
            document.getElementById('project-types-heading').textContent = managerText('Task-Typen', 'Task types');
            document.getElementById('project-types-help').textContent = managerText('Workflow: zulässige Projektspalten auswählen.', 'Workflow: select allowed project columns.');
            document.getElementById('project-add-type').textContent = managerText('+ Task-Typ', '+ Task type');
            document.getElementById('project-add-tag').textContent = '+ Tag';
            document.querySelectorAll('[data-project-config-text]').forEach(element => {
                const text = labels[element.dataset.projectConfigText];
                if (text) element.textContent = managerText(...text);
            });
            if (activeProjectBoard)
                document.getElementById('project-board-modal-title').textContent =
                    t('projectBoard.manageTitle', managerText('Projektboard verwalten: {project}', 'Manage project board: {project}'), { project: activeProjectBoard.projectName });
        }
        window.addEventListener('languagechange', translateProjectConfiguration);

        async function loadProjectConfiguration(projectId) {
            const [types, tags] = await Promise.all([
                window.ProjectBoardAPI.getTaskTypes(projectId),
                window.ProjectBoardAPI.getTags(projectId)
            ]);
            if (!Array.isArray(types) || !Array.isArray(tags) ||
                types.some(type => !type || (type.projectId && type.projectId !== projectId) ||
                    typeof type.name !== 'string' || !/^#[0-9a-f]{6}$/i.test(type.color) ||
                    !Array.isArray(type.path) || type.path.some(id => typeof id !== 'string')) ||
                tags.some(tag => !tag || (tag.projectId && tag.projectId !== projectId) ||
                    typeof tag.name !== 'string' || !/^#[0-9a-f]{6}$/i.test(tag.color) ||
                    !Number.isInteger(tag.sortOrder) || tag.sortOrder < 0))
                throw new Error(managerText('Ungültige Projektkonfiguration.', 'Invalid project configuration.'));
            if (activeProjectBoardId !== projectId) return;
            managedTypes = types;
            managedTags = tags;
            projectConfigLoaded = true;
            renderProjectConfiguration();
        }

        function renderProjectConfiguration() {
            if (!activeProjectBoard) return;
            document.getElementById('project-add-type').disabled = !projectConfigLoaded;
            document.getElementById('project-add-tag').disabled = !projectConfigLoaded;
            for (const [kind, entries] of [['type', managedTypes], ['tag', managedTags]]) {
                const container = document.getElementById(kind === 'type' ? 'project-task-types' : 'project-tags');
                container.replaceChildren();
                for (const entry of entries) {
                    const row = document.createElement('div');
                    row.className = 'p-3 border border-slate-200 dark:border-slate-700 rounded-lg text-sm text-slate-700 dark:text-slate-200';
                    const fields = document.createElement('div');
                    fields.className = 'flex flex-wrap gap-2 items-end';
                    const label = (key, control) => {
                        const element = document.createElement('label');
                        element.className = 'flex flex-col gap-1 text-xs';
                        const title = document.createElement('span');
                        title.dataset.projectConfigText = key;
                        element.append(title, control);
                        return element;
                    };
                    const name = document.createElement('input');
                    name.type = 'text';
                    name.maxLength = 100;
                    name.value = entry.name;
                    name.className = 'rounded border border-slate-300 text-slate-900 px-2 py-1';
                    const color = document.createElement('input');
                    color.type = 'color';
                    color.value = /^#[0-9a-f]{6}$/i.test(entry.color) ? entry.color : '#64748b';
                    fields.append(label('name', name), label('color', color));
                    let order;
                    if (kind === 'tag') {
                        order = document.createElement('input');
                        order.type = 'number';
                        order.min = '0';
                        order.step = '1';
                        order.value = entry.sortOrder;
                        order.className = 'w-24 rounded border border-slate-300 text-slate-900 px-2 py-1';
                        fields.append(label('order', order));
                    }
                    const save = document.createElement('button');
                    save.type = 'button';
                    save.className = 'bg-blue-600 text-white rounded px-3 py-1';
                    save.dataset.projectConfigText = entry.isNew ? 'create' : 'save';
                    const remove = document.createElement('button');
                    remove.type = 'button';
                    remove.className = 'text-red-600 px-2 py-1';
                    remove.dataset.projectConfigText = entry.isNew ? 'cancel' : 'delete';
                    fields.append(save, remove);
                    row.append(fields);
                    const checks = [];
                    if (kind === 'type') {
                        const group = document.createElement('fieldset');
                        group.className = 'mt-2 flex flex-wrap gap-3';
                        const legend = document.createElement('legend');
                        legend.dataset.projectConfigText = 'allowed';
                        group.append(legend);
                        const columns = [...activeProjectBoard.columns].sort((a, b) => a.sortOrder - b.sortOrder);
                        for (const column of columns) {
                            const check = document.createElement('input');
                            check.type = 'checkbox';
                            check.value = column.id;
                            const isBacklog = column.masterColumnName === 'Backlog';
                            check.checked = isBacklog || entry.path.includes(column.id);
                            check.disabled = isBacklog;
                            const checkLabel = document.createElement('label');
                            checkLabel.className = 'inline-flex items-center gap-1';
                            checkLabel.append(check, document.createTextNode(column.name));
                            if (isBacklog) {
                                const note = document.createElement('span');
                                note.dataset.projectConfigText = 'backlogNote';
                                checkLabel.append(note);
                            }
                            group.append(checkLabel);
                            checks.push(check);
                        }
                        row.append(group);
                    }
                    save.addEventListener('click', async () => {
                        const value = kind === 'type'
                            ? { name: name.value.trim(), color: color.value, path: checks.filter(check => check.checked && !check.disabled).map(check => check.value) }
                            : { name: name.value.trim(), color: color.value, sortOrder: Number(order.value) };
                        if (!value.name || (kind === 'tag' && (order.value.trim() === '' || !Number.isInteger(value.sortOrder) || value.sortOrder < 0))) {
                            setProjectBoardModalError(!value.name
                                ? managerText('Bitte einen Namen eingeben.', 'Enter a name.')
                                : managerText('Bitte eine gültige Reihenfolge eingeben.', 'Enter a valid sort order.'));
                            return;
                        }
                        await mutateProjectConfiguration(kind, entry, value);
                    });
                    remove.addEventListener('click', async () => {
                        if (entry.isNew) {
                            entries.splice(entries.indexOf(entry), 1);
                            renderProjectConfiguration();
                        } else if (confirm(managerText(`„${entry.name}“ löschen?`, `Delete "${entry.name}"?`))) {
                            await mutateProjectConfiguration(kind, entry, null);
                        }
                    });
                    container.append(row);
                }
            }
            translateProjectConfiguration();
        }

        async function mutateProjectConfiguration(kind, entry, value) {
            if (projectConfigBusy || !activeProjectBoard?.canManage) return;
            const projectId = activeProjectBoardId;
            const buttons = [...document.querySelectorAll('#project-board-modal button')];
            const states = buttons.map(button => button.disabled);
            projectConfigBusy = true;
            buttons.forEach(button => { button.disabled = true; });
            let saved = false;
            try {
                const api = window.ProjectBoardAPI;
                if (kind === 'type') {
                    if (!value) await api.deleteTaskType(projectId, entry.name);
                    else if (entry.isNew) await api.createTaskType(projectId, value);
                    else await api.updateTaskType(projectId, entry.name, value);
                } else {
                    if (!value) await api.deleteTag(projectId, entry.name);
                    else if (entry.isNew) await api.createTag(projectId, value);
                    else await api.updateTag(projectId, entry.name, value);
                }
                saved = true;
                projectConfigLoaded = false;
                const [configuration] = await Promise.allSettled([
                    loadProjectConfiguration(projectId), loadTasksFromCloud()
                ]);
                if (configuration.status === 'rejected') throw configuration.reason;
                if (taskDataStatus !== 'ready' || !taskTypesAvailable || !tagsAvailable)
                    throw new Error(managerText('Aktuelle Daten konnten nicht geladen werden.', 'Could not refresh the current data.'));
                if (window.viewTabs?.current() === 'list') await window.hierarchyView.refreshTasks();
                updateAllDropdowns();
                renderBoard();
                setProjectBoardModalError();
            } catch (error) {
                if (!projectConfigLoaded) {
                    managedTypes = [];
                    managedTags = [];
                    renderProjectConfiguration();
                }
                const message = projectConfigurationError(error);
                setProjectBoardModalError(saved
                    ? `${managerText('Änderung gespeichert, aber Aktualisierung fehlgeschlagen. Bitte neu laden.', 'Change saved, but refresh failed. Reload the page.')} ${message}`
                    : message);
            } finally {
                buttons.forEach((button, index) => { button.disabled = states[index]; });
                projectConfigBusy = false;
                document.getElementById('project-add-type').disabled = !projectConfigLoaded;
                document.getElementById('project-add-tag').disabled = !projectConfigLoaded;
            }
        }

        document.getElementById('project-add-type').addEventListener('click', () => {
            managedTypes.push({ name: '', color: '#64748b', path: [], isNew: true });
            renderProjectConfiguration();
        });
        document.getElementById('project-add-tag').addEventListener('click', () => {
            managedTags.push({ name: '', color: '#64748b', sortOrder: managedTags.reduce((max, tag) => Math.max(max, tag.sortOrder), -1) + 1, isNew: true });
            renderProjectConfiguration();
        });

        function populateProjectBoardMasterSelect(select, selected = '') {
            select.replaceChildren();
            (activeProjectBoard?.masterColumns || []).forEach(column =>
                select.add(new Option(column.label, column.name)));
            if (selected) select.value = selected;
        }

        async function refreshProjectBoard() {
            if (!activeProjectBoardId) return;
            activeProjectBoard = await window.ProjectBoardAPI.getBoard(activeProjectBoardId);
            projectBoardsById.set(activeProjectBoardId, activeProjectBoard);
            updateProjectBoardControls();
            renderBoard();
            renderProjectBoardColumnList();
            renderProjectConfiguration();
        }

        let draggedProjectColumnRow = null;
        let reorderingProjectBoardColumns = false;

        function clearProjectColumnDragState() {
            document.querySelectorAll('#project-board-column-list .is-dragging, #project-board-column-list .drop-before, #project-board-column-list .drop-after')
                .forEach(row => row.classList.remove('is-dragging', 'drop-before', 'drop-after'));
            draggedProjectColumnRow = null;
        }

        function updateProjectColumnMoveButtons(list) {
            const rows = [...list.children];
            rows.forEach((row, index) => {
                row.querySelector('[data-move="up"]').disabled = index === 0;
                row.querySelector('[data-move="down"]').disabled = index === rows.length - 1;
            });
        }

        async function reorderProjectBoardColumn(row, before) {
            const list = document.getElementById('project-board-column-list');
            if (reorderingProjectBoardColumns || before === row || row.nextElementSibling === before) return;
            const originalRows = [...list.children];
            list.insertBefore(row, before);
            const columnIds = [...list.children].map(element => element.dataset.columnId);
            const buttons = [...document.querySelectorAll('#project-board-modal button')];
            const disabledStates = buttons.map(button => button.disabled);
            reorderingProjectBoardColumns = true;
            list.setAttribute('aria-busy', 'true');
            buttons.forEach(button => { button.disabled = true; });
            let saved = false;
            try {
                await window.ProjectBoardAPI.reorderColumns(activeProjectBoardId, columnIds);
                saved = true;
                activeProjectBoard.columns.forEach(column => { column.sortOrder = columnIds.indexOf(column.id); });
                renderBoard();
                setProjectBoardModalError();
            } catch (error) {
                if (!saved) list.append(...originalRows);
                console.error('Could not reorder project board columns:', error);
                setProjectBoardModalError(error.message || t('common.unknownError', 'Unbekannter Fehler'));
            } finally {
                buttons.forEach((button, index) => { button.disabled = disabledStates[index]; });
                updateProjectColumnMoveButtons(list);
                list.removeAttribute('aria-busy');
                reorderingProjectBoardColumns = false;
            }
        }

        function renderProjectBoardColumnList() {
            const list = document.getElementById('project-board-column-list');
            list.replaceChildren();
            if (!activeProjectBoard) return;
            const columns = [...activeProjectBoard.columns].sort((a, b) => a.sortOrder - b.sortOrder);
            columns.forEach((column, index) => {
                const row = document.createElement('div');
                row.className = 'project-board-column-row bg-slate-50 dark:bg-slate-800/50 p-3 border border-slate-200 dark:border-slate-800 rounded-lg flex flex-wrap items-end gap-2';
                row.dataset.columnId = column.id;
                const handle = document.createElement('span');
                handle.className = 'project-board-column-drag-handle';
                handle.draggable = true;
                handle.title = t('hierarchy.dragItem', 'Ziehen, um zu verschieben');
                handle.setAttribute('aria-hidden', 'true');
                handle.innerHTML = '<i class="fa-solid fa-grip-vertical" aria-hidden="true"></i>';
                handle.addEventListener('dragstart', event => {
                    if (reorderingProjectBoardColumns) {
                        event.preventDefault();
                        return;
                    }
                    draggedProjectColumnRow = row;
                    event.dataTransfer.effectAllowed = 'move';
                    event.dataTransfer.setData('text/plain', column.id);
                    row.classList.add('is-dragging');
                });
                handle.addEventListener('dragend', clearProjectColumnDragState);
                row.addEventListener('dragover', event => {
                    if (!draggedProjectColumnRow || draggedProjectColumnRow === row || reorderingProjectBoardColumns) return;
                    event.preventDefault();
                    event.dataTransfer.dropEffect = 'move';
                    list.querySelectorAll('.drop-before, .drop-after')
                        .forEach(item => item.classList.remove('drop-before', 'drop-after'));
                    const before = event.clientY < row.getBoundingClientRect().top + row.offsetHeight / 2;
                    row.classList.add(before ? 'drop-before' : 'drop-after');
                });
                row.addEventListener('drop', event => {
                    if (!draggedProjectColumnRow || draggedProjectColumnRow === row || reorderingProjectBoardColumns) return;
                    event.preventDefault();
                    const source = draggedProjectColumnRow;
                    const before = event.clientY < row.getBoundingClientRect().top + row.offsetHeight / 2;
                    clearProjectColumnDragState();
                    reorderProjectBoardColumn(source, before ? row : row.nextElementSibling);
                });
                const name = document.createElement('input');
                name.type = 'text';
                name.maxLength = 100;
                name.value = column.name;
                name.className = 'w-full bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-800 dark:text-white';
                const nameLabel = document.createElement('label');
                nameLabel.className = 'min-w-[140px] flex-1';
                const nameLabelText = document.createElement('span');
                nameLabelText.className = 'block mb-1 text-xs text-slate-600 dark:text-slate-300';
                nameLabelText.dataset.i18n = 'projectBoard.thisBoardColumn';
                nameLabelText.textContent = t('projectBoard.thisBoardColumn', 'This board column');
                nameLabelText.dataset.i18nFallback = 'This board column';
                nameLabel.append(nameLabelText, name);
                const master = document.createElement('select');
                master.className = 'w-full bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-800 dark:text-white';
                const masterLabel = document.createElement('label');
                masterLabel.className = 'min-w-[150px]';
                const masterLabelText = document.createElement('span');
                masterLabelText.className = 'block mb-1 text-xs text-slate-600 dark:text-slate-300';
                masterLabelText.dataset.i18n = 'projectBoard.masterBoard';
                masterLabelText.textContent = t('projectBoard.masterBoard', 'Master board');
                masterLabelText.dataset.i18nFallback = 'Master board';
                masterLabel.append(masterLabelText, master);
                populateProjectBoardMasterSelect(master, column.masterColumnName);
                const laneLabel = document.createElement('label');
                laneLabel.className = 'inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300';
                const showSubLanes = document.createElement('input');
                showSubLanes.type = 'checkbox';
                showSubLanes.checked = column.showSubLanes;
                showSubLanes.disabled = column.masterColumnName === 'Backlog';
                showSubLanes.className = 'rounded border-slate-300 text-blue-600 focus:ring-blue-500';
                const laneText = document.createElement('span');
                laneText.textContent = t('projectBoard.showSubLanes', 'Zwei Unterspalten anzeigen (Doing/Done)');
                laneLabel.append(showSubLanes, laneText);
                master.addEventListener('change', () => {
                    showSubLanes.disabled = master.value === 'Backlog';
                    if (showSubLanes.disabled) showSubLanes.checked = false;
                });

                const actions = document.createElement('div');
                actions.className = 'flex items-center gap-1';
                const up = document.createElement('button');
                up.type = 'button';
                up.disabled = index === 0;
                up.dataset.move = 'up';
                up.title = t('projectBoard.moveLeft', 'Spalte nach links verschieben');
                up.className = 'px-2 py-1 text-slate-600 dark:text-slate-300 disabled:opacity-40';
                up.innerHTML = '<i class="fa-solid fa-arrow-left" aria-hidden="true"></i>';
                up.addEventListener('click', () => {
                    if (row.previousElementSibling) reorderProjectBoardColumn(row, row.previousElementSibling);
                });
                const down = document.createElement('button');
                down.type = 'button';
                down.disabled = index === columns.length - 1;
                down.dataset.move = 'down';
                down.title = t('projectBoard.moveRight', 'Spalte nach rechts verschieben');
                down.className = 'px-2 py-1 text-slate-600 dark:text-slate-300 disabled:opacity-40';
                down.innerHTML = '<i class="fa-solid fa-arrow-right" aria-hidden="true"></i>';
                down.addEventListener('click', () => {
                    if (row.nextElementSibling) reorderProjectBoardColumn(row, row.nextElementSibling.nextElementSibling);
                });
                const save = document.createElement('button');
                save.type = 'button';
                save.textContent = t('common.save', 'Speichern');
                save.className = 'bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold px-3 py-1.5 rounded-lg';
                save.addEventListener('click', async () => {
                    try {
                        await window.ProjectBoardAPI.updateColumn(
                            activeProjectBoardId, column.id, name.value.trim(), master.value,
                            master.value !== 'Backlog' && showSubLanes.checked);
                        await refreshProjectBoard();
                        setProjectBoardModalError();
                        showToast(t('projectBoard.saved', 'Spalte wurde gespeichert.'), 'success');
                    } catch (error) {
                        console.error('Could not update project board column:', error);
                        setProjectBoardModalError(error.message || t('common.unknownError', 'Unbekannter Fehler'));
                    }
                });
                const remove = document.createElement('button');
                remove.type = 'button';
                remove.title = t('common.delete', 'Löschen');
                remove.className = 'px-2 py-1 text-red-600 hover:text-red-500';
                remove.innerHTML = '<i class="fa-solid fa-trash-can" aria-hidden="true"></i>';
                remove.addEventListener('click', async () => {
                    if (!confirm(t('projectBoard.confirmDelete', 'Spalte "{column}" löschen? Sie muss leer sein.', { column: column.name }))) return;
                    try {
                        await window.ProjectBoardAPI.deleteColumn(activeProjectBoardId, column.id);
                        await refreshProjectBoard();
                        setProjectBoardModalError();
                        showToast(t('projectBoard.deleted', 'Spalte wurde gelöscht.'));
                    } catch (error) {
                        console.error('Could not delete project board column:', error);
                        setProjectBoardModalError(error.message || t('common.unknownError', 'Unbekannter Fehler'));
                    }
                });
                actions.append(up, down, save, remove);
                row.append(handle, nameLabel, masterLabel, laneLabel, actions);
                list.appendChild(row);
            });
        }

        async function loadProjectBoardLeads() {
            const section = document.getElementById('project-board-leads-section');
            section.classList.toggle('hidden', !window.currentUser?.isAdmin);
            if (!window.currentUser?.isAdmin || !activeProjectBoard) return;
            const response = await fetch(`${location.origin}/api/v1/admin/users`, { credentials: 'include' });
            if (!response.ok) throw new Error(t('projectBoard.loadUsersFailed', 'Benutzerliste konnte nicht geladen werden.'));
            const users = await response.json();
            const select = document.getElementById('project-board-leads-select');
            select.replaceChildren();
            const selectedIds = new Set(activeProjectBoard.leads.map(lead => lead.userId));
            users.filter(user => user.active).forEach(user => {
                const option = new Option(`${user.name} (${user.email})`, user.id, false, selectedIds.has(user.id));
                select.add(option);
            });
        }

        window.openProjectBoardManager = async function() {
            if (!activeProjectBoardId || !activeProjectBoard?.canManage) return;
            if (selectedTaskId && !closeTaskEditorForAction(selectedTaskId)) return;
            setProjectBoardModalError();
            managedTypes = [];
            managedTags = [];
            projectConfigLoaded = false;
            renderProjectConfiguration();
            try {
                await refreshProjectBoard();
                document.getElementById('project-board-modal-title').textContent =
                    t('projectBoard.manageTitle', managerText('Projektboard verwalten: {project}', 'Manage project board: {project}'), { project: activeProjectBoard.projectName });
                const masterSelect = document.getElementById('project-board-new-column-master');
                const showSubLanes = document.getElementById('project-board-new-column-show-sub-lanes');
                populateProjectBoardMasterSelect(masterSelect, 'ToDo');
                showSubLanes.checked = false;
                showSubLanes.disabled = false;
                masterSelect.onchange = () => {
                    showSubLanes.disabled = masterSelect.value === 'Backlog';
                    if (showSubLanes.disabled) showSubLanes.checked = false;
                };
                document.getElementById('project-board-modal').classList.remove('hidden');
                await loadProjectConfiguration(activeProjectBoardId);
                await loadProjectBoardLeads();
            } catch (error) {
                console.error('Could not open project board manager:', error);
                setProjectBoardModalError(projectConfigurationError(error));
                document.getElementById('project-board-modal').classList.remove('hidden');
            }
        }

        window.closeProjectBoardManager = function() {
            document.getElementById('project-board-modal').classList.add('hidden');
        }

        window.createProjectBoardColumn = async function() {
            const nameInput = document.getElementById('project-board-new-column-name');
            const name = nameInput.value.trim();
            if (!name) {
                setProjectBoardModalError(t('projectBoard.nameRequired', 'Bitte einen Spaltennamen eingeben.'));
                return;
            }
            try {
                await window.ProjectBoardAPI.createColumn(
                    activeProjectBoardId, name,
                    document.getElementById('project-board-new-column-master').value,
                    document.getElementById('project-board-new-column-show-sub-lanes').checked);
                nameInput.value = '';
                await refreshProjectBoard();
                setProjectBoardModalError();
                showToast(t('projectBoard.created', 'Spalte wurde erstellt.'), 'success');
            } catch (error) {
                console.error('Could not create project board column:', error);
                setProjectBoardModalError(error.message || t('common.unknownError', 'Unbekannter Fehler'));
            }
        }

        window.saveProjectBoardLeads = async function() {
            if (!window.currentUser?.isAdmin) return;
            const userIds = [...document.getElementById('project-board-leads-select').selectedOptions]
                .map(option => option.value);
            try {
                await window.ProjectBoardAPI.setLeads(activeProjectBoardId, userIds);
                await refreshProjectBoard();
                await loadProjectBoardLeads();
                showToast(t('projectBoard.leadsSaved', 'Projektleiter wurden gespeichert.'), 'success');
            } catch (error) {
                console.error('Could not save project board leads:', error);
                setProjectBoardModalError(error.message || t('common.unknownError', 'Unbekannter Fehler'));
            }
        }

        function renderModalTagsSelection() {
            const container = document.getElementById('modal-tags-selection');
            const options = document.getElementById('modal-tags-options');
            const search = document.getElementById('modal-tags-search');
            const english = document.documentElement.lang === 'en';
            const projectId = document.getElementById('modal-project').value;
            const config = projectTags(projectId);
            const focusedTag = document.activeElement?.dataset?.modalTag;
            const filter = search.value.trim().toLocaleLowerCase();
            document.getElementById('modal-tags-label').textContent =
                t('task.assignedTags', english ? 'Assigned tags' : 'Zugewiesene Tags');
            document.getElementById('modal-tags-trigger').textContent =
                t('task.addTag', english ? '+ Add tag' : '+ Tag hinzufügen');
            search.placeholder = t('task.filterTags', english ? 'Filter tags...' : 'Tags filtern...');
            search.setAttribute('aria-label', t('task.filterTagsLabel', english ? 'Filter tags' : 'Tags filtern'));
            document.getElementById('modal-tags-hint').textContent =
                t('task.toggleTagsHint', english ? 'Click to toggle' : 'Klicken zum Umschalten');
            document.getElementById('modal-tags-count').textContent =
                `${selectedModalTags.length} ${t('task.tagsSelected', english ? 'selected' : 'ausgewählt')}`;
            container.replaceChildren();
            options.replaceChildren();
            for (const tag of selectedModalTags) {
                const color = safeTagColor(config[tag]);
                const channels = [1, 3, 5].map(offset => {
                    const value = parseInt(color.slice(offset, offset + 2), 16) / 255;
                    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
                });
                const luminance = 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
                const chip = document.createElement('button');
                chip.type = 'button';
                chip.className = 'task-tag-chip';
                chip.style.backgroundColor = color;
                chip.style.color = luminance > 0.179 ? '#000000' : '#ffffff';
                chip.setAttribute('aria-label', `${t('task.removeTag', english ? 'Remove tag' : 'Tag entfernen')}: ${tag}`);
                const name = document.createElement('span');
                name.textContent = tag;
                const remove = document.createElement('span');
                remove.textContent = '×';
                remove.setAttribute('aria-hidden', 'true');
                chip.append(name, remove);
                chip.addEventListener('click', () => {
                    window.toggleModalTag(tag);
                    document.getElementById('modal-tags-trigger').focus();
                });
                container.append(chip);
            }
            const tags = new Set([...orderedProjectTags(projectId).map(item => item.name), ...selectedModalTags]);
            if (!tagsAvailable) {
                const warning = document.createElement('div');
                warning.className = 'task-tag-empty';
                warning.setAttribute('role', 'status');
                warning.textContent = t('task.tagsUnavailable', english ? 'Tags could not be loaded.' : 'Tags konnten nicht geladen werden.');
                options.append(warning);
            }
            let matches = 0;
            for (const tag of tags) {
                if (!tag.toLocaleLowerCase().includes(filter)) continue;
                matches++;
                const isSelected = selectedModalTags.includes(tag);
                const button = document.createElement('button');
                button.type = 'button';
                button.className = 'task-tag-option';
                button.dataset.modalTag = tag;
                button.setAttribute('aria-pressed', String(isSelected));
                const dot = document.createElement('span');
                dot.className = 'task-tag-dot';
                dot.style.backgroundColor = safeTagColor(config[tag]);
                dot.setAttribute('aria-hidden', 'true');
                const name = document.createElement('span');
                name.className = 'task-tag-option-name';
                name.textContent = tag;
                const check = document.createElement('span');
                check.textContent = isSelected ? '✓' : '';
                check.setAttribute('aria-hidden', 'true');
                button.append(dot, name, check);
                button.addEventListener('click', () => {
                    window.toggleModalTag(tag);
                    const replacement = [...options.children].find(item => item.dataset.modalTag === tag);
                    (replacement || search).focus();
                });
                options.append(button);
            }
            if (!matches && (tagsAvailable || tags.size > 0)) {
                const empty = document.createElement('div');
                empty.className = 'task-tag-empty';
                empty.textContent = filter
                    ? t('task.noMatchingTags', english ? 'No matching tags.' : 'Keine passenden Tags.')
                    : t('task.noProjectTags', english ? 'No tags available for this project.' : 'Keine Tags für dieses Projekt verfügbar.');
                options.append(empty);
            }
            if (focusedTag) {
                const replacement = [...options.children].find(item => item.dataset.modalTag === focusedTag);
                replacement?.focus();
            }
        }

        function closeModalTagsDropdown(restoreFocus = false) {
            const dropdown = document.getElementById('modal-tags-dropdown');
            if (dropdown.hidden) return;
            dropdown.hidden = true;
            document.getElementById('modal-tags-trigger').setAttribute('aria-expanded', 'false');
            document.getElementById('modal-tags-search').value = '';
            if (restoreFocus) document.getElementById('modal-tags-trigger').focus();
        }

        window.toggleModalTag = function(tag) {
            if (selectedModalTags.includes(tag)) {
                selectedModalTags = selectedModalTags.filter(t => t !== tag);
            } else {
                selectedModalTags.push(tag);
            }
            renderModalTagsSelection();
        }

        function updateConfiguredDropdowns() {
            const modalTypeSelect = document.getElementById('modal-type');
            const projectId = document.getElementById('modal-project').value;
            const task = tasks.find(item => item.id === document.getElementById('modal-task-id').value);
            const selectedModalVal = modalTypeSelect.value || (task?.projectId === projectId ? task.taskType : '');
            modalTypeSelect.replaceChildren();
            modalTypeSelect.add(new Option(t('hierarchy.select', 'Bitte auswählen'), ''));
            Object.keys(projectTypes(projectId)).forEach(type => {
                const option = document.createElement('option');
                option.value = type;
                option.textContent = type;
                modalTypeSelect.append(option);
            });
            if (task?.projectId === projectId && !Object.hasOwn(projectTypes(projectId), task.taskType))
                modalTypeSelect.add(new Option(task.taskType, task.taskType));
            if (selectedModalVal && [...modalTypeSelect.options].some(option => option.value === selectedModalVal)) {
                modalTypeSelect.value = selectedModalVal;
            } else if (!task && projectId && modalTypeSelect.options.length > 1) {
                modalTypeSelect.selectedIndex = 1;
            }
            renderTypeFilterDropdown();
        }

        function updateAllDropdowns() {
            updateConfiguredDropdowns(); // For Task Types
            renderOwnerFilterDropdown();
            renderCreatorFilterDropdown();
            renderTagFilterDropdown();
        }

        let commentTaskId = '';
        let commentRevision = 0;
        let commentLoadRevision = 0;
        let commentEditingId = null;
        let commentBaseline = '';
        let commentUploads = 0;
        let commentBusy = false;

        function resetCommentEditor() {
            selectDescriptionImage(null);
            commentEditingId = null;
            commentBaseline = '';
            document.getElementById('comment-editor').replaceChildren();
            document.getElementById('comment-cancel').classList.add('hidden');
        }

        function canLeaveComment() {
            if (!commentTaskId) return true;
            if (commentBusy || commentUploads) {
                showToast(t('comments.wait', 'Bitte warten, bis der Kommentar oder das Bild gespeichert ist.'), 'warning');
                return false;
            }
            const editor = document.getElementById('comment-editor');
            const changed = commentEditingId
                ? editor.innerHTML !== commentBaseline
                : !!(editor.textContent.trim() || editor.querySelector('img[src]'));
            return !changed || window.confirm(t('comments.discardConfirm', 'Nicht gespeicherten Kommentar verwerfen?'));
        }

        function resetComments(taskId) {
            commentTaskId = taskId;
            commentRevision++;
            commentLoadRevision++;
            commentUploads = 0;
            commentBusy = false;
            resetCommentEditor();
            document.getElementById('comment-submit').disabled = false;
            document.getElementById('comment-editor').contentEditable = 'true';
            document.getElementById('comment-upload-status').classList.add('hidden');
            document.getElementById('comment-list').replaceChildren();
            document.getElementById('comment-save-task-first').classList.toggle('hidden', !!taskId);
            document.getElementById('comments-content').classList.toggle('hidden', !taskId);
            if (taskId) loadComments();
        }

        async function loadComments() {
            const taskId = commentTaskId;
            const revision = commentRevision;
            if (!taskId) return;
            const loadRevision = ++commentLoadRevision;
            try {
                const comments = await window.TaskCommentAPI.list(taskId);
                if (revision !== commentRevision || taskId !== commentTaskId || loadRevision !== commentLoadRevision) return;
                if (!Array.isArray(comments)) throw new Error('Invalid comments response');
                const list = document.getElementById('comment-list');
                list.replaceChildren();
                if (!comments.length) {
                    const empty = document.createElement('p');
                    empty.className = 'text-sm text-slate-500';
                    empty.textContent = t('comments.empty', 'Noch keine Kommentare.');
                    list.append(empty);
                }
                for (const comment of comments) {
                    const item = document.createElement('article');
                    item.className = 'rounded-lg border border-slate-200 dark:border-slate-700 p-3 space-y-2';
                    const heading = document.createElement('div');
                    heading.className = 'text-xs text-slate-500 dark:text-slate-400';
                    const author = document.createElement('strong');
                    author.className = 'text-slate-800 dark:text-slate-200';
                    author.textContent = comment.author;
                    const time = document.createElement('time');
                    time.dateTime = comment.createdAt;
                    time.textContent = ` · ${new Date(comment.createdAt).toLocaleString(document.documentElement.lang)}`;
                    if (comment.updatedAt !== comment.createdAt)
                        time.textContent += ` (${t('comments.edited', 'bearbeitet')})`;
                    heading.append(author, time);
                    const body = document.createElement('div');
                    body.className = 'comment-body text-sm break-words';
                    body.innerHTML = comment.body;
                    body.querySelectorAll('a[href]').forEach(link => {
                        link.target = '_blank';
                        link.rel = 'noopener noreferrer';
                    });
                    const actions = document.createElement('div');
                    actions.className = 'flex gap-3 text-xs';
                    const edit = document.createElement('button');
                    edit.type = 'button';
                    edit.className = 'text-blue-600 hover:underline';
                    edit.textContent = t('common.edit', 'Bearbeiten');
                    edit.addEventListener('click', () => {
                        if (commentBusy || commentUploads) return;
                        const editor = document.getElementById('comment-editor');
                        if (!canLeaveComment()) return;
                        selectDescriptionImage(null);
                        commentEditingId = comment.id;
                        editor.innerHTML = comment.body;
                        commentBaseline = editor.innerHTML;
                        document.getElementById('comment-cancel').classList.remove('hidden');
                        editor.focus();
                    });
                    const remove = document.createElement('button');
                    remove.type = 'button';
                    remove.className = 'text-red-600 hover:underline';
                    remove.textContent = t('common.delete', 'Löschen');
                    remove.addEventListener('click', async () => {
                        if (commentBusy || commentUploads || !window.confirm(t('comments.deleteConfirm', 'Kommentar wirklich löschen?'))) return;
                        commentBusy = true;
                        remove.disabled = true;
                        try {
                            await window.TaskCommentAPI.remove(taskId, comment.id);
                            if (revision !== commentRevision) return;
                            if (commentEditingId === comment.id) resetCommentEditor();
                            if (await loadComments())
                                showToast(t('comments.deleted', 'Kommentar gelöscht.'), 'error');
                        } catch (error) {
                            if (revision !== commentRevision || loadRevision !== commentLoadRevision) return;
                            console.error('Could not delete comment:', error);
                            showToast(t('comments.deleteFailed', 'Kommentar konnte nicht gelöscht werden.'), 'error');
                        } finally {
                            if (revision === commentRevision) commentBusy = false;
                            remove.disabled = false;
                        }
                    });
                    actions.append(edit, remove);
                    item.append(heading, body, actions);
                    list.append(item);
                }
                return true;
            } catch (error) {
                if (revision !== commentRevision) return;
                console.error('Could not load comments:', error);
                document.getElementById('comment-list').replaceChildren();
                showToast(t('comments.loadFailed', 'Kommentare konnten nicht geladen werden.'), 'error');
                return false;
            }
        }

        function setupComments() {
            const editor = document.getElementById('comment-editor');
            const submit = document.getElementById('comment-submit');
            document.getElementById('comment-cancel').addEventListener('click', () => {
                if (!commentBusy && !commentUploads) resetCommentEditor();
            });
            document.getElementById('comment-form').addEventListener('submit', async event => {
                event.preventDefault();
                if (!commentTaskId || commentBusy || commentUploads) return;
                if (!editor.textContent.trim() && !editor.querySelector('img[src]')) {
                    editor.focus();
                    return;
                }
                const taskId = commentTaskId, revision = commentRevision, id = commentEditingId;
                commentBusy = true;
                submit.disabled = true;
                editor.contentEditable = 'false';
                try {
                    if (id) await window.TaskCommentAPI.update(taskId, id, editor.innerHTML);
                    else await window.TaskCommentAPI.create(taskId, editor.innerHTML);
                    if (revision !== commentRevision) return;
                    resetCommentEditor();
                    if (await loadComments())
                        showToast(t('comments.saved', 'Kommentar gespeichert.'), 'success');
                } catch (error) {
                    if (revision !== commentRevision) return;
                    console.error('Could not save comment:', error);
                    showToast(t('comments.saveFailed', 'Kommentar konnte nicht gespeichert werden.'), 'error');
                } finally {
                    if (revision === commentRevision) {
                        commentBusy = false;
                        editor.contentEditable = 'true';
                        submit.disabled = commentUploads > 0;
                    }
                }
            });
            editor.addEventListener('paste', async event => {
                const imageItem = [...(event.clipboardData?.items || [])]
                    .find(item => item.kind === 'file' && item.type.startsWith('image/'));
                if (!imageItem) return;
                event.preventDefault();
                if (commentBusy) return;
                const file = imageItem.getAsFile();
                if (!file || !commentTaskId) return;
                if (!['image/png', 'image/jpeg', 'image/gif', 'image/webp'].includes(file.type)) {
                    showToast(t('task.inlineImageInvalid', 'Dieses Bildformat kann nicht direkt eingefügt werden. Bitte PNG, JPEG, GIF oder WebP verwenden.'), 'warning');
                    return;
                }
                if (file.size > 20 * 1024 * 1024) {
                    showToast(t('task.attachmentTooLarge', 'Dateien dürfen höchstens 20 MB groß sein.'), 'warning');
                    return;
                }
                const taskId = commentTaskId, revision = commentRevision;
                const selection = window.getSelection();
                const range = selection?.rangeCount && editor.contains(selection.anchorNode)
                    ? selection.getRangeAt(0).cloneRange() : null;
                const extension = file.type.split('/')[1].replace('jpeg', 'jpg');
                const namedFile = new File([file], file.name || `pasted-image-${Date.now()}.${extension}`, { type: file.type });
                commentUploads++;
                submit.disabled = true;
                document.getElementById('comment-upload-status').classList.remove('hidden');
                try {
                    const attachment = await window.TaskAPI.uploadTaskAttachment(taskId, namedFile, true);
                    if (revision !== commentRevision || taskId !== commentTaskId) return;
                    const image = document.createElement('img');
                    image.src = window.TaskAPI.taskAttachmentContentUrl(taskId, attachment.id);
                    image.alt = namedFile.name;
                    if (range && editor.contains(range.startContainer)) {
                        range.deleteContents();
                        range.insertNode(image);
                    } else editor.append(image);
                    await taskAttachments.loadTaskAttachments(taskId);
                } catch (error) {
                    if (revision !== commentRevision) return;
                    console.error('Could not upload comment image:', error);
                    showToast(t('task.attachmentUploadFailed', 'Anhang konnte nicht hochgeladen werden: {error}', {
                        error: error.message || t('common.unknownError', 'Unbekannter Fehler')
                    }), 'error');
                } finally {
                    if (revision === commentRevision) {
                        commentUploads--;
                        submit.disabled = commentUploads > 0 || commentBusy;
                        document.getElementById('comment-upload-status').classList.toggle('hidden', commentUploads === 0);
                    }
                }
            });
        }

        // --- TAB SWITCHING ---
        function setupTaskPanelTabs() {
            const tabButtons = document.querySelectorAll('.task-panel-tab');
            const tabContents = document.querySelectorAll('.task-panel-tab-content');
            
            tabButtons.forEach(btn => {
                btn.addEventListener('click', () => {
                    const tabName = btn.getAttribute('data-tab');
                    
                    // Remove active state from all
                    tabButtons.forEach(b => {
                        b.classList.remove('active', 'border-blue-600', 'text-slate-700', 'dark:text-slate-300');
                        b.classList.add('border-transparent', 'text-slate-500', 'dark:text-slate-400');
                    });
                    tabContents.forEach(c => c.classList.add('hidden'));
                    
                    // Add active state to clicked tab
                    btn.classList.add('active', 'border-blue-600', 'text-slate-700', 'dark:text-slate-300');
                    btn.classList.remove('border-transparent', 'text-slate-500', 'dark:text-slate-400');
                    document.getElementById(`task-panel-tab-${tabName}`).classList.remove('hidden');
                    
                    // Load data for time tracking tab
                    if (tabName === 'time') {
                        loadTimeEntries();
                        initWeekOverview();
                    }
                });
            });
        }

        // Format duration from start and end minutes
        function updateDurationDisplay() {
            const startInput = document.getElementById('time-entry-start');
            const endInput = document.getElementById('time-entry-end');
            const durationInput = document.getElementById('time-entry-duration');
            
            if (!startInput || !endInput || !durationInput) return;

            // Check if duration was manually overridden
            if (durationInput.value.trim()) {
                // Duration override is active - user entered a custom duration
                const overrideValue = durationInput.value.trim();
                const durationMins = parseDurationToMinutes(overrideValue);
                
                // Recalculate Bis (end time) = Von (start time) + duration
                const startStr = parseSmartTime(startInput.value) || '08:00';
                const startMin = toMinutes(startStr);
                const newEndTime = fromMinutes(startMin + durationMins);
                endInput.value = newEndTime;
            } else {
                // Duration is automatic - calculate from Von and Bis
                const startStr = parseSmartTime(startInput.value) || '';
                const endStr = parseSmartTime(endInput.value) || '';
                
                if (startStr && endStr) {
                    const startMin = toMinutes(startStr);
                    const endMin = toMinutes(endStr);
                    
                    // Calculate duration
                    let diff = endMin - startMin;
                    if (diff < 0) diff += 1440; // Handle wrap-around past midnight
                    
                    // Format and display duration
                    const h = Math.floor(diff / 60);
                    const m = diff % 60;
                    let displayDuration = '';
                    if (h === 0) displayDuration = `${m}m`;
                    else if (m === 0) displayDuration = `${h}h`;
                    else displayDuration = `${h}h ${m}m`;
                    
                    durationInput.placeholder = displayDuration;
                }
            }
        }

        // Handle time input blur - parse smart time
        function handleTimeBlur(fieldId, fallbackValue) {
            const input = document.getElementById(fieldId);
            if (!input) return;
            
            const raw = input.value;
            const fallback = fallbackValue || (fieldId === 'time-entry-start' ? '08:00' : '16:30');
            const parsed = parseSmartTime(raw) || fallback;
            
            input.value = parsed;
            updateDurationDisplay();
        }

        // Handle time input keyboard navigation
        function handleTimeKeydown(e, fieldId) {
            if (e.key === 'Enter') {
                e.currentTarget.blur();
                return;
            }

            if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                e.preventDefault();
                const input = document.getElementById(fieldId);
                const currentStr = parseSmartTime(input.value) || (fieldId === 'time-entry-start' ? '08:00' : '16:30');
                const baseMin = toMinutes(currentStr) || 480;
                const step = e.shiftKey ? 1 : 15; // Shift for 1-min, default 15-min
                const delta = e.key === 'ArrowUp' ? step : -step;
                input.value = fromMinutes(baseMin + delta);
                updateDurationDisplay();
            }
        }

        // Get current time rounded to nearest 15 minutes
        function getCurrentTimeRounded() {
            const now = new Date();
            let minutes = now.getHours() * 60 + now.getMinutes();
            
            // Round to nearest 15 minutes
            const remainder = minutes % 15;
            if (remainder < 7.5) {
                minutes -= remainder; // round down
            } else {
                minutes += (15 - remainder); // round up
            }
            
            return fromMinutes(minutes);
        }

        // Set Von time to current time (rounded) and calculate Bis from duration
        function setTimeToNow(fieldType) {
            const roundedTime = getCurrentTimeRounded();
            const startInput = document.getElementById('time-entry-start');
            const endInput = document.getElementById('time-entry-end');
            const durationInput = document.getElementById('time-entry-duration');
            const startBtn = document.getElementById('time-now-start');
            const endBtn = document.getElementById('time-now-end');
            
            if (fieldType === 'start') {
                // Set Von to current rounded time
                startInput.value = roundedTime;
                if (startBtn) {
                    startBtn.textContent = `${window.i18n.text('task.timeNow', 'jetzt')} ${roundedTime}`;
                }
                // Clear durationOverride so it auto-calculates
                resetDurationToAuto();
                updateDurationDisplay();
            } else if (fieldType === 'end') {
                // Set Bis to current rounded time
                endInput.value = roundedTime;
                if (endBtn) {
                    endBtn.textContent = `${window.i18n.text('task.timeNow', 'jetzt')} ${roundedTime}`;
                }
                // Clear durationOverride so it auto-calculates
                resetDurationToAuto();
                updateDurationDisplay();
            }
        }

        // For backward compatibility (not used in new flow)
        function setTimeToNowAndAutoEnd(fieldType) {
            const roundedTime = getCurrentTimeRounded();
            const startInput = document.getElementById('time-entry-start');
            const startBtn = document.getElementById('time-now-start');
            
            // Set Von to current rounded time
            startInput.value = roundedTime;
            if (startBtn) {
                startBtn.textContent = `${window.i18n.text('task.timeNow', 'jetzt')} ${roundedTime}`;
            }
            
            resetDurationToAuto();
            updateDurationDisplay();
        }

        // Update "jetzt" button with current rounded time
        function updateTimeNowButtons() {
            const roundedTime = getCurrentTimeRounded();
            const startBtn = document.getElementById('time-now-start');
            const endBtn = document.getElementById('time-now-end');
            
            if (startBtn) startBtn.textContent = `${window.i18n.text('task.timeNow', 'jetzt')} ${roundedTime}`;
            if (endBtn) endBtn.textContent = `${window.i18n.text('task.timeNow', 'jetzt')} ${roundedTime}`;
        }

        // Quick add minutes to Von time, then auto-calculate Bis
        function quickAddMinutes(addMins) {
            const startInput = document.getElementById('time-entry-start');
            const endInput = document.getElementById('time-entry-end');
            
            if (!startInput || !endInput) return;

            // Calculate Bis as: Von + addMins
            const baseStartStr = parseSmartTime(startInput.value) || '08:00';
            const startMin = toMinutes(baseStartStr) || 480;
            const nextEnd = fromMinutes(startMin + addMins);
            
            endInput.value = nextEnd;
            resetDurationToAuto();
            updateDurationDisplay();
        }

        // Quick subtract minutes from Von time, then auto-calculate Bis
        function quickSubtractMinutes(subtractMins) {
            const startInput = document.getElementById('time-entry-start');
            const endInput = document.getElementById('time-entry-end');
            
            if (!startInput || !endInput) return;

            // Calculate Von as: Bis - subtractMins
            const baseEndStr = parseSmartTime(endInput.value) || '16:30';
            const endMin = toMinutes(baseEndStr) || 990;
            const nextStart = fromMinutes(endMin - subtractMins);
            
            startInput.value = nextStart;
            resetDurationToAuto();
            updateDurationDisplay();
        }

        function resetDurationToAuto() {
            const durationInput = document.getElementById('time-entry-duration');
            if (durationInput) {
                durationInput.value = '';
            }
        }

        async function addTimeEntry() {
            const taskId = document.getElementById('modal-task-id').value;
            if (!taskId) return alert('Erst Task auswählen');
            
            const dateInput = document.getElementById('time-entry-date');
            const startInput = document.getElementById('time-entry-start');
            const endInput = document.getElementById('time-entry-end');
            const commentInput = document.getElementById('time-entry-comment');
            const billableCheckbox = document.getElementById('time-entry-billable');
            
            const startStr = parseSmartTime(startInput.value) || '';
            const endStr = parseSmartTime(endInput.value) || '';
            
            if (!startStr) return alert('Gültige Anfangszeit erforderlich (z.B. 08:00 oder 8)');
            if (!endStr) return alert('Gültige Endzeit erforderlich (z.B. 16:30 oder 1630)');
            if (!dateInput.value) return alert('Datum erforderlich');
            
            const startMin = toMinutes(startStr);
            const endMin = toMinutes(endStr);
            if (startMin === null || endMin === null) return alert('Ungültige Zeiten');
            
            const durationMins = endMin >= startMin ? endMin - startMin : 1440 - startMin + endMin;
            const durationHours = durationMins / 60;
            
            if (durationHours <= 0) return alert('Dauer muss größer als 0 sein');
            
            // Parse date and create DateTime objects
            const dateParts = dateInput.value.split('-');
            const year = parseInt(dateParts[0]);
            const month = parseInt(dateParts[1]) - 1; // JavaScript months are 0-indexed
            const day = parseInt(dateParts[2]);
            
            const [startH, startMin_part] = startStr.split(':').map(Number);
            const startDateTime = new Date(year, month, day, startH, startMin_part);
            
            const [endH, endMin_part] = endStr.split(':').map(Number);
            const endDateTime = new Date(year, month, day, endH, endMin_part);
            
            // Handle day-crossing (if end is earlier than start, it's next day)
            if (endDateTime <= startDateTime) {
                endDateTime.setDate(endDateTime.getDate() + 1);
            }
            
            const payload = {
                startTime: startDateTime.toISOString(),
                endTime: endDateTime.toISOString(),
                durationHours: durationHours,
                comment: commentInput.value || undefined,
                isBillable: billableCheckbox.checked
            };
            
            try {
                const resp = await window.apiFetch(`/api/tasks/${taskId}/time-entries`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(payload)
                });
                
                if (resp.ok) {
                    // Clear form
                    startInput.value = '';
                    endInput.value = '';
                    commentInput.value = '';
                    billableCheckbox.checked = true;
                    updateDurationDisplay();
                    
                    // Reload entries
                    await loadTimeEntries();
                } else {
                    alert('Fehler beim Speichern der Zeiterfassung');
                }
            } catch (err) {
                console.error(err);
                alert('Fehler: ' + err.message);
            }
        }

        async function loadTimeEntries() {
            const taskId = document.getElementById('modal-task-id').value;
            if (!taskId) return;
            
            try {
                const resp = await fetch(`/api/tasks/${taskId}/time-entries`);
                if (resp.ok) {
                    const data = await resp.json();
                    const entries = data.entries || [];
                    
                    const tt = (key, fallback) => escapeHtml(window.i18n.text(key, fallback));
                    const listContainer = document.getElementById('task-time-entries-list');
                    if (entries.length === 0) {
                        listContainer.innerHTML = `<p class="text-xs text-slate-500 dark:text-slate-400">${tt('task.noTimeEntries', 'Noch keine Zeiteinträge')}</p>`;
                    } else {
                        listContainer.innerHTML = `
                            <div class="overflow-x-auto">
                                <table class="w-full text-xs border-collapse">
                                    <thead>
                                        <tr class="border-b border-slate-300 dark:border-slate-600 bg-slate-100 dark:bg-slate-800">
                                            <th class="text-left px-2 py-1.5 font-semibold text-slate-900 dark:text-white">${tt('task.date', 'Datum')}</th>
                                            <th class="text-right px-2 py-1.5 font-semibold text-slate-900 dark:text-white">${tt('task.timeDuration', 'Dauer')}</th>
                                            <th class="text-left px-2 py-1.5 font-semibold text-slate-900 dark:text-white">${tt('task.timeUser', 'Benutzer')}</th>
                                            <th class="text-left px-2 py-1.5 font-semibold text-slate-900 dark:text-white">${tt('task.timeComment', 'Kommentar')}</th>
                                            <th class="text-center px-2 py-1.5 font-semibold text-slate-900 dark:text-white">${tt('task.billable', 'Abrechenbar')}</th>
                                            <th class="text-center px-2 py-1.5 font-semibold text-slate-900 dark:text-white">${tt('kpi.lockedColumn', 'Gesperrt')}</th>
                                            <th class="text-center px-2 py-1.5 font-semibold text-slate-900 dark:text-white">${tt('task.timeAction', 'Aktion')}</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        ${entries.map((entry, index) => `
                                            <tr class="border-b border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors">
                                                <td class="px-2 py-1.5 text-slate-700 dark:text-slate-300">${escapeHtml(new Date(entry.startTime).toLocaleDateString('de-DE'))}</td>
                                                <td class="px-2 py-1.5 text-right font-medium text-slate-900 dark:text-white">${escapeHtml(entry.durationHours)}h</td>
                                                <td class="px-2 py-1.5 text-slate-600 dark:text-slate-400 max-w-[80px] truncate" title="${escapeHtml(entry.userEmail || '-')}">${escapeHtml(entry.userEmail || '-')}</td>
                                                <td class="px-2 py-1.5 text-slate-600 dark:text-slate-400 max-w-[100px] truncate" title="${escapeHtml(entry.comment || '-')}">${escapeHtml(entry.comment || '-')}</td>
                                                <td class="px-2 py-1.5 text-center">
                                                    <span class="inline-block px-1.5 py-0.5 rounded text-xs font-medium ${entry.isBillable ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900 dark:text-emerald-200' : 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-300'}">
                                                        ${entry.isBillable ? '✓' : '✗'}
                                                    </span>
                                                </td>
                                                <td class="px-2 py-1.5 text-center">
                                                    <button type="button" data-time-entry-lock="${index}"
                                                        class="transition-colors ${entry.locked ? 'text-amber-500 hover:text-amber-600' : 'text-slate-300 hover:text-slate-500 dark:text-slate-600 dark:hover:text-slate-400'}"
                                                        title="${entry.locked ? `${tt('task.entryLocked', 'Gesperrt')}${entry.lockedPeriod ? ` (${escapeHtml(entry.lockedPeriod)})` : ''} – ${tt('task.clickToUnlock', 'Klicken zum Entsperren')}` : tt('task.clickToLock', 'Klicken zum Sperren')}"
                                                        aria-label="${entry.locked ? tt('task.clickToUnlock', 'Klicken zum Entsperren') : tt('task.clickToLock', 'Klicken zum Sperren')}">
                                                        <i class="fa-solid ${entry.locked ? 'fa-lock' : 'fa-lock-open'} text-sm"></i>
                                                    </button>
                                                </td>
                                                <td class="px-2 py-1.5 text-center">
                                                    ${entry.locked
                                                        ? `<button type="button" disabled class="cursor-not-allowed text-slate-300 dark:text-slate-600" title="${tt('task.lockedNoDelete', 'Gesperrte Einträge können nicht gelöscht werden.')}"><i class="fa-solid fa-trash-alt text-sm"></i></button>`
                                                        : `<button type="button" data-time-entry-delete="${index}" class="text-red-500 hover:text-red-700 dark:text-red-400 dark:hover:text-red-200 transition-colors"><i class="fa-solid fa-trash-alt text-sm"></i></button>`}
                                                </td>
                                            </tr>
                                        `).join('')}
                                    </tbody>
                                </table>
                            </div>
                        `;
                        listContainer.querySelectorAll('[data-time-entry-lock]').forEach(button => {
                            const entry = entries[Number(button.dataset.timeEntryLock)];
                            button.addEventListener('click', () => toggleTimeEntryLock(entry.id, !entry.locked));
                        });
                        listContainer.querySelectorAll('[data-time-entry-delete]').forEach(button => {
                            const entry = entries[Number(button.dataset.timeEntryDelete)];
                            button.addEventListener('click', () => deleteTimeEntry(entry.id));
                        });
                    }
                    
                    // Update summary
                    const totalHours = entries.reduce((s, e) => s + (e.durationHours || 0), 0);
                    const billableHours = entries.filter(e => e.isBillable).reduce((s, e) => s + (e.durationHours || 0), 0);
                    document.getElementById('task-total-hours').textContent = totalHours.toFixed(1);
                    document.getElementById('task-billable-hours').textContent = billableHours.toFixed(1);
                }
            } catch (err) {
                console.error(err);
            }
        }

        async function deleteTimeEntry(entryId) {
            if (!confirm(window.i18n.text('task.deleteEntryConfirm', 'Zeiteintrag wirklich löschen?'))) return;
            const taskId = document.getElementById('modal-task-id').value;
            
            try {
                const resp = await window.apiFetch(`/api/tasks/${taskId}/time-entries/${entryId}`, {
                    method: 'DELETE'
                });
                if (resp.ok) {
                    await loadTimeEntries();
                } else if (resp.status === 409) {
                    alert(window.i18n.text('task.lockedNoDelete', 'Gesperrte Einträge können nicht gelöscht werden.'));
                } else {
                    alert(window.i18n.text('task.deleteFailed', 'Fehler beim Löschen'));
                }
            } catch (err) {
                console.error(err);
            }
        }

        // Toggle the billing lock of a single time entry (locked entries block edits/deletes)
        async function toggleTimeEntryLock(entryId, locked) {
            if (!locked && !confirm(window.i18n.text('task.unlockConfirm', 'Diesen Zeiteintrag entsperren? Danach kann er wieder bearbeitet und gelöscht werden.')))
                return;
            const taskId = document.getElementById('modal-task-id').value;
            try {
                const resp = await window.apiFetch(`/api/tasks/${taskId}/time-entries/${entryId}/lock`, {
                    method: 'PUT',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ locked })
                });
                if (resp.ok) await loadTimeEntries();
                else alert(window.i18n.text('task.lockToggleFailed', 'Sperrstatus konnte nicht geändert werden.'));
            } catch (err) {
                console.error(err);
            }
        }

        // Shared with hierarchy.js (classic script) for the deliverable estimate form
        window.parseHoursInput = parseHoursInput;
        window.formatHoursValue = formatHoursValue;

        // Normalize an hour input field in place and return the parsed hours (0 when empty)
        function normalizeHoursField(input) {
            if (!input) return 0;
            const hours = parseHoursInput(input.value);
            input.value = formatHoursValue(hours);
            return hours || 0;
        }

        function updateEstimateDisplay() {
            const estimated = parseHoursInput(document.getElementById('task-estimated-hours').value) || 0;
            const budget = parseHoursInput(document.getElementById('task-budget-hours').value) || 0;
            const taskId = document.getElementById('modal-task-id').value;
            
            fetch(`/api/tasks/${taskId}/time-entries`)
                .then(r => r.json())
                .then(data => {
                    const logged = (data.entries || []).reduce((s, e) => s + (e.durationHours || 0), 0);
                    const remaining = Math.max(0, estimated - logged);
                    
                    document.getElementById('estimate-display').textContent = estimated.toFixed(1);
                    document.getElementById('logged-display').textContent = logged.toFixed(1);
                    document.getElementById('remaining-display').textContent = remaining.toFixed(1);
                    updateEstimateChart(estimated, budget, logged);
                })
                .catch(err => console.error(err));
        }

        // Render the estimate/budget/actual comparison chart on a shared scale
        function updateEstimateChart(estimated, budget, logged) {
            const max = Math.max(estimated, budget, logged);
            const pct = value => max > 0 ? (value / max) * 100 : 0;
            const fmt = value => formatHoursValue(value) || '0h';

            document.getElementById('chart-estimate-bar').style.width = pct(estimated) + '%';
            document.getElementById('chart-estimate-label').textContent = fmt(estimated);

            document.getElementById('chart-budget-bar').style.width = pct(budget) + '%';
            document.getElementById('chart-budget-label').textContent = fmt(budget);

            const marker = document.getElementById('chart-budget-marker');
            if (budget > 0 && max > 0) {
                marker.style.left = pct(budget) + '%';
                marker.classList.remove('hidden');
            } else {
                marker.classList.add('hidden');
            }

            // Actual bar: green up to the budget (or estimate as fallback), red overrun beyond
            const reference = budget > 0 ? budget : estimated;
            const within = reference > 0 ? Math.min(logged, reference) : logged;
            const overrun = reference > 0 ? Math.max(0, logged - reference) : 0;

            document.getElementById('chart-actual-bar').style.width = pct(within) + '%';
            document.getElementById('chart-overrun-bar').style.width = pct(overrun) + '%';
            document.getElementById('chart-overrun-label').textContent = overrun > 0 ? '+' + fmt(overrun) : '';
            document.getElementById('chart-actual-label').textContent = fmt(logged);
        }

        // --- WEEK OVERVIEW FUNCTIONS ---
        const weekState = {
            currentWeekStartDate: new Date(),
            durations: [0, 0, 0, 0, 0] // Mo-Fr in minutes
        };

        // Short weekday labels (Mon-Fri) in the active UI language
        function weekDayShorts() {
            return [['task.dayMon', 'Mo'], ['task.dayTue', 'Di'], ['task.dayWed', 'Mi'], ['task.dayThu', 'Do'], ['task.dayFri', 'Fr']]
                .map(([key, fallback]) => window.i18n.text(key, fallback));
        }

        function updateWeekDisplay() {
            const monday = getMonday(weekState.currentWeekStartDate);
            const friday = new Date(monday);
            friday.setDate(friday.getDate() + 4);
            
            const { week } = getWeekInfo(monday);
            const dateRange = `${formatDate(monday)} – ${formatDate(friday)}`;
            
            document.getElementById('week-label').textContent = window.i18n.text('task.weekLabel', 'KW {week}', { week });
            document.getElementById('week-dates').textContent = dateRange;
            
            // Update day headers and dates
            const dayNames = weekDayShorts();
            for (let i = 0; i < 5; i++) {
                const dayDate = new Date(monday);
                dayDate.setDate(dayDate.getDate() + i);
                const dayEl = document.getElementById(`week-${['mon', 'tue', 'wed', 'thu', 'fri'][i]}`);
                if (dayEl) {
                    const shortDate = `${String(dayDate.getDate()).padStart(2, '0')}.${String(dayDate.getMonth() + 1).padStart(2, '0')}.`;
                    dayEl.querySelector('.week-day-short').textContent = dayNames[i];
                    dayEl.querySelector('.week-day-date').textContent = shortDate;
                }
            }
            
            updateWeekSummary();
        }

        function updateWeekSummary() {
            const totalMins = weekState.durations.reduce((s, m) => s + m, 0);
            const totalHours = totalMins / 60;
            const targetHours = parseFloat(document.getElementById('week-target-hours').value) || 40;
            const diffHours = totalHours - targetHours;
            
            document.getElementById('week-total-display').textContent = totalHours.toFixed(1) + 'h';
            document.getElementById('week-target-display').textContent = targetHours.toFixed(1) + 'h';
            document.getElementById('week-diff-display').textContent = (diffHours >= 0 ? '+' : '') + diffHours.toFixed(1) + 'h';
            
            // Update individual day displays
            document.querySelectorAll('.week-duration-input').forEach((input, idx) => {
                const minsDisplay = input.parentElement.querySelector('.week-minutes');
                if (minsDisplay) {
                    minsDisplay.textContent = weekState.durations[idx];
                }
            });
        }

        function handleWeekDurationChange(event) {
            const input = event.target;
            const dayIdx = parseInt(input.dataset.day);
            const mins = parseWeekDuration(input.value);
            weekState.durations[dayIdx] = mins;
            updateWeekSummary();
        }

        function previousWeek() {
            const d = new Date(weekState.currentWeekStartDate);
            d.setDate(d.getDate() - 7);
            weekState.currentWeekStartDate = d;
            updateWeekDisplay();
        }

        function nextWeek() {
            const d = new Date(weekState.currentWeekStartDate);
            d.setDate(d.getDate() + 7);
            weekState.currentWeekStartDate = d;
            updateWeekDisplay();
        }

        function goToCurrentWeek() {
            weekState.currentWeekStartDate = new Date();
            updateWeekDisplay();
        }

        function fillWeekWithTarget() {
            const targetHours = parseFloat(document.getElementById('week-target-hours').value) || 40;
            const perDay = Math.round((targetHours * 60) / 5);
            weekState.durations = [perDay, perDay, perDay, perDay, perDay];
            
            document.querySelectorAll('.week-duration-input').forEach((input, idx) => {
                const hours = perDay / 60;
                input.value = hours % 1 === 0 ? `${Math.floor(hours)}h` : `${hours.toFixed(1)}h`;
            });
            
            updateWeekSummary();
        }

        function clearWeek() {
            weekState.durations = [0, 0, 0, 0, 0];
            document.querySelectorAll('.week-duration-input').forEach(input => {
                input.value = '';
            });
            updateWeekSummary();
        }

        async function addWeekTimeEntries() {
            const taskId = document.getElementById('modal-task-id').value;
            if (!taskId) return alert('Erst Task auswählen');

            const monday = getMonday(weekState.currentWeekStartDate);
            const dayNames = weekDayShorts();
            const days = weekState.durations.flatMap((durationMins, index) => {
                if (durationMins <= 0) return [];
                const date = new Date(monday);
                date.setDate(date.getDate() + index);
                const startTime = new Date(date);
                startTime.setHours(8, 0, 0, 0);
                return [{ index, date, startTime, day: startTime.toISOString().split('T')[0], durationMins }];
            });
            if (days.length === 0) {
                alert('Keine Einträge zum Hinzufügen (alle Tage sind leer)');
                return;
            }

            let existing;
            try {
                const response = await fetch(`/api/tasks/${taskId}/time-entries`);
                if (!response.ok) throw new Error(`Could not load time entries (${response.status}).`);
                const data = await response.json();
                if (!Array.isArray(data.entries) || data.entries.some(entry =>
                    typeof entry.id !== 'string' || typeof entry.startTime !== 'string' ||
                    typeof entry.updatedAt !== 'string' || !Number.isFinite(entry.durationHours)))
                    throw new Error('Invalid time entry response.');
                existing = data.entries;
            } catch (err) {
                console.error('Error checking existing time entries:', err);
                alert(t('task.weekCheckFailed', 'Zeiteinträge konnten nicht geprüft werden. Es wurde nichts gespeichert.'));
                return;
            }

            const conflicts = days.map(day => ({
                ...day,
                existingHours: existing.filter(entry => entry.startTime.startsWith(day.day))
                    .reduce((sum, entry) => sum + entry.durationHours, 0)
            })).filter(day => day.existingHours >= 8);
            let conflictAction = 'append';
            if (conflicts.length > 0) {
                const conflictDays = conflicts
                    .map(day => `${dayNames[day.index]} (${day.existingHours.toFixed(1)}h)`)
                    .join(', ');
                conflictAction = await showDayConflictDialog(conflictDays, Math.max(...conflicts.map(day => day.existingHours)));
                if (conflictAction === 'cancel') return;
            }

            const replaceDays = conflictAction === 'replace' ? conflicts.map(day => day.day) : [];
            const expectedEntries = existing
                .filter(entry => replaceDays.some(day => entry.startTime.startsWith(day)))
                .map(entry => ({ id: entry.id, updatedAt: entry.updatedAt }));
            const entries = days.map(day => {
                const startTime = day.startTime;
                const endTime = new Date(startTime);
                endTime.setMinutes(endTime.getMinutes() + day.durationMins);
                return {
                    startTime: startTime.toISOString(),
                    endTime: endTime.toISOString(),
                    durationHours: day.durationMins / 60,
                    comment: `${window.i18n.text('task.weekLabel', 'KW {week}', { week: getWeekInfo(day.date).week })} - ${dayNames[day.index]}`,
                    isBillable: true
                };
            });

            try {
                const response = await window.apiFetch(`/api/tasks/${taskId}/time-entries/week`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ entries, replaceDays, expectedEntries })
                });
                if (response.status === 409) {
                    await loadTimeEntries();
                    alert(t('task.weekConflict', 'Zeiteinträge wurden geändert oder sind gesperrt. Bitte prüfen und erneut versuchen.'));
                    return;
                }
                if (!response.ok) throw new Error(`Could not save week (${response.status}).`);
                const result = await response.json();
                if (result.createdCount !== entries.length) throw new Error('Invalid weekly booking response.');
            } catch (err) {
                console.error('Error saving weekly time entries:', err);
                await loadTimeEntries();
                alert(t('task.weekSaveFailed', 'Wochenbuchung fehlgeschlagen oder Antwort verloren. Bitte vor einem erneuten Versuch die Einträge prüfen.'));
                return;
            }

            clearWeek();
            await loadTimeEntries();
            const actionText = conflictAction === 'replace' ? 'ersetzt' : 'hinzugefügt';
            alert(`${entries.length} Zeiteinträge ${actionText}`);
        }

        // Initialize week overview on page load
        function initWeekOverview() {
            updateWeekDisplay();
            document.querySelectorAll('.week-duration-input').forEach(input => {
                input.addEventListener('input', handleWeekDurationChange);
                input.addEventListener('blur', handleWeekDurationChange);
            });
            
            const weekDatePicker = document.getElementById('week-date-picker');
            if (weekDatePicker) {
                const today = new Date();
                weekDatePicker.value = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
                weekDatePicker.addEventListener('change', (e) => {
                    weekState.currentWeekStartDate = new Date(e.target.value);
                    updateWeekDisplay();
                });
            }
            
            const targetSelect = document.getElementById('week-target-hours');
            if (targetSelect) {
                targetSelect.addEventListener('change', updateWeekSummary);
            }
        }

        // --- EXPORT FUNCTIONS TO WINDOW (make globally accessible) ---
        window.toMinutes = toMinutes;
        window.fromMinutes = fromMinutes;
        window.parseSmartTime = parseSmartTime;
        window.updateDurationDisplay = updateDurationDisplay;
        window.handleTimeBlur = handleTimeBlur;
        window.handleTimeKeydown = handleTimeKeydown;
        window.getCurrentTimeRounded = getCurrentTimeRounded;
        window.setTimeToNow = setTimeToNow;
        window.previousWeek = previousWeek;
        window.nextWeek = nextWeek;
        window.goToCurrentWeek = goToCurrentWeek;
        window.fillWeekWithTarget = fillWeekWithTarget;
        window.clearWeek = clearWeek;
        window.initWeekOverview = initWeekOverview;
        window.addWeekTimeEntries = addWeekTimeEntries;
        window.setTimeToNowAndAutoEnd = setTimeToNowAndAutoEnd;
        window.updateTimeNowButtons = updateTimeNowButtons;
        window.quickAddMinutes = quickAddMinutes;
        window.quickSubtractMinutes = quickSubtractMinutes;
        window.addTimeEntry = addTimeEntry;
        window.parseDurationToMinutes = parseDurationToMinutes;

        // --- INITIALIZATION ---
        // Initialize when DOM is ready
        if (document.readyState === 'loading') {
            // DOM is still loading, wait for DOMContentLoaded
            document.addEventListener('DOMContentLoaded', initDOMAndAuth);
        } else {
            // DOM is already loaded (interactive or complete)
            // Call initialization immediately
            initDOMAndAuth();
        }

        async function initDOMAndAuth() {
            // Setup task panel tabs
            setupTaskPanelTabs();
            setupComments();
            const tagPicker = document.getElementById('modal-tag-picker');
            const tagDropdown = document.getElementById('modal-tags-dropdown');
            const tagTrigger = document.getElementById('modal-tags-trigger');
            const tagSearch = document.getElementById('modal-tags-search');
            tagTrigger.addEventListener('click', () => {
                if (!tagDropdown.hidden) {
                    closeModalTagsDropdown();
                    return;
                }
                tagDropdown.hidden = false;
                tagTrigger.setAttribute('aria-expanded', 'true');
                renderModalTagsSelection();
                tagSearch.focus();
            });
            tagSearch.addEventListener('input', renderModalTagsSelection);
            tagPicker.addEventListener('keydown', event => {
                if (event.key === 'Escape' && !tagDropdown.hidden) {
                    event.stopPropagation();
                    closeModalTagsDropdown(true);
                }
            });
            document.addEventListener('click', event => {
                if (!event.composedPath().includes(tagPicker)) closeModalTagsDropdown();
            });
            window.addEventListener('languagechange', renderModalTagsSelection);
            document.getElementById('task-form').addEventListener('invalid', event => {
                if (event.target.closest('#task-hierarchy-section'))
                    document.getElementById('task-hierarchy-section').open = true;
            }, true);
            
            // Add event listeners for estimate/budget hour inputs (normalize d/h entries to hours)
            document.getElementById('task-estimated-hours')?.addEventListener('change', (e) => {
                normalizeHoursField(e.target);
                updateEstimateDisplay();
            });
            document.getElementById('task-budget-hours')?.addEventListener('change', (e) => {
                normalizeHoursField(e.target);
                updateEstimateDisplay();
            });

            // Initialize time now buttons with current rounded time
            updateTimeNowButtons();
            
            // Set date input to today
            const dateInput = document.getElementById('time-entry-date');
            if (dateInput) {
                const today = new Date();
                const yyyy = today.getFullYear();
                const mm = String(today.getMonth() + 1).padStart(2, '0');
                const dd = String(today.getDate()).padStart(2, '0');
                dateInput.value = `${yyyy}-${mm}-${dd}`;
            }

            // Setup time entry inputs
            const timeStartInput = document.getElementById('time-entry-start');
            const timeEndInput = document.getElementById('time-entry-end');
            const timeDurationInput = document.getElementById('time-entry-duration');
            
            if (timeStartInput) {
                timeStartInput.addEventListener('blur', () => handleTimeBlur('time-entry-start'));
                timeStartInput.addEventListener('keydown', (e) => handleTimeKeydown(e, 'time-entry-start'));
                timeStartInput.addEventListener('input', updateDurationDisplay);
            }
            
            if (timeEndInput) {
                timeEndInput.addEventListener('blur', () => handleTimeBlur('time-entry-end'));
                timeEndInput.addEventListener('keydown', (e) => handleTimeKeydown(e, 'time-entry-end'));
                timeEndInput.addEventListener('input', updateDurationDisplay);
            }

            if (timeDurationInput) {
                timeDurationInput.addEventListener('input', updateDurationDisplay);
                timeDurationInput.addEventListener('blur', updateDurationDisplay);
            }

            const descriptionEditor = document.getElementById('modal-description');
            const commentEditor = document.getElementById('comment-editor');
            window.addEventListener('languagechange', () => {
                if (commentTaskId) loadComments();
            });
            descriptionImageObserver = new ResizeObserver(() => {
                if (selectedDescriptionImage) positionDescriptionImageResizer();
            });
            [descriptionEditor, commentEditor].forEach(editor => {
                descriptionImageObserver.observe(editor);
                editor.addEventListener('click', event => {
                    if (event.target instanceof HTMLImageElement) {
                        event.preventDefault();
                        selectDescriptionImage(event.target, editor);
                    } else {
                        selectDescriptionImage(null);
                    }
                });
                editor.addEventListener('input', () => {
                    if (selectedImageEditor !== editor) return;
                    if (selectedDescriptionImage && !editor.contains(selectedDescriptionImage))
                        selectDescriptionImage(null);
                    else if (selectedDescriptionImage)
                        positionDescriptionImageResizer();
                });
            });
            document.addEventListener('pointerdown', event => {
                if (selectedImageEditor && !selectedImageEditor.parentElement.contains(event.target))
                    selectDescriptionImage(null);
            });
            document.querySelectorAll('.rich-image-resizer button').forEach(handle => {
                let drag = null;
                handle.addEventListener('pointerdown', event => {
                    if (event.button !== 0 || !selectedDescriptionImage) return;
                    event.preventDefault();
                    drag = { startX: event.clientX, startWidth: selectedDescriptionImage.getBoundingClientRect().width };
                    handle.setPointerCapture(event.pointerId);
                });
                handle.addEventListener('pointermove', event => {
                    if (drag) setDescriptionImageWidth(drag.startWidth + event.clientX - drag.startX);
                });
                handle.addEventListener('pointerup', () => { drag = null; });
                handle.addEventListener('pointercancel', () => { drag = null; });
                handle.addEventListener('keydown', event => {
                    if (!selectedDescriptionImage || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
                    event.preventDefault();
                    setDescriptionImageWidth(selectedDescriptionImage.getBoundingClientRect().width
                        + (event.key === 'ArrowRight' ? 10 : -10));
                });
            });
            [descriptionEditor, commentEditor].forEach(editor => {
                editor.addEventListener('click', event => {
                    if (event.defaultPrevented) return;
                    const link = event.target.closest('a[href]');
                    if (!link || !editor.contains(link)) return;
                    event.preventDefault();
                    if (!window.getSelection().isCollapsed) return;

                    let url;
                    try {
                        url = new URL(link.href, window.location.href);
                    } catch {
                        showToast(t('task.invalidLink', 'Bitte eine gültige HTTP-, HTTPS- oder E-Mail-Adresse eingeben.'), 'warning');
                        return;
                    }
                if (!['http:', 'https:', 'mailto:'].includes(url.protocol)) {
                    showToast(t('task.invalidLink', 'Bitte eine gültige HTTP-, HTTPS- oder E-Mail-Adresse eingeben.'), 'warning');
                    return;
                }
                window.open(url.href, '_blank', 'noopener,noreferrer');
                });
            });
            taskAttachments.initialize(descriptionEditor);

            const backlogPanel = document.getElementById('backlog-panel');
            const backlogToggle = document.getElementById('backlog-toggle');
            const backlogContent = document.getElementById('backlog-content');
            const backlogTasks = document.getElementById('backlog-tasks');
            function setBacklogOpen(isOpen) {
                backlogPanel.classList.toggle('is-open', isOpen);
                backlogToggle.setAttribute('aria-expanded', String(isOpen));
                backlogContent.setAttribute('aria-hidden', String(!isOpen));
            }
            function setAllPanelsOpen(isOpen) {
                if (window.viewTabs?.current() === 'table') {
                    document.querySelectorAll('#task-table-content [data-table-group-key]').forEach(toggle => {
                        if (isOpen) collapsedTableGroups.delete(toggle.dataset.tableGroupKey);
                        else collapsedTableGroups.add(toggle.dataset.tableGroupKey);
                    });
                    renderBoard();
                    return;
                }
                if (window.viewTabs?.current() === 'list') {
                    collapsedSwimlanes.clear();
                    if (!isOpen) {
                        buildSwimlaneRows(getFilteredTasks(), getContextTasks())
                            .filter(row => row.type === 'group')
                            .forEach(row => collapsedSwimlanes.add(row.id));
                    }
                    window.hierarchyView.setAllExpanded(isOpen);
                    return;
                }
                if (activeProjectBoardId) {
                    if (activeProjectBoard)
                        activeProjectBoard.columns.forEach(column => setProjectBoardColumnCollapsed(column.id, !isOpen));
                    return;
                }
                setBacklogOpen(isOpen);
                boardColumns.forEach(column => setBoardColumnCollapsed(column, !isOpen));
            }
            document.getElementById('expand-all-panels').addEventListener('click', () => setAllPanelsOpen(true));
            document.getElementById('collapse-all-panels').addEventListener('click', () => setAllPanelsOpen(false));
            backlogToggle.addEventListener('click', () => setBacklogOpen(!backlogPanel.classList.contains('is-open')));
            backlogToggle.addEventListener('dragenter', () => {
                if (draggedTaskId) setBacklogOpen(true);
            });
            backlogToggle.addEventListener('dragover', e => {
                if (draggedTaskId) e.preventDefault();
            });
            backlogToggle.addEventListener('drop', async e => {
                e.preventDefault();
                if (!draggedTaskId) return;
                const taskId = draggedTaskId;
                cleanupDraggingCards();
                clearDropIndicators();
                draggedTaskId = null;
                await window.manualMoveTask(taskId, 'Backlog', 'Backlog');
            });
            backlogTasks.addEventListener('dragover', handleDragOver);
            backlogTasks.addEventListener('dragleave', handleDragLeave);
            backlogTasks.addEventListener('drop', e => handleDrop(e, 'Backlog', 'Backlog'));
            const languageSelector = document.getElementById('language-selector');
            const syncLanguageSelector = setupStyledSelect(languageSelector);
            const syncPrimarySwimlane = setupStyledSelect(groupPrimary);
            const syncSecondarySwimlane = setupStyledSelect(groupSecondary);
            const syncTableGrouping = setupStyledSelect(tableGrouping);
            const syncTableSubgrouping = setupStyledSelect(tableSubgrouping);
            function updateTableSubgrouping() {
                tableSubgrouping.disabled = tableGrouping.value === 'none';
                for (const option of tableSubgrouping.options)
                    option.disabled = option.value !== 'none' && option.value === tableGrouping.value;
                if (tableSubgrouping.disabled || tableSubgrouping.value === tableGrouping.value)
                    tableSubgrouping.value = 'none';
                saveToStorage('kanban_tableSubgrouping', tableSubgrouping.value);
                syncTableSubgrouping();
            }
            updateTableSubgrouping();
            tableGrouping.addEventListener('change', () => {
                saveToStorage('kanban_tableGrouping', tableGrouping.value);
                syncTableGrouping();
                updateTableSubgrouping();
                renderBoard();
            });
            tableSubgrouping.addEventListener('change', () => {
                saveToStorage('kanban_tableSubgrouping', tableSubgrouping.value);
                syncTableSubgrouping();
                renderBoard();
            });
            languageSelector.addEventListener('language-selector-update', syncLanguageSelector);
            window.addEventListener('languagechange', () => {
                closeTaskActionsMenu();
                syncLanguageSelector();
                syncPrimarySwimlane();
                syncSecondarySwimlane();
                syncTableGrouping();
                syncTableSubgrouping();
                updateConnectionUI();
                renderOwnerFilterDropdown();
                renderCreatorFilterDropdown();
                renderTypeFilterDropdown();
                renderTagFilterDropdown();
                renderBoard();
                highlightSelectedCard();
                if (!document.getElementById('task-details-panel').classList.contains('hidden')) {
                    const taskId = document.getElementById('modal-task-id').value;
                    if (taskId)
                        document.getElementById('task-panel-actions').replaceChildren(createTaskActionsButton(taskId));
                    renderTaskPanelHeading(taskId, document.getElementById('modal-title').value);
                    renderTaskCreationInfo(tasks.find(task => task.id === taskId));
                }
            });
            document.getElementById('modal-title').addEventListener('input', event => {
                const taskId = document.getElementById('modal-task-id').value;
                if (taskId) renderTaskPanelHeading(taskId, event.target.value);
            });
            groupPrimary.addEventListener('change', () => {
                if (groupPrimary.value === 'NONE') {
                    groupSecondary.value = 'NONE';
                    groupSecondary.disabled = true;
                } else {
                    groupSecondary.disabled = false;
                    Array.from(groupSecondary.options).forEach(opt => {
                        opt.disabled = (opt.value === groupPrimary.value && opt.value !== 'NONE');
                    });
                }
                syncPrimarySwimlane();
                syncSecondarySwimlane();
                collapsedSwimlanes.clear();
                renderBoard();
            });
            groupSecondary.addEventListener('change', () => {
                syncSecondarySwimlane();
                collapsedSwimlanes.clear();
                renderBoard();
            });
            filterOwnerTrigger.addEventListener('click', (e) => {
                e.stopPropagation();
                closeSelectDropdowns();
                renderOwnerFilterDropdown();
                filterOwnerDropdown.classList.toggle('hidden');
                fitFilterDropdown(filterOwnerDropdown);
                filterTypeDropdown.classList.add('hidden');
                filterTagsDropdown.classList.add('hidden');
                filterCreatorDropdown.classList.add('hidden');
            });
            filterCreatorTrigger.addEventListener('click', (e) => {
                e.stopPropagation();
                closeSelectDropdowns();
                renderCreatorFilterDropdown();
                filterCreatorDropdown.classList.toggle('hidden');
                fitFilterDropdown(filterCreatorDropdown);
                filterOwnerDropdown.classList.add('hidden');
                filterTypeDropdown.classList.add('hidden');
                filterTagsDropdown.classList.add('hidden');
            });
            filterTypeTrigger.addEventListener('click', (e) => {
                e.stopPropagation();
                closeSelectDropdowns();
                renderTypeFilterDropdown();
                filterTypeDropdown.classList.toggle('hidden');
                fitFilterDropdown(filterTypeDropdown);
                filterOwnerDropdown.classList.add('hidden');
                filterTagsDropdown.classList.add('hidden');
                filterCreatorDropdown.classList.add('hidden');
            });
            filterTagsTrigger.addEventListener('click', (e) => {
                e.stopPropagation();
                closeSelectDropdowns();
                renderTagFilterDropdown();
                filterTagsDropdown.classList.toggle('hidden');
                fitFilterDropdown(filterTagsDropdown);
                filterOwnerDropdown.classList.add('hidden');
                filterTypeDropdown.classList.add('hidden');
                filterCreatorDropdown.classList.add('hidden');
            });
            filterOwnerDropdown.addEventListener('click', (e) => e.stopPropagation());
            filterCreatorDropdown.addEventListener('click', (e) => e.stopPropagation());
            filterTypeDropdown.addEventListener('click', (e) => e.stopPropagation());
            filterTagsDropdown.addEventListener('click', (e) => e.stopPropagation());
            window.addEventListener('resize', () => {
                [filterOwnerDropdown, filterCreatorDropdown, filterTypeDropdown, filterTagsDropdown,
                    document.getElementById('group-primary-dropdown'), document.getElementById('group-secondary-dropdown'),
                    document.getElementById('language-selector-dropdown'), document.getElementById('table-grouping-dropdown'),
                    document.getElementById('table-subgrouping-dropdown')]
                    .forEach(fitFilterDropdown);
            });
            document.getElementById('filter-archived').addEventListener('change', renderBoard);
            window.addEventListener('board-view-changed', event => {
                if (!document.getElementById('task-details-panel').classList.contains('hidden')) {
                    document.getElementById('task-hierarchy-section').open = event.detail !== 'kanban' ||
                        !document.getElementById('hierarchy-setup-required').classList.contains('hidden');
                    const inheritedFromTree = event.detail === 'list' && !!document.getElementById('modal-deliverable').value;
                    const inheritedFromBoard = (event.detail === 'kanban' || event.detail === 'table') &&
                        !document.getElementById('modal-task-id').value && !!newTaskInheritedProjectId;
                    ['modal-customer', 'modal-project', 'modal-deliverable'].forEach((id, index) => {
                        document.getElementById(id).disabled = inheritedFromTree || (inheritedFromBoard && index < 2);
                    });
                }
                renderBoard();
                if (restoringDeepLink || deepLinkPending || !['kanban', 'table', 'list'].includes(event.detail)) return;
                let link;
                try {
                    link = readDeepLink(window.location.href);
                } catch (error) {
                    console.error('Invalid deep link:', error);
                    return;
                }
                if (!link || link.kind === 'task') return;
                if (event.detail === 'list' && preserveHierarchyOnListSwitch) {
                    preserveHierarchyOnListSwitch = false;
                } else if (event.detail !== 'list' && !hierarchySidePanel.classList.contains('hidden')) {
                    showHierarchyEntityPanel();
                } else {
                    window.hierarchyView.openDeepLink(link.kind, link.id, {
                        preserveBoardContext: event.detail !== 'list'
                    }).then(opened => {
                        if (opened && window.viewTabs.current() === event.detail && event.detail !== 'list')
                            showHierarchyEntityPanel();
                    }).catch(error => {
                        console.error('Could not open linked item:', error);
                        showToast(t('link.openFailed', document.documentElement.lang === 'en'
                            ? 'The linked item could not be opened. Check the link and your access.'
                            : 'Das verknüpfte Element konnte nicht geöffnet werden. Link und Zugriff prüfen.'), 'warning');
                    });
                }
            });
            window.addEventListener('click', () => {
                closeTaskActionsMenu();
                closeAllFilterDropdowns();
                closeSelectDropdowns();
            });

            document.getElementById('auth-login').addEventListener('click', openLogin);
            document.getElementById('auth-logout').addEventListener('click', logout);

            await initAuth();
            await window.deepLinks.restore();

            // Initial data load and render
            updateAllDropdowns();
            document.getElementById('modal-customer').addEventListener('change', () => {
                closeModalTagsDropdown();
                renderTaskProjects();
                selectedModalTags = [];
                updateConfiguredDropdowns();
                renderModalTagsSelection();
            });
            document.getElementById('modal-project').addEventListener('change', () => {
                closeModalTagsDropdown();
                renderTaskDeliverables();
                selectedModalTags = [];
                document.getElementById('modal-type').value = '';
                updateConfiguredDropdowns();
                renderModalTagsSelection();
                if (!document.getElementById('modal-task-id').value) {
                    const assignee = document.getElementById('modal-assigneeId');
                    const project = taskHierarchy.projects.find(item => item.id === document.getElementById('modal-project').value);
                    if (!assignee.value || assignee.value === lastProjectDefaultAssignee)
                        populateAssigneeSelect(assignee, activeProjectDefaultAssigneeId(project));
                    lastProjectDefaultAssignee = activeProjectDefaultAssigneeId(project) || '';
                }
            });

            // --- Theme Toggle Logic ---
            const themeToggleDarkIcon = document.getElementById('theme-toggle-dark-icon');
            const themeToggleLightIcon = document.getElementById('theme-toggle-light-icon');

            // Change the icons inside the button based on previous settings
            if (localStorage.getItem('theme') === 'dark' || (!('theme' in localStorage) && window.matchMedia('(prefers-color-scheme: dark)').matches)) {
                themeToggleLightIcon.classList.remove('hidden');
            } else {
                themeToggleDarkIcon.classList.remove('hidden');
            }

            const themeToggleBtn = document.getElementById('theme-toggle');

            themeToggleBtn.addEventListener('click', function() {
                // toggle icons inside button
                themeToggleDarkIcon.classList.toggle('hidden');
                themeToggleLightIcon.classList.toggle('hidden');

                // if set via local storage previously
                if (localStorage.getItem('theme')) {
                    if (localStorage.getItem('theme') === 'light') {
                        document.documentElement.classList.add('dark');
                        localStorage.setItem('theme', 'dark');
                    } else {
                        document.documentElement.classList.remove('dark');
                        localStorage.setItem('theme', 'light');
                    }
                // if NOT set via local storage previously
                } else {
                    if (document.documentElement.classList.contains('dark')) {
                        document.documentElement.classList.remove('dark');
                        localStorage.setItem('theme', 'light');
                    } else {
                        document.documentElement.classList.add('dark');
                        localStorage.setItem('theme', 'dark');
                    }
                }
            });
        }
        // 
        const resizer = document.getElementById('details-resizer');
        const panel = document.getElementById('task-details-panel');
        let isResizing = false;

        // Load saved panel width
        const savedWidth = localStorage.getItem('kanban_panel_width');
        if (savedWidth) {
            panel.style.width = `${savedWidth}px`;
        }

        resizer.addEventListener('mousedown', (e) => {
            isResizing = true;
            document.body.classList.add('is-resizing');
            document.addEventListener('mousemove', handleMouseMove);
            document.addEventListener('mouseup', stopResize);
        });

        function handleMouseMove(e) {
            if (!isResizing) return;
            const newWidth = window.innerWidth - e.clientX;
            if (newWidth > 350 && newWidth < 800) { // Min and max width
                panel.style.width = `${newWidth}px`;
            }
        }

        function stopResize() {
            isResizing = false;
            document.body.classList.remove('is-resizing');
            localStorage.setItem('kanban_panel_width', panel.offsetWidth);
            document.removeEventListener('mousemove', handleMouseMove);
            document.removeEventListener('mouseup', stopResize);
        }

        const boardActions = {
            'open-project-manager': () => window.openProjectBoardManager(),
            'add-task': () => window.openAddTaskModal(),
            'add-backlog-task': () => window.openAddTaskModal('Backlog'),
            'close-details': () => window.closeDetailsPanel(),
            'time-start-now': () => setTimeToNow('start'),
            'time-end-now': () => setTimeToNow('end'),
            'add-time-entry': () => addTimeEntry(),
            'previous-week': () => previousWeek(),
            'next-week': () => nextWeek(),
            'current-week': () => goToCurrentWeek(),
            'fill-week': () => fillWeekWithTarget(),
            'clear-week': () => clearWeek(),
            'add-week-entries': () => addWeekTimeEntries(),
            'close-project-manager': () => window.closeProjectBoardManager(),
            'create-project-column': () => window.createProjectBoardColumn(),
            'save-project-leads': () => window.saveProjectBoardLeads()
        };
        document.querySelectorAll('[data-board-action]').forEach(element => {
            const action = boardActions[element.dataset.boardAction];
            if (!action) throw new Error(`Unknown board action: ${element.dataset.boardAction}`);
            element.addEventListener('click', action);
        });
        document.querySelectorAll('[data-time-adjust]').forEach(element => {
            const minutes = Number(element.dataset.timeAdjust);
            element.addEventListener('click', () =>
                minutes > 0 ? quickAddMinutes(minutes) : quickSubtractMinutes(-minutes));
        });
        document.getElementById('task-form').addEventListener('submit', window.handleFormSubmit);

        // Export functions to global scope for cross-module access
        window.loadTasksFromCloud = loadTasksFromCloud;
        window.showToast = showToast;
        window.updateAllDropdowns = updateAllDropdowns;
        window.renderBoard = renderBoard;
        window.updateConnectionUI = updateConnectionUI;
