export function createTaskAttachments({ t, showToast, getSelectedDescriptionImage, clearSelectedDescriptionImage }) {
    let pendingTaskUploads = [];
    let pendingUploadTaskId = null;
    let currentTaskAttachments = [];

    function renderTaskAttachments(attachments = currentTaskAttachments) {
        const list = document.getElementById('task-attachment-list');
        list.replaceChildren();

        for (const attachment of attachments) {
            const row = document.createElement('div');
            row.className = 'flex items-center justify-between gap-3 rounded-lg bg-slate-100 dark:bg-slate-800 px-3 py-2 text-xs';
            const link = document.createElement('a');
            link.className = 'min-w-0 flex-1 truncate text-blue-600 dark:text-blue-400 hover:underline';
            link.href = window.TaskAPI.taskAttachmentContentUrl(attachment.taskId, attachment.id);
            link.textContent = `${attachment.fileName} (${(attachment.sizeBytes / 1024 / 1024).toFixed(2)} MB)`;
            link.download = attachment.fileName;
            const remove = document.createElement('button');
            remove.type = 'button';
            remove.className = 'rounded px-2 py-1 text-slate-500 hover:bg-red-100 hover:text-red-600 dark:hover:bg-red-950';
            remove.setAttribute('aria-label', t('task.removeAttachment', 'Anhang entfernen'));
            remove.textContent = t('common.delete', 'Löschen');
            remove.addEventListener('click', async () => {
                try {
                    await window.TaskAPI.deleteTaskAttachment(attachment.taskId, attachment.id);
                    await loadTaskAttachments(attachment.taskId);
                } catch (error) {
                    console.error('Could not delete task attachment:', error);
                    showToast(t('task.attachmentDeleteFailed', 'Anhang konnte nicht gelöscht werden.'));
                }
            });
            row.append(link, remove);
            list.append(row);
        }

        for (const upload of pendingTaskUploads) {
            const row = document.createElement('div');
            row.className = 'flex items-center justify-between gap-3 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 px-3 py-2 text-xs';
            const label = document.createElement('span');
            label.className = 'min-w-0 flex-1 truncate text-slate-500';
            label.textContent = `${upload.file.name} (${t('task.pendingUpload', 'wird hochgeladen')})`;
            const remove = document.createElement('button');
            remove.type = 'button';
            remove.className = 'rounded px-2 py-1 text-slate-500 hover:text-red-600';
            remove.setAttribute('aria-label', t('task.removeAttachment', 'Anhang entfernen'));
            remove.textContent = t('common.delete', 'Löschen');
            remove.addEventListener('click', () => {
                if (upload.token) {
                    const image = [...document.querySelectorAll('#modal-description img')]
                        .find(element => element.alt === upload.token);
                    if (image === getSelectedDescriptionImage()) clearSelectedDescriptionImage();
                    image?.remove();
                }
                if (upload.objectUrl) URL.revokeObjectURL(upload.objectUrl);
                pendingTaskUploads = pendingTaskUploads.filter(item => item !== upload);
                renderTaskAttachments(attachments);
            });
            row.append(label, remove);
            list.append(row);
        }
    }

    async function loadTaskAttachments(taskId) {
        const list = document.getElementById('task-attachment-list');
        if (!taskId) {
            renderTaskAttachments([]);
            return;
        }
        try {
            const attachments = await window.TaskAPI.getTaskAttachments(taskId);
            if (document.getElementById('modal-task-id').value !== taskId) return;
            currentTaskAttachments = Array.isArray(attachments) ? attachments : attachments.data || [];
            renderTaskAttachments();
        } catch (error) {
            if (document.getElementById('modal-task-id').value !== taskId) return;
            console.error('Could not load task attachments:', error);
            showToast(t('task.attachmentLoadFailed', 'Anhänge konnten nicht geladen werden.'));
            currentTaskAttachments = [];
            list.replaceChildren();
        }
    }

    async function uploadPendingTaskAttachments(taskId) {
        let uploadedInlineImage = false;
        for (const upload of [...pendingTaskUploads]) {
            try {
                const attachment = await window.TaskAPI.uploadTaskAttachment(
                    taskId, upload.file, Boolean(upload.token));
                if (upload.token) {
                    const image = [...document.querySelectorAll('#modal-description img')]
                        .find(element => element.alt === upload.token);
                    if (image) {
                        image.src = window.TaskAPI.taskAttachmentContentUrl(taskId, attachment.id);
                        image.alt = upload.file.name;
                    }
                    uploadedInlineImage = true;
                }
                if (upload.objectUrl) URL.revokeObjectURL(upload.objectUrl);
                pendingTaskUploads = pendingTaskUploads.filter(item => item !== upload);
            } catch (error) {
                console.error('Could not upload task attachment:', error);
                showToast(t('task.attachmentUploadFailed', 'Anhang konnte nicht hochgeladen werden: {error}', {
                    error: error.message || t('common.unknownError', 'Unbekannter Fehler')
                }));
                return { success: false, uploadedInlineImage };
            }
        }
        await loadTaskAttachments(taskId);
        return { success: true, uploadedInlineImage };
    }

    function clearPendingTaskUploads() {
        pendingTaskUploads.forEach(upload => {
            if (upload.objectUrl) URL.revokeObjectURL(upload.objectUrl);
        });
        pendingTaskUploads = [];
        pendingUploadTaskId = null;
    }

    function initialize(descriptionEditor) {
        const attachmentInput = document.getElementById('task-attachment-input');
        document.getElementById('task-attachment-add').addEventListener('click', () => attachmentInput.click());
        attachmentInput.addEventListener('change', () => {
            for (const file of attachmentInput.files || []) {
                if (file.size > 20 * 1024 * 1024) {
                    showToast(t('task.attachmentTooLarge', 'Dateien dürfen höchstens 20 MB groß sein.'), 'warning');
                    continue;
                }
                pendingTaskUploads.push({ file, token: null, objectUrl: null });
            }
            attachmentInput.value = "";
            renderTaskAttachments();
        });

        if (descriptionEditor) {
            descriptionEditor.addEventListener('paste', event => {
                const imageItem = [...(event.clipboardData?.items || [])]
                    .find(item => item.kind === 'file' && item.type.startsWith('image/'));
                if (!imageItem) return;
                event.preventDefault();
                const file = imageItem.getAsFile();
                if (!file) return;
                if (!['image/png', 'image/jpeg', 'image/gif', 'image/webp'].includes(file.type)) {
                    showToast(t('task.inlineImageInvalid', 'Dieses Bildformat kann nicht direkt eingefügt werden. Bitte PNG, JPEG, GIF oder WebP verwenden.'), 'warning');
                    return;
                }
                if (file.size > 20 * 1024 * 1024) {
                    showToast(t('task.attachmentTooLarge', 'Dateien dürfen höchstens 20 MB groß sein.'), 'warning');
                    return;
                }
                const extension = file.type.split('/')[1].replace('jpeg', 'jpg');
                const namedFile = new File([file], file.name || `pasted-image-${Date.now()}.${extension}`, { type: file.type });
                const token = `pending-image-${Date.now()}-${Math.random().toString(36).slice(2)}`;
                const objectUrl = URL.createObjectURL(namedFile);
                pendingTaskUploads.push({ file: namedFile, token, objectUrl });
                document.execCommand('insertHTML', false,
                    `<img src="${objectUrl}" alt="${token}">`);
                renderTaskAttachments();
            });
        }
    }

    return {
        clearPendingTaskUploads,
        initialize,
        loadTaskAttachments,
        renderTaskAttachments,
        uploadPendingTaskAttachments,
        get pendingCount() {
            return pendingTaskUploads.length;
        },
        get pendingUploadTaskId() {
            return pendingUploadTaskId;
        },
        setPendingUploadTaskId(taskId) {
            pendingUploadTaskId = taskId;
        },
        prepareUpload(taskId) {
            if (pendingTaskUploads.length && pendingUploadTaskId !== taskId)
                clearPendingTaskUploads();
            pendingUploadTaskId = taskId;
        },
        resetForNewTask() {
            clearPendingTaskUploads();
            currentTaskAttachments = [];
            document.getElementById('task-attachment-input').value = "";
            renderTaskAttachments();
        },
        openTask(taskId) {
            if (pendingTaskUploads.length && pendingUploadTaskId !== taskId)
                clearPendingTaskUploads();
            pendingUploadTaskId = taskId;
            currentTaskAttachments = [];
            renderTaskAttachments();
            loadTaskAttachments(taskId);
        }
    };
}
