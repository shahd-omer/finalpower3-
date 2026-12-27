import React, { useEffect, useState, useCallback } from 'react';
import { Plus, User, MessageCircle, DollarSign } from 'lucide-react';
import { api } from '@/src/lib/api';
import { formatEGP, formatCairoDate, buildWhatsAppUrl } from '@/src/lib/format';
import type { Customer, Wallet } from '@/src/types/erp';
import { Modal } from '@/src/components/ui/Modal';
import { ToneBadge } from '@/src/components/ui/StatusBadge';
import { EntityLink, useEntityInspector } from '@/src/components/ui/EntityInspectorContext';

export function CustomersAndReceivablesView({
  activeBranchId,
  notify,
}: {
  activeBranchId: number | null;
  notify: (kind: 'success' | 'error' | 'info', text: string) => void;
}) {
  const [tab, setTab] = useState<'customers' | 'receivables'>('customers');
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [receivables, setReceivables] = useState<any[]>([]);
  const [aging, setAging] = useState({ d0_30: '0.00', d31_60: '0.00', d61_90: '0.00', d90_plus: '0.00' });
  const [wallets, setWallets] = useState<Wallet[]>([]);
  const [searchQ, setSearchQ] = useState('');

  const [addOpen, setAddOpen] = useState(false);
  const [form, setForm] = useState({ name: '', phone: '', nationalId: '', address: '', creditLimit: '0', notes: '' });
  const [profile, setProfile] = useState<any>(null);
  const [collectTarget, setCollectTarget] = useState<any>(null);
  const [collectForm, setCollectForm] = useState({ amount: '', method: 'cash', walletId: '' });

  const load = useCallback(async () => {
    try {
      const [cRows, rRes, wRows] = await Promise.all([
        api.get<Customer[]>('/customers', { q: searchQ || undefined }),
        api.get<{ receivables: any[]; aging: typeof aging }>('/receivables', { branchId: activeBranchId }),
        api.get<Wallet[]>('/wallets', { branchId: activeBranchId }),
      ]);
      setCustomers(cRows);
      setReceivables(rRes.receivables);
      setAging(rRes.aging);
      setWallets(wRows);
    } catch (err) {
      notify('error', (err as Error).message);
    }
  }, [activeBranchId, searchQ, notify]);

  const { refreshKey } = useEntityInspector();

  useEffect(() => {
    load();
  }, [load, refreshKey]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.post('/customers', { ...form, creditLimit: Number(form.creditLimit) || 0 });
      notify('success', 'تم إضافة العميل.');
      setAddOpen(false);
      setForm({ name: '', phone: '', nationalId: '', address: '', creditLimit: '0', notes: '' });
      load();
    } catch (err) {
      notify('error', (err as Error).message);
    }
  };

  const handleCollect = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!collectTarget) return;
    try {
      await api.post(`/receivables/${collectTarget.id}/collect`, {
        amount: Number(collectForm.amount),
        method: collectForm.method,
        walletId: collectForm.method !== 'cash' && collectForm.walletId ? Number(collectForm.walletId) : null,
      });
      notify('success', 'تم تحصيل الدفعة وإصدار الإيصال.');
      setCollectTarget(null);
      load();
    } catch (err) {
      notify('error', (err as Error).message);
    }
  };

  return (
    <div className="p-4 max-w-[1400px] mx-auto space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setTab('customers')}
            className={`h-8 rounded-[4px] px-3 text-[12px] font-bold ${tab === 'customers' ? 'bg-[#E8F0F8] text-[#17548C]' : 'text-[#5A6875] hover:bg-white'}`}
          >
            دليل العملاء ({customers.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('receivables')}
            className={`h-8 rounded-[4px] px-3 text-[12px] font-bold ${tab === 'receivables' ? 'bg-[#E8F0F8] text-[#17548C]' : 'text-[#5A6875] hover:bg-white'}`}
          >
            الآجل والمديونيات ({receivables.filter((r) => r.status !== 'paid').length})
          </button>
        </div>
        <div className="flex items-center gap-2">
          <input
            value={searchQ}
            onChange={(e) => setSearchQ(e.target.value)}
            placeholder="بحث بالاسم أو الموبايل..."
            className="h-8 rounded-[4px] border border-[#DCE2E8] bg-white px-2.5 text-[12px]"
          />
          <button
            type="button"
            onClick={() => setAddOpen(true)}
            className="inline-flex h-8 items-center gap-1 rounded-[4px] bg-[#17548C] px-3 text-[12px] font-bold text-white"
          >
            <Plus className="h-3.5 w-3.5" /> عميل جديد
          </button>
        </div>
      </div>

      {tab === 'customers' ? (
        <div className="rounded-[8px] border border-[#DCE2E8] bg-white overflow-x-auto">
          <table className="w-full text-[13px]">
            <thead className="border-b border-[#DCE2E8] bg-[#FAFBFC] text-[#5A6875]">
              <tr>
                <th className="p-2.5 text-start font-semibold">العميل</th>
                <th className="p-2.5 text-center font-semibold">الموبايل</th>
                <th className="p-2.5 text-end font-semibold">حد الائتمان</th>
                <th className="p-2.5 text-end font-semibold">المستحق الحالي</th>
                <th className="p-2.5 text-end font-semibold">إجراءات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#DCE2E8]">
              {customers.map((c) => (
                <tr key={c.id} className="h-[42px] hover:bg-[#FAFBFC]">
                  <td className="px-2.5 font-bold">
                    <EntityLink type="customer" id={c.id}>{c.name}</EntityLink>
                  </td>
                  <td className="px-2.5 text-center font-mono text-[12px]">{c.phone}</td>
                  <td className="px-2.5 text-end">{formatEGP(c.creditLimit)}</td>
                  <td className={`px-2.5 text-end font-bold ${Number(c.totalRemaining) > 0 ? 'text-[#A32A2A]' : 'text-[#1E6B43]'}`}>
                    {formatEGP(c.totalRemaining)}
                  </td>
                  <td className="px-2.5 text-end">
                    <div className="inline-flex gap-1">
                      <button
                        type="button"
                        onClick={async () => setProfile(await api.get(`/customers/${c.id}/profile`))}
                        className="inline-flex h-7 items-center gap-1 rounded-[4px] border border-[#DCE2E8] bg-white px-2 text-[11px] font-semibold"
                      >
                        <User className="h-3 w-3" /> ملف 360°
                      </button>
                      <a
                        href={buildWhatsAppUrl(c.phone, `مرحباً ${c.name}، تذكير من Jacob Store.`)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex h-7 items-center gap-1 rounded-[4px] border border-[#C6E3D3] bg-[#E7F3EC] px-2 text-[11px] font-semibold text-[#1E6B43]"
                      >
                        <MessageCircle className="h-3 w-3" />
                      </a>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[12px]">
            <div className="rounded-[6px] border border-[#DCE2E8] bg-white p-3">0–30 يوم <strong className="block text-[15px]">{formatEGP(aging.d0_30)}</strong></div>
            <div className="rounded-[6px] border border-[#DCE2E8] bg-white p-3">31–60 يوم <strong className="block text-[15px]">{formatEGP(aging.d31_60)}</strong></div>
            <div className="rounded-[6px] border border-[#EFD9AC] bg-[#FBF1DE] p-3 text-[#8A5A06]">61–90 يوم <strong className="block text-[15px]">{formatEGP(aging.d61_90)}</strong></div>
            <div className="rounded-[6px] border border-[#F0C9C9] bg-[#FBE9E9] p-3 text-[#A32A2A]">+90 يوم <strong className="block text-[15px]">{formatEGP(aging.d90_plus)}</strong></div>
          </div>

          <div className="rounded-[8px] border border-[#DCE2E8] bg-white overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead className="border-b border-[#DCE2E8] bg-[#FAFBFC] text-[#5A6875]">
                <tr>
                  <th className="p-2.5 text-start font-semibold">العميل</th>
                  <th className="p-2.5 text-center font-semibold">الفاتورة</th>
                  <th className="p-2.5 text-end font-semibold">الأصل</th>
                  <th className="p-2.5 text-end font-semibold">المدفوع</th>
                  <th className="p-2.5 text-end font-semibold">المتبقي</th>
                  <th className="p-2.5 text-center font-semibold">الحالة</th>
                  <th className="p-2.5 text-end font-semibold">إجراء</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DCE2E8]">
                {receivables.length === 0 ? (
                  <tr><td colSpan={7} className="py-10 text-center text-[#5A6875]">لا توجد مستحقات آجلة.</td></tr>
                ) : (
                  receivables.map((r) => (
                    <tr key={r.id} className="h-[42px]">
                      <td className="px-2.5 font-bold">
                        <EntityLink type="customer" id={r.customerId}>{r.customerName}</EntityLink>
                      </td>
                      <td className="px-2.5 text-center font-mono text-[12px]">
                        {r.saleId ? <EntityLink type="invoice" id={r.saleId}>{r.invoiceNo}</EntityLink> : r.invoiceNo}
                      </td>
                      <td className="px-2.5 text-end">{formatEGP(r.originalAmount)}</td>
                      <td className="px-2.5 text-end">{formatEGP(r.paidAmount)}</td>
                      <td className="px-2.5 text-end font-bold text-[#A32A2A]">{formatEGP(r.remainingAmount)}</td>
                      <td className="px-2.5 text-center">
                        <ToneBadge tone={r.status === 'paid' ? 'success' : r.status === 'partial' ? 'warn' : 'danger'}>
                          {r.status === 'paid' ? 'مسدد' : r.status === 'partial' ? 'جزئي' : 'غير مسدد'}
                        </ToneBadge>
                      </td>
                      <td className="px-2.5 text-end">
                        {r.status !== 'paid' && (
                          <button
                            type="button"
                            onClick={() => {
                              setCollectTarget(r);
                              setCollectForm({ amount: r.remainingAmount, method: 'cash', walletId: '' });
                            }}
                            className="inline-flex h-7 items-center gap-1 rounded-[4px] bg-[#17548C] px-2.5 text-[11px] font-bold text-white"
                          >
                            <DollarSign className="h-3 w-3" /> تحصيل
                          </button>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Add Customer Modal */}
      <Modal open={addOpen} onClose={() => setAddOpen(false)} title="إضافة عميل جديد" size="sm">
        <form onSubmit={handleCreate} className="space-y-2.5 text-[13px]">
          <input required placeholder="الاسم الكامل" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-3" />
          <input required placeholder="رقم الموبايل" dir="ltr" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-3 text-end" />
          <input placeholder="الرقم القومي (اختياري)" value={form.nationalId} onChange={(e) => setForm({ ...form, nationalId: e.target.value })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-3" />
          <input placeholder="العنوان" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-3" />
          <div>
            <label className="mb-1 block text-[11px] text-[#5A6875]">حد الائتمان (0 = بدون حد)</label>
            <input type="number" step="0.01" value={form.creditLimit} onChange={(e) => setForm({ ...form, creditLimit: e.target.value })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-3" />
          </div>
          <button type="submit" className="h-9 w-full rounded-[4px] bg-[#17548C] font-bold text-white">حفظ العميل</button>
        </form>
      </Modal>

      {/* Customer 360 Profile Modal */}
      <Modal open={Boolean(profile)} onClose={() => setProfile(null)} title={`ملف العميل — ${profile?.customer?.name ?? ''}`} size="lg">
        {profile && (
          <div className="space-y-4 text-[12px]">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 rounded-[6px] border border-[#DCE2E8] bg-[#FAFBFC] p-3">
              <div><span className="text-[#5A6875] block">الموبايل</span><strong className="font-mono">{profile.customer.phone}</strong></div>
              <div><span className="text-[#5A6875] block">الفواتير</span><strong>{profile.sales.length}</strong></div>
              <div><span className="text-[#5A6875] block">أوامر الصيانة</span><strong>{profile.repairs.length}</strong></div>
              <div><span className="text-[#5A6875] block">عقود التقسيط</span><strong>{profile.installmentContracts.length}</strong></div>
            </div>
            <div>
              <div className="font-bold mb-1">آخر المبيعات</div>
              <div className="space-y-1 max-h-40 overflow-y-auto">
                {profile.sales.map((s: any) => (
                  <div key={s.id} className="flex justify-between rounded-[4px] border border-[#DCE2E8] px-3 py-1.5">
                    <span>
                      <EntityLink type="invoice" id={s.id}>{s.invoiceNo}</EntityLink> · {formatCairoDate(s.createdAt)}
                    </span>
                    <strong>{formatEGP(s.total)}</strong>
                  </div>
                ))}
              </div>
            </div>
            <div>
              <div className="font-bold mb-1">سجل الصيانة</div>
              <div className="space-y-1 max-h-32 overflow-y-auto">
                {profile.repairs.map((r: any) => (
                  <div key={r.id} className="flex justify-between rounded-[4px] border border-[#DCE2E8] px-3 py-1.5">
                    <span>
                      <EntityLink type="repair" id={r.id}>{r.orderNo}</EntityLink> — {r.deviceModel}
                    </span>
                    <span>{r.status}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* Collect Receivable Modal */}
      <Modal open={Boolean(collectTarget)} onClose={() => setCollectTarget(null)} title={`تحصيل آجل — ${collectTarget?.customerName ?? ''}`} size="sm">
        <form onSubmit={handleCollect} className="space-y-3 text-[13px]">
          <input required type="number" step="0.01" value={collectForm.amount} onChange={(e) => setCollectForm({ ...collectForm, amount: e.target.value })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-3 font-bold" />
          <select value={collectForm.method} onChange={(e) => setCollectForm({ ...collectForm, method: e.target.value })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-2">
            <option value="cash">نقدي</option>
            <option value="wallet">محفظة</option>
            <option value="transfer">تحويل</option>
          </select>
          {collectForm.method !== 'cash' && (
            <select value={collectForm.walletId} onChange={(e) => setCollectForm({ ...collectForm, walletId: e.target.value })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-2">
              <option value="">اختر محفظة...</option>
              {wallets.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
            </select>
          )}
          <button type="submit" className="h-9 w-full rounded-[4px] bg-[#1E6B43] font-bold text-white">تأكيد التحصيل</button>
        </form>
      </Modal>
    </div>
  );
}
