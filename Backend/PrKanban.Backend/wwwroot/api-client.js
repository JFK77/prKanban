/**
 * prKanban REST API Client
 * 
 * Usage:
 *   - AuthAPI.login(email, password)
 *   - TaskAPI.getTasks()
 *   - TaskAPI.createTask(data)
 */

const API_BASE = '/api/v1';

let tokenQueue = Promise.resolve();
window.apiFetch = async function apiFetch(url, options = {}) {
  const method = (options.method || 'GET').toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS')
    return fetch(url, options);

  const destination = new URL(url, window.location.href);
  if (destination.origin !== window.location.origin || !destination.pathname.startsWith('/api/'))
    throw new Error('Antiforgery tokens may only be sent to same-origin API endpoints.');

  const tokenRequest = tokenQueue.then(async () => {
    const response = await fetch(`${API_BASE}/auth/antiforgery`, {
      credentials: 'same-origin', cache: 'no-store', redirect: 'error'
    });
    if (!response.ok) throw new Error(`Could not obtain an antiforgery token (${response.status}).`);
    const data = await response.json();
    if (typeof data.requestToken !== 'string' || !data.requestToken)
      throw new Error('Invalid antiforgery token response.');
    return data.requestToken;
  });
  tokenQueue = tokenRequest.then(() => undefined, () => undefined);
  const headers = new Headers(options.headers);
  headers.set('X-CSRF-TOKEN', await tokenRequest);
  return fetch(url, { ...options, headers });
};

/**
 * Authentication API
 * Handles user registration, login, logout via REST
 */
const AuthAPI = {
  /**
   * Register new user
   */
  async register(email, password, fullName) {
    try {
      const response = await window.apiFetch(`${API_BASE}/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include', // Important: Send/receive httpOnly cookies
        body: JSON.stringify({
          email,
          password,
          confirmPassword: password, // API requires confirmation
          fullName: fullName || email.split('@')[0]
        })
      });

      const data = await response.json();
      
      if (!response.ok) {
        const errorMessage = data.error?.message || data.error || 'Registration failed';
        throw new Error(errorMessage);
      }

      return data.data || data;
    } catch (error) {
      console.error('Registration error:', error);
      throw error;
    }
  },

  /**
   * Login with email and password
   */
  async login(email, password) {
    try {
      const response = await window.apiFetch(`${API_BASE}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include', // httpOnly cookie will be set by server
        body: JSON.stringify({
          email,
          password
        })
      });

      const data = await response.json();

      if (!response.ok) {
        const errorMessage = data.error?.message || data.error || 'Login failed';
        const error = new Error(errorMessage);
        error.code = data.error?.code;
        throw error;
      }

      return data.data || data;
    } catch (error) {
      console.error('Login error:', error);
      throw error;
    }
  },

  /**
   * Logout current user
   */
  async logout() {
    try {
      const response = await window.apiFetch(`${API_BASE}/auth/logout`, {
        method: 'POST',
        credentials: 'include'
      });

      const data = await response.json();

      if (!response.ok) {
        const errorMessage = data.error?.message || data.error || 'Logout failed';
        throw new Error(errorMessage);
      }

      return data.data || data;
    } catch (error) {
      console.error('Logout error:', error);
      throw error;
    }
  },

  /**
   * Get current authenticated user
   */
  async getCurrentUser() {
    try {
      const response = await fetch(`${API_BASE}/auth/user`, {
        credentials: 'include'
      });

      if (response.status === 401) return null;
      if (!response.ok)
        throw new Error(`Could not load current user (HTTP ${response.status})`);

      const data = await response.json();
      if (!data?.data || typeof data.data.userId !== 'string' || !data.data.userId)
        throw new Error('Invalid current user response');
      return data.data;
    } catch (error) {
      console.error('Get current user error:', error);
      throw error;
    }
  }
};

/**
 * Task API
 * Handles all task CRUD operations via REST
 */
