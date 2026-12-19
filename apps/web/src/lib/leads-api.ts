import type { Clearable } from './clearable';
import { api } from './api';

export type LeadStatus = 'PROSPECT' | 'CUSTOMER' | 'DORMANT';
export type TouchType = 'VISIT' | 'CALL' | 'WHATSAPP' | 'PRICES_SENT' | 'OTHER';
export type FollowUpHint = 'TOMORROW' | 'THIS_WEEK' | 'NEXT_WEEK' | 'TWO_WEEKS' | 'END_OF_MONTH' | 'NEXT_MONTH' | 'LATER' | 'DATE';

export interface LeadInteraction {
  id: string;
  type: TouchType;
  note: string | null;
  createdAt: string;
  createdById: string;
  createdBy: { name: string };
}

export interface Lead {
  id: string;
  name: string;
  company: string | null;
  contactRole: string | null;
  phone: string | null;
  email: string | null;
  location: string | null;
  source: string | null;
  interest: string | null;
  status: LeadStatus;
  followUpAt: string | null;
  followUpHint: FollowUpHint | null;
  lastContactAt: string;
  assignedTo: { id: string; name: string } | null;
  convertedCustomerId: string | null;
  active: boolean;
  createdAt: string;
  updatedAt: string;
  // The list carries only the latest touch; a single lead carries its whole log, newest first.
  interactions: LeadInteraction[];
  createdBy?: { name: string };
}

export interface LeadDetailsInput {
  name: string;
  company?: string;
  contactRole?: string;
  phone?: string;
  email?: string;
  location?: string;
  source?: string;
  interest?: string;
}

export interface NewLeadInput extends LeadDetailsInput {
  note?: string;
  touchType?: TouchType;
  followUpAt?: string;
  followUpHint?: FollowUpHint;
}

/** `followUpAt: null` clears the next follow-up. */
export interface FollowUpInput {
  followUpAt: string | null;
  followUpHint: FollowUpHint | null;
}

export interface TouchInput {
  type: TouchType;
  note?: string;
  // Present only when this touch should change the next follow-up.
  changeFollowUp?: boolean;
  followUpAt?: string | null;
  followUpHint?: FollowUpHint | null;
}

export const leadsApi = {
  list: (status?: 'active' | 'archived' | 'all') => api.get<Lead[]>(`/leads${status ? `?status=${status}` : ''}`),
  get: (id: string) => api.get<Lead>(`/leads/${id}`),
  create: (data: NewLeadInput) => api.post<Lead>('/leads', data),
  update: (id: string, data: Clearable<LeadDetailsInput>) => api.patch<Lead>(`/leads/${id}`, data),
  addTouch: (id: string, data: TouchInput) => api.post<Lead>(`/leads/${id}/interactions`, data),
  removeTouch: (id: string, interactionId: string) => api.delete<Lead>(`/leads/${id}/interactions/${interactionId}`),
  setFollowUp: (id: string, data: FollowUpInput) => api.patch<Lead>(`/leads/${id}/follow-up`, data),
  setStatus: (id: string, status: 'PROSPECT' | 'DORMANT') => api.patch<Lead>(`/leads/${id}/status`, { status }),
  convertToCustomer: (id: string) => api.post<{ lead: Lead; customer: { id: string; name: string } }>(`/leads/${id}/convert-to-customer`),
  archive: (id: string) => api.delete<Lead>(`/leads/${id}`),
  restore: (id: string) => api.post<Lead>(`/leads/${id}/restore`),
  // Only succeeds on an already-archived lead that was never converted — the backend enforces both;
  // this just surfaces the result.
  hardDelete: (id: string) => api.delete<{ deleted: true }>(`/leads/${id}/permanent`),
};
