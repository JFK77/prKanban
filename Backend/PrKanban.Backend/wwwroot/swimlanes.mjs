export function primarySwimlaneId(group, value) {
    return `p-${group}-${value}`.replace(/\s+/g, '-');
}

export function secondarySwimlaneId(primaryId, group, value) {
    return `s-${primaryId}-${group}-${value}`.replace(/\s+/g, '-');
}

export function buildSwimlaneRows(activeTasks, boardTasks, primaryGroup, secondaryGroup, collapsed,
    getGroupKey = (task, group) => task[group],
    getGroupLabel = (task, group, key) => key ?? '') {
    const rows = [];
    if (primaryGroup === 'NONE') {
        rows.push({ type: 'lane', tasks: activeTasks });
    } else {
        const primaryKeys = [...new Set(boardTasks.map(task => getGroupKey(task, primaryGroup)))]
            .sort((a, b) => String(a ?? '').localeCompare(String(b ?? '')));
        primaryKeys.forEach(primaryValue => {
            const primaryTasks = activeTasks.filter(task => getGroupKey(task, primaryGroup) === primaryValue);
            const primaryId = primarySwimlaneId(primaryGroup, primaryValue);
            rows.push({ type: 'group', level: 1, id: primaryId, key: primaryValue, group: primaryGroup,
                value: getGroupLabel(primaryTasks[0] || boardTasks.find(task =>
                    getGroupKey(task, primaryGroup) === primaryValue), primaryGroup, primaryValue), tasks: primaryTasks });
            if (collapsed.has(primaryId)) return;

            if (secondaryGroup !== 'NONE' && secondaryGroup !== primaryGroup) {
                const secondaryKeys = [...new Set(boardTasks
                    .filter(task => getGroupKey(task, primaryGroup) === primaryValue)
                    .map(task => getGroupKey(task, secondaryGroup)))]
                    .sort((a, b) => String(a ?? '').localeCompare(String(b ?? '')));
                secondaryKeys.forEach(secondaryValue => {
                    const secondaryTasks = primaryTasks.filter(task =>
                        getGroupKey(task, secondaryGroup) === secondaryValue);
                    if (secondaryTasks.length === 0) return;
                    const secondaryId = secondarySwimlaneId(primaryId, secondaryGroup, secondaryValue);
                    rows.push({ type: 'group', level: 2, id: secondaryId, key: secondaryValue, group: secondaryGroup,
                        value: getGroupLabel(secondaryTasks[0], secondaryGroup, secondaryValue), tasks: secondaryTasks });
                    if (!collapsed.has(secondaryId)) {
                        rows.push({ type: 'lane', tasks: secondaryTasks });
                    }
                });
            } else {
                rows.push({ type: 'lane', tasks: primaryTasks });
            }
        });
    }
    return rows;
}