const TaskAPI = {
  async getHierarchy() {
    const response = await fetch(`${API_BASE}/hierarchy`, { credentials: 'include' });
    if (!response.ok || response.redirected) throw new Error(`Failed to load hierarchy (${response.status})`);
    return response.json();
  },
  /**
   * Get all tasks with optional filters
   * 
   * Filters:
   *   - column: Filter by column (e.g., 'Todo', 'In Progress')
   *   - archived: true/false
   *   - owner: Filter by assigned person's name
   *   - skip: Pagination offset
   *   - take: Number of tasks to return
   */
  async getTasks(filters = {}) {
    try {
      const params = new URLSearchParams();
      
      if (filters.column) params.append('column', filters.column);
      if (filters.archived !== undefined) params.append('archived', filters.archived);
      if (filters.owner) params.append('owner', filters.owner);
      if (filters.skip) params.append('skip', filters.skip);
      if (filters.take) params.append('take', filters.take);

      const url = params.toString() 
        ? `${API_BASE}/tasks?${params}` 
        : `${API_BASE}/tasks`;

      const response = await fetch(url, {
        credentials: 'include'
      });

      const data = await response.json();

      if (!response.ok) {
        const errorMessage = data.error?.message || data.error || 'Failed to fetch tasks';
        throw new Error(errorMessage);
      }

      return data.data || data;
    } catch (error) {
      console.error('Get tasks error:', error);
      throw error;
    }
  },

  /**
   * Get single task by ID
   */
  async getTask(id) {
    try {
      const response = await fetch(`${API_BASE}/tasks/${id}`, {
        credentials: 'include'
      });

      const data = await response.json();

      if (!response.ok) {
        const errorMessage = data.error?.message || data.error || 'Task not found';
        throw new Error(errorMessage);
      }

      return data.data || data;
    } catch (error) {
      console.error('Get task error:', error);
      throw error;
    }
  },

  /**
   * Create new task
   * 
   * Required fields:
   *   - title: string
   *   - columnName: string (e.g., 'Todo')
   * 
   * Optional fields:
   *   - description: string
   *   - taskType: string (e.g., 'feature', 'bug')
   *   - assigneeId: system user ID, or null for an unassigned task
   *   - customer: string
   *   - subColumnName: string
   *   - tags: string[]
   *   - checklists: TaskChecklist[]
   */
  async createTask(taskData) {
    try {
      const response = await window.apiFetch(`${API_BASE}/tasks`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(taskData)
      });

      const data = await response.json();

      if (!response.ok) {
        const errorMessage = data.error?.message || data.error || 'Failed to create task';
        throw new Error(errorMessage);
      }

      return data.data || data;
    } catch (error) {
      console.error('Create task error:', error);
      throw error;
    }
  },

  /**
   * Update existing task
   */
  async updateTask(id, updates) {
    try {
      const response = await window.apiFetch(`${API_BASE}/tasks/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(updates)
      });

      const data = await response.json();

      if (!response.ok) {
        const errorMessage = data.error?.message || data.error || 'Failed to update task';
        throw new Error(errorMessage);
      }

      return data.data || data;
    } catch (error) {
      console.error('Update task error:', error);
      throw error;
    }
  },

  async moveTask(id, columnName, subColumnName, beforeTaskId) {
    const response = await window.apiFetch(`${API_BASE}/tasks/${encodeURIComponent(id)}/position`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ columnName, subColumnName, beforeTaskId })
    });
    if (!response.ok) {
      throw new Error(`Failed to move task (${response.status})`);
    }
  },

  async getTaskAttachments(taskId) {
    const response = await window.apiFetch(`${API_BASE}/tasks/${encodeURIComponent(taskId)}/attachments`, {
      credentials: 'include'
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.detail || data.error?.message || `Failed to fetch attachments (${response.status})`);
    }
    return data;
  },

  async uploadTaskAttachment(taskId, file, isInlineImage = false) {
    const formData = new FormData();
    formData.append('file', file, file.name || 'pasted-image.png');
    formData.append('isInlineImage', String(isInlineImage));
    const response = await window.apiFetch(`${API_BASE}/tasks/${encodeURIComponent(taskId)}/attachments`, {
      method: 'POST',
      credentials: 'include',
      body: formData
    });
    const data = await response.json();
    if (!response.ok) {
      if (response.status === 422 || response.status === 503) {
        const english = document.documentElement.lang === 'en';
        const key = response.status === 422 ? 'task.attachmentScanRejected' : 'task.attachmentScanUnavailable';
        const fallback = response.status === 422
          ? (english ? 'The security scan rejected the file or failed.' : 'Die Sicherheitsprüfung hat die Datei abgelehnt oder ist fehlgeschlagen.')
          : (english ? 'The security scan is unavailable. The file was not uploaded.' : 'Die Sicherheitsprüfung ist nicht verfügbar. Die Datei wurde nicht hochgeladen.');
        throw new Error(window.i18n?.text(key, fallback) || fallback);
      }
      throw new Error(data.title || data.detail || data.error?.message || `Upload failed (${response.status})`);
    }
    return data;
  },

  async deleteTaskAttachment(taskId, attachmentId) {
    const response = await window.apiFetch(
      `${API_BASE}/tasks/${encodeURIComponent(taskId)}/attachments/${encodeURIComponent(attachmentId)}`,
      { method: 'DELETE', credentials: 'include' }
    );
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      throw new Error(data.detail || data.error?.message || `Delete failed (${response.status})`);
    }
  },

  taskAttachmentContentUrl(taskId, attachmentId) {
    return `${API_BASE}/tasks/${encodeURIComponent(taskId)}/attachments/${encodeURIComponent(attachmentId)}/content`;
  },

  /**
   * Delete task
   */
  async deleteTask(id) {
    try {
      const response = await window.apiFetch(`${API_BASE}/tasks/${id}`, {
        method: 'DELETE',
        credentials: 'include'
      });

      const data = await response.json();

      if (!response.ok) {
        const errorMessage = data.error?.message || data.error || 'Failed to delete task';
        throw new Error(errorMessage);
      }

      return data.data || data;
    } catch (error) {
      console.error('Delete task error:', error);
      throw error;
    }
  },

  /**
   * Archive task
   */
  async archiveTask(id) {
    try {
      const response = await window.apiFetch(`${API_BASE}/tasks/${id}/archive`, {
        method: 'PUT',
        credentials: 'include'
      });

      const data = await response.json();

      if (!response.ok) {
        const errorMessage = data.error?.message || data.error || 'Failed to archive task';
        throw new Error(errorMessage);
      }

      return data.data || data;
    } catch (error) {
      console.error('Archive task error:', error);
      throw error;
    }
  },

  /**
   * Restore archived task
   */
  async restoreTask(id) {
    try {
      const response = await window.apiFetch(`${API_BASE}/tasks/${id}/restore`, {
        method: 'PUT',
        credentials: 'include'
      });

      const data = await response.json();

      if (!response.ok) {
        const errorMessage = data.error?.message || data.error || 'Failed to restore task';
        throw new Error(errorMessage);
      }

      return data.data || data;
    } catch (error) {
      console.error('Restore task error:', error);
      throw error;
    }
  }
};

const ProjectBoardAPI = {
  async request(projectId, path = '', options = {}) {
    const response = await window.apiFetch(
      `${API_BASE}/project-boards/${encodeURIComponent(projectId)}${path}`,
      { credentials: 'include', ...options }
    );
    if (response.status === 204) {
      if (!response.ok) throw new Error(`Project board request failed (${response.status})`);
      return null;
    }
    const text = await response.text();
    let data = null;
    if (text) {
      try { data = JSON.parse(text); } catch { if (response.ok) throw new Error('Invalid project board response'); }
    }
    if (!response.ok) {
      const error = new Error(data?.detail || data?.title || data?.error?.message || `Project board request failed (${response.status})`);
      error.code = data?.code;
      error.status = response.status;
      throw error;
    }
    return data;
  },
  getBoard(projectId) {
    return this.request(projectId);
  },
  createColumn(projectId, name, masterColumnName, showSubLanes = false) {
    return this.request(projectId, '/columns', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, masterColumnName, showSubLanes })
    });
  },
  updateColumn(projectId, columnId, name, masterColumnName, showSubLanes) {
    return this.request(projectId, `/columns/${encodeURIComponent(columnId)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, masterColumnName, showSubLanes })
    });
  },
  deleteColumn(projectId, columnId) {
    return this.request(projectId, `/columns/${encodeURIComponent(columnId)}`, { method: 'DELETE' });
  },
  reorderColumns(projectId, columnIds) {
    return this.request(projectId, '/columns/order', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ columnIds })
    });
  },
  getTaskTypes(projectId) { return this.request(projectId, '/task-types'); },
  createTaskType(projectId, type) {
    return this.request(projectId, '/task-types', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(type) });
  },
  updateTaskType(projectId, name, type) {
    return this.request(projectId, `/task-types?name=${encodeURIComponent(name)}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(type) });
  },
  deleteTaskType(projectId, name) {
    return this.request(projectId, `/task-types?name=${encodeURIComponent(name)}`, { method: 'DELETE' });
  },
  getTags(projectId) { return this.request(projectId, '/tags'); },
  createTag(projectId, tag) {
    return this.request(projectId, '/tags', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(tag) });
  },
  updateTag(projectId, name, tag) {
    return this.request(projectId, `/tags?name=${encodeURIComponent(name)}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(tag) });
  },
  deleteTag(projectId, name) {
    return this.request(projectId, `/tags?name=${encodeURIComponent(name)}`, { method: 'DELETE' });
  },
  setLeads(projectId, userIds) {
    return this.request(projectId, '/leads', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userIds })
    });
  },
  moveTask(projectId, taskId, projectBoardColumnId, beforeTaskId, subColumnName) {
    return this.request(projectId, `/tasks/${encodeURIComponent(taskId)}/position`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ projectBoardColumnId, beforeTaskId, subColumnName })
    });
  }
};

