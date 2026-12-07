export function normalizeTaskPayload(taskData, isUpdate = false) {
    const now = new Date().toISOString();
    const base = { ...taskData };
    if (!isUpdate) {
        base.createdAt = base.createdAt || now;
    }
    base.updatedAt = now;

    // Convert frontend field names to API field names
    if (base.column !== undefined) {
        base.columnName = base.column;
        delete base.column;
    }
    if (base.subColumn !== undefined) {
        base.subColumnName = base.subColumn;
        delete base.subColumn;
    }

    return base;
}

export function formatTaskCreationDate(value) {
    if (!value) return '—';
    const utc = /(?:Z|[+-]\d{2}:\d{2})$/i.test(value) ? value : `${value}Z`;
    const date = new Date(utc);
    return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString(document.documentElement.lang);
}

// Konvertiert API-Task-Format zum Frontend-Format
export function normalizeTaskFromAPI(apiTask) {
    const column = normalizeColumnName(apiTask.columnName || "ToDo");
    return {
        id: apiTask.id,
        taskNumber: apiTask.taskNumber,
        title: apiTask.title,
        description: apiTask.description || "",
        assigneeId: apiTask.assigneeId ?? null,
        owner: apiTask.owner ?? null,
        customer: apiTask.customerName || apiTask.customer || "No Customer",
        deliverableId: apiTask.deliverableId,
        projectId: apiTask.projectId,
        projectBoardColumnId: apiTask.projectBoardColumnId,
        projectBoardSortOrder: apiTask.projectBoardSortOrder,
        projectName: apiTask.projectName,
        deliverableName: apiTask.deliverableName,
        taskType: apiTask.taskType || "Task",
        column,
        subColumn: column === "Backlog" ? "Backlog" : (apiTask.subColumnName || "Doing"),
        isArchived: apiTask.isArchived || false,
        order: apiTask.order,
        tags: apiTask.tags || [],
        checklists: Array.isArray(apiTask.checklists) ? apiTask.checklists : [],
        estimatedHours: apiTask.estimatedHours ?? null,
        budgetHours: apiTask.budgetHours ?? null,
        billingType: apiTask.billingType ?? null,
        taskTypeColor: undefined, // Wird von Frontend berechnet
        d365Link: apiTask.d365Link || "",
        timeLink: apiTask.timeLink || "",
        userId: apiTask.userId,
        createdBy: apiTask.createdBy,
        createdAt: apiTask.createdAt,
        statusHistory: Array.isArray(apiTask.statusHistory) ? apiTask.statusHistory : null,
        updatedAt: apiTask.updatedAt
    };
}

export function normalizeColumnName(columnName) {
    if (!columnName) return "ToDo";
    const mapping = {
        "backlog": "Backlog",
        "todo": "ToDo",
        "to do": "ToDo",
        "analysis": "Analysis",
        "inprogress": "InProgress",
        "in progress": "InProgress",
        "done": "Done"
    };
    return mapping[columnName.toLowerCase()] || columnName;
}
