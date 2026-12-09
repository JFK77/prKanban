export function getContextTasks(tasks, activeProjectBoardId, activeCustomerId, projectBoardOptions) {
    if (activeProjectBoardId) return tasks.filter(task => task.projectId === activeProjectBoardId);
    if (!activeCustomerId) return tasks;
    const projectIds = new Set(projectBoardOptions
        .filter(project => project.customerId === activeCustomerId)
        .map(project => project.id));
    return tasks.filter(task => projectIds.has(task.projectId));
}

export function matchesBoardFilters(task, {
    selectedFilterAssignees,
    selectedFilterCreators,
    selectedFilterTypes,
    selectedFilterTags,
    showArchived
}) {
    const ownerMatch = selectedFilterAssignees.length === 0 ||
        selectedFilterAssignees.includes(task.assigneeId || '');
    const creatorMatch = selectedFilterCreators.length === 0 || selectedFilterCreators.includes(task.userId);
    const typeMatch = selectedFilterTypes.length === 0 || selectedFilterTypes.includes(JSON.stringify([task.projectId || '', task.taskType]));
    const tags = Array.isArray(task.tags) ? task.tags : [];
    const tagMatch = selectedFilterTags.length === 0 || tags.some(tag => selectedFilterTags.includes(JSON.stringify([task.projectId || '', tag])));
    const archiveMatch = showArchived ? task.isArchived === true : task.isArchived !== true;
    return ownerMatch && creatorMatch && typeMatch && tagMatch && archiveMatch;
}

export function filterBoardTasks(tasks, context, filters) {
    return getContextTasks(
        tasks,
        context.activeProjectBoardId,
        context.activeCustomerId,
        context.projectBoardOptions
    ).filter(task => matchesBoardFilters(task, filters));
}
