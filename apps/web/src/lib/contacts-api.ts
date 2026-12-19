import type { Clearable } from './clearable';
import { api } from './api';

export interface ContactRole {
  id: string;
  name: string;
}

export interface ContactRoleWithCount extends ContactRole {
  _count: { contacts: number };
}

export interface Contact {
  id: string;
  name: string;
  company: string | null;
  roles: ContactRole[];
  phone: string | null;
  altPhone: string | null;
  notes: string | null;
  active: boolean;
  createdAt: string;
}

export interface ContactInput {
  name: string;
  company?: string;
  roleIds?: string[];
  phone?: string;
  altPhone?: string;
  notes?: string;
}

function query(params: Record<string, string | undefined>) {
  const qs = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value) qs.set(key, value);
  }
  const s = qs.toString();
  return s ? `?${s}` : '';
}

/** The list shows active contacts unless asked for the archived ones. */
export type ContactStatus = 'active' | 'archived';

export const contactsApi = {
  list: (search?: string, roleId?: string, status?: ContactStatus) => api.get<Contact[]>(`/contacts${query({ search, roleId, status })}`),
  listPage: (search: string | undefined, roleId: string | undefined, page: { offset: number; limit: number }, sort?: string, status?: ContactStatus) =>
    api.getPage<Contact>(`/contacts${query({ search, roleId, status, sort, limit: String(page.limit), offset: page.offset ? String(page.offset) : undefined })}`),
  get: (id: string) => api.get<Contact>(`/contacts/${id}`),
  create: (data: ContactInput) => api.post<Contact>('/contacts', data),
  update: (id: string, data: Clearable<ContactInput>) => api.patch<Contact>(`/contacts/${id}`, data),
  archive: (id: string) => api.delete<Contact>(`/contacts/${id}`),
  restore: (id: string) => api.post<Contact>(`/contacts/${id}/restore`),
  // Only succeeds on an already-archived contact — the backend enforces this; this just surfaces the result.
  hardDelete: (id: string) => api.delete<{ deleted: true }>(`/contacts/${id}/permanent`),

  // The editable list of roles.
  roles: () => api.get<ContactRoleWithCount[]>('/contacts/roles'),
  createRole: (name: string) => api.post<ContactRole>('/contacts/roles', { name }),
  renameRole: (id: string, name: string) => api.patch<ContactRole>(`/contacts/roles/${id}`, { name }),
  deleteRole: (id: string) => api.delete<{ deleted: true }>(`/contacts/roles/${id}`),
};
