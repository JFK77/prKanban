const kinds = new Set(['task', 'deliverable', 'project', 'customer']);

export function readDeepLink(href) {
    const url = new URL(href);
    const kind = url.searchParams.get('item');
    const id = url.searchParams.get('id');
    if (!kind && !id) return null;
    if (!kinds.has(kind) || !id) throw new Error('Invalid deep link');
    return {
        kind, id,
        customer: url.searchParams.get('boardCustomer') || '',
        project: url.searchParams.get('boardProject') || ''
    };
}

export function deepLinkUrl(href, { kind, id, view, customer, project }) {
    const url = new URL(href);
    if (kind && id) {
        if (!kinds.has(kind)) throw new Error('Invalid deep link kind');
        url.searchParams.set('item', kind);
        url.searchParams.set('id', id);
    } else {
        url.searchParams.delete('item');
        url.searchParams.delete('id');
    }
    if (view === 'kanban') url.searchParams.delete('view');
    else if (view) url.searchParams.set('view', view);
    if (customer) url.searchParams.set('boardCustomer', customer);
    else url.searchParams.delete('boardCustomer');
    if (project) url.searchParams.set('boardProject', project);
    else url.searchParams.delete('boardProject');
    return url.toString();
}