const BoardWipLimitsAPI = {
  async getLimits() {
    const response = await fetch(`${API_BASE}/board-wip-limits`, { credentials: 'include' });
    if (!response.ok) throw new Error(`Could not load WIP limits (${response.status})`);
    const data = await response.json();
    if (!data || !data.limits || typeof data.limits !== 'object' || Array.isArray(data.limits) ||
        Object.values(data.limits).some(value => value !== null && (!Number.isInteger(value) || value <= 0)))
      throw new Error('Invalid WIP limits response');
    return data.limits;
  },

  async updateLimit(projectId, columnId, lane, limit) {
    const response = await window.apiFetch(`${API_BASE}/board-wip-limits`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ projectId, columnId, lane, limit })
    });
    if (!response.ok) throw new Error(`Could not save WIP limit (${response.status})`);
  }
};

const TaskCommentAPI = {
  async request(taskId, id = '', options = {}) {
    const url = `${API_BASE}/tasks/${encodeURIComponent(taskId)}/comments${id ? `/${encodeURIComponent(id)}` : ''}`;
    const response = await window.apiFetch(url, {
      credentials: 'include',
      ...options,
      headers: options.body ? { 'Content-Type': 'application/json' } : {}
    });
    if (!response.ok) {
      const contentType = response.headers.get('content-type') || '';
      const problem = contentType.includes('json') ? await response.json() : null;
      throw new Error(problem?.detail || problem?.title || `Comment request failed (${response.status})`);
    }
    return response.status === 204 ? null : response.json();
  },
  list(taskId) { return this.request(taskId); },
  create(taskId, body) { return this.request(taskId, '', { method: 'POST', body: JSON.stringify({ body }) }); },
  update(taskId, id, body) { return this.request(taskId, id, { method: 'PUT', body: JSON.stringify({ body }) }); },
  remove(taskId, id) { return this.request(taskId, id, { method: 'DELETE' }); }
};

