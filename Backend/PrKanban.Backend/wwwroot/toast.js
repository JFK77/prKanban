export function createToast(toast) {
    const messageElement = toast.querySelector('#toast-message');
    const icon = toast.querySelector('#toast-icon');
    const icons = {
        success: 'fa-circle-check',
        warning: 'fa-triangle-exclamation',
        error: 'fa-circle-exclamation'
    };
    let timeout;

    return (message, type = 'error') => {
        if (!Object.hasOwn(icons, type)) throw new Error(`Unknown toast type: ${type}`);
        clearTimeout(timeout);
        toast.dataset.type = type;
        icon.className = `fa-solid ${icons[type]} text-lg`;
        messageElement.textContent = message;
        toast.classList.add('show');
        timeout = setTimeout(() => toast.classList.remove('show'), 3500);
    };
}
