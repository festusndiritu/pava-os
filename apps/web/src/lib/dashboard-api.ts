import { api } from './api';

export interface SalesFigure {
  total: number;
  count: number;
  returned: number;
  previous: number;
}

export interface DashboardSummary {
  /**
   * Net of returns. `previous` is the same length of time ending the same distance back (so "so far today"
   * meets "the same hours yesterday"). `returned` is how much of `total` was taken back out.
   */
  sales?: {
    today: SalesFigure;
    week: SalesFigure;
    month: SalesFigure;
    quarter: SalesFigure;
  };

  chart?: {
    date: string;
    total: number;
  }[];

  unpaid?: {
    count: number;
    total: number;
  };

  paymentMix?: {
    method: string;
    count: number;
    total: number;
  }[];

  recentSales?: {
    id: string;
    customerLabel: string;
    total: number;
    status: string;
    /** What has been paid: the whole total for a paid sale, the part payments so far for an open invoice. */
    paid: number;
    paymentMethod: string | null;
    /** When it was invoiced (or rung up), the date the Invoices screen shows. */
    date: string;
  }[];

  lowStock?: {
    id: string;
    name: string;
    stockQuantity: number;
    unit: string;
    threshold: number;
    kind: 'product' | 'family';
  }[];

  lowStockCount?: number;
  outOfStockCount?: number;

  topProducts?: {
    id: string;
    name: string;
    unitsSold: number;
    revenue: number;
  }[];
}

export const dashboardApi = {
  summary: () =>
    api.get<DashboardSummary>('/dashboard/summary'),
};