const TaskTypeAPI = {
  async request() {
    const response = await window.apiFetch(`${API_BASE}/task-types`, { credentials: 'include' });
    if (!response.ok) {
      const contentType = response.headers.get('content-type') || '';
      const details = contentType.includes('json') ? await response.json() : null;
      const error = new Error(details?.detail || details?.title || `Task type request failed (${response.status})`);
      error.code = details?.code;
      throw error;
    }
    const data = await response.json();
    if (!Array.isArray(data)) throw new Error('Invalid task types response');
    return data;
  },
  getTypes() { return this.request(); },
};

const TagAPI = {
  async request(path = '') {
    const response = await window.apiFetch(`${API_BASE}/tags${path}`, { credentials: 'include' });
    if (!response.ok) {
      const contentType = response.headers.get('content-type') || '';
      const details = contentType.includes('json') ? await response.json() : null;
      const validation = details?.errors ? Object.values(details.errors).flat().join(' ') : '';
      const error = new Error(details?.detail || validation || details?.title || `Tag request failed (${response.status})`);
      error.code = details?.code;
      error.conflictingNames = details?.conflictingNames;
      throw error;
    }
    const data = await response.json();
    if (path === '/legacy-sources') {
      if (!Array.isArray(data) || data.some(source => !source ||
          typeof source.configId !== 'string' || typeof source.userId !== 'string' ||
          typeof source.tagsConfigJson !== 'string'))
        throw new Error('Invalid legacy tag source response');
      return data;
    }
    if (!Array.isArray(data) || data.some(tag => !tag || typeof tag.name !== 'string' ||
        typeof tag.color !== 'string' || !/^#[0-9a-f]{6}$/i.test(tag.color) ||
        !Number.isInteger(tag.sortOrder) || tag.sortOrder < 0))
      throw new Error('Invalid shared tag configuration');
    return data;
  },
  getTags() { return this.request(); },
  getLegacySources() { return this.request('/legacy-sources'); },
};

