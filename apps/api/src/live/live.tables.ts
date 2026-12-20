import { Role } from '../../generated/prisma/client.js';

/**
 * The tables that send a change notification (see the live_change_notifications migration), and which
 * modules may hear that they changed. A change signal is only metadata, but someone without access to
 * invoices should not be able to watch when invoices are written.
 */
export const LIVE_TABLES: Record<string, readonly string[]> = {
  Document: ['POS', 'INVOICES', 'QUOTES', 'ANALYTICS', 'REPORTS', 'CUSTOMERS'],
  DocumentItem: ['POS', 'INVOICES', 'QUOTES', 'ANALYTICS', 'REPORTS'],
  DocumentPayment: ['POS', 'INVOICES', 'ANALYTICS', 'REPORTS', 'CUSTOMERS'],
  DocumentEditRequest: ['INVOICES'],
  Return: ['POS', 'INVOICES', 'ANALYTICS', 'REPORTS'],
  ReturnItem: ['POS', 'INVOICES', 'ANALYTICS', 'REPORTS'],
  Product: ['PRODUCTS', 'INVENTORY', 'POS', 'QUOTES', 'MARKETING', 'ANALYTICS', 'REPORTS'],
  ProductFamily: ['PRODUCTS', 'INVENTORY', 'POS', 'QUOTES', 'MARKETING', 'ANALYTICS', 'REPORTS'],
  InventoryBatch: ['INVENTORY', 'PRODUCTS', 'POS'],
  InventoryMovement: ['INVENTORY', 'PRODUCTS', 'POS'],
  InventoryReceipt: ['INVENTORY'],
  Customer: ['CUSTOMERS', 'POS', 'QUOTES', 'INVOICES'],
  CustomerLedgerEntry: ['CUSTOMERS', 'POS', 'INVOICES'],
  Contact: ['CONTACTS'],
  Lead: ['LEADS', 'MARKETING'],
  Expense: ['EXPENSES', 'REPORTS', 'ANALYTICS'],
};

/** Changes to these can alter what the reorder planner says, so its remembered plan is dropped. */
export const REORDER_INPUT_TABLES: ReadonlySet<string> = new Set([
  'Product',
  'ProductFamily',
  'InventoryBatch',
  'InventoryMovement',
  'Document',
  'DocumentItem',
  'Return',
  'ReturnItem',
]);

export function canHear(role: Role, permissions: readonly string[], table: string) {
  if (role === Role.ADMIN) return table in LIVE_TABLES;
  const allowed = LIVE_TABLES[table];
  return !!allowed && allowed.some((m) => permissions.includes(m));
}
