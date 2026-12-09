export function createTaskChecklists(t) {
    let selectedTaskChecklists = [];
    const collapsedChecklists = new Set();
    let checklistDragState = null;

    function clearChecklistDropIndicators() {
        document.querySelectorAll('.checklist-drop-above, .checklist-drop-below')
            .forEach(element => element.classList.remove('checklist-drop-above', 'checklist-drop-below'));
    }

    function moveChecklistEntry(entries, sourceId, targetId, placeAfter) {
        const fromIndex = entries.findIndex(entry => entry.id === sourceId);
        if (fromIndex === -1) return;
        const [moved] = entries.splice(fromIndex, 1);
        const targetIndex = entries.findIndex(entry => entry.id === targetId);
        if (targetIndex === -1) {
            entries.splice(fromIndex, 0, moved);
            return;
        }
        entries.splice(targetIndex + (placeAfter ? 1 : 0), 0, moved);
    }

    function createChecklistDragHandle(element, label, getDragState) {
        const handle = document.createElement('span');
        handle.setAttribute('aria-hidden', 'true');
        handle.title = label;
        handle.className = 'checklist-drag-handle px-1 py-1 text-slate-300 hover:text-slate-500 dark:text-slate-600 dark:hover:text-slate-400';
        handle.innerHTML = '<i class="fa-solid fa-grip-vertical" aria-hidden="true"></i>';
        handle.addEventListener('pointerdown', () => {
            element.draggable = true;
            window.addEventListener('pointerup', () => { element.draggable = false; }, { once: true });
        });
        element.addEventListener('dragstart', event => {
            event.stopPropagation();
            checklistDragState = getDragState();
            event.dataTransfer.effectAllowed = 'move';
            event.dataTransfer.setData('text/plain', '');
            element.classList.add('checklist-dragging');
        });
        element.addEventListener('dragend', () => {
            element.draggable = false;
            element.classList.remove('checklist-dragging');
            checklistDragState = null;
            clearChecklistDropIndicators();
        });
        return handle;
    }

    function attachChecklistDropTarget(element, accepts, onDrop) {
        element.addEventListener('dragover', event => {
            if (!checklistDragState || !accepts(checklistDragState)) return;
            event.preventDefault();
            event.dataTransfer.dropEffect = 'move';
            const rect = element.getBoundingClientRect();
            const placeAfter = event.clientY > rect.top + rect.height / 2;
            clearChecklistDropIndicators();
            element.classList.add(placeAfter ? 'checklist-drop-below' : 'checklist-drop-above');
        });
        element.addEventListener('dragleave', event => {
            if (!element.contains(event.relatedTarget)) {
                element.classList.remove('checklist-drop-above', 'checklist-drop-below');
            }
        });
        element.addEventListener('drop', event => {
            if (!checklistDragState || !accepts(checklistDragState)) return;
            event.preventDefault();
            event.stopPropagation();
            const rect = element.getBoundingClientRect();
            const placeAfter = event.clientY > rect.top + rect.height / 2;
            const state = checklistDragState;
            checklistDragState = null;
            clearChecklistDropIndicators();
            onDrop(state, placeAfter);
        });
    }

    function createChecklistEntryId() {
        return globalThis.crypto?.randomUUID?.() || `checklist-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    }

    function normalizeTaskChecklists(checklists) {
        if (!Array.isArray(checklists)) return [];
        return checklists.map(checklist => ({
            id: typeof checklist.id === 'string' && checklist.id ? checklist.id : createChecklistEntryId(),
            title: typeof checklist.title === 'string' ? checklist.title : t('task.checklistTitle', 'Checklist'),
            items: Array.isArray(checklist.items) ? checklist.items.map(item => ({
                id: typeof item.id === 'string' && item.id ? item.id : createChecklistEntryId(),
                text: typeof item.text === 'string' ? item.text : '',
                isCompleted: item.isCompleted === true
            })) : []
        }));
    }

    function serializeTaskChecklists() {
        return selectedTaskChecklists.map(checklist => ({
            id: checklist.id,
            title: checklist.title.trim() || t('task.checklistTitle', 'Checklist'),
            items: checklist.items
                .filter(item => item.text.trim())
                .map(item => ({ ...item, text: item.text.trim() }))
        }));
    }

    function updateTaskChecklistProgress() {
        const items = selectedTaskChecklists.flatMap(checklist => checklist.items);
        const completed = items.filter(item => item.isCompleted).length;
        const open = items.length - completed;
        const percent = items.length ? Math.round((completed / items.length) * 100) : 0;
        document.getElementById('task-checklist-open-count').textContent =
            t('task.checklistOpen', '{count} open', { count: open });
        document.getElementById('task-checklist-progress').style.width = `${percent}%`;
        document.getElementById('task-checklist-progressbar').setAttribute('aria-valuenow', String(percent));
    }

    function addTaskChecklistItem(checklist, input) {
        const text = input.value.trim();
        if (!text) {
            input.focus();
            return;
        }
        const item = { id: createChecklistEntryId(), text, isCompleted: false };
        checklist.items.push(item);
        renderTaskChecklists();
        const itemInput = [...document.querySelectorAll('[data-checklist-item-text]')]
            .find(element => element.dataset.itemId === item.id);
        itemInput?.focus();
    }

    function renderTaskChecklists() {
        const list = document.getElementById('task-checklist-list');
        const hideCompleted = document.getElementById('task-hide-completed').checked;
        list.replaceChildren();
        document.getElementById('task-checklist-empty')
            .classList.toggle('hidden', selectedTaskChecklists.length > 0);

        selectedTaskChecklists.forEach(checklist => {
            const collapsed = collapsedChecklists.has(checklist.id);
            const card = document.createElement('section');
            card.className = 'rounded-xl border border-slate-200 bg-white p-3 space-y-3 dark:border-slate-700 dark:bg-slate-800/50';
            card.dataset.checklistId = checklist.id;
            const heading = document.createElement('div');
            heading.className = 'flex items-center gap-2';
            const dragHandle = createChecklistDragHandle(
                card,
                t('task.reorderChecklist', 'Drag to reorder checklist'),
                () => ({ type: 'checklist', checklistId: checklist.id })
            );
            attachChecklistDropTarget(
                card,
                state => state.type === 'checklist' && state.checklistId !== checklist.id,
                (state, placeAfter) => {
                    moveChecklistEntry(selectedTaskChecklists, state.checklistId, checklist.id, placeAfter);
                    renderTaskChecklists();
                }
            );
            const collapseButton = document.createElement('button');
            collapseButton.type = 'button';
            collapseButton.setAttribute('aria-expanded', String(!collapsed));
            collapseButton.setAttribute('aria-label', collapsed
                ? t('task.expandChecklist', 'Expand checklist')
                : t('task.collapseChecklist', 'Collapse checklist'));
            collapseButton.title = collapseButton.getAttribute('aria-label');
            collapseButton.className = 'rounded-lg px-1.5 py-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-700 dark:hover:text-slate-300';
            collapseButton.innerHTML = `<i class="fa-solid ${collapsed ? 'fa-chevron-right' : 'fa-chevron-down'}" aria-hidden="true"></i>`;
            collapseButton.addEventListener('click', () => {
                if (collapsedChecklists.has(checklist.id)) {
                    collapsedChecklists.delete(checklist.id);
                } else {
                    collapsedChecklists.add(checklist.id);
                }
                renderTaskChecklists();
            });
            const title = document.createElement('input');
            title.type = 'text';
            title.value = checklist.title;
            title.placeholder = t('task.checklistTitlePlaceholder', 'Checklist name');
            title.setAttribute('aria-label', t('task.checklistTitle', 'Checklist'));
            title.className = 'min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-sm font-medium text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-white';
            title.addEventListener('input', () => { checklist.title = title.value; });
            const removeChecklist = document.createElement('button');
            removeChecklist.type = 'button';
            removeChecklist.setAttribute('aria-label', t('task.removeChecklist', 'Remove checklist'));
            removeChecklist.title = t('task.removeChecklist', 'Remove checklist');
            removeChecklist.className = 'rounded-lg px-2 py-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-500/10';
            removeChecklist.innerHTML = '<i class="fa-solid fa-trash-can" aria-hidden="true"></i>';
            removeChecklist.addEventListener('click', () => {
                selectedTaskChecklists = selectedTaskChecklists.filter(item => item.id !== checklist.id);
                renderTaskChecklists();
            });
            const completedCount = checklist.items.filter(item => item.isCompleted).length;
            const countBadge = document.createElement('span');
            countBadge.className = 'shrink-0 text-xs tabular-nums text-slate-400 dark:text-slate-500';
            countBadge.textContent = `${completedCount}/${checklist.items.length}`;
            heading.append(dragHandle, collapseButton, title, countBadge, removeChecklist);

            const items = document.createElement('div');
            items.className = 'space-y-2';
            checklist.items.filter(item => !hideCompleted || !item.isCompleted).forEach(item => {
                const row = document.createElement('div');
                row.className = 'flex items-center gap-2';
                const itemHandle = createChecklistDragHandle(
                    row,
                    t('task.reorderChecklistItem', 'Drag to reorder item'),
                    () => ({ type: 'item', checklistId: checklist.id, itemId: item.id })
                );
                attachChecklistDropTarget(
                    row,
                    state => state.type === 'item' && state.checklistId === checklist.id && state.itemId !== item.id,
                    (state, placeAfter) => {
                        moveChecklistEntry(checklist.items, state.itemId, item.id, placeAfter);
                        renderTaskChecklists();
                    }
                );
                const completed = document.createElement('input');
                completed.type = 'checkbox';
                completed.checked = item.isCompleted;
                completed.setAttribute('aria-label', item.text || t('task.checklistItemPlaceholder', 'Add item'));
                completed.className = 'h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500';
                const text = document.createElement('input');
                text.type = 'text';
                text.value = item.text;
                text.dataset.checklistItemText = 'true';
                text.dataset.checklistId = checklist.id;
                text.dataset.itemId = item.id;
                text.setAttribute('aria-label', t('task.checklistItemPlaceholder', 'Add item'));
                text.className = 'min-w-0 flex-1 border-0 bg-transparent px-1 py-1 text-sm text-slate-700 focus:outline-none focus:ring-0 dark:text-slate-200';
                text.classList.toggle('line-through', item.isCompleted);
                text.classList.toggle('text-slate-400', item.isCompleted);
                text.addEventListener('input', () => { item.text = text.value; });
                completed.addEventListener('change', () => {
                    item.isCompleted = completed.checked;
                    text.classList.toggle('line-through', item.isCompleted);
                    text.classList.toggle('text-slate-400', item.isCompleted);
                    updateTaskChecklistProgress();
                    if (hideCompleted && item.isCompleted) renderTaskChecklists();
                });
                const removeItem = document.createElement('button');
                removeItem.type = 'button';
                removeItem.setAttribute('aria-label', t('task.removeChecklistItem', 'Remove item'));
                removeItem.title = t('task.removeChecklistItem', 'Remove item');
                removeItem.className = 'rounded-lg px-2 py-1 text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-500/10';
                removeItem.innerHTML = '<i class="fa-solid fa-xmark" aria-hidden="true"></i>';
                removeItem.addEventListener('click', () => {
                    checklist.items = checklist.items.filter(existing => existing.id !== item.id);
                    renderTaskChecklists();
                });
                row.append(itemHandle, completed, text, removeItem);
                items.append(row);
            });

            const addRow = document.createElement('div');
            addRow.className = 'flex items-center gap-2';
            const addInput = document.createElement('input');
            addInput.type = 'text';
            addInput.placeholder = t('task.checklistItemPlaceholder', 'Add item');
            addInput.className = 'min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-sm text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200';
            const addItem = () => addTaskChecklistItem(checklist, addInput);
            addInput.addEventListener('keydown', event => {
                if (event.key === 'Enter') {
                    event.preventDefault();
                    addItem();
                }
            });
            const addButton = document.createElement('button');
            addButton.type = 'button';
            addButton.textContent = t('task.addChecklistItem', 'Add item');
            addButton.className = 'rounded-lg px-2 py-1.5 text-xs font-medium text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-700';
            addButton.addEventListener('click', addItem);
            addRow.append(addInput, addButton);
            card.append(heading);
            if (!collapsed) card.append(items, addRow);
            list.append(card);
        });
        updateTaskChecklistProgress();
    }

    function resetTaskChecklistView() {
        document.getElementById('task-hide-completed').checked = false;
        document.getElementById('task-checklists-content').classList.remove('hidden');
        document.getElementById('task-checklists-toggle').setAttribute('aria-expanded', 'true');
        document.getElementById('task-checklists-chevron').classList.replace('fa-chevron-right', 'fa-chevron-down');
        renderTaskChecklists();
    }

    function addTaskChecklist() {
        selectedTaskChecklists.push({
            id: createChecklistEntryId(),
            title: t('task.checklistTitle', 'Checklist'),
            items: []
        });
        resetTaskChecklistView();
    }

    document.getElementById('task-add-checklist-top').addEventListener('click', addTaskChecklist);
    document.getElementById('task-add-checklist-bottom').addEventListener('click', addTaskChecklist);
    document.getElementById('task-hide-completed').addEventListener('change', renderTaskChecklists);
    document.getElementById('task-checklists-toggle').addEventListener('click', event => {
        const button = event.currentTarget;
        const expanded = button.getAttribute('aria-expanded') === 'true';
        button.setAttribute('aria-expanded', String(!expanded));
        document.getElementById('task-checklists-content').classList.toggle('hidden', expanded);
        document.getElementById('task-checklists-chevron').classList.toggle('fa-chevron-down', !expanded);
        document.getElementById('task-checklists-chevron').classList.toggle('fa-chevron-right', expanded);
    });
    window.addEventListener('languagechange', renderTaskChecklists);

    return {
        reset(checklists = []) {
            selectedTaskChecklists = normalizeTaskChecklists(checklists);
            collapsedChecklists.clear();
            resetTaskChecklistView();
        },
        serialize: serializeTaskChecklists
    };
}