const AssigneeAPI = {
  async getAssignees() {
    const response = await window.apiFetch(`${API_BASE}/assignees`, { credentials: 'include' });
    if (!response.ok || response.redirected)
      throw new Error(`Could not load assignees (${response.status})`);
    const assignees = await response.json();
    if (!Array.isArray(assignees) || assignees.some(assignee =>
      !assignee || typeof assignee.id !== 'string' || !assignee.id ||
      typeof assignee.name !== 'string' || typeof assignee.active !== 'boolean') ||
      new Set(assignees.map(assignee => assignee.id)).size !== assignees.length)
      throw new Error('Invalid assignee list response');
    return assignees;
  }
};

/**
 * Export APIs for use in main application
 */
// Make APIs global for browser environment
if (typeof window !== 'undefined') {
  window.AuthAPI = AuthAPI;
  window.TaskAPI = TaskAPI;
  window.ProjectBoardAPI = ProjectBoardAPI;
  window.BoardWipLimitsAPI = BoardWipLimitsAPI;
  window.TaskTypeAPI = TaskTypeAPI;
  window.TaskCommentAPI = TaskCommentAPI;
  window.TagAPI = TagAPI;
  window.AssigneeAPI = AssigneeAPI;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { AuthAPI, TaskAPI, ProjectBoardAPI, BoardWipLimitsAPI, TaskTypeAPI, TaskCommentAPI, TagAPI, AssigneeAPI };
}
