import React, { useEffect, useState, useCallback, useMemo } from 'react';
import {
  Search,
  ScanLine,
  Plus,
  Minus,
  Trash2,
  Eye,
  PauseCircle,
  PlayCircle,
  UserPlus,
  Split,
  Printer,
  RotateCcw,
  Ban,
  AlertCircle,
} from 'lucide-react';
import { api } from '@/src/lib/api';
import {
  formatEGP,
  formatCairoDateTime,
  toPiasters,
  fromPiasters,
  can,
  PAYMENT_METHOD_AR,
} from '@/src/lib/format';
import { enqueueOfflineItem } from '@/src/lib/offlineQueue';
import { useOnlineStatus } from '@/src/hooks/usePWA';
import type {
  ErpUser,
  Product,
  SerialUnit,
  Customer,
  Wallet,
  ShiftRecord,
  SaleSummary,
  SaleDetailResponse,
} from '@/src/types/erp';
import { Modal } from '@/src/components/ui/Modal';
import { BarcodeScannerModal } from '@/src/components/ui/BarcodeScannerModal';
import { SalePrintModal } from '@/src/components/ui/PrintViews';
import { ToneBadge } from '@/src/components/ui/StatusBadge';
import { EntityLink, useEntityInspector } from '@/src/components/ui/EntityInspectorContext';

interface CartLine {
  key: string;
  productId: number;
  nameAr: string;
  trackingType: 'serialized' | 'quantity';
  serialUnitId: number | null;
  serialLabel?: string;
  qty: number;
  unitPrice: number;
  minSalePrice: number;
  discount: number;
  availableQty: number;
  warrantyMonths: number;
}

