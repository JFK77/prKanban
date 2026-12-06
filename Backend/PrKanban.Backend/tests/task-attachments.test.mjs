import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTaskAttachments } from '../wwwroot/task-attachments.mjs';

class Element {
    constructor(tagName = 'div') {
        this.tagName = tagName;
        this.children = [];
        this.listeners = {};
        this.attributes = {};
        this.textContent = '';
        this.value = '';
        this.files = [];
        this.removed = false;
    }

    addEventListener(name, callback) {
        this.listeners[name] = callback;
    }

    setAttribute(name, value) {
        this.attributes[name] = value;
    }

    append(...children) {
        this.children.push(...children);
    }

    replaceChildren(...children) {
        this.children = [...children];
    }

    click() {
        return this.listeners.click?.();
    }

    remove() {
        this.removed = true;
    }
}

function createFixture() {
    const elements = new Map([
        ['task-attachment-add', new Element('button')],
        ['task-attachment-input', new Element('input')],
        ['task-attachment-list', new Element()],
        ['modal-task-id', new Element('input')]
    ]);
    const images = [];
    const messages = [];
    const doc = {
        getElementById: id => elements.get(id),
        querySelectorAll: selector => selector === '#modal-description img' ? images : [],
        createElement: tagName => new Element(tagName),
        execCommand(_name, _ui, markup) {
            const image = new Element('img');
            image.src = markup.match(/src="([^"]+)"/)[1];
            image.alt = markup.match(/alt="([^"]+)"/)[1];
            images.push(image);
        }
    };
    const originalDocument = globalThis.document;
    globalThis.document = doc;
    const fixture = {
        elements,
        images,
        messages,
        restore() {
            if (originalDocument === undefined) delete globalThis.document;
            else globalThis.document = originalDocument;
        }
    };
    return fixture;
}

function createTranslator() {
    return (key, fallback, values = {}) =>
        Object.entries(values).reduce((text, [name, value]) => text.replace(`{${name}}`, value), fallback || key);
}

test('task attachment UI stages, uploads, downloads and removes attachments through TaskAPI', async () => {
    const fixture = createFixture();
    const { elements, messages } = fixture;
    const calls = [];
    const task = {
        id: 'attachment-1',
        taskId: 'task-1',
        fileName: '<img src=x onerror=alert(1)>',
        sizeBytes: 1024
    };
    elements.get('modal-task-id').value = 'task-1';
    globalThis.window = {
        TaskAPI: {
            async getTaskAttachments(id) {
                calls.push(['get', id]);
                return [task];
            },
            async uploadTaskAttachment(id, file, isInline) {
                calls.push(['upload', id, file.name, isInline]);
                return { id: 'uploaded-1' };
            },
            async deleteTaskAttachment(id, attachmentId) {
                calls.push(['delete', id, attachmentId]);
            },
            taskAttachmentContentUrl: (id, attachmentId) => `/api/v1/tasks/${id}/attachments/${attachmentId}/content`
        }
    };
    const attachments = createTaskAttachments({
        t: createTranslator(),
        showToast: (...message) => messages.push(message),
        getSelectedDescriptionImage: () => null,
        clearSelectedDescriptionImage: () => {}
    });

    try {
        attachments.initialize(new Element('div'));
        attachments.setPendingUploadTaskId('task-1');
        const input = elements.get('task-attachment-input');
        input.files = [
            { name: 'allowed.txt', size: 12 },
            { name: 'too-large.bin', size: 20 * 1024 * 1024 + 1 }
        ];
        input.listeners.change();
        assert.equal(input.value, '');
        assert.equal(attachments.pendingCount, 1);
        assert.match(messages[0][0], /Dateien dürfen höchstens 20 MB groß sein/);

        attachments.prepareUpload('task-1');
        assert.deepEqual(await attachments.uploadPendingTaskAttachments('task-1'), {
            success: true,
            uploadedInlineImage: false
        });
        assert.deepEqual(calls.slice(0, 2), [
            ['upload', 'task-1', 'allowed.txt', false],
            ['get', 'task-1']
        ]);
        assert.equal(attachments.pendingCount, 0);

        const row = elements.get('task-attachment-list').children[0];
        const link = row.children[0];
        assert.equal(link.href, '/api/v1/tasks/task-1/attachments/attachment-1/content');
        assert.equal(link.download, task.fileName);
        assert.equal(link.textContent.startsWith(task.fileName), true);
        assert.equal(link.innerHTML, undefined);
        await row.children[1].click();
        assert.deepEqual(calls.slice(-2), [['delete', 'task-1', 'attachment-1'], ['get', 'task-1']]);
    } finally {
        fixture.restore();
        delete globalThis.window;
    }
});

