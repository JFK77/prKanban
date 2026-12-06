export function sortTasksByPriority(a, b) {
    const aOrder = typeof a.order === 'number' ? a.order : Number.POSITIVE_INFINITY;
    const bOrder = typeof b.order === 'number' ? b.order : Number.POSITIVE_INFINITY;
    if (aOrder !== bOrder) return aOrder - bOrder;

    const aCreated = a.createdAt || '';
    const bCreated = b.createdAt || '';
    if (aCreated !== bCreated) return aCreated.localeCompare(bCreated);

    return (a.id || '').localeCompare(b.id || '');
}

export function computeNewOrder(laneTasks, beforeTaskId) {
    const lane = laneTasks.map((task, index) => ({
        ...task,
        _order: typeof task.order === 'number' ? task.order : (index + 1) * 1024
    }));
    if (lane.length === 0) return 1024;
    if (!beforeTaskId) return lane[lane.length - 1]._order + 1024;

    const insertIndex = lane.findIndex(task => task.id === beforeTaskId);
    if (insertIndex <= 0) return lane[0]._order - 1024;

    const prev = lane[insertIndex - 1]._order;
    const next = lane[insertIndex]._order;
    if (prev >= next) return prev + 0.5;
    return prev + (next - prev) / 2;
}
