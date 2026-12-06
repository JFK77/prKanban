export function showDayConflictDialog(dayName, existingHours) {
    return new Promise((resolve) => {
        const overlay = document.createElement('div');
        overlay.className = 'fixed inset-0 bg-black/50 dark:bg-black/70 flex items-center justify-center z-50';

        const panel = document.createElement('div');
        panel.className = 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg shadow-lg p-6 max-w-md';

        const heading = document.createElement('h3');
        heading.className = 'text-lg font-semibold text-slate-900 dark:text-white mb-2';
        const icon = document.createElement('i');
        icon.className = 'fa-solid fa-exclamation-triangle text-amber-600 mr-2';
        heading.append(icon, document.createTextNode('Konflikt erkannt'));

        const details = document.createElement('p');
        details.className = 'text-sm text-slate-700 dark:text-slate-300 mb-4';
        details.append(document.createTextNode(`${String(dayName)} hat bereits `));
        const hours = document.createElement('strong');
        hours.textContent = `${existingHours.toFixed(1)}h`;
        details.append(hours, document.createTextNode(' erfasst (≥ 8h).'));

        const question = document.createElement('p');
        question.className = 'text-sm text-slate-600 dark:text-slate-400 mb-6';
        question.textContent = 'Was möchten Sie tun? Ersetzen entfernt alle Zeiteinträge dieser Tage für diesen Task, auch die anderer Benutzer.';

        const actions = document.createElement('div');
        actions.className = 'flex gap-2';

        let settled = false;
        let timeoutId;
        const listeners = [];
        const finish = (result) => {
            if (settled) return;
            settled = true;
            clearTimeout(timeoutId);
            for (const [button, listener] of listeners)
                button.removeEventListener('click', listener);
            overlay.remove();
            resolve(result);
        };
        const addAction = (label, className, result) => {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = className;
            button.textContent = label;
            const listener = () => finish(result);
            button.addEventListener('click', listener);
            listeners.push([button, listener]);
            actions.append(button);
        };

        addAction('Abbrechen', 'flex-1 px-3 py-2 bg-slate-200 dark:bg-slate-700 text-slate-900 dark:text-white rounded-md text-sm font-medium hover:bg-slate-300 dark:hover:bg-slate-600', 'cancel');
        addAction('Ergänzen', 'flex-1 px-3 py-2 bg-blue-600 text-white rounded-md text-sm font-medium hover:bg-blue-700', 'append');
        addAction('Ersetzen', 'flex-1 px-3 py-2 bg-orange-600 text-white rounded-md text-sm font-medium hover:bg-orange-700', 'replace');

        panel.append(heading, details, question, actions);
        overlay.append(panel);
        document.body.append(overlay);

        timeoutId = setTimeout(() => finish('cancel'), 60000);
    });
}