export function PosView({
  user,
  activeBranchId,
  openShift,
  onOpenShiftModal,
  onQueueChanged,
  notify,
}: {
  user: ErpUser;
  activeBranchId: number | null;
  openShift: ShiftRecord | null;
  onOpenShiftModal: () => void;
  onQueueChanged: () => void;
  notify: (kind: 'success' | 'error' | 'info', text: string) => void;
}) {
  const isOnline = useOnlineStatus();
  const [subTab, setSubTab] = useState<'register' | 'history'>('register');
  const [products, setProducts] = useState<Product[]>([]);
  const [serials, setSerials] = useState<SerialUnit[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [wallets, setWallets] = useState<Wallet[]>([]);
  const [searchQ, setSearchQ] = useState('');
  const [cart, setCart] = useState<CartLine[]>([]);
  const [heldCarts, setHeldCarts] = useState<Array<{ id: number; label: string; lines: CartLine[] }>>([]);
  const [selectedCustomerId, setSelectedCustomerId] = useState<number | null>(null);
  const [invoiceDiscount, setInvoiceDiscount] = useState(0);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Modals
  const [serialPickerProd, setSerialPickerProd] = useState<Product | null>(null);
  const [marginInfo, setMarginInfo] = useState<{ name: string; costPrice: string; salePrice: string; margin: string; marginPct: string } | null>(null);
  const [splitModalOpen, setSplitModalOpen] = useState(false);
  const [walletPickerOpen, setWalletPickerOpen] = useState(false);
  const [selectedWalletId, setSelectedWalletId] = useState<number | null>(null);
  const [walletRefNo, setWalletRefNo] = useState('');
  const [splitRows, setSplitRows] = useState<Array<{ method: 'cash' | 'wallet' | 'transfer' | 'deferred'; amount: string; walletId: string; refNo: string }>>([
    { method: 'cash', amount: '', walletId: '', refNo: '' },
    { method: 'wallet', amount: '', walletId: '', refNo: '' },
  ]);

  // History & Print
  const [salesHistory, setSalesHistory] = useState<SaleSummary[]>([]);
  const [printData, setPrintData] = useState<SaleDetailResponse | null>(null);
  const [printMode, setPrintMode] = useState<'receipt' | 'a4'>('receipt');
  const [printOpen, setPrintOpen] = useState(false);
  const [cancelTarget, setCancelTarget] = useState<SaleSummary | null>(null);
  const [cancelReason, setCancelReason] = useState('');

  // Quick Add Customer
  const [quickCustOpen, setQuickCustOpen] = useState(false);
  const [newCustName, setNewCustName] = useState('');
  const [newCustPhone, setNewCustPhone] = useState('');

  const loadCatalog = useCallback(async () => {
    if (!activeBranchId) return;
    try {
      const [prodRes, serRes, custRes, walRes] = await Promise.all([
        api.get<{ products: Product[] }>('/products', { branchId: activeBranchId }),
        api.get<SerialUnit[]>('/serial-units', { branchId: activeBranchId, status: 'in_stock' }),
        api.get<Customer[]>('/customers'),
        api.get<Wallet[]>('/wallets', { branchId: activeBranchId }),
      ]);
      setProducts(prodRes.products);
      setSerials(serRes);
      setCustomers(custRes);
      setWallets(walRes);
      if (walRes.length > 0 && !selectedWalletId) setSelectedWalletId(walRes[0].id);
    } catch (err) {
      notify('error', (err as Error).message);
    }
  }, [activeBranchId, notify, selectedWalletId]);

  const loadHistory = useCallback(async () => {
    try {
      const rows = await api.get<SaleSummary[]>('/sales', { branchId: activeBranchId });
      setSalesHistory(rows);
    } catch (err) {
      notify('error', (err as Error).message);
    }
  }, [activeBranchId, notify]);

  const { refreshKey } = useEntityInspector();

  useEffect(() => {
    loadCatalog();
  }, [loadCatalog, refreshKey]);

  useEffect(() => {
    if (subTab === 'history') loadHistory();
  }, [subTab, loadHistory, refreshKey]);

  const subtotalPiasters = useMemo(
    () => cart.reduce((acc, l) => acc + Math.round(l.unitPrice * 100 * l.qty), 0),
    [cart],
  );
  const lineDiscountPiasters = useMemo(
    () => cart.reduce((acc, l) => acc + toPiasters(l.discount), 0),
    [cart],
  );
  const totalPiasters = Math.max(0, subtotalPiasters - lineDiscountPiasters - toPiasters(invoiceDiscount));
  const totalEgp = Number(fromPiasters(totalPiasters));

  const addProductToCart = useCallback(
    (prod: Product, specificSerial?: SerialUnit) => {
      const branchQty = activeBranchId ? prod.byBranch[activeBranchId]?.qty ?? prod.totalQty : prod.totalQty;
      if (prod.trackingType === 'serialized') {
        if (!specificSerial) {
          setSerialPickerProd(prod);
          return;
        }
        if (cart.some((c) => c.serialUnitId === specificSerial.id)) {
          notify('info', 'هذا السيريال مضاف بالفعل في الفاتورة.');
          return;
        }
        setCart((prev) => [
          ...prev,
          {
            key: `ser-${specificSerial.id}`,
            productId: prod.id,
            nameAr: prod.nameAr,
            trackingType: 'serialized',
            serialUnitId: specificSerial.id,
            serialLabel: specificSerial.imei || specificSerial.serialNumber,
            qty: 1,
            unitPrice: Number(prod.salePrice),
            minSalePrice: Number(prod.minSalePrice),
            discount: 0,
            availableQty: 1,
            warrantyMonths: prod.warrantyMonths,
          },
        ]);
      } else {
        if (branchQty <= 0) {
          notify('error', `الرصيد صفر للصنف ${prod.nameAr} في هذا الفرع.`);
          return;
        }
        setCart((prev) => {
          const existing = prev.find((c) => c.productId === prod.id && c.serialUnitId === null);
          if (existing) {
            if (existing.qty + 1 > branchQty) {
              notify('error', `المتاح في الفرع ${branchQty} فقط.`);
              return prev;
            }
            return prev.map((c) => (c.key === existing.key ? { ...c, qty: c.qty + 1 } : c));
          }
          return [
            ...prev,
            {
              key: `qty-${prod.id}`,
              productId: prod.id,
              nameAr: prod.nameAr,
              trackingType: 'quantity',
              serialUnitId: null,
              qty: 1,
              unitPrice: Number(prod.salePrice),
              minSalePrice: Number(prod.minSalePrice),
              discount: 0,
              availableQty: branchQty,
              warrantyMonths: prod.warrantyMonths,
            },
          ];
        });
      }
      setSearchQ('');
    },
    [activeBranchId, cart, notify],
  );

  const handleBarcodeMatch = useCallback(
    (raw: string) => {
      const code = raw.trim();
      if (!code) return;
      const serialMatch = serials.find(
        (s) => s.serialNumber.toLowerCase() === code.toLowerCase() || (s.imei && s.imei.toLowerCase() === code.toLowerCase()),
      );
      if (serialMatch) {
        const prod = products.find((p) => p.id === serialMatch.productId);
        if (prod) {
          addProductToCart(prod, serialMatch);
          return;
        }
      }
      const prodMatch = products.find(
        (p) =>
          (p.barcode && p.barcode.toLowerCase() === code.toLowerCase()) ||
          p.sku.toLowerCase() === code.toLowerCase(),
      );
      if (prodMatch) {
        addProductToCart(prodMatch);
        return;
      }
      notify('error', `لم يتم العثور على صنف أو سيريال بالكود: ${code}`);
    },
    [products, serials, addProductToCart, notify],
  );

  const handleHoldInvoice = () => {
    if (cart.length === 0) return;
    setHeldCarts((prev) => [
      ...prev,
      { id: Date.now(), label: `معلّقة #${prev.length + 1} (${formatEGP(totalEgp)})`, lines: cart },
    ]);
    setCart([]);
    setInvoiceDiscount(0);
    notify('info', 'تم تعليق الفاتورة (F6).');
  };

  // Keyboard shortcuts (PDF p.85: F6 hold)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'F6' && subTab === 'register' && cart.length > 0) {
        e.preventDefault();
        handleHoldInvoice();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const submitSale = async (
    payments: Array<{ method: 'cash' | 'wallet' | 'transfer' | 'deferred'; amount: number; walletId?: number | null; refNo?: string }>,
  ) => {
    if (!activeBranchId) {
      notify('error', 'اختر فرعاً أولاً.');
      return;
    }
    if (cart.length === 0) {
      notify('error', 'الفاتورة فارغة.');
      return;
    }
    if (!openShift) {
      onOpenShiftModal();
      notify('error', 'يجب تسجيل الحضور وفتح الوردية أولاً لإتمام البيع.');
      return;
    }

    const payload = {
      branchId: activeBranchId,
      customerId: selectedCustomerId,
      invoiceDiscount,
      source: 'store' as const,
      items: cart.map((l) => ({
        productId: l.productId,
        qty: l.qty,
        unitPrice: l.unitPrice,
        discount: l.discount,
        serialUnitId: l.serialUnitId,
        warrantyMonths: l.warrantyMonths,
      })),
      payments,
    };

    if (!isOnline) {
      await enqueueOfflineItem('sale', payload);
      setCart([]);
      setInvoiceDiscount(0);
      onQueueChanged();
      notify('info', 'لا يوجد اتصال — تم حفظ الفاتورة محلياً في قائمة المزامنة.');
      return;
    }

    setSubmitting(true);
    try {
      const created = await api.post<{ id: number; invoiceNo: string }>('/sales', payload);
      notify('success', `تم إصدار الفاتورة ${created.invoiceNo} بنجاح.`);
      setCart([]);
      setInvoiceDiscount(0);
      setWalletPickerOpen(false);
      setSplitModalOpen(false);
      setWalletRefNo('');
      await loadCatalog();

      const detail = await api.get<SaleDetailResponse>(`/sales/${created.id}`);
      setPrintData(detail);
      setPrintMode('receipt');
      setPrintOpen(true);
    } catch (err) {
      notify('error', (err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleOpenMargin = async (line: CartLine) => {
    try {
      const res = await api.get<{ costPrice: string; salePrice: string; margin: string; marginPct: string }>(
        `/pos/item-margin/${line.productId}`,
        { serialUnitId: line.serialUnitId, price: line.unitPrice },
      );
      setMarginInfo({ name: line.nameAr, ...res });
    } catch (err) {
      notify('error', (err as Error).message);
    }
  };

  const handleQuickCreateCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const cust = await api.post<Customer>('/customers', { name: newCustName, phone: newCustPhone });
      setCustomers((prev) => [...prev, cust]);
      setSelectedCustomerId(cust.id);
      setNewCustName('');
      setNewCustPhone('');
      setQuickCustOpen(false);
      notify('success', `تم تسجيل العميل ${cust.name}`);
    } catch (err) {
      notify('error', (err as Error).message);
    }
  };

  const filteredProducts = useMemo(() => {
    const q = searchQ.trim().toLowerCase();
    if (!q) return products.slice(0, 12);
    return products
      .filter(
        (p) =>
          p.nameAr.toLowerCase().includes(q) ||
          p.nameEn.toLowerCase().includes(q) ||
          p.sku.toLowerCase().includes(q) ||
          (p.barcode && p.barcode.toLowerCase().includes(q)),
      )
      .slice(0, 16);
  }, [products, searchQ]);

  const handleCancelInvoice = async () => {
    if (!cancelTarget || !cancelReason.trim()) return;
    try {
      await api.post(`/sales/${cancelTarget.id}/cancel`, { reason: cancelReason.trim() });
      notify('success', `تم إلغاء الفاتورة ${cancelTarget.invoiceNo} وعكس الحركات.`);
      setCancelTarget(null);
      setCancelReason('');
      loadHistory();
      loadCatalog();
    } catch (err) {
      notify('error', (err as Error).message);
    }
  };

  const handleQuickReturn = async (saleSummary: SaleSummary) => {
    try {
      const detail = await api.get<SaleDetailResponse>(`/sales/${saleSummary.id}`);
      const first = detail.items[0];
      if (!first) return;
      await api.post(`/sales/${saleSummary.id}/return`, {
        reason: 'مرتجع عميل من شاشة البيع',
        underWarranty: false,
        refundMethod: 'cash',
        items: [
          {
            productId: first.productId,
            serialUnitId: first.serialUnitId,
            qty: Number(first.qty),
            unitPrice: Number(first.unitPrice),
            defective: false,
          },
        ],
      });
      notify('success', `تم تسجيل مرتجع على الفاتورة ${saleSummary.invoiceNo}`);
      loadHistory();
      loadCatalog();
    } catch (err) {
      notify('error', (err as Error).message);
    }
  };

  return (
    <div className="flex h-[calc(100vh-44px)] flex-col bg-[#F4F6F8]">
      {/* Sub-header tabs */}
      <div className="flex items-center justify-between gap-2 border-b border-[#DCE2E8] bg-white px-3 py-1.5 shrink-0">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setSubTab('register')}
            className={`h-8 rounded-[4px] px-3 text-[12px] font-bold transition ${
              subTab === 'register' ? 'bg-[#E8F0F8] text-[#17548C]' : 'text-[#5A6875] hover:bg-[#F4F6F8]'
            }`}
          >
            شاشة البيع
          </button>
          <button
            type="button"
            onClick={() => setSubTab('history')}
            className={`h-8 rounded-[4px] px-3 text-[12px] font-bold transition ${
              subTab === 'history' ? 'bg-[#E8F0F8] text-[#17548C]' : 'text-[#5A6875] hover:bg-[#F4F6F8]'
            }`}
          >
            سجل الفواتير والمرتجعات
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          {heldCarts.map((h) => (
            <button
              key={h.id}
              type="button"
              onClick={() => {
                setCart(h.lines);
                setHeldCarts((prev) => prev.filter((x) => x.id !== h.id));
              }}
              className="inline-flex h-7 items-center gap-1 rounded-[4px] border border-[#EFD9AC] bg-[#FBF1DE] px-2 text-[11px] font-semibold text-[#8A5A06]"
            >
              <PlayCircle className="h-3.5 w-3.5" />
              {h.label}
            </button>
          ))}
          {subTab === 'register' && cart.length > 0 && (
            <button
              type="button"
              onClick={handleHoldInvoice}
              className="inline-flex h-7 items-center gap-1 rounded-[4px] border border-[#DCE2E8] bg-white px-2 text-[11px] font-semibold text-[#5A6875] hover:bg-[#FAFBFC]"
            >
              <PauseCircle className="h-3.5 w-3.5" />
              تعليق (F6)
            </button>
          )}
        </div>
      </div>

      {subTab === 'register' ? (
        <div className="flex flex-1 min-h-0 flex-col lg:flex-row overflow-hidden">
          {/* Right / Primary: Search + Catalog Strip + Cart Rows */}
          <div className="flex flex-1 min-h-0 flex-col overflow-hidden p-3 gap-3">
            {!openShift && (
              <div className="flex items-center justify-between gap-2 rounded-[6px] border border-[#EFD9AC] bg-[#FBF1DE] px-3 py-2 text-[12px] font-semibold text-[#8A5A06] shrink-0">
                <span className="flex items-center gap-1.5">
                  <AlertCircle className="h-4 w-4" />
                  الوردية مغلقة — يجب تسجيل الحضور وفتح وردية لإتمام البيع.
                </span>
                <button
                  type="button"
                  onClick={onOpenShiftModal}
                  className="rounded-[4px] bg-[#8A5A06] px-2.5 py-1 text-[11px] font-bold text-white"
                >
                  فتح وردية
                </button>
              </div>
            )}

            {/* Barcode / Search Top Bar */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleBarcodeMatch(searchQ);
              }}
              className="flex items-center gap-2 shrink-0"
            >
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#5A6875]" />
                <input
                  type="text"
                  value={searchQ}
                  onChange={(e) => setSearchQ(e.target.value)}
                  placeholder="ابحث بالاسم أو الكود أو امسح باركود / IMEI..."
                  className="h-10 w-full rounded-[4px] border border-[#DCE2E8] bg-white ps-9 pe-3 text-[13px] focus:border-[#17548C] focus:outline-none"
                />
              </div>
              <button
                type="button"
                onClick={() => setScannerOpen(true)}
                className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-[4px] border border-[#C3CCD4] bg-white px-3 text-[13px] font-semibold text-[#16202A] hover:bg-[#FAFBFC]"
              >
                <ScanLine className="h-4 w-4 text-[#17548C]" />
                <span className="hidden sm:inline">مسح</span>
              </button>
            </form>

            {/* Quick Product Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-2 max-h-[190px] overflow-y-auto shrink-0">
              {filteredProducts.map((p) => {
                const qty = activeBranchId ? p.byBranch[activeBranchId]?.qty ?? 0 : p.totalQty;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => addProductToCart(p)}
                    className="flex flex-col items-start rounded-[6px] border border-[#DCE2E8] bg-white p-2.5 text-start hover:border-[#17548C] hover:bg-[#E8F0F8]/40 transition"
                  >
                    <div className="text-[12px] font-bold text-[#16202A] line-clamp-1 w-full">{p.nameAr}</div>
                    <div className="mt-1 flex w-full items-center justify-between text-[11px]">
                      <span className="font-bold text-[#17548C] tabular-nums">{formatEGP(p.salePrice, false)}</span>
                      <span className={qty <= 0 ? 'text-[#A32A2A] font-semibold' : qty <= 2 ? 'text-[#8A5A06] font-semibold' : 'text-[#5A6875]'}>
                        {qty <= 0 ? 'خلص' : `باقي ${qty}`}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Active Cart Table (PDF Reference Layout 1) */}
            <div className="flex-1 min-h-0 overflow-y-auto rounded-[8px] border border-[#DCE2E8] bg-white">
              {cart.length === 0 ? (
                <div className="flex h-full min-h-[140px] flex-col items-center justify-center text-[#5A6875] p-6 text-center">
                  <p className="text-[14px] font-semibold">لا توجد أصناف في الفاتورة</p>
                  <p className="text-[12px] mt-1">اختر صنفاً من القائمة أو امسح الباركود / IMEI للبدء</p>
                </div>
              ) : (
                <div className="divide-y divide-[#DCE2E8]">
                  {cart.map((line) => {
                    const lineNet = line.unitPrice * line.qty - line.discount;
                    const belowMin = lineNet < line.minSalePrice * line.qty;
                    return (
                      <div key={line.key} className="flex flex-wrap items-center gap-3 px-3 py-2.5 hover:bg-[#FAFBFC]">
                        <div className="min-w-[160px] flex-1">
                          <div className="text-[13px] font-bold text-[#16202A]">{line.nameAr}</div>
                          <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#5A6875]">
                            {line.serialLabel && <span className="font-mono text-[#17548C]">IMEI/SN: {line.serialLabel}</span>}
                            {line.trackingType === 'quantity' && line.availableQty <= 2 && (
                              <span className="font-semibold text-[#8A5A06]">باقي {line.availableQty}</span>
                            )}
                            {belowMin && <span className="font-semibold text-[#A32A2A]">أقل من الحد الأدنى</span>}
                          </div>
                        </div>

                        {/* Qty Stepper */}
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            disabled={line.trackingType === 'serialized'}
                            onClick={() =>
                              setCart((prev) =>
                                prev.map((c) => (c.key === line.key ? { ...c, qty: Math.max(1, c.qty - 1) } : c)),
                              )
                            }
                            className="flex h-8 w-8 items-center justify-center rounded-[4px] border border-[#DCE2E8] bg-white disabled:opacity-40"
                          >
                            <Minus className="h-3.5 w-3.5" />
                          </button>
                          <span className="w-8 text-center text-[13px] font-bold tabular-nums">{line.qty}</span>
                          <button
                            type="button"
                            disabled={line.trackingType === 'serialized' || line.qty >= line.availableQty}
                            onClick={() =>
                              setCart((prev) =>
                                prev.map((c) => (c.key === line.key ? { ...c, qty: Math.min(c.availableQty, c.qty + 1) } : c)),
                              )
                            }
                            className="flex h-8 w-8 items-center justify-center rounded-[4px] border border-[#DCE2E8] bg-white disabled:opacity-40"
                          >
                            <Plus className="h-3.5 w-3.5" />
                          </button>
                        </div>

                        {/* Price & Discount */}
                        <div className="flex items-center gap-1.5">
                          <div className="text-end">
                            <input
                              type="number"
                              min={0}
                              step="1"
                              value={line.unitPrice}
                              onChange={(e) =>
                                setCart((prev) =>
                                  prev.map((c) =>
                                    c.key === line.key ? { ...c, unitPrice: Number(e.target.value) || 0 } : c,
                                  ),
                                )
                              }
                              className="h-8 w-24 rounded-[4px] border border-[#DCE2E8] px-2 text-end text-[12px] font-semibold"
                              title="سعر الوحدة"
                            />
                          </div>
                          {can(user, 'give_discount') && (
                            <input
                              type="number"
                              min={0}
                              step="1"
                              value={line.discount}
                              onChange={(e) =>
                                setCart((prev) =>
                                  prev.map((c) =>
                                    c.key === line.key ? { ...c, discount: Number(e.target.value) || 0 } : c,
                                  ),
                                )
                              }
                              placeholder="خصم"
                              className="h-8 w-16 rounded-[4px] border border-[#DCE2E8] px-1.5 text-end text-[12px]"
                              title="خصم السطر"
                            />
                          )}
                        </div>

                        <div className="w-24 text-end text-[13px] font-bold text-[#16202A] tabular-nums">
                          {formatEGP(lineNet, false)}
                        </div>

                        <div className="flex items-center gap-1">
                          {can(user, 'view_cost') && (
                            <button
                              type="button"
                              onClick={() => handleOpenMargin(line)}
                              className="flex h-8 w-8 items-center justify-center rounded-[4px] border border-[#DCE2E8] text-[#5A6875] hover:bg-[#E8F0F8] hover:text-[#17548C]"
                              title="معاينة التكلفة والهامش"
                            >
                              <Eye className="h-3.5 w-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setCart((prev) => prev.filter((c) => c.key !== line.key))}
                            className="flex h-8 w-8 items-center justify-center rounded-[4px] border border-transparent text-[#5A6875] hover:border-[#F0C9C9] hover:bg-[#FBE9E9] hover:text-[#A32A2A]"
                            title="حذف"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Left / Sticky Checkout Panel */}
          <div className="w-full lg:w-[320px] shrink-0 border-t lg:border-t-0 lg:border-s border-[#DCE2E8] bg-white p-3.5 flex flex-col gap-3">
            {/* Customer selector */}
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-[#5A6875]">العميل (إلزامي للبيع الآجل)</label>
              <div className="flex items-center gap-1.5">
                <select
                  value={selectedCustomerId ?? ''}
                  onChange={(e) => setSelectedCustomerId(e.target.value ? Number(e.target.value) : null)}
                  className="h-9 flex-1 rounded-[4px] border border-[#DCE2E8] bg-white px-2 text-[12px] focus:border-[#17548C] focus:outline-none"
                >
                  <option value="">عميل نقدي (بدون ملف)</option>
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} · {c.phone}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => setQuickCustOpen(true)}
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[4px] border border-[#DCE2E8] bg-[#FAFBFC] text-[#17548C] hover:bg-[#E8F0F8]"
                  title="إضافة عميل جديد"
                >
                  <UserPlus className="h-4 w-4" />
                </button>
              </div>
            </div>

            {can(user, 'give_discount') && (
              <div className="flex items-center justify-between text-[12px]">
                <span className="text-[#5A6875]">خصم إضافي على الفاتورة</span>
                <input
                  type="number"
                  min={0}
                  value={invoiceDiscount}
                  onChange={(e) => setInvoiceDiscount(Math.max(0, Number(e.target.value) || 0))}
                  className="h-8 w-24 rounded-[4px] border border-[#DCE2E8] px-2 text-end text-[12px] font-semibold"
                />
              </div>
            )}

            <div className="rounded-[6px] border border-[#DCE2E8] bg-[#FAFBFC] p-3 space-y-1.5">
              <div className="flex justify-between text-[12px] text-[#5A6875]">
                <span>المجموع الفرعي</span>
                <span>{formatEGP(fromPiasters(subtotalPiasters))}</span>
              </div>
              {(lineDiscountPiasters > 0 || invoiceDiscount > 0) && (
                <div className="flex justify-between text-[12px] text-[#8A5A06]">
                  <span>الخصم</span>
                  <span>- {formatEGP(fromPiasters(lineDiscountPiasters + toPiasters(invoiceDiscount)))}</span>
                </div>
              )}
              <div className="flex justify-between border-t border-[#DCE2E8] pt-2 text-[18px] font-bold text-[#16202A] tabular-nums">
                <span>الإجمالي</span>
                <span className="text-[#17548C]">{formatEGP(totalEgp)}</span>
              </div>
            </div>

            {/* Primary 3 Payment Buttons (PDF p.85) */}
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                disabled={submitting || cart.length === 0}
                onClick={() => submitSale([{ method: 'cash', amount: totalEgp }])}
                className="col-span-3 h-11 rounded-[4px] bg-[#17548C] text-[14px] font-bold text-white hover:bg-[#123F69] disabled:opacity-50 transition"
              >
                {submitting ? 'جاري الإصدار...' : 'نقدي (كاش)'}
              </button>
              <button
                type="button"
                disabled={submitting || cart.length === 0}
                onClick={() => setWalletPickerOpen(true)}
                className="h-10 rounded-[4px] border border-[#C3CCD4] bg-white text-[13px] font-bold text-[#16202A] hover:bg-[#FAFBFC] disabled:opacity-50"
              >
                محفظة
              </button>
              <button
                type="button"
                disabled={submitting || cart.length === 0}
                onClick={() => {
                  if (!selectedCustomerId) {
                    notify('error', 'البيع الآجل يتطلب اختيار عميل مسجل أولاً.');
                    return;
                  }
                  submitSale([{ method: 'deferred', amount: totalEgp }]);
                }}
                className="h-10 rounded-[4px] border border-[#C3CCD4] bg-white text-[13px] font-bold text-[#16202A] hover:bg-[#FAFBFC] disabled:opacity-50"
              >
                آجل
              </button>
              <button
                type="button"
                disabled={submitting || cart.length === 0}
                onClick={() => {
                  setSplitRows([
                    { method: 'cash', amount: String(Math.floor(totalEgp / 2)), walletId: '', refNo: '' },
                    { method: 'wallet', amount: (totalEgp - Math.floor(totalEgp / 2)).toFixed(2), walletId: String(wallets[0]?.id ?? ''), refNo: '' },
                  ]);
                  setSplitModalOpen(true);
                }}
                className="inline-flex h-10 items-center justify-center gap-1 rounded-[4px] border border-[#C3CCD4] bg-white text-[12px] font-bold text-[#17548C] hover:bg-[#E8F0F8] disabled:opacity-50"
              >
                <Split className="h-3.5 w-3.5" />
                مقسّم
              </button>
            </div>
          </div>
        </div>
      ) : (
        /* Sales History Tab */
        <div className="flex-1 overflow-y-auto p-4">
          <div className="rounded-[8px] border border-[#DCE2E8] bg-white overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead className="border-b border-[#DCE2E8] bg-[#FAFBFC] text-[#5A6875]">
                <tr>
                  <th className="p-2.5 text-start font-semibold">رقم الفاتورة</th>
                  <th className="p-2.5 text-start font-semibold">التاريخ</th>
                  <th className="p-2.5 text-start font-semibold">العميل</th>
                  <th className="p-2.5 text-center font-semibold">الدفع</th>
                  <th className="p-2.5 text-end font-semibold">الإجمالي</th>
                  <th className="p-2.5 text-center font-semibold">الحالة</th>
                  <th className="p-2.5 text-end font-semibold">إجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DCE2E8]">
                {salesHistory.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-[#5A6875]">لا توجد فواتير مسجلة.</td>
                  </tr>
                ) : (
                  salesHistory.map((s) => (
                    <tr key={s.id} className="h-[40px] hover:bg-[#FAFBFC]">
                      <td className="px-2.5 font-bold">
                        <EntityLink type="invoice" id={s.id}>{s.invoiceNo}</EntityLink>
                      </td>
                      <td className="px-2.5 text-[12px] text-[#5A6875]">{formatCairoDateTime(s.createdAt)}</td>
                      <td className="px-2.5">
                        {s.customerId ? (
                          <EntityLink type="customer" id={s.customerId}>{s.customerName || 'عميل'}</EntityLink>
                        ) : (
                          s.customerName || 'عميل نقدي'
                        )}
                      </td>
                      <td className="px-2.5 text-center text-[12px]">{PAYMENT_METHOD_AR[s.paymentType] || s.paymentType}</td>
                      <td className="px-2.5 text-end font-bold">{formatEGP(s.total)}</td>
                      <td className="px-2.5 text-center">
                        <ToneBadge tone={s.status === 'completed' ? 'success' : 'danger'}>
                          {s.status === 'completed' ? 'مكتملة' : 'ملغاة'}
                        </ToneBadge>
                      </td>
                      <td className="px-2.5 text-end">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={async () => {
                              const d = await api.get<SaleDetailResponse>(`/sales/${s.id}`);
                              setPrintData(d);
                              setPrintMode('receipt');
                              setPrintOpen(true);
                            }}
                            className="inline-flex h-7 items-center gap-1 rounded-[4px] border border-[#DCE2E8] bg-white px-2 text-[11px] font-semibold hover:bg-[#E8F0F8]"
                            title="طباعة"
                          >
                            <Printer className="h-3 w-3" />
                            طباعة
                          </button>
                          {s.status === 'completed' && (
                            <button
                              type="button"
                              onClick={() => handleQuickReturn(s)}
                              className="inline-flex h-7 items-center gap-1 rounded-[4px] border border-[#EFD9AC] bg-[#FBF1DE] px-2 text-[11px] font-semibold text-[#8A5A06]"
                              title="مرتجع"
                            >
                              <RotateCcw className="h-3 w-3" />
                              مرتجع
                            </button>
                          )}
                          {s.status === 'completed' && can(user, 'delete_invoice') && (
                            <button
                              type="button"
                              onClick={() => setCancelTarget(s)}
                              className="inline-flex h-7 items-center gap-1 rounded-[4px] border border-[#F0C9C9] bg-[#FBE9E9] px-2 text-[11px] font-semibold text-[#A32A2A]"
                              title="إلغاء بعكس الحركة"
                            >
                              <Ban className="h-3 w-3" />
                              إلغاء
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Serial Unit Picker Modal */}
      <Modal
        open={Boolean(serialPickerProd)}
        onClose={() => setSerialPickerProd(null)}
        title={`اختر السيريال / IMEI — ${serialPickerProd?.nameAr ?? ''}`}
      >
        <div className="space-y-2">
          {serials.filter((s) => s.productId === serialPickerProd?.id).length === 0 ? (
            <div className="py-6 text-center text-[13px] text-[#A32A2A]">لا توجد وحدات متاحة في هذا الفرع.</div>
          ) : (
            serials
              .filter((s) => s.productId === serialPickerProd?.id)
              .map((su) => (
                <button
                  key={su.id}
                  type="button"
                  onClick={() => {
                    if (serialPickerProd) addProductToCart(serialPickerProd, su);
                    setSerialPickerProd(null);
                  }}
                  className="flex w-full items-center justify-between rounded-[6px] border border-[#DCE2E8] bg-white px-3 py-2.5 text-start hover:border-[#17548C] hover:bg-[#E8F0F8]"
                >
                  <div>
                    <div className="font-mono text-[13px] font-bold text-[#16202A]">{su.serialNumber}</div>
                    {su.imei && <div className="font-mono text-[11px] text-[#5A6875]">IMEI: {su.imei}</div>}
                  </div>
                  <ToneBadge tone="success">متاح</ToneBadge>
                </button>
              ))
          )}
        </div>
      </Modal>

      {/* Margin / Cost Preview Modal (Server-gated view_cost) */}
      <Modal open={Boolean(marginInfo)} onClose={() => setMarginInfo(null)} title="معاينة التكلفة والهامش" size="sm">
        {marginInfo && (
          <div className="space-y-2 text-[13px]">
            <div className="font-bold text-[#16202A]">{marginInfo.name}</div>
            <div className="flex justify-between">
              <span className="text-[#5A6875]">التكلفة:</span>
              <span className="font-bold">{formatEGP(marginInfo.costPrice)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#5A6875]">سعر البيع:</span>
              <span className="font-bold">{formatEGP(marginInfo.salePrice)}</span>
            </div>
            <div className="flex justify-between border-t border-[#DCE2E8] pt-2">
              <span className="text-[#5A6875]">هامش الربح:</span>
              <span className="font-bold text-[#1E6B43]">
                {formatEGP(marginInfo.margin)} ({marginInfo.marginPct}%)
              </span>
            </div>
          </div>
        )}
      </Modal>

      {/* Wallet Payment Picker */}
      <Modal
        open={walletPickerOpen}
        onClose={() => setWalletPickerOpen(false)}
        title={`الدفع بالمحفظة — ${formatEGP(totalEgp)}`}
        size="sm"
        footer={
          <button
            type="button"
            disabled={!selectedWalletId || submitting}
            onClick={() =>
              submitSale([
                {
                  method: 'wallet',
                  amount: totalEgp,
                  walletId: selectedWalletId,
                  refNo: walletRefNo || undefined,
                },
              ])
            }
            className="h-9 rounded-[4px] bg-[#17548C] px-4 text-[13px] font-bold text-white hover:bg-[#123F69] disabled:opacity-50"
          >
            تأكيد الدفع بالمحفظة
          </button>
        }
      >
        <div className="space-y-3">
          <div>
            <label className="mb-1 block text-[12px] font-semibold">اختر المحفظة</label>
            <select
              value={selectedWalletId ?? ''}
              onChange={(e) => setSelectedWalletId(Number(e.target.value))}
              className="h-9 w-full rounded-[4px] border border-[#DCE2E8] bg-white px-2 text-[13px]"
            >
              {wallets.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name} ({w.provider}) — الرصيد: {formatEGP(w.balance)}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[12px] font-semibold">رقم العملية المرجعي (اختياري)</label>
            <input
              type="text"
              value={walletRefNo}
              onChange={(e) => setWalletRefNo(e.target.value)}
              className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-3 text-[13px]"
            />
          </div>
        </div>
      </Modal>

      {/* Split Payment Modal */}
      <Modal
        open={splitModalOpen}
        onClose={() => setSplitModalOpen(false)}
        title={`دفع مقسّم — الإجمالي ${formatEGP(totalEgp)}`}
        footer={
          <button
            type="button"
            disabled={submitting}
            onClick={() =>
              submitSale(
                splitRows
                  .filter((r) => Number(r.amount) > 0)
                  .map((r) => ({
                    method: r.method,
                    amount: Number(r.amount),
                    walletId: r.method === 'wallet' || r.method === 'transfer' ? Number(r.walletId) || wallets[0]?.id : null,
                    refNo: r.refNo || undefined,
                  })),
              )
            }
            className="h-9 rounded-[4px] bg-[#17548C] px-4 text-[13px] font-bold text-white"
          >
            تأكيد الدفع المقسّم
          </button>
        }
      >
        <div className="space-y-2.5">
          {splitRows.map((row, idx) => (
            <div key={idx} className="grid grid-cols-12 gap-2 items-center">
              <select
                value={row.method}
                onChange={(e) =>
                  setSplitRows((prev) =>
                    prev.map((r, i) => (i === idx ? { ...r, method: e.target.value as any } : r)),
                  )
                }
                className="col-span-4 h-9 rounded-[4px] border border-[#DCE2E8] px-2 text-[12px]"
              >
                <option value="cash">نقدي</option>
                <option value="wallet">محفظة</option>
                <option value="transfer">تحويل</option>
                <option value="deferred">آجل</option>
              </select>
              <input
                type="number"
                value={row.amount}
                onChange={(e) =>
                  setSplitRows((prev) => prev.map((r, i) => (i === idx ? { ...r, amount: e.target.value } : r)))
                }
                placeholder="المبلغ"
                className="col-span-4 h-9 rounded-[4px] border border-[#DCE2E8] px-2 text-end text-[12px] font-bold"
              />
              {(row.method === 'wallet' || row.method === 'transfer') && (
                <select
                  value={row.walletId}
                  onChange={(e) =>
                    setSplitRows((prev) => prev.map((r, i) => (i === idx ? { ...r, walletId: e.target.value } : r)))
                  }
                  className="col-span-4 h-9 rounded-[4px] border border-[#DCE2E8] px-2 text-[11px]"
                >
                  {wallets.map((w) => (
                    <option key={w.id} value={w.id}>{w.name}</option>
                  ))}
                </select>
              )}
            </div>
          ))}
        </div>
      </Modal>

      {/* Quick Add Customer Modal */}
      <Modal
        open={quickCustOpen}
        onClose={() => setQuickCustOpen(false)}
        title="إضافة عميل جديد سريع"
        size="sm"
      >
        <form onSubmit={handleQuickCreateCustomer} className="space-y-3">
          <div>
            <label className="mb-1 block text-[12px] font-semibold">اسم العميل</label>
            <input
              required
              value={newCustName}
              onChange={(e) => setNewCustName(e.target.value)}
              className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-3 text-[13px]"
            />
          </div>
          <div>
            <label className="mb-1 block text-[12px] font-semibold">رقم الموبايل</label>
            <input
              required
              dir="ltr"
              value={newCustPhone}
              onChange={(e) => setNewCustPhone(e.target.value)}
              className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-3 text-end text-[13px]"
            />
          </div>
          <button type="submit" className="h-9 w-full rounded-[4px] bg-[#17548C] text-[13px] font-bold text-white">
            حفظ واختيار العميل
          </button>
        </form>
      </Modal>

      {/* Cancel Invoice Modal */}
      <Modal
        open={Boolean(cancelTarget)}
        onClose={() => setCancelTarget(null)}
        title={`إلغاء فاتورة ${cancelTarget?.invoiceNo ?? ''} (عكس محاسبي)`}
        size="sm"
        footer={
          <button
            type="button"
            disabled={!cancelReason.trim()}
            onClick={handleCancelInvoice}
            className="h-9 rounded-[4px] bg-[#A32A2A] px-4 text-[13px] font-bold text-white disabled:opacity-50"
          >
            تأكيد الإلغاء
          </button>
        }
      >
        <div className="space-y-2">
          <p className="text-[12px] text-[#5A6875]">
            لا تُحذف الفاتورة من السجل؛ بل تُعلَّم كملغاة وتُعكس حركات المخزون والخزنة وتُرسل تنبيهاً للمالك.
          </p>
          <textarea
            rows={3}
            required
            value={cancelReason}
            onChange={(e) => setCancelReason(e.target.value)}
            placeholder="اكتب سبب الإلغاء الإلزامي..."
            className="w-full rounded-[4px] border border-[#DCE2E8] p-2.5 text-[13px]"
          />
        </div>
      </Modal>

      <BarcodeScannerModal open={scannerOpen} onClose={() => setScannerOpen(false)} onDetected={handleBarcodeMatch} />
      <SalePrintModal
        open={printOpen}
        onClose={() => setPrintOpen(false)}
        data={printData}
        mode={printMode}
        onChangeMode={setPrintMode}
      />
    </div>
  );
}
