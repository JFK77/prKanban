export function validateAssigneeList(assignees) {
    if (!Array.isArray(assignees)) throw new Error('Invalid assignee list response');
    const ids = new Set();
    for (const assignee of assignees) {
        if (!assignee || typeof assignee.id !== 'string' || !assignee.id ||
            typeof assignee.name !== 'string' || typeof assignee.active !== 'boolean' ||
            ids.has(assignee.id))
            throw new Error('Invalid assignee list response');
        ids.add(assignee.id);
    }
    return assignees.map(assignee => ({ ...assignee }));
}

export function createAssigneeLabels(assignees) {
    const counts = new Map();
    for (const assignee of assignees)
        counts.set(assignee.name, (counts.get(assignee.name) || 0) + 1);
    const duplicatePrefixes = new Map();
    for (const assignee of assignees) {
        if (counts.get(assignee.name) <= 1) continue;
        const key = `${assignee.name}\0${assignee.id.slice(0, 8)}`;
        duplicatePrefixes.set(key, (duplicatePrefixes.get(key) || 0) + 1);
    }
    return new Map(assignees.map(assignee => [
        assignee.id,
        counts.get(assignee.name) > 1
            ? `${assignee.name} (${assignee.id.slice(0, 8)}${duplicatePrefixes.get(
                `${assignee.name}\0${assignee.id.slice(0, 8)}`) > 1 ? `…${assignee.id.slice(8)}` : ''})`
            : assignee.name
    ]));
}

export function assigneeOptions(assignees, selectedId, notAssignedLabel) {
    const labels = createAssigneeLabels(assignees);
    const options = [{ id: '', label: notAssignedLabel, active: true }];
    for (const assignee of assignees) {
        if (assignee.active || assignee.id === selectedId) {
            options.push({
                id: assignee.id,
                label: labels.get(assignee.id),
                active: assignee.active
            });
        }
    }
    return options;
}

export function assigneeLabel(assignees, id, notAssignedLabel) {
    if (!id) return notAssignedLabel;
    return createAssigneeLabels(assignees).get(id) || id;
}
