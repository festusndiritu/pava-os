'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Maximize2,
  Minimize2,
  Minus,
  PauseCircle,
  Plus,
  RotateCcw,
  Search,
  ShoppingCart,
  Trash2,
  Truck,
  Warehouse,
  X,
  FileText,
  History,
} from 'lucide-react';
import { productsApi, type Category, type Product } from '../../../lib/products-api';
import { customersApi, type Customer } from '../../../lib/customers-api';
import {
  posApi,
  readStockShortfalls,
  type PosSaleInput,
  type PosSaleResult,
  type SuspendedOrder,
} from '../../../lib/pos-api';
import { documentsApi, type SaleDocument } from '../../../lib/documents-api';
import { thicknessLabel } from '../../../lib/shape-config';
import { TransportDialog, type TransportSettings } from '../../../components/pos/TransportDialog';
import { ReceiptDialog } from '../../../components/pos/ReceiptDialog';
import { MODES, PaymentDialog, PaymentPanel, QuickCustomerDialog, emptyPayment, resolvePayment, type PaymentDraft } from '../../../components/pos/PaymentPanel';
import { ProductIcon } from '../../../components/pos/ProductIcon';
import { SuspendOrderDialog, SuspendedOrdersDialog } from '../../../components/pos/SuspendedOrders';
import { ReturnDialog } from '../../../components/pos/ReturnDialog';
import { RecentSalesDialog } from '../../../components/pos/RecentSalesDialog';
import { DocumentDetailDrawer } from '../../../components/documents/DocumentDetailDrawer';
import { FulfilmentDialog, defaultStockQty, type FulfilmentLine } from '../../../components/documents/FulfilmentDialog';
import { DeliveryNoteDialog } from '../../../components/documents/DeliveryNoteDialog';
import { api, ApiError } from '../../../lib/api';
import { applySaleToCatalogue, isNetworkError, listCategories, listProducts, refreshCatalogue } from '../../../lib/offline';
import { flushOutbox, queueSale } from '../../../lib/outbox';
import { OfflineBanner } from '../../../components/pos/OfflineBanner';
import { useAuth } from '../../../lib/auth-context';
import { usePersistedState } from '../../../lib/use-persisted-state';
import { CommittedNumberInput } from '../../../components/ui/inputs';
import { removeWithUndo, toast } from '../../../components/ui/Toast';
import { money } from '../../../lib/format';
import { useOverlayHistory } from '../../../lib/use-overlay-history';

interface CartLine {
  product: Product;
  qty: number;
  unitPrice: number;
}

// A deliberate decision about where a line comes from.
interface Sourcing {
  stockQty: number;
  supplierSource: string;
}

const inputStyle = { borderColor: 'var(--color-border)', backgroundColor: 'var(--color-bg)', color: 'var(--color-ink-900)' };

