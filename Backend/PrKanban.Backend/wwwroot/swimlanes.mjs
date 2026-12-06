export function primarySwimlaneId(group, value) {
    return `p-${group}-${value}`.replace(/\s+/g, '-');
}

export function secondarySwimlaneId(primaryId, group, value) {
    return `s-${primaryId}-${group}-${value}`.replace(/\s+/g, '-');
}

export function buildSwimlaneRows(activeTasks, boardTasks, primaryGroup, secondaryGroup, collapsed) {
    const rows = [];
    if (primaryGroup === 'NONE') {
        rows.push({ type: 'lane', tasks: activeTasks });
    } else {
        const primaryKeys = [...new Set(boardTasks.map(task => task[primaryGroup]))].sort();
        primaryKeys.forEach(primaryValue => {
            const primaryTasks = activeTasks.filter(task => task[primaryGroup] === primaryValue);
            const primaryId = primarySwimlaneId(primaryGroup, primaryValue);
            rows.push({ type: 'group', level: 1, id: primaryId, group: primaryGroup, value: primaryValue, tasks: primaryTasks });
            if (collapsed.has(primaryId)) return;

            if (secondaryGroup !== 'NONE' && secondaryGroup !== primaryGroup) {
                const secondaryKeys = [...new Set(boardTasks.map(task => task[secondaryGroup]))].sort();
                secondaryKeys.forEach(secondaryValue => {
                    const secondaryTasks = primaryTasks.filter(task => task[secondaryGroup] === secondaryValue);
                    if (secondaryTasks.length === 0) return;
                    const secondaryId = secondarySwimlaneId(primaryId, secondaryGroup, secondaryValue);
                    rows.push({ type: 'group', level: 2, id: secondaryId, group: secondaryGroup, value: secondaryValue, tasks: secondaryTasks });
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