test('inline-image staging removal and upload preserve object-URL cleanup and image references', async () => {
    const fixture = createFixture();
    const originalCreateObjectURL = URL.createObjectURL;
    const originalRevokeObjectURL = URL.revokeObjectURL;
    const revoked = [];
    URL.createObjectURL = () => 'blob:pending-image';
    URL.revokeObjectURL = value => revoked.push(value);
    const selected = { image: null, clears: 0 };
    let uploadedInline = false;
    globalThis.window = {
        TaskAPI: {
            async getTaskAttachments() { return []; },
            async uploadTaskAttachment(_id, _file, isInlineImage) {
                uploadedInline = isInlineImage;
                return { id: 'inline-1' };
            },
            taskAttachmentContentUrl: () => '/api/v1/tasks/task-1/attachments/inline-1/content'
        }
    };
    const attachments = createTaskAttachments({
        t: createTranslator(),
        showToast: (...message) => fixture.messages.push(message),
        getSelectedDescriptionImage: () => selected.image,
        clearSelectedDescriptionImage: () => { selected.image = null; selected.clears++; }
    });
    const editor = new Element('div');
    fixture.elements.get('modal-task-id').value = 'task-1';

    try {
        attachments.initialize(editor);
        attachments.setPendingUploadTaskId('task-1');
        const file = new File(['image'], 'inline.png', { type: 'image/png' });
        let prevented = false;
        editor.listeners.paste({
            clipboardData: { items: [{ kind: 'file', type: 'image/png', getAsFile: () => file }] },
            preventDefault() { prevented = true; }
        });
        assert.equal(prevented, true);
        const pendingImage = fixture.images[0];
        selected.image = pendingImage;
        const pendingRow = fixture.elements.get('task-attachment-list').children[0];
        await pendingRow.children[1].click();
        assert.equal(pendingImage.removed, true);
        assert.equal(selected.clears, 1);
        assert.deepEqual(revoked, ['blob:pending-image']);

        editor.listeners.paste({
            clipboardData: { items: [{ kind: 'file', type: 'image/png', getAsFile: () => file }] },
            preventDefault() {}
        });
        const uploadImage = fixture.images[1];
        attachments.prepareUpload('task-1');
        assert.deepEqual(await attachments.uploadPendingTaskAttachments('task-1'), {
            success: true,
            uploadedInlineImage: true
        });
        assert.equal(uploadedInline, true);
        assert.equal(uploadImage.src, '/api/v1/tasks/task-1/attachments/inline-1/content');
        assert.equal(uploadImage.alt, 'inline.png');
        assert.deepEqual(revoked, ['blob:pending-image', 'blob:pending-image']);
    } finally {
        URL.createObjectURL = originalCreateObjectURL;
        URL.revokeObjectURL = originalRevokeObjectURL;
        fixture.restore();
        delete globalThis.window;
    }
});

test('attachment errors remain visible and stale task responses do not replace the current list', async () => {
    const fixture = createFixture();
    const { elements, messages } = fixture;
    const originalConsoleError = console.error;
    console.error = () => {};
    let resolveLoad;
    globalThis.window = {
        TaskAPI: {
            getTaskAttachments: id => id === 'old-task'
                ? new Promise(resolve => { resolveLoad = resolve; })
                : Promise.reject(new Error('offline')),
            async uploadTaskAttachment() { throw new Error('scanner unavailable'); },
            async deleteTaskAttachment() { throw new Error('delete failed'); },
            taskAttachmentContentUrl: () => '/attachment'
        }
    };
    const attachments = createTaskAttachments({
        t: createTranslator(),
        showToast: (...message) => messages.push(message),
        getSelectedDescriptionImage: () => null,
        clearSelectedDescriptionImage: () => {}
    });

    try {
        elements.get('modal-task-id').value = 'new-task';
        await attachments.loadTaskAttachments('new-task');
        assert.match(messages[0][0], /Anhänge konnten nicht geladen werden/);
        assert.equal(elements.get('task-attachment-list').children.length, 0);

        const staleLoad = attachments.loadTaskAttachments('old-task');
        elements.get('modal-task-id').value = 'new-task';
        resolveLoad([{ id: 'stale', taskId: 'old-task', fileName: 'stale.txt', sizeBytes: 0 }]);
        await staleLoad;
        assert.equal(elements.get('task-attachment-list').children.length, 0);

        attachments.renderTaskAttachments([{
            id: 'attachment-1', taskId: 'new-task', fileName: 'file.txt', sizeBytes: 1
        }]);
        await elements.get('task-attachment-list').children[0].children[1].click();
        assert.match(messages[1][0], /Anhang konnte nicht gelöscht werden/);

        elements.get('task-attachment-input').files = [{ name: 'file.txt', size: 1 }];
        attachments.initialize(new Element('div'));
        attachments.setPendingUploadTaskId('new-task');
        elements.get('task-attachment-input').listeners.change();
        attachments.prepareUpload('new-task');
        assert.deepEqual(await attachments.uploadPendingTaskAttachments('new-task'), {
            success: false,
            uploadedInlineImage: false
        });
        assert.equal(attachments.pendingCount, 1);
        assert.match(messages[2][0], /scanner unavailable/);
    } finally {
        console.error = originalConsoleError;
        fixture.restore();
        delete globalThis.window;
    }
});
