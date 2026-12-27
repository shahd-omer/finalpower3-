import React, { useEffect, useState, useCallback } from 'react';
import { Plus, FileText, DollarSign, Smartphone } from 'lucide-react';
import { api } from '@/src/lib/api';
import { formatEGP, formatCairoDate, PAYMENT_METHOD_AR, can } from '@/src/lib/format';
import type { ErpUser, Supplier, Product, Customer, Wallet } from '@/src/types/erp';
import { Modal } from '@/src/components/ui/Modal';
import { ToneBadge } from '@/src/components/ui/StatusBadge';
import { EntityLink, useEntityInspector } from '@/src/components/ui/EntityInspectorContext';

export function PurchasesAndSuppliersView({
  user,
  activeBranchId,
  notify,
}: {
  user: ErpUser;
  activeBranchId: number | null;
  notify: (kind: 'success' | 'error' | 'info', text: string) => void;
}) {
  const [tab, setTab] = useState<'purchases' | 'suppliers' | 'used'>('purchases');
  const [purchases, setPurchases] = useState<any[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [wallets, setWallets] = useState<Wallet[]>([]);

  const [addSupOpen, setAddSupOpen] = useState(false);
  const [supForm, setSupForm] = useState({ name: '', phone: '', address: '', openingBalance: '0' });
  const [paySupTarget, setPaySupTarget] = useState<Supplier | null>(null);
  const [payForm, setPayForm] = useState({ amount: '', method: 'cash', walletId: '', note: '' });
  const [statement, setStatement] = useState<any>(null);

  const [addPoOpen, setAddPoOpen] = useState(false);
  const [poForm, setPoForm] = useState({
    supplierId: '',
    supplierInvoiceRef: '',
    paymentType: 'supplier_account',
    receiveNow: true,
    productId: '',
    qty: '1',
    unitCost: '',
    serialNumber: '',
    imei: '',
  });

  const [acqForm, setAcqForm] = useState({
    customerId: '',
    productId: '',
    serialNumber: '',
    imei: '',
    cost: '',
    paymentMethod: 'cash',
  });

  const load = useCallback(async () => {
    try {
      const [pRows, sRows, prRes, cRows, wRows] = await Promise.all([
        api.get('/purchases', { branchId: activeBranchId }),
        api.get<Supplier[]>('/suppliers'),
        api.get<{ products: Product[] }>('/products', { branchId: activeBranchId }),
        api.get<Customer[]>('/customers'),
        api.get<Wallet[]>('/wallets', { branchId: activeBranchId }),
      ]);
      setPurchases(pRows);
      setSuppliers(sRows);
      setProducts(prRes.products);
      setCustomers(cRows);
      setWallets(wRows);
    } catch (err) {
      notify('error', (err as Error).message);
    }
  }, [activeBranchId, notify]);

  const { refreshKey } = useEntityInspector();

  useEffect(() => {
    load();
  }, [load, refreshKey]);

  const handleCreateSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.post('/suppliers', { ...supForm, openingBalance: Number(supForm.openingBalance) || 0 });
      notify('success', 'تم إضافة المورد.');
      setAddSupOpen(false);
      setSupForm({ name: '', phone: '', address: '', openingBalance: '0' });
      load();
    } catch (err) {
      notify('error', (err as Error).message);
    }
  };

  const handlePaySupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!paySupTarget || !activeBranchId) return;
    try {
      await api.post('/supplier-payments', {
        supplierId: paySupTarget.id,
        branchId: activeBranchId,
        amount: Number(payForm.amount),
        method: payForm.method,
        walletId: payForm.method !== 'cash' && payForm.walletId ? Number(payForm.walletId) : null,
        note: payForm.note || undefined,
      });
      notify('success', 'تم تسجيل دفعة المورد.');
      setPaySupTarget(null);
      setPayForm({ amount: '', method: 'cash', walletId: '', note: '' });
      load();
    } catch (err) {
      notify('error', (err as Error).message);
    }
  };

  const handleCreatePo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeBranchId) return;
    const prod = products.find((p) => p.id === Number(poForm.productId));
    try {
      await api.post('/purchases', {
        supplierId: Number(poForm.supplierId),
        branchId: activeBranchId,
        supplierInvoiceRef: poForm.supplierInvoiceRef || undefined,
        paymentType: poForm.paymentType,
        receiveNow: poForm.receiveNow,
        items: [
          {
            productId: Number(poForm.productId),
            qty: Number(poForm.qty) || 1,
            unitCost: Number(poForm.unitCost),
            serials:
              prod?.trackingType === 'serialized' && poForm.serialNumber.trim()
                ? [{ serialNumber: poForm.serialNumber.trim(), imei: poForm.imei.trim() || undefined }]
                : undefined,
          },
        ],
      });
      notify('success', 'تم تسجيل فاتورة الشراء واستلام البضاعة.');
      setAddPoOpen(false);
      load();
    } catch (err) {
      notify('error', (err as Error).message);
    }
  };

  const handleAcquireUsed = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeBranchId) return;
    try {
      await api.post('/customer-acquisitions', {
        branchId: activeBranchId,
        customerId: Number(acqForm.customerId),
        productId: Number(acqForm.productId),
        serialNumber: acqForm.serialNumber,
        imei: acqForm.imei || undefined,
        cost: Number(acqForm.cost),
        paymentMethod: acqForm.paymentMethod,
      });
      notify('success', 'تم تسجيل شراء الجهاز المستعمل وإضافته للمخزون.');
      setAcqForm({ customerId: '', productId: '', serialNumber: '', imei: '', cost: '', paymentMethod: 'cash' });
      load();
    } catch (err) {
      notify('error', (err as Error).message);
    }
  };

  const selectedPoProd = products.find((p) => p.id === Number(poForm.productId));

  return (
    <div className="p-4 max-w-[1400px] mx-auto space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          {[
            { id: 'purchases', label: 'فواتير الشراء والاستلام' },
            { id: 'suppliers', label: 'الموردون وكشف الحساب' },
            { id: 'used', label: 'شراء مستعمل من عميل' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id as any)}
              className={`h-8 rounded-[4px] px-3 text-[12px] font-bold ${tab === t.id ? 'bg-[#E8F0F8] text-[#17548C]' : 'text-[#5A6875] hover:bg-white'}`}
            >
              {t.label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          {user.roleKey === 'admin' && (
            <>
              <button type="button" onClick={() => setAddSupOpen(true)} className="inline-flex h-8 items-center gap-1 rounded-[4px] border border-[#DCE2E8] bg-white px-3 text-[12px] font-semibold">
                <Plus className="h-3.5 w-3.5" /> مورد جديد
              </button>
              <button type="button" onClick={() => setAddPoOpen(true)} className="inline-flex h-8 items-center gap-1 rounded-[4px] bg-[#17548C] px-3 text-[12px] font-bold text-white">
                <Plus className="h-3.5 w-3.5" /> فاتورة شراء
              </button>
            </>
          )}
        </div>
      </div>

      {tab === 'purchases' && (
        <div className="rounded-[8px] border border-[#DCE2E8] bg-white overflow-x-auto">
          <table className="w-full text-[13px]">
            <thead className="border-b border-[#DCE2E8] bg-[#FAFBFC] text-[#5A6875]">
              <tr>
                <th className="p-2.5 text-start font-semibold">رقم الفاتورة</th>
                <th className="p-2.5 text-start font-semibold">المورد</th>
                <th className="p-2.5 text-center font-semibold">الدفع</th>
                <th className="p-2.5 text-center font-semibold">الاستلام</th>
                <th className="p-2.5 text-end font-semibold">الإجمالي</th>
                <th className="p-2.5 text-end font-semibold">المدفوع</th>
                <th className="p-2.5 text-center font-semibold">التاريخ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#DCE2E8]">
              {purchases.length === 0 ? (
                <tr><td colSpan={7} className="py-10 text-center text-[#5A6875]">لا توجد فواتير شراء مسجلة.</td></tr>
              ) : (
                purchases.map((p) => (
                  <tr key={p.id} className="h-[40px] hover:bg-[#FAFBFC]">
                    <td className="px-2.5 font-bold">
                      <EntityLink type="purchase" id={p.id}>{p.purchaseNo}</EntityLink>
                    </td>
                    <td className="px-2.5">
                      <EntityLink type="supplier" id={p.supplierId}>{p.supplierName}</EntityLink>
                    </td>
                    <td className="px-2.5 text-center text-[12px]">{PAYMENT_METHOD_AR[p.paymentType] || p.paymentType}</td>
                    <td className="px-2.5 text-center">
                      <ToneBadge tone={p.receiveStatus === 'completed' ? 'success' : 'warn'}>
                        {p.receiveStatus === 'completed' ? 'مستلم' : 'قيد الاستلام'}
                      </ToneBadge>
                    </td>
                    <td className="px-2.5 text-end font-bold">{formatEGP(p.total)}</td>
                    <td className="px-2.5 text-end">{formatEGP(p.paidAmount)}</td>
                    <td className="px-2.5 text-center text-[12px] text-[#5A6875]">{formatCairoDate(p.createdAt)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'suppliers' && (
        <div className="rounded-[8px] border border-[#DCE2E8] bg-white overflow-x-auto">
          <table className="w-full text-[13px]">
            <thead className="border-b border-[#DCE2E8] bg-[#FAFBFC] text-[#5A6875]">
              <tr>
                <th className="p-2.5 text-start font-semibold">المورد</th>
                <th className="p-2.5 text-center font-semibold">الموبايل</th>
                <th className="p-2.5 text-end font-semibold">افتتاحي</th>
                <th className="p-2.5 text-end font-semibold">مشتريات آجلة</th>
                <th className="p-2.5 text-end font-semibold">المدفوع</th>
                <th className="p-2.5 text-end font-semibold">الرصيد الحالي</th>
                <th className="p-2.5 text-end font-semibold">إجراءات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#DCE2E8]">
              {suppliers.map((s) => (
                <tr key={s.id} className="h-[42px]">
                  <td className="px-2.5 font-bold">
                    <EntityLink type="supplier" id={s.id}>{s.name}</EntityLink>
                  </td>
                  <td className="px-2.5 text-center font-mono text-[12px]">{s.phone || '—'}</td>
                  <td className="px-2.5 text-end">{formatEGP(s.openingBalance)}</td>
                  <td className="px-2.5 text-end">{formatEGP(s.creditPurchases)}</td>
                  <td className="px-2.5 text-end">{formatEGP(s.totalPaid)}</td>
                  <td className="px-2.5 text-end font-bold text-[#A32A2A]">{formatEGP(s.currentBalance)}</td>
                  <td className="px-2.5 text-end">
                    <div className="inline-flex gap-1">
                      <button
                        type="button"
                        onClick={async () => setStatement(await api.get(`/suppliers/${s.id}/statement`))}
                        className="inline-flex h-7 items-center gap-1 rounded-[4px] border border-[#DCE2E8] px-2 text-[11px] font-semibold"
                      >
                        <FileText className="h-3 w-3" /> كشف
                      </button>
                      {can(user, 'move_money') && (
                        <button
                          type="button"
                          onClick={() => setPaySupTarget(s)}
                          className="inline-flex h-7 items-center gap-1 rounded-[4px] bg-[#17548C] px-2 text-[11px] font-bold text-white"
                        >
                          <DollarSign className="h-3 w-3" /> سداد
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'used' && (
        <div className="max-w-xl rounded-[8px] border border-[#DCE2E8] bg-white p-5">
          <h3 className="mb-3 flex items-center gap-2 text-[15px] font-bold">
            <Smartphone className="h-4 w-4 text-[#17548C]" />
            شراء جهاز مستعمل من عميل
          </h3>
          <form onSubmit={handleAcquireUsed} className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[13px]">
            <div>
              <label className="mb-1 block text-[12px] font-semibold">العميل البائع</label>
              <select required value={acqForm.customerId} onChange={(e) => setAcqForm({ ...acqForm, customerId: e.target.value })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-2">
                <option value="">اختر...</option>
                {customers.map((c) => <option key={c.id} value={c.id}>{c.name} · {c.phone}</option>)}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[12px] font-semibold">الصنف (مسلسل)</label>
              <select required value={acqForm.productId} onChange={(e) => setAcqForm({ ...acqForm, productId: e.target.value })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-2">
                <option value="">اختر...</option>
                {products.filter((p) => p.trackingType === 'serialized').map((p) => <option key={p.id} value={p.id}>{p.nameAr}</option>)}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[12px] font-semibold">السيريال</label>
              <input required value={acqForm.serialNumber} onChange={(e) => setAcqForm({ ...acqForm, serialNumber: e.target.value })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-2.5 font-mono" />
            </div>
            <div>
              <label className="mb-1 block text-[12px] font-semibold">IMEI</label>
              <input value={acqForm.imei} onChange={(e) => setAcqForm({ ...acqForm, imei: e.target.value })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-2.5 font-mono" />
            </div>
            <div>
              <label className="mb-1 block text-[12px] font-semibold">سعر الشراء (التكلفة)</label>
              <input required type="number" step="0.01" value={acqForm.cost} onChange={(e) => setAcqForm({ ...acqForm, cost: e.target.value })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-2.5 font-bold" />
            </div>
            <div>
              <label className="mb-1 block text-[12px] font-semibold">طريقة الصرف</label>
              <select value={acqForm.paymentMethod} onChange={(e) => setAcqForm({ ...acqForm, paymentMethod: e.target.value })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-2">
                <option value="cash">نقدي (درج الكاش)</option>
                <option value="wallet">محفظة</option>
                <option value="transfer">تحويل</option>
              </select>
            </div>
            <button type="submit" className="sm:col-span-2 h-10 rounded-[4px] bg-[#17548C] font-bold text-white">تسجيل الشراء وإضافة للمخزون</button>
          </form>
        </div>
      )}

      {/* Add Supplier Modal */}
      <Modal open={addSupOpen} onClose={() => setAddSupOpen(false)} title="إضافة مورد جديد" size="sm">
        <form onSubmit={handleCreateSupplier} className="space-y-3 text-[13px]">
          <input required placeholder="اسم المورد" value={supForm.name} onChange={(e) => setSupForm({ ...supForm, name: e.target.value })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-3" />
          <input placeholder="رقم الموبايل" value={supForm.phone} onChange={(e) => setSupForm({ ...supForm, phone: e.target.value })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-3" />
          <input placeholder="العنوان" value={supForm.address} onChange={(e) => setSupForm({ ...supForm, address: e.target.value })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-3" />
          <input type="number" step="0.01" placeholder="رصيد افتتاحي" value={supForm.openingBalance} onChange={(e) => setSupForm({ ...supForm, openingBalance: e.target.value })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-3" />
          <button type="submit" className="h-9 w-full rounded-[4px] bg-[#17548C] font-bold text-white">حفظ المورد</button>
        </form>
      </Modal>

      {/* Pay Supplier Modal */}
      <Modal open={Boolean(paySupTarget)} onClose={() => setPaySupTarget(null)} title={`سداد مورد — ${paySupTarget?.name ?? ''}`} size="sm">
        <form onSubmit={handlePaySupplier} className="space-y-3 text-[13px]">
          <input required type="number" step="0.01" placeholder="المبلغ" value={payForm.amount} onChange={(e) => setPayForm({ ...payForm, amount: e.target.value })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-3 font-bold" />
          <select value={payForm.method} onChange={(e) => setPayForm({ ...payForm, method: e.target.value })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-2">
            <option value="cash">نقدي</option>
            <option value="wallet">محفظة</option>
            <option value="transfer">تحويل</option>
          </select>
          {payForm.method !== 'cash' && (
            <select value={payForm.walletId} onChange={(e) => setPayForm({ ...payForm, walletId: e.target.value })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-2">
              <option value="">اختر محفظة...</option>
              {wallets.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
            </select>
          )}
          <input placeholder="ملاحظات" value={payForm.note} onChange={(e) => setPayForm({ ...payForm, note: e.target.value })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-3" />
          <button type="submit" className="h-9 w-full rounded-[4px] bg-[#17548C] font-bold text-white">تأكيد السداد</button>
        </form>
      </Modal>

      {/* Supplier Statement Modal */}
      <Modal open={Boolean(statement)} onClose={() => setStatement(null)} title={`كشف حساب — ${statement?.supplier?.name ?? ''}`} size="lg">
        {statement && (
          <div className="space-y-3 text-[12px]">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <div className="rounded-[4px] border border-[#DCE2E8] bg-[#FAFBFC] p-2.5">0–30 يوم: <strong className="block text-[14px]">{formatEGP(statement.aging.d0_30)}</strong></div>
              <div className="rounded-[4px] border border-[#DCE2E8] bg-[#FAFBFC] p-2.5">31–60 يوم: <strong className="block text-[14px]">{formatEGP(statement.aging.d31_60)}</strong></div>
              <div className="rounded-[4px] border border-[#DCE2E8] bg-[#FAFBFC] p-2.5">61–90 يوم: <strong className="block text-[14px]">{formatEGP(statement.aging.d61_90)}</strong></div>
              <div className="rounded-[4px] border border-[#F0C9C9] bg-[#FBE9E9] p-2.5 text-[#A32A2A]">+90 يوم: <strong className="block text-[14px]">{formatEGP(statement.aging.d90_plus)}</strong></div>
            </div>
            <div className="font-bold">فواتير الشراء ({statement.purchases.length})</div>
            <div className="space-y-1 max-h-60 overflow-y-auto">
              {statement.purchases.map((p: any) => (
                <div key={p.id} className="flex justify-between rounded-[4px] border border-[#DCE2E8] px-3 py-1.5">
                  <span>
                    <EntityLink type="purchase" id={p.id}>{p.purchaseNo}</EntityLink> · {formatCairoDate(p.createdAt)}
                  </span>
                  <strong>{formatEGP(p.total)}</strong>
                </div>
              ))}
            </div>
          </div>
        )}
      </Modal>

      {/* New Purchase Order Modal */}
      <Modal open={addPoOpen} onClose={() => setAddPoOpen(false)} title="فاتورة شراء جديدة واستلام بضاعة" size="md">
        <form onSubmit={handleCreatePo} className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[13px]">
          <div>
            <label className="mb-1 block text-[12px] font-semibold">المورد</label>
            <select required value={poForm.supplierId} onChange={(e) => setPoForm({ ...poForm, supplierId: e.target.value })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-2">
              <option value="">اختر مورداً...</option>
              {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[12px] font-semibold">طريقة السداد</label>
            <select value={poForm.paymentType} onChange={(e) => setPoForm({ ...poForm, paymentType: e.target.value })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-2">
              <option value="supplier_account">آجل (حساب مورد)</option>
              <option value="cash">نقدي (درج الكاش)</option>
            </select>
          </div>
          <div className="sm:col-span-2">
            <label className="mb-1 block text-[12px] font-semibold">الصنف</label>
            <select required value={poForm.productId} onChange={(e) => setPoForm({ ...poForm, productId: e.target.value })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-2">
              <option value="">اختر صنفاً...</option>
              {products.map((p) => <option key={p.id} value={p.id}>{p.nameAr} ({p.trackingType === 'serialized' ? 'سيريال' : 'كمية'})</option>)}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[12px] font-semibold">الكمية</label>
            <input required type="number" min="1" value={selectedPoProd?.trackingType === 'serialized' ? '1' : poForm.qty} disabled={selectedPoProd?.trackingType === 'serialized'} onChange={(e) => setPoForm({ ...poForm, qty: e.target.value })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-2.5" />
          </div>
          <div>
            <label className="mb-1 block text-[12px] font-semibold">تكلفة الوحدة</label>
            <input required type="number" step="0.01" value={poForm.unitCost} onChange={(e) => setPoForm({ ...poForm, unitCost: e.target.value })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-2.5 font-bold" />
          </div>
          {selectedPoProd?.trackingType === 'serialized' && (
            <>
              <div>
                <label className="mb-1 block text-[12px] font-semibold">السيريال</label>
                <input required value={poForm.serialNumber} onChange={(e) => setPoForm({ ...poForm, serialNumber: e.target.value })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-2.5 font-mono" />
              </div>
              <div>
                <label className="mb-1 block text-[12px] font-semibold">IMEI</label>
                <input value={poForm.imei} onChange={(e) => setPoForm({ ...poForm, imei: e.target.value })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-2.5 font-mono" />
              </div>
            </>
          )}
          <label className="sm:col-span-2 flex items-center gap-2 text-[12px] font-semibold">
            <input type="checkbox" checked={poForm.receiveNow} onChange={(e) => setPoForm({ ...poForm, receiveNow: e.target.checked })} />
            استلام البضاعة فوراً في المخزون (إصدار إذن استلام GRN)
          </label>
          <button type="submit" className="sm:col-span-2 h-10 rounded-[4px] bg-[#17548C] font-bold text-white">حفظ فاتورة الشراء</button>
        </form>
      </Modal>
    </div>
  );
}