export default function PosPage() {
  const [query, setQuery] = useState('');
  const [highlighted, setHighlighted] = useState(0);
  const searchRef = useRef<HTMLInputElement>(null);

  const [activeCategory, setActiveCategory] = useState<string | null>(null);

  const { user, hasPermission } = useAuth();
  const till = (name: string) => (user ? `pava:till:${user.id}:${name}` : null);
  const [cart, setCart] = usePersistedState<CartLine[]>(till('cart'), []);
  const [transport, setTransport] = usePersistedState<TransportSettings | null>(till('transport'), null);
  const [transportOpen, setTransportOpen] = useState(false);
  const [resumedFromId, setResumedFromId] = usePersistedState<string | null>(till('resumed'), null);

  const [customerMode, setCustomerMode] = usePersistedState<'walkin' | 'existing'>(till('customerMode'), 'walkin');
  const [walkinName, setWalkinName] = usePersistedState(till('walkin'), '');
  const [customerQuery, setCustomerQuery] = useState('');
  const [customerResults, setCustomerResults] = useState<Customer[]>([]);
  const [selectedCustomer, setSelectedCustomer] = usePersistedState<Customer | null>(till('customer'), null);
  // Opened when change is to be kept as credit but the sale has no customer yet.
  const [quickCustomerOpen, setQuickCustomerOpen] = useState(false);

  const [payment, setPayment] = useState<PaymentDraft>(emptyPayment);
  // PAVA's only credit: the customer takes the goods and settles the same day.
  const [settleLater, setSettleLater] = usePersistedState(till('settleLater'), false);
  // An earlier unpaid balance the customer is settling together with this sale.
  const [addBalance, setAddBalance] = usePersistedState(till('addBalance'), false);
  const [sourcing, setSourcing] = usePersistedState<Record<string, Sourcing>>(till('sourcing'), {});
  const [fulfilmentOpen, setFulfilmentOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  // One id per sale attempt. If a request times out or is tapped twice, the server sees the same id and
  // records the sale once.
  const attemptId = useRef<string | null>(null);
  const [receipt, setReceipt] = useState<PosSaleResult | null>(null);
  const [deliveryNoteBusy, setDeliveryNoteBusy] = useState(false);
  const [deliveryNoteDoc, setDeliveryNoteDoc] = useState<SaleDocument | null>(null);
  const [mobileCartOpen, setMobileCartOpen] = useState(false);
  // The cart sheet is full screen on a phone and works like a page, so Back closes it.
  useOverlayHistory(() => setMobileCartOpen(false), mobileCartOpen);

  const [focusMode, setFocusMode] = useState(false);
  const [suspendOpen, setSuspendOpen] = useState(false);
  const canQuote = hasPermission('QUOTES') || hasPermission('INVOICES');
  const [recentOpen, setRecentOpen] = useState(false);
  const [recentDetailId, setRecentDetailId] = useState<string | null>(null);
  // Cash / Split open a dialog; the draft before it opened is kept so Cancel can put it back.
  const [payOpen, setPayOpen] = useState(false);
  const [payBackup, setPayBackup] = useState<{ payment: PaymentDraft; settleLater: boolean } | null>(null);
  const [heldOpen, setHeldOpen] = useState(false);
  const [returnOpen, setReturnOpen] = useState(false);
  const [heldCount, setHeldCount] = useState(0);
  // Bumped after anything that moves stock, so the product grid refetches instead of showing old counts.
  const queryClient = useQueryClient();
  // One call refreshes every product list on the till (browse + search) after stock changes.
  const refreshStock = useCallback(() => queryClient.invalidateQueries({ queryKey: ['pos-products'] }), [queryClient]);
  const [debouncedQuery, setDebouncedQuery] = useState('');

  // Focus mode hides the app topbar (via the data-pos-focus attribute on <html>) AND requests real
  // browser fullscreen — the button was previously only doing the former while claiming to be
  // "Full-screen POS".
  useEffect(() => {
    const root = document.documentElement;
    if (focusMode) root.dataset.posFocus = 'on';
    else delete root.dataset.posFocus;
    return () => {
      delete root.dataset.posFocus;
    };
  }, [focusMode]);

  useEffect(() => {
    if (!focusMode) return;
    // Fullscreen requires a user gesture and can be refused (some mobile Safari versions, embedded
    // webviews) — the topbar-hiding CSS above still applies either way, so a refusal just means the
    // till doesn't also take over the OS chrome.
    document.documentElement.requestFullscreen?.().catch(() => {});
  }, [focusMode]);

  // The browser's own Esc-to-exit (or swipe-down on mobile) leaves fullscreen without going through
  // our button — this keeps focusMode (and the Minimize2/Maximize2 icon) truthful when that
  // happens.
  useEffect(() => {
    function onFullscreenChange() {
      if (!document.fullscreenElement) setFocusMode(false);
    }
    document.addEventListener('fullscreenchange', onFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', onFullscreenChange);
  }, []);

  function toggleFocusMode() {
    setFocusMode((v) => {
      const next = !v;
      if (!next && document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
      return next;
    });
  }

  const refreshHeldCount = useCallback(() => {
    posApi
      .suspended()
      .then((list) => setHeldCount(list.length))
      .catch(() => setHeldCount(0));
  }, []);

  useEffect(() => {
    refreshHeldCount();
  }, [refreshHeldCount]);

  // Keep a copy of the catalogue on this device (so prices can be checked with no internet), and send any
  // sales rung up offline as soon as there is a connection.
  useEffect(() => {
    const sync = () => {
      // Waiting sales go first, so the catalogue copy isn't refreshed from numbers that don't include them yet.
      void flushOutbox(user?.id ?? null).then((sent) => refreshCatalogue(sent > 0));
    };
    const onVisible = () => document.visibilityState === 'visible' && sync();
    sync();
    window.addEventListener('online', sync);
    document.addEventListener('visibilitychange', onVisible);
    const id = setInterval(() => navigator.onLine && sync(), 60_000);
    return () => {
      window.removeEventListener('online', sync);
      document.removeEventListener('visibilitychange', onVisible);
      clearInterval(id);
    };
  }, [user?.id]);

  const { data: categories = [] } = useQuery<Category[]>({
    queryKey: ['categories'],
    queryFn: () => listCategories(),
    staleTime: 10 * 60_000,
  });

  const { data: browseProducts = [] } = useQuery<Product[]>({
    queryKey: ['pos-products', 'browse', activeCategory],
    queryFn: () => listProducts({ categoryId: activeCategory || undefined, limit: 60 }),
    placeholderData: keepPreviousData,
  });

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(query.trim()), 250);
    return () => clearTimeout(t);
  }, [query]);

  const { data: results = [] } = useQuery<Product[]>({
    queryKey: ['pos-products', 'search', debouncedQuery],
    queryFn: () => listProducts({ search: debouncedQuery, limit: 24 }),
    enabled: debouncedQuery.length > 0,
    placeholderData: keepPreviousData,
  });

  useEffect(() => {
    setHighlighted(0);
  }, [debouncedQuery]);

  useEffect(() => {
    if (customerMode !== 'existing' || customerQuery.trim().length < 1) {
      setCustomerResults([]);
      return;
    }
    let stale = false;
    const t = setTimeout(() => {
      customersApi.list(customerQuery).then((r) => {
        if (!stale) setCustomerResults(r.slice(0, 8));
      });
    }, 250);
    return () => {
      stale = true;
      clearTimeout(t);
    };
  }, [customerQuery, customerMode]);

  // "/" jumps back to the search box from anywhere on the till — the fastest path back to adding
  // the next item without reaching for the mouse.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key !== '/' || e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      e.preventDefault();
      searchRef.current?.focus();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const visibleProducts = query.trim().length > 0 ? results : browseProducts;

  function addToCart(p: Product) {
    setCart((prev) => {
      const existing = prev.find((l) => l.product.id === p.id);
      if (existing) return prev.map((l) => (l.product.id === p.id ? { ...l, qty: l.qty + 1 } : l));
      return [...prev, { product: p, qty: 1, unitPrice: p.basePrice }];
    });
  }

  function handleSearchKeyDown(e: React.KeyboardEvent) {
    if (visibleProducts.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlighted((h) => Math.min(h + 1, visibleProducts.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlighted((h) => Math.max(h - 1, 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const chosen = visibleProducts[highlighted];
      if (chosen) {
        addToCart(chosen);
        setQuery('');
        setDebouncedQuery('');
        setHighlighted(0);
        searchRef.current?.focus();
      }
    }
  }

  function updateLine(productId: string, patch: Partial<CartLine>) {
    setCart((prev) => prev.map((l) => (l.product.id === productId ? { ...l, ...patch } : l)));
  }

  function removeLine(productId: string) {
    const index = cart.findIndex((l) => l.product.id === productId);
    if (index >= 0) removeWithUndo(cart, index, cart[index].product.displayName ?? cart[index].product.name, setCart);
    setSourcing((prev) => {
      const { [productId]: _gone, ...rest } = prev;
      return rest;
    });
    setTransport((t) => (t ? { ...t, applyTo: t.applyTo.filter((id) => id !== productId) } : t));
  }

  function clearCounter() {
    attemptId.current = null;
    setCart([]);
    setTransport(null);
    setSelectedCustomer(null);
    setWalkinName('');
    setCustomerMode('walkin');
    setResumedFromId(null);
    setMobileCartOpen(false);
    setSourcing({});
    setFulfilmentOpen(false);
    setSettleLater(false);
    setAddBalance(false);
    setPayment(emptyPayment);
  }

  const subtotal = cart.reduce((s, l) => s + l.qty * l.unitPrice, 0);
  const transportAmount = transport?.amount || 0;
  const estimatedTotal = subtotal + transportAmount;
  const hasCustomer = customerMode === 'existing' && !!selectedCustomer;
  const creditAvailable = hasCustomer ? Math.max(0, -(selectedCustomer?.creditBalance ?? 0)) : 0;
  // What the customer still owes from earlier. Never added on its own: the cashier switches it on.
  const balanceOwed = hasCustomer ? Math.max(0, selectedCustomer?.creditBalance ?? 0) : 0;
  const balanceAdded = addBalance && !settleLater && cart.length > 0 ? balanceOwed : 0;
  // The bill plus any earlier balance: what actually gets collected at the till.
  const collectTotal = Math.max(0, estimatedTotal) + balanceAdded;
  const paying = resolvePayment(payment, collectTotal, hasCustomer, creditAvailable);

  function chooseCustomer(c: Customer | null) {
    setSelectedCustomer(c);
    setAddBalance(false);
    // Held credit is never spent on its own: the cashier switches it on in the payment panel. The owner
    // may want it kept for something else (or paid out), so a new customer always starts with it off.
    setPayment((p) => ({ ...p, useCredit: false, leaveBalance: false }));
  }

  // How much of a line leaves the shop: the operator's decision if there is one (never more than is
  // ordered or on the shelf), otherwise whatever the shop has.
  const fromShop = useCallback(
    (l: CartLine) => {
      const available = Math.max(0, l.product.stockQuantity);
      const chosen = sourcing[l.product.id];
      return chosen ? Math.min(chosen.stockQty, l.qty, available) : defaultStockQty(l.qty, available);
    },
    [sourcing],
  );
  const elsewhereLines = useMemo(() => cart.filter((l) => fromShop(l) < l.qty), [cart, fromShop]);

  const fulfilmentLines: FulfilmentLine[] = cart.map((l) => ({
    key: l.product.id,
    name: l.product.displayName ?? l.product.name,
    unit: l.product.unit.symbol,
    qty: l.qty,
    available: l.product.stockQuantity,
    stockQty: fromShop(l),
    supplierSource: sourcing[l.product.id]?.supplierSource ?? '',
  }));

  function applyFulfilment(rows: FulfilmentLine[]) {
    // Only a deliberate choice is remembered, so a line left on the automatic split keeps following
    // its quantity.
    const next: Record<string, Sourcing> = {};
    for (const r of rows) {
      const line = cart.find((l) => l.product.id === r.key);
      if (!line) continue;
      const source = r.stockQty < r.qty ? r.supplierSource.trim() : '';
      if (r.stockQty !== defaultStockQty(line.qty, line.product.stockQuantity) || source) {
        next[r.key] = { stockQty: r.stockQty, supplierSource: source };
      }
    }
    setSourcing(next);
    setFulfilmentOpen(false);
  }

  async function refreshCartStock() {
    const fresh = await Promise.all(cart.map((l) => productsApi.get(l.product.id).catch(() => l.product)));
    setCart((prev) => prev.map((l) => ({ ...l, product: fresh.find((p) => p.id === l.product.id) ?? l.product })));
  }

  // Only a plain walk-in, fully paid sale can be saved offline: anything that needs the customer's account,
  // credit, a held order or transport maths has to wait for the connection.
  function offlineBlocker(): string | null {
    if (!user) return 'Sign in again to sell.';
    if (settleLater) return 'Pay-later sales need internet. Take payment now, or wait for the connection.';
    if (hasCustomer) return 'Customer sales need internet. Switch to a walk-in customer to sell now.';
    if (transportAmount > 0) return 'Transport needs internet. Remove it to sell now.';
    if (resumedFromId) return 'A held order needs internet to complete.';
    if (balanceAdded > 0 || paying.creditApplied > 0 || paying.balanceLeft > 0) return 'Account balances need internet.';
    return null;
  }

  // The receipt printed while offline: the same figures the server will record for a plain sale, with a
  // temporary number that is replaced by the real one once the sale is sent.
  function buildOfflineReceipt(offlineNumber: string, occurredAt: string): PosSaleResult {
    const tenders = paying.tenders;
    const methods = new Set((tenders ?? []).map((t) => t.method));
    const paymentMethod = tenders ? (methods.size > 1 ? 'MIXED' : tenders[0].method) : (paying.method ?? 'MPESA');
    return {
      id: `offline-${offlineNumber}`,
      type: 'RECEIPT',
      status: 'PAID',
      invoiceNumber: null,
      receiptNumber: offlineNumber,
      subtotal,
      discount: 0,
      total: estimatedTotal,
      transportAmount: 0,
      transportMode: 'NONE',
      roundingAdjustment: 0,
      paymentMethod,
      changeGiven: paying.changeAction === 'GIVE' ? paying.over : 0,
      changeToCredit: 0,
      creditApplied: 0,
      balanceCollected: 0,
      balanceLeft: 0,
      payments: (tenders ?? [{ method: paying.method ?? 'MPESA', amount: estimatedTotal }]).map((t, i) => ({ id: `${offlineNumber}-${i}`, method: t.method, amount: t.amount })),
      customerName: walkinName || null,
      customer: null,
      items: cart.map((l) => ({
        id: `${offlineNumber}-${l.product.id}`,
        description: l.product.displayName ?? l.product.name,
        qty: l.qty,
        basePrice: l.product.basePrice,
        unitPrice: l.unitPrice,
        discount: 0,
        lineTotal: l.qty * l.unitPrice,
        transportAllocated: 0,
        roundingAdjustment: 0,
        product: l.product,
      })),
      createdAt: occurredAt,
    };
  }

  async function checkout() {
    if (cart.length === 0) return;
    if (!settleLater && paying.problem) {
      toast.error(paying.problem);
      return;
    }
    setSubmitting(true);
    try {
      attemptId.current ??= crypto.randomUUID();
      const clientId = attemptId.current;
      const input: PosSaleInput = {
        customerId: customerMode === 'existing' ? selectedCustomer?.id : undefined,
        customerName: customerMode === 'walkin' ? walkinName || undefined : undefined,
        items: cart.map((l) => {
          const stockQty = fromShop(l);
          return {
            productId: l.product.id,
            qty: l.qty,
            unitPrice: l.unitPrice,
            stockQty,
            supplierSource: stockQty < l.qty ? sourcing[l.product.id]?.supplierSource || undefined : undefined,
          };
        }),
        transportAmount: transport?.amount || undefined,
        transportAllocation: transport?.allocation,
        transportApplyTo: transport?.applyTo,
        manualAllocations: undefined,
        foldTransportIntoPrices: transport?.fold ?? true,
        paymentMethod: settleLater ? undefined : paying.method,
        payments: settleLater ? undefined : paying.tenders,
        changeAction: settleLater ? undefined : paying.changeAction,
        creditApplied: settleLater || paying.creditApplied <= 0 ? undefined : paying.creditApplied,
        balanceCollected: balanceAdded > 0 ? balanceAdded : undefined,
        leaveBalance: !settleLater && paying.balanceLeft > 0 ? true : undefined,
        settleLater: settleLater || undefined,
        suspendedFromId: resumedFromId ?? undefined,
      };
      let sale: PosSaleResult;
      try {
        // A slow connection that never answers is treated like no connection at all.
        sale = await api.post<PosSaleResult>('/documents/pos-sale', { ...input, clientId }, { timeoutMs: 15_000 });
      } catch (err) {
        if (!isNetworkError(err)) throw err;
        const blocked = offlineBlocker();
        if (blocked) {
          toast.error(`No connection. ${blocked}`);
          return;
        }
        sale = await queueSale({ clientId, input, user: { id: user!.id, name: user!.name }, buildReceipt: buildOfflineReceipt });
        await applySaleToCatalogue(cart.map((l) => ({ productId: l.product.id, qty: fromShop(l) })));
        toast.success('No connection: sale saved on this device');
      }
      setReceipt(sale);
      clearCounter();
      refreshHeldCount();
      refreshStock();
    } catch (err) {
      const detected = err instanceof ApiError ? readStockShortfalls(err.details) : null;
      if (detected) {
        toast.error('Stock changed while you were selling — check where each item comes from');
        await refreshCartStock();
        refreshStock();
        setFulfilmentOpen(true);
      } else toast.error(err instanceof ApiError ? err.message : "Couldn't complete sale");
    } finally {
      setSubmitting(false);
    }
  }

  // Saves what is in the cart as a quote (no stock taken, nothing paid) and clears the till.
  async function makeQuote() {
    if (cart.length === 0) return;
    setSubmitting(true);
    try {
      const quote = await documentsApi.create({
        customerId: customerMode === 'existing' ? selectedCustomer?.id : undefined,
        customerName: customerMode === 'walkin' ? walkinName || undefined : undefined,
        items: cart.map((l) => ({ productId: l.product.id, qty: l.qty, unitPrice: l.unitPrice })),
        transportAmount: transport?.amount || undefined,
        transportAllocation: transport?.allocation,
        transportApplyTo: transport?.applyTo,
        foldTransportIntoPrices: transport?.fold ?? true,
      });
      // A held order that became a quote shouldn't stay on hold as well.
      if (resumedFromId) await posApi.discardSuspended(resumedFromId).catch(() => {});
      toast.success(`Quote ${quote.quoteNumber ?? ''} created — find it under Quotes`);
      clearCounter();
      refreshHeldCount();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Couldn't create the quote");
    } finally {
      setSubmitting(false);
    }
  }

  async function suspendCurrent(label: string) {
    setSubmitting(true);
    try {
      await posApi.suspend({
        customerId: customerMode === 'existing' ? selectedCustomer?.id : undefined,
        customerName: customerMode === 'walkin' ? walkinName || undefined : undefined,
        label: label || undefined,
        items: cart.map((l) => ({ productId: l.product.id, qty: l.qty, unitPrice: l.unitPrice })),
        transportAmount: transport?.amount || undefined,
        foldTransportIntoPrices: transport?.fold ?? true,
      });
      if (resumedFromId) await posApi.discardSuspended(resumedFromId).catch(() => {});
      clearCounter();
      setSuspendOpen(false);
      toast.success('Order held');
      refreshHeldCount();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Couldn't hold order");
      setSuspendOpen(false);
    } finally {
      setSubmitting(false);
    }
  }

  function resumeOrder(order: SuspendedOrder) {
    setCart(
      order.items
        .filter((i) => i.product)
        .map((i) => ({ product: i.product as Product, qty: i.qty, unitPrice: i.unitPrice })),
    );
    setTransport(
      order.transportAmount > 0
        ? {
            amount: order.transportAmount,
            allocation: 'QUANTITY',
            applyTo: order.items.map((i) => i.productId).filter((id): id is string => !!id),
            manualAllocations: {},
            fold: order.transportMode !== 'ITEMIZED',
          }
        : null,
    );
    if (order.customer) {
      setCustomerMode('existing');
      // The held order carries only the identifying fields of the customer, so use that at once and
      // then read the full record for their credit.
      setSelectedCustomer(order.customer as unknown as Customer);
      customersApi
        .get(order.customer.id)
        .then((c) => chooseCustomer(c))
        .catch(() => {});
    } else {
      setCustomerMode('walkin');
      setWalkinName(order.customerName ?? '');
    }
    setResumedFromId(order.id);
    setHeldOpen(false);
    toast.success('Order resumed');
    refreshHeldCount();
  }

  async function openDeliveryNote() {
    if (!receipt) return;
    setDeliveryNoteBusy(true);
    try {
      setDeliveryNoteDoc(await documentsApi.get(receipt.id));
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Couldn't open delivery note");
    } finally {
      setDeliveryNoteBusy(false);
    }
  }

  // Pieces of the cart, shared by the phone cart (one scrolling sheet) and the desktop layout.
  const customerPicker = (down: boolean) => (
    <>
        <div>
          <div className="flex gap-1.5">
            <button
              type="button"
              onClick={() => setCustomerMode('walkin')}
              className="min-h-10 pointer-coarse:min-h-11 flex-1 rounded-md border px-2 text-xs font-medium"
              style={{ borderColor: customerMode === 'walkin' ? 'var(--color-accent)' : 'var(--color-border)', color: customerMode === 'walkin' ? 'var(--color-accent)' : 'var(--color-ink-600)' }}
            >
              Walk-in
            </button>
            <button
              type="button"
              onClick={() => setCustomerMode('existing')}
              className="min-h-10 pointer-coarse:min-h-11 flex-1 rounded-md border px-2 text-xs font-medium"
              style={{ borderColor: customerMode === 'existing' ? 'var(--color-accent)' : 'var(--color-border)', color: customerMode === 'existing' ? 'var(--color-accent)' : 'var(--color-ink-600)' }}
            >
              Existing customer
            </button>
          </div>
          {customerMode === 'walkin' ? (
            <input value={walkinName} onChange={(e) => setWalkinName(e.target.value)} placeholder="Customer name (optional)" className="mt-2 min-h-10 pointer-coarse:min-h-11 w-full rounded-md border px-3 text-sm" style={inputStyle} />
          ) : (
            <div className="relative mt-2">
              {selectedCustomer ? (
                <div className="flex min-h-10 pointer-coarse:min-h-11 items-center justify-between rounded-md border px-3 text-sm" style={inputStyle}>
                  <span className="truncate">
                    {selectedCustomer.businessName || selectedCustomer.name}
                    {creditAvailable > 0 && (
                      <span className="data-num ml-2 text-xs" style={{ color: 'var(--color-status-ok)' }}>
                        {money(creditAvailable)} held
                      </span>
                    )}
                    {balanceOwed > 0 && (
                      <span className="data-num ml-2 text-xs" style={{ color: 'var(--color-status-warn)' }}>
                        {money(balanceOwed)} owed
                      </span>
                    )}
                  </span>
                  <button type="button" onClick={() => chooseCustomer(null)} aria-label="Clear customer" style={{ color: 'var(--color-ink-600)' }}>
                    <X size={14} strokeWidth={2} />
                  </button>
                </div>
              ) : (
                <>
                  <input value={customerQuery} onChange={(e) => setCustomerQuery(e.target.value)} placeholder="Search customers…" className="min-h-10 pointer-coarse:min-h-11 w-full rounded-md border px-3 text-sm" style={inputStyle} />
                  {customerResults.length > 0 && (
                    <div className={`absolute left-0 right-0 z-10 max-h-44 overflow-y-auto rounded-md border ${down ? 'top-full mt-1' : 'bottom-full mb-1'}`} style={{ backgroundColor: 'var(--color-surface)', borderColor: 'var(--color-border)' }}>
                      {customerResults.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => {
                            chooseCustomer(c);
                            setCustomerQuery('');
                            setCustomerResults([]);
                          }}
                          className="block w-full px-3 py-2.5 text-left text-sm hover:bg-[var(--color-bg)]"
                          style={{ color: 'var(--color-ink-900)' }}
                        >
                          {c.businessName || c.name}
                        </button>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </div>

    </>
  );
  const cartLines = (
    <>
      <div className="flex-1 overflow-y-auto px-4 py-2">
        {cart.length === 0 && (
          <div className="py-12 text-center">
            <ShoppingCart size={26} strokeWidth={1.5} className="mx-auto mb-2" style={{ color: 'var(--color-ink-600)' }} />
            <p className="text-sm" style={{ color: 'var(--color-ink-600)' }}>
              Search or tap a product.
            </p>
          </div>
        )}
        <div className="flex flex-col">
          {cart.map((l) => {
            const shopPart = fromShop(l);
            const outside = l.qty - shopPart;
            return (
              <div key={l.product.id} className="flex gap-3 border-b py-3 last:border-b-0" style={{ borderColor: 'var(--color-border)' }}>
                <ProductIcon product={l.product} size={40} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium" style={{ color: 'var(--color-ink-900)' }}>
                        {l.product.displayName ?? l.product.name}
                      </p>
                      <p className="truncate text-xs" style={{ color: outside > 0 ? 'var(--color-status-warn)' : 'var(--color-ink-600)' }}>
                        {outside > 0
                          ? `${shopPart} from shop · ${outside} from elsewhere`
                          : `${l.product.stockQuantity} ${l.product.unit.symbol} in stock`}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => removeLine(l.product.id)}
                      aria-label="Remove line"
                      title="Remove line"
                      className="flex icon-btn shrink-0 items-center justify-center rounded-md"
                      style={{ color: 'var(--color-status-bad)' }}
                    >
                      <Trash2 size={15} strokeWidth={2} />
                    </button>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <div className="flex items-center rounded-md border" style={{ borderColor: 'var(--color-border)' }}>
                      <button type="button" aria-label="Less" onClick={() => updateLine(l.product.id, { qty: Math.max(1, l.qty - 1) })} className="flex h-10 w-10 pointer-coarse:h-11 pointer-coarse:w-11 items-center justify-center" style={{ color: 'var(--color-ink-600)' }}>
                        <Minus size={14} strokeWidth={2} />
                      </button>
                      <CommittedNumberInput
                        aria-label="Quantity"
                        min={1}
                        value={l.qty}
                        onCommit={(n) => updateLine(l.product.id, { qty: n })}
                        className="data-num w-12 border-0 bg-transparent text-center text-sm outline-none"
                        style={{ color: 'var(--color-ink-900)' }}
                      />
                      <button type="button" aria-label="More" onClick={() => updateLine(l.product.id, { qty: l.qty + 1 })} className="flex h-10 w-10 pointer-coarse:h-11 pointer-coarse:w-11 items-center justify-center" style={{ color: 'var(--color-ink-600)' }}>
                        <Plus size={14} strokeWidth={2} />
                      </button>
                    </div>
                    <CommittedNumberInput
                      aria-label="Unit price"
                      min={0}
                      value={l.unitPrice}
                      onCommit={(n) => updateLine(l.product.id, { unitPrice: n })}
                      className="data-num min-h-10 pointer-coarse:min-h-11 w-24 rounded-md border px-2 text-sm"
                      style={inputStyle}
                    />
                    <p className="data-num ml-auto text-sm font-semibold" style={{ color: 'var(--color-ink-900)' }}>
                      {money(l.qty * l.unitPrice)}
                    </p>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

    </>
  );
  const fulfilButton = (
    <button
      type="button"
      onClick={() => setFulfilmentOpen(true)}
      disabled={cart.length === 0}
      className="flex min-h-10 pointer-coarse:min-h-11 items-center justify-between rounded-md border px-3 text-sm disabled:opacity-50"
      style={{
        borderColor: elsewhereLines.length > 0 ? 'var(--color-status-warn)' : 'var(--color-border)',
        backgroundColor: elsewhereLines.length > 0 ? 'var(--color-status-warnSoft)' : 'transparent',
        color: elsewhereLines.length > 0 ? 'var(--color-status-warn)' : 'var(--color-ink-600)',
      }}
    >
      <span className="flex items-center gap-1.5">
        <Warehouse size={14} strokeWidth={2} />
        Fulfilment
      </span>
      <span>{elsewhereLines.length === 0 ? 'All from shop' : `${elsewhereLines.length} from elsewhere`}</span>
    </button>
  );
  const transportButton = (
    <>
        <button
          type="button"
          onClick={() => setTransportOpen(true)}
          className="flex min-h-10 pointer-coarse:min-h-11 items-center justify-between rounded-md border px-3 text-sm"
          style={{ borderColor: 'var(--color-border)', color: transport ? 'var(--color-accent)' : 'var(--color-ink-600)' }}
        >
          <span className="flex items-center gap-1.5">
            <Truck size={14} strokeWidth={2} />
            Transport
          </span>
          <span className="data-num">{transport ? money(transport.amount) : '+ Add'}</span>
        </button>

    </>
  );
  const paymentBlock = (
    <>
        <PaymentPanel
          draft={payment}
          onChange={(next) => {
            setPayment(next);
            setSettleLater(false);
          }}
          total={collectTotal}
          hasCustomer={hasCustomer}
          creditAvailable={creditAvailable}
          onNeedCustomer={() => setQuickCustomerOpen(true)}
          disabled={settleLater}
        />

        <button
          type="button"
          onClick={() => setSettleLater((v) => !v)}
          className="min-h-11 rounded-md border px-3 text-sm font-medium"
          style={{
            borderColor: settleLater ? 'var(--color-status-warn)' : 'var(--color-border)',
            backgroundColor: settleLater ? 'var(--color-status-warnSoft)' : 'transparent',
            color: settleLater ? 'var(--color-status-warn)' : 'var(--color-ink-600)',
          }}
        >
          Pay Later
          <span className="ml-1 text-xs font-normal opacity-70">Customer takes goods now</span>
        </button>

    </>
  );
  const totalsAndComplete = (
    <>
        <div className="flex items-baseline justify-between">
          <span className="text-sm" style={{ color: 'var(--color-ink-600)' }}>
            Estimated total
          </span>
          <span className="data-num text-xl font-semibold" style={{ color: 'var(--color-ink-900)' }}>
            {money(Math.max(0, estimatedTotal))}
          </span>
        </div>
        {!settleLater && balanceOwed > 0 && (
          <button
            type="button"
            aria-pressed={addBalance}
            onClick={() => setAddBalance((v) => !v)}
            className="-mt-1 flex min-h-10 pointer-coarse:min-h-11 items-center justify-between gap-3 rounded-md border px-3 text-left text-sm"
            style={{
              borderColor: addBalance ? 'var(--color-status-warn)' : 'var(--color-border)',
              backgroundColor: addBalance ? 'var(--color-status-warnSoft)' : 'transparent',
              color: addBalance ? 'var(--color-status-warn)' : 'var(--color-ink-600)',
            }}
          >
            <span>
              Owes earlier
              <span className="data-num ml-1.5 font-semibold">{money(balanceOwed)}</span>
            </span>
            <span className="data-num text-xs font-medium">{addBalance && balanceAdded > 0 ? `Added · collect ${money(collectTotal)}` : 'Add to this order'}</span>
          </button>
        )}
        {!settleLater && paying.balanceLeft > 0 && (
          <div className="-mt-2 flex items-baseline justify-between text-sm" style={{ color: 'var(--color-status-warn)' }}>
            <span>Left owing {money(paying.balanceLeft)}</span>
            <span className="data-num font-medium">To collect {money(paying.due - paying.balanceLeft)}</span>
          </div>
        )}
        {!settleLater && paying.creditApplied > 0 && (
          <div className="-mt-2 flex items-baseline justify-between text-sm" style={{ color: 'var(--color-status-ok)' }}>
            <span>Credit used {money(paying.creditApplied)}</span>
            <span className="data-num font-medium">To collect {money(paying.due)}</span>
          </div>
        )}

        <button
          type="button"
          onClick={() => checkout()}
          disabled={cart.length === 0 || submitting || (!settleLater && !!paying.problem)}
          className="min-h-12 rounded-md px-4 text-sm font-semibold text-on-accent disabled:opacity-50"
          style={{ backgroundColor: 'var(--color-accent)' }}
        >
          {submitting
            ? 'Completing sale…'
            : cart.length === 0
              ? 'Add items to start'
              : !settleLater && paying.problem
                ? paying.problem
                : `${settleLater ? 'Hand over goods' : 'Complete sale'} · ${money(settleLater ? Math.max(0, estimatedTotal) : collectTotal)}`}
        </button>
    </>
  );

  const cartContent = (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between border-b px-4 py-3" style={{ borderColor: 'var(--color-border)' }}>
        <div className="flex items-center gap-2">
          <p className="text-sm font-semibold" style={{ color: 'var(--color-ink-900)' }}>
            Current sale
          </p>
          {cart.length > 0 && (
            <span className="data-num rounded-full px-2 py-0.5 text-xs font-medium" style={{ backgroundColor: 'var(--color-accent-soft)', color: 'var(--color-accent)' }}>
              {cart.length}
            </span>
          )}
          {resumedFromId && (
            <span className="rounded px-1.5 py-0.5 text-xs font-medium" style={{ backgroundColor: 'var(--color-status-warnSoft)', color: 'var(--color-status-warn)' }}>
              Resumed
            </span>
          )}
        </div>
        <div className="flex items-center gap-1">
          {cart.length > 0 && (
            <button
              type="button"
              onClick={() => setSuspendOpen(true)}
              title="Hold this order"
              aria-label="Hold this order"
              className="flex h-9 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium"
              style={{ borderColor: 'var(--color-border)', color: 'var(--color-ink-900)' }}
            >
              <PauseCircle size={14} strokeWidth={2} />
              Hold
            </button>
          )}
          <button type="button" onClick={() => setMobileCartOpen(false)} aria-label="Close cart" className="flex icon-btn items-center justify-center rounded-md lg:hidden" style={{ color: 'var(--color-ink-600)' }}>
            <X size={17} strokeWidth={2} />
          </button>
        </div>
      </div>

      {cartLines}

      <div className="flex flex-col gap-3 border-t px-4 py-3" style={{ borderColor: 'var(--color-border)', paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}>
        {customerPicker(false)}

        {fulfilButton}

        {transportButton}

        {paymentBlock}

        {totalsAndComplete}
      </div>
    </div>
  );

  const desktopCart = (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-2 border-b px-4 py-3" style={{ borderColor: 'var(--color-border)' }}>
        <p className="text-sm font-semibold" style={{ color: 'var(--color-ink-900)' }}>
          Current sale
        </p>
        {cart.length > 0 && (
          <span className="data-num rounded-full px-2 py-0.5 text-xs font-medium" style={{ backgroundColor: 'var(--color-accent-soft)', color: 'var(--color-accent)' }}>
            {cart.length}
          </span>
        )}
        {resumedFromId && (
          <span className="rounded px-1.5 py-0.5 text-xs font-medium" style={{ backgroundColor: 'var(--color-status-warnSoft)', color: 'var(--color-status-warn)' }}>
            Resumed
          </span>
        )}
      </div>
      <div className="border-b px-4 py-3" style={{ borderColor: 'var(--color-border)' }}>
        {customerPicker(true)}
      </div>
      {cartLines}
      <div className="flex flex-col gap-3 border-t px-4 py-3" style={{ borderColor: 'var(--color-border)' }}>
        {fulfilButton}
        {totalsAndComplete}
      </div>
    </div>
  );

  const payProblem = !settleLater && cart.length > 0 && !!paying.problem;

  const openPayDialog = (mode: 'CASH' | 'SPLIT') => {
    if (cart.length === 0) return;
    setPayBackup({ payment, settleLater });
    setPayment((p) => ({ ...p, mode }));
    setSettleLater(false);
    setPayOpen(true);
  };
  const tenderText = paying.tenders?.map((t) => `${t.method === 'MPESA' ? 'M-Pesa' : 'Cash'} ${money(t.amount)}`).join(' + ') ?? '';
  const paySummary = payProblem ? paying.problem : [tenderText, paying.over > 0 ? `change ${money(paying.over)}` : ''].filter(Boolean).join(' · ');
  const barButton = 'flex min-h-12 items-center gap-2 rounded-md border px-4 text-[15px] font-medium disabled:opacity-50';

  // Desktop action bar under the product list: payment type, transport, hold, quote, recent sales.
  const actionBar = (
    <div className="hidden shrink-0 border-t lg:block" style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-surface)' }}>
      <div className="flex flex-wrap items-center gap-2.5 p-3.5">
        <div className="flex flex-wrap items-center gap-2.5" role="group" aria-label="Payment">
          {MODES.map((m) => {
            const active = !settleLater && payment.mode === m.value;
            return (
              <button
                key={m.value}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  if (m.value === 'MPESA') {
                    setPayment((p) => ({ ...p, mode: 'MPESA' }));
                    setSettleLater(false);
                  } else openPayDialog(m.value);
                }}
                className={barButton}
                style={{
                  borderColor: active ? 'var(--color-accent)' : 'var(--color-border)',
                  backgroundColor: active ? 'var(--color-accent-soft)' : 'transparent',
                  color: active ? 'var(--color-accent)' : 'var(--color-ink-900)',
                }}
              >
                {m.label}
              </button>
            );
          })}
          <button
            type="button"
            aria-pressed={settleLater}
            onClick={() => setSettleLater((v) => !v)}
            className={barButton}
            style={{
              borderColor: settleLater ? 'var(--color-status-warn)' : 'var(--color-border)',
              backgroundColor: settleLater ? 'var(--color-status-warnSoft)' : 'transparent',
              color: settleLater ? 'var(--color-status-warn)' : 'var(--color-ink-900)',
            }}
          >
            Pay later
          </button>
          {!settleLater && payment.mode !== 'MPESA' && paySummary && (
            <button type="button" onClick={() => openPayDialog(payment.mode as 'CASH' | 'SPLIT')} className="min-h-12 px-1 text-sm font-medium underline" style={{ color: payProblem ? 'var(--color-status-warn)' : 'var(--color-ink-600)' }}>
              {paySummary}
            </button>
          )}
        </div>
        <button type="button" onClick={() => setTransportOpen(true)} className={barButton} style={{ borderColor: 'var(--color-border)', color: transport ? 'var(--color-accent)' : 'var(--color-ink-900)' }}>
          <Truck size={17} strokeWidth={2} />
          Transport{transport ? ` · ${money(transport.amount)}` : ''}
        </button>
        <button type="button" onClick={() => setSuspendOpen(true)} disabled={cart.length === 0} className={barButton} style={{ borderColor: 'var(--color-border)', color: 'var(--color-ink-900)' }}>
          <PauseCircle size={17} strokeWidth={2} />
          Hold
        </button>
        {canQuote && (
          <button
            type="button"
            onClick={makeQuote}
            disabled={cart.length === 0 || submitting}
            title="Save these items as a quote instead of a sale"
            className={barButton}
            style={{ borderColor: 'var(--color-border)', color: 'var(--color-ink-900)' }}
          >
            <FileText size={17} strokeWidth={2} />
            Make quote
          </button>
        )}
        <button type="button" onClick={() => setRecentOpen(true)} className={`${barButton} ml-auto`} style={{ borderColor: 'var(--color-border)', color: 'var(--color-ink-900)' }}>
          <History size={17} strokeWidth={2} />
          Recent sales
        </button>
      </div>
    </div>
  );

  return (
    <div className={`flex flex-col ${focusMode ? 'h-[100dvh]' : 'h-[calc(100dvh-56px)]'}`}>
      <OfflineBanner />
      <div className="flex shrink-0 items-center justify-between gap-2 border-b px-3 py-2" style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-surface)' }}>
        <Link
          href="/dashboard"
          className="flex min-h-10 pointer-coarse:min-h-11 items-center gap-1.5 rounded-md border px-2.5 text-sm font-medium"
          style={{ borderColor: 'var(--color-border)', color: 'var(--color-ink-900)' }}
        >
          <ArrowLeft size={15} strokeWidth={2} />
          <span className="hidden sm:inline">Exit POS</span>
        </Link>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setReturnOpen(true)}
            title="Return items from a previous sale"
            className="flex min-h-10 pointer-coarse:min-h-11 items-center gap-1.5 rounded-md border px-2.5 text-sm font-medium"
            style={{ borderColor: 'var(--color-border)', color: 'var(--color-ink-900)' }}
          >
            <RotateCcw size={15} strokeWidth={2} />
            <span className="hidden sm:inline">Returns</span>
          </button>
          <button
            type="button"
            onClick={() => setHeldOpen(true)}
            title="Orders on hold"
            className="relative flex min-h-10 pointer-coarse:min-h-11 items-center gap-1.5 rounded-md border px-2.5 text-sm font-medium"
            style={{ borderColor: heldCount > 0 ? 'var(--color-accent)' : 'var(--color-border)', color: heldCount > 0 ? 'var(--color-accent)' : 'var(--color-ink-900)' }}
          >
            <PauseCircle size={15} strokeWidth={2} />
            <span className="hidden sm:inline">On hold</span>
            {heldCount > 0 && (
              <span className="data-num rounded-full px-1.5 text-xs font-semibold" style={{ backgroundColor: 'var(--color-accent)', color: 'var(--color-on-accent)' }}>
                {heldCount}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={toggleFocusMode}
            aria-label={focusMode ? 'Leave full-screen POS' : 'Full-screen POS'}
            title={focusMode ? 'Leave full-screen POS' : 'Full-screen POS'}
            className="flex h-10 w-10 pointer-coarse:h-11 pointer-coarse:w-11 items-center justify-center rounded-md border"
            style={{ borderColor: 'var(--color-border)', color: 'var(--color-ink-600)' }}
          >
            {focusMode ? <Minimize2 size={15} strokeWidth={2} /> : <Maximize2 size={15} strokeWidth={2} />}
          </button>
        </div>
      </div>

      <div className="flex min-h-0 flex-1">
        {/* Category rail — tap-to-browse, no typing required. */}
        <div className="hidden w-44 shrink-0 flex-col gap-0.5 overflow-y-auto border-r p-2 xl:flex" style={{ borderColor: 'var(--color-border)' }}>
          <button
            type="button"
            onClick={() => setActiveCategory(null)}
            className="rounded-md px-2.5 py-2 text-left text-sm font-medium"
            style={{ backgroundColor: activeCategory === null ? 'var(--color-accent-soft)' : 'transparent', color: activeCategory === null ? 'var(--color-accent)' : 'var(--color-ink-600)' }}
          >
            All products
          </button>
          {categories.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => setActiveCategory(c.id)}
              className="truncate rounded-md px-2.5 py-2 text-left text-sm font-medium"
              style={{ backgroundColor: activeCategory === c.id ? 'var(--color-accent-soft)' : 'transparent', color: activeCategory === c.id ? 'var(--color-accent)' : 'var(--color-ink-600)' }}
            >
              {c.name}
            </button>
          ))}
        </div>

        <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
          <div className="shrink-0 border-b p-3" style={{ borderColor: 'var(--color-border)' }}>
            <div className="relative">
              <Search size={16} strokeWidth={2} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--color-ink-600)' }} />
              <input
                ref={searchRef}
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={handleSearchKeyDown}
                placeholder='Search products — "1.5 inch square pipe". ↑↓ to pick, Enter to add.'
                className="min-h-12 w-full rounded-md border pl-10 pr-3 text-base outline-none focus:border-[var(--color-accent)]"
                style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-surface)', color: 'var(--color-ink-900)' }}
              />
            </div>

            <div className="mt-2 flex gap-1.5 overflow-x-auto pb-0.5 xl:hidden">
              <button
                type="button"
                onClick={() => setActiveCategory(null)}
                className="min-h-9 pointer-coarse:min-h-11 shrink-0 rounded-md border px-3 text-xs font-medium"
                style={{ borderColor: activeCategory === null ? 'var(--color-accent)' : 'var(--color-border)', color: activeCategory === null ? 'var(--color-accent)' : 'var(--color-ink-600)' }}
              >
                All
              </button>
              {categories.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setActiveCategory(c.id)}
                  className="min-h-9 pointer-coarse:min-h-11 shrink-0 rounded-md border px-3 text-xs font-medium"
                  style={{ borderColor: activeCategory === c.id ? 'var(--color-accent)' : 'var(--color-border)', color: activeCategory === c.id ? 'var(--color-accent)' : 'var(--color-ink-600)' }}
                >
                  {c.name}
                </button>
              ))}
            </div>
          </div>

          <div className={`flex-1 overflow-y-auto p-3 ${cart.length > 0 ? 'pb-20 lg:pb-3' : ''}`}>
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
              {visibleProducts.map((p, i) => {
                const gauge = thicknessLabel(p.shape, p.thicknessMm);
                const isHighlighted = query.trim().length > 0 && i === highlighted;
                const outOfStock = p.stockQuantity <= 0;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      addToCart(p);
                      // Touch screens would pop the keyboard on every tap.
                      if (window.matchMedia('(pointer: fine)').matches) searchRef.current?.focus();
                    }}
                    onMouseEnter={() => query.trim().length > 0 && setHighlighted(i)}
                    className="flex min-h-[7.5rem] flex-col gap-2 rounded-lg border p-3 text-left transition-colors active:scale-[0.99]"
                    style={{
                      borderColor: isHighlighted ? 'var(--color-accent)' : 'var(--color-border)',
                      backgroundColor: isHighlighted ? 'var(--color-accent-soft)' : 'var(--color-surface)',
                    }}
                  >
                    <div className="flex w-full items-start gap-2">
                      <ProductIcon product={p} size={36} />
                      <div className="min-w-0 flex-1">
                        <p className="line-clamp-2 text-sm font-medium leading-snug" style={{ color: 'var(--color-ink-900)' }}>
                          {p.displayName ?? p.name}
                        </p>
                        <p className="truncate text-xs" style={{ color: 'var(--color-ink-600)' }}>
                          {[p.nominalSize, gauge].filter(Boolean).join(' · ') || p.unit.symbol}
                        </p>
                      </div>
                    </div>
                    <div className="mt-auto flex w-full items-center justify-between gap-2">
                      <span className="data-num text-sm font-semibold" style={{ color: 'var(--color-ink-900)' }}>
                        {money(p.basePrice)}
                      </span>
                      <span
                        className="data-num shrink-0 rounded px-1.5 py-0.5 text-xs font-medium"
                        style={{
                          backgroundColor: outOfStock ? 'var(--color-status-badSoft)' : 'var(--color-status-okSoft)',
                          color: outOfStock ? 'var(--color-status-bad)' : 'var(--color-status-ok)',
                        }}
                      >
                        {p.stockQuantity} {p.unit.symbol}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
            {query && visibleProducts.length === 0 && (
              <p className="mt-10 text-center text-sm" style={{ color: 'var(--color-ink-600)' }}>
                No products match &ldquo;{query}&rdquo;.
              </p>
            )}
          </div>
          {actionBar}
        </div>

        <div className="hidden w-[30rem] shrink-0 border-l lg:block xl:w-[34rem] 2xl:w-[38rem]" style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-surface)' }}>
          {desktopCart}
        </div>
      </div>

      {cart.length > 0 && !mobileCartOpen && (
        <button
          type="button"
          onClick={() => setMobileCartOpen(true)}
          className="fixed bottom-0 left-0 right-0 z-30 flex min-h-14 items-center justify-between px-4 text-sm font-semibold text-on-accent lg:hidden"
          style={{ backgroundColor: 'var(--color-accent)', paddingBottom: 'max(0.5rem, env(safe-area-inset-bottom))' }}
        >
          <span className="flex items-center gap-2">
            <ShoppingCart size={16} strokeWidth={2} />
            {cart.length} item{cart.length > 1 ? 's' : ''}
          </span>
          <span className="data-num">{money(Math.max(0, estimatedTotal))}</span>
        </button>
      )}
      {mobileCartOpen && (
        <div className="fixed inset-0 z-40 lg:hidden" style={{ backgroundColor: 'var(--color-surface)' }}>
          {cartContent}
        </div>
      )}

      {transportOpen && (
        <TransportDialog
          lines={cart.map((l) => ({ product: l.product, qty: l.qty, unitPrice: l.unitPrice, discount: 0 }))}
          initial={transport}
          onClose={() => setTransportOpen(false)}
          onApply={(t) => setTransport(t.amount > 0 ? t : null)}
        />
      )}

      {fulfilmentOpen && cart.length > 0 && (
        <FulfilmentDialog lines={fulfilmentLines} confirmLabel="Apply" onCancel={() => setFulfilmentOpen(false)} onConfirm={applyFulfilment} />
      )}

      {suspendOpen && (
        <SuspendOrderDialog
          defaultLabel={customerMode === 'existing' ? selectedCustomer?.businessName || selectedCustomer?.name || '' : walkinName}
          itemCount={cart.length}
          total={Math.max(0, estimatedTotal)}
          busy={submitting}
          onCancel={() => setSuspendOpen(false)}
          onConfirm={suspendCurrent}
        />
      )}

      {payOpen && cart.length > 0 && (
        <PaymentDialog
          draft={payment}
          onChange={setPayment}
          total={collectTotal}
          hasCustomer={hasCustomer}
          creditAvailable={creditAvailable}
          onNeedCustomer={() => setQuickCustomerOpen(true)}
          onCancel={() => {
            if (payBackup) {
              setPayment(payBackup.payment);
              setSettleLater(payBackup.settleLater);
            }
            setPayOpen(false);
          }}
          onDone={() => setPayOpen(false)}
        />
      )}

      {quickCustomerOpen && (
        <QuickCustomerDialog
          initialName={walkinName}
          amount={paying.over > 0 ? paying.over : undefined}
          onClose={() => {
            // No account to hold it, so the change goes back to being handed over.
            setQuickCustomerOpen(false);
            if (!hasCustomer) setPayment((p) => ({ ...p, changeAction: 'GIVE' }));
          }}
          onCreated={(c) => {
            setCustomerMode('existing');
            chooseCustomer(c);
            setQuickCustomerOpen(false);
            toast.success(`${c.businessName || c.name} added — change will be kept as credit`);
          }}
        />
      )}

      {recentOpen && (
        <RecentSalesDialog
          onClose={() => setRecentOpen(false)}
          onPick={(id) => {
            setRecentOpen(false);
            setRecentDetailId(id);
          }}
        />
      )}
      <DocumentDetailDrawer documentId={recentDetailId} onClose={() => setRecentDetailId(null)} onChanged={refreshStock} />

      {heldOpen && <SuspendedOrdersDialog onClose={() => setHeldOpen(false)} onResume={resumeOrder} onChanged={refreshHeldCount} />}

      {returnOpen && (
        <ReturnDialog
          onClose={() => setReturnOpen(false)}
          onCompleted={(result) => {
            toast.success(`Return ${result.returnNumber} recorded`);
            refreshStock();
          }}
        />
      )}

      {receipt && (
        <ReceiptDialog
          sale={receipt}
          onClose={() => setReceipt(null)}
          onCreateDeliveryNote={openDeliveryNote}
          deliveryNoteBusy={deliveryNoteBusy}
          suspended={!!deliveryNoteDoc}
        />
      )}

      {deliveryNoteDoc && <DeliveryNoteDialog doc={deliveryNoteDoc} onClose={() => setDeliveryNoteDoc(null)} />}
    </div>
  );
}