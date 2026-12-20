import { api } from './api';

export interface Customer {
  id: string;
  name: string;
  businessName: string | null;
  phone: string | null;
  altPhone: string | null;
  kraPin: string | null;
  notes: string | null;
  /** An old account balance from before credit was stopped: positive is owed, negative is held. Only ever cleared, never added to. */
  creditBalance: number;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export type LedgerEntryType = 'INVOICE' | 'PAYMENT' | 'ADJUSTMENT' | 'OPENING' | 'REFUND' | 'WRITE_OFF' | 'CHANGE_DEPOSIT' | 'CREDIT_APPLIED' | 'CREDIT_RELEASED';

export interface CustomerLedgerEntry {
  id: string;
  type: LedgerEntryType;
  amount: number;
  note: string | null;
  documentId: string | null;
  createdAt: string;
  createdBy: { name: string };
}

export type CustomerStatus = 'active' | 'archived' | 'all';

function customerQuery(search: string | undefined, status: CustomerStatus, page?: { offset: number; limit: number }, sort?: string) {
  const qs = new URLSearchParams();
  if (search) qs.set('search', search);
  qs.set('status', status);
  if (sort) qs.set('sort', sort);
  if (page) {
    qs.set('limit', String(page.limit));
    qs.set('offset', String(page.offset));
  }
  return `?${qs.toString()}`;
}

export const customersApi = {
  list: (search?: string, status: CustomerStatus = 'active', page?: { offset: number; limit: number }) => api.get<Customer[]>(`/customers${customerQuery(search, status, page)}`),
  listPage: (search: string | undefined, status: CustomerStatus, page: { offset: number; limit: number }, sort?: string) =>
    api.getPage<Customer>(`/customers${customerQuery(search, status, page, sort)}`),
  get: (id: string) => api.get<Customer>(`/customers/${id}`),
  create: (data: Partial<Customer>) => api.post<Customer>('/customers', data),
  update: (id: string, data: Partial<Customer>) => api.patch<Customer>(`/customers/${id}`, data),
  ledger: (id: string) => api.get<CustomerLedgerEntry[]>(`/customers/${id}/ledger`),
  clearOldBalance: (id: string, note: string) => api.post(`/customers/${id}/clear-old-balance`, { note }),
  archive: (id: string) => api.delete<Customer>(`/customers/${id}`),
  restore: (id: string) => api.post<Customer>(`/customers/${id}/restore`),
  // Only succeeds on an already-archived customer with no sales/ledger/ lead history — the backend
  // enforces both; this just surfaces the result.
  hardDelete: (id: string) => api.delete<{ deleted: true }>(`/customers/${id}/permanent`),
};