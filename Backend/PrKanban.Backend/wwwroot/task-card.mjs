export function createTaskCardRenderer({
    document,
    getTaskTypeColor,
    safeTagColor,
    escapeHtml,
    safeExternalUrl,
    t,
    getAssigneeLabel = task => task.owner || t('task.notAssigned', 'Not Assigned'),
    handleDragStart,
    handleDragEnd,
    selectTask,
    createTaskActionsButton,
    getTagsConfig
}) {
    return function createCard(task) {
        const card = document.createElement('div');
        let cardClasses = "board-task-card bg-white dark:bg-slate-800/90 border border-slate-200 dark:border-slate-700/60 rounded-lg p-3 hover:border-blue-500/50 cursor-pointer transition-all select-none relative group";
        if (task.isArchived) {
            cardClasses += " card-archived";
        }
        card.className = cardClasses;
        card.setAttribute('draggable', !task.isArchived); // Disable drag for archived cards
        card.setAttribute('data-task-id', task.id);

        const typeColor = getTaskTypeColor(task.taskType, task.projectId);
        card.style.borderLeft = `4px solid ${typeColor}`;

        card.addEventListener('dragstart', e => handleDragStart(e, task.id));
        card.addEventListener('dragend', handleDragEnd);
        card.addEventListener('click', e => selectTask(task.id, e));

        let tagsHtml = '';
        if (task.tags && task.tags.length > 0) {
            const tagsConfig = getTagsConfig(task.projectId);
            tagsHtml = `<div class="flex flex-wrap gap-1 mt-2">${task.tags.map(tag => {
                const colHex = safeTagColor(tagsConfig[tag]);
                return `<span class="border text-[9px] px-1.5 py-0.5 rounded font-bold" style="background-color: ${colHex}20; color: ${colHex}; border-color: ${colHex}40">${escapeHtml(tag)}</span>`;
            }).join('')}</div>`;
        }

        let descriptionIconHtml = '';
        if (task.description && task.description.replace(/<[^>]*>/g, '').trim().length > 0) {
            descriptionIconHtml = `<i class="fa-solid fa-align-left text-slate-400 dark:text-slate-500" title="${escapeHtml(t('task.hasDescription', 'Diese Aufgabe hat eine Beschreibung'))}"></i>`;
        }

        let linksHtml = '';
        const d365Url = safeExternalUrl(task.d365Link);
        const timeUrl = safeExternalUrl(task.timeLink);
        if (d365Url) {
            linksHtml += `<a href="${escapeHtml(d365Url)}" target="_blank" rel="noopener noreferrer" title="${escapeHtml(t('task.openD365', 'D365 Task öffnen'))}" data-task-external-link class="text-blue-400 hover:text-blue-300 transition-colors"><i class="fa-solid fa-up-right-from-square text-xs"></i></a>`;
        }
        if (timeUrl) {
            linksHtml += `<a href="${escapeHtml(timeUrl)}" target="_blank" rel="noopener noreferrer" title="${escapeHtml(t('task.openTimeTracking', 'Zeiterfassung öffnen'))}" data-task-external-link class="text-emerald-400 hover:text-emerald-300 transition-colors"><i class="fa-solid fa-clock text-xs"></i></a>`;
        }

        card.innerHTML = `
            <div class="flex justify-between items-start gap-1 mb-1.5">
                <div class="flex items-center gap-1.5">
                    ${task.taskNumber ? `<span class="text-[10px] whitespace-nowrap text-slate-500 dark:text-slate-400 font-bold bg-slate-100 dark:bg-slate-900/60 px-1.5 py-0.5 rounded border border-slate-200 dark:border-slate-700/50">${escapeHtml(task.taskNumber)}</span>` : ''}
                    <div class="flex items-center gap-2">
                        ${descriptionIconHtml}
                        ${linksHtml}
                    </div>
                </div>
                <span class="card-task-actions"></span>
            </div>
            <h4 class="text-xs font-semibold text-slate-800 dark:text-white leading-tight mb-1 line-clamp-2">${escapeHtml(task.title)}</h4>
            ${tagsHtml}
            <div class="space-y-1.5 border-t border-slate-200 dark:border-slate-700/40 pt-2 mt-2 text-[10px]">
                <div class="flex items-center gap-1.5 text-slate-600 dark:text-slate-300"><i class="fa-solid fa-user text-[9px] text-slate-400 dark:text-slate-500"></i><span>${escapeHtml(t('board.owner', 'Zugewiesen an'))}: <strong class="text-slate-800 dark:text-white">${escapeHtml(getAssigneeLabel(task))}</strong></span></div>
                <div class="flex items-center gap-1.5 text-slate-600 dark:text-slate-300"><i class="fa-solid fa-building-user text-[9px] text-slate-400 dark:text-slate-500"></i><span>${escapeHtml(t('board.customer', 'Kunde'))}: <strong class="text-slate-800 dark:text-white">${escapeHtml(task.customer)}</strong></span></div>
                <div class="flex items-center gap-1.5 text-slate-600 dark:text-slate-300"><i class="fa-solid fa-gears text-[9px] text-slate-400 dark:text-slate-500"></i><span>${escapeHtml(t('board.type', 'Typ'))}: <strong class="text-slate-800 dark:text-white">${escapeHtml(task.taskType)}</strong></span></div>
            </div>
        `;
        card.querySelectorAll('[data-task-external-link]').forEach(link =>
            link.addEventListener('click', event => event.stopPropagation()));
        card.querySelector('.card-task-actions').append(createTaskActionsButton(task.id));
        return card;
    };
}
