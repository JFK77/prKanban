export function createMultiFilterDropdown({ document, t, fitFilterDropdown }) {
    function updateMultiFilterLabel(labelId, selectedItems, allText, singularSuffix, pluralSuffix) {
        const labelEl = document.getElementById(labelId);
        if (!labelEl) return;
        if (selectedItems.length === 0) {
            labelEl.textContent = allText;
        } else if (selectedItems.length === 1) {
            labelEl.textContent = selectedItems[0];
        } else {
            labelEl.textContent = `${selectedItems.length} ${selectedItems.length === 1 ? singularSuffix : pluralSuffix}`;
        }
    }

    return function renderMultiFilterDropdown({
        dropdownEl,
        selectedItems,
        options,
        onReset,
        onToggle,
        resetLabel,
        emptyLabel = t('board.noEntries', 'Keine Einträge vorhanden'),
        labelId,
        allLabel,
        singularSuffix,
        pluralSuffix
    }) {
        if (!dropdownEl) return;

        dropdownEl.replaceChildren();
        const reset = document.createElement('button');
        reset.type = 'button';
        reset.className = 'w-full text-left px-3 py-2 text-sm hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2 border-b border-slate-200 dark:border-slate-700';
        const resetCheckbox = document.createElement('input');
        resetCheckbox.type = 'checkbox';
        resetCheckbox.checked = selectedItems.length === 0;
        resetCheckbox.className = 'pointer-events-none';
        const resetText = document.createElement('span');
        resetText.className = 'font-semibold text-slate-700 dark:text-slate-200';
        resetText.textContent = resetLabel;
        reset.append(resetCheckbox, resetText);
        reset.addEventListener('click', onReset);
        dropdownEl.append(reset);
        if (options.length === 0) {
            const empty = document.createElement('div');
            empty.className = 'px-3 py-2 text-xs text-slate-500 dark:text-slate-400';
            empty.textContent = emptyLabel;
            dropdownEl.append(empty);
        }
        for (const option of options) {
            const label = document.createElement('label');
            label.className = 'w-full px-3 py-2 text-sm hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2 cursor-pointer';
            const checkbox = document.createElement('input');
            checkbox.type = 'checkbox';
            checkbox.checked = selectedItems.includes(option);
            checkbox.addEventListener('change', () => onToggle(option));
            const text = document.createElement('span');
            text.className = 'text-slate-700 dark:text-slate-200';
            text.textContent = option;
            label.append(checkbox, text);
            dropdownEl.append(label);
        }
        updateMultiFilterLabel(labelId, selectedItems, allLabel, singularSuffix, pluralSuffix);
        fitFilterDropdown(dropdownEl);
    };
}
