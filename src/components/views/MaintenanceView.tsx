import React, { useEffect, useState, useCallback } from 'react';
import { Plus, MessageCircle, Wrench, CheckCircle2, DollarSign } from 'lucide-react';
import { api } from '@/src/lib/api';
import {
  formatEGP,
  formatCairoDate,
  buildWhatsAppUrl,
  REPAIR_STATUS_AR,
  can,
} from '@/src/lib/format';
import type { ErpUser, RepairOrder, Customer, Product } from '@/src/types/erp';
import { Modal } from '@/src/components/ui/Modal';
import { ToneBadge } from '@/src/components/ui/StatusBadge';
import { EntityLink, useEntityInspector } from '@/src/components/ui/EntityInspectorContext';

const STEPS: Array<{ key: RepairOrder['status']; label: string }> = [
  { key: 'received', label: 'استلام' },
  { key: 'diagnosing', label: 'فحص' },
  { key: 'in_progress', label: 'صيانة' },
  { key: 'ready', label: 'جاهز' },
  { key: 'delivered', label: 'تسليم' },
];

export function MaintenanceView({
  user,
  activeBranchId,
  notify,
}: {
  user: ErpUser;
  activeBranchId: number | null;
  notify: (kind: 'success' | 'error' | 'info', text: string) => void;
}) {
  const [tab, setTab] = useState<'orders' | 'technicians'>('orders');
  const [orders, setOrders] = useState<RepairOrder[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [detail, setDetail] = useState<{ order: RepairOrder; parts: any[]; history: any[] } | null>(null);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [technicians, setTechnicians] = useState<any[]>([]);
  const [spareParts, setSpareParts] = useState<Product[]>([]);

  const [newOrderOpen, setNewOrderOpen] = useState(false);
  const [deliverOpen, setDeliverOpen] = useState(false);
  const [partForm, setPartForm] = useState({ productId: '', qty: '1' });
  const [deliverForm, setDeliverForm] = useState({ paidAmount: '', paymentMethod: 'cash', warrantyMonths: '1' });
  const [payoutTarget, setPayoutTarget] = useState<any>(null);
  const [payoutAmount, setPayoutAmount] = useState('');

  const [form, setForm] = useState({
    customerId: '',
    deviceType: 'موبايل',
    deviceModel: '',
    serialNumber: '',
    imei: '',
    reportedFault: '',
    accessoriesReceived: '',
    technicianId: '',
    repairPrice: '',
    warrantyMonths: '1',
  });

  const loadBase = useCallback(async () => {
    try {
      const [ord, cust, tech, prods] = await Promise.all([
        api.get<RepairOrder[]>('/repairs', { branchId: activeBranchId }),
        api.get<Customer[]>('/customers'),
        api.get<any[]>('/technicians'),
        api.get<{ products: Product[] }>('/products', { branchId: activeBranchId, status: 'spare' }),
      ]);
      setOrders(ord);
      setCustomers(cust);
      setTechnicians(tech);
      setSpareParts(prods.products);
      if (ord.length > 0 && !selectedId) setSelectedId(ord[0].id);
    } catch (err) {
      notify('error', (err as Error).message);
    }
  }, [activeBranchId, notify, selectedId]);

  const loadDetail = useCallback(async (id: number) => {
    try {
      const res = await api.get<{ order: RepairOrder; parts: any[]; history: any[] }>(`/repairs/${id}`);
      setDetail(res);
      setDeliverForm({
        paidAmount: res.order.repairPrice,
        paymentMethod: 'cash',
        warrantyMonths: String(res.order.warrantyMonths || 1),
      });
    } catch (err) {
      notify('error', (err as Error).message);
    }
  }, [notify]);

  const { refreshKey } = useEntityInspector();

  useEffect(() => {
    loadBase();
  }, [loadBase, refreshKey]);

  useEffect(() => {
    if (selectedId) loadDetail(selectedId);
  }, [selectedId, loadDetail, refreshKey]);

  const handleCreateOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeBranchId) return;
    try {
      const created = await api.post<RepairOrder>('/repairs', {
        branchId: activeBranchId,
        customerId: Number(form.customerId),
        deviceType: form.deviceType,
        deviceModel: form.deviceModel,
        serialNumber: form.serialNumber || undefined,
        imei: form.imei || undefined,
        reportedFault: form.reportedFault,
        accessoriesReceived: form.accessoriesReceived || undefined,
        technicianId: form.technicianId ? Number(form.technicianId) : null,
        repairPrice: Number(form.repairPrice) || 0,
        warrantyMonths: Number(form.warrantyMonths) || 0,
      });
      notify('success', `تم فتح أمر الصيانة ${created.orderNo}`);
      setNewOrderOpen(false);
      setSelectedId(created.id);
      setForm({ customerId: '', deviceType: 'موبايل', deviceModel: '', serialNumber: '', imei: '', reportedFault: '', accessoriesReceived: '', technicianId: '', repairPrice: '', warrantyMonths: '1' });
      loadBase();
      loadDetail(created.id);
    } catch (err) {
      notify('error', (err as Error).message);
    }
  };

  const handleStatusChange = async (status: RepairOrder['status']) => {
    if (!detail) return;
    try {
      await api.patch(`/repairs/${detail.order.id}`, { status });
      notify('success', `تم تحديث الحالة إلى: ${REPAIR_STATUS_AR[status]}`);
      loadDetail(detail.order.id);
      loadBase();
    } catch (err) {
      notify('error', (err as Error).message);
    }
  };

  const handleToggleCheck = async (key: string) => {
    if (!detail) return;
    const current = detail.order.intakeChecksJson || {};
    try {
      await api.patch(`/repairs/${detail.order.id}`, {
        intakeChecksJson: { ...current, [key]: !current[key] },
      });
      loadDetail(detail.order.id);
    } catch (err) {
      notify('error', (err as Error).message);
    }
  };

  const handleAddPart = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    try {
      await api.post(`/repairs/${detail.order.id}/parts`, {
        productId: Number(partForm.productId),
        qty: Number(partForm.qty) || 1,
      });
      notify('success', 'تم صرف قطعة الغيار وتحديث الربح.');
      setPartForm({ productId: '', qty: '1' });
      loadDetail(detail.order.id);
      loadBase();
    } catch (err) {
      notify('error', (err as Error).message);
    }
  };

  const handleDeliver = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    try {
      await api.post(`/repairs/${detail.order.id}/deliver`, {
        paidAmount: Number(deliverForm.paidAmount) || 0,
        paymentMethod: deliverForm.paymentMethod,
        warrantyMonths: Number(deliverForm.warrantyMonths) || 0,
      });
      notify('success', 'تم التسليم وتحصيل المبلغ في درج الصيانة.');
      setDeliverOpen(false);
      loadDetail(detail.order.id);
      loadBase();
    } catch (err) {
      notify('error', (err as Error).message);
    }
  };

  const handleTechPayout = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payoutTarget || !activeBranchId) return;
    try {
      await api.post(`/technicians/${payoutTarget.id}/payout`, {
        amount: Number(payoutAmount),
        method: 'cash',
        branchId: activeBranchId,
      });
      notify('success', `تم صرف مستحقات الفني ${payoutTarget.name}`);
      setPayoutTarget(null);
      setPayoutAmount('');
      loadBase();
    } catch (err) {
      notify('error', (err as Error).message);
    }
  };

  const order = detail?.order;
  const activeStepIdx = order ? STEPS.findIndex((s) => s.key === order.status) : -1;

  return (
    <div className="p-4 max-w-[1400px] mx-auto space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setTab('orders')}
            className={`h-8 rounded-[4px] px-3 text-[12px] font-bold ${tab === 'orders' ? 'bg-[#E8F0F8] text-[#17548C]' : 'text-[#5A6875] hover:bg-white'}`}
          >
            أوامر الصيانة ({orders.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('technicians')}
            className={`h-8 rounded-[4px] px-3 text-[12px] font-bold ${tab === 'technicians' ? 'bg-[#E8F0F8] text-[#17548C]' : 'text-[#5A6875] hover:bg-white'}`}
          >
            الفنيون والمستحقات ({technicians.length})
          </button>
        </div>
        <button
          type="button"
          onClick={() => setNewOrderOpen(true)}
          className="inline-flex h-9 items-center gap-1.5 rounded-[4px] bg-[#17548C] px-3.5 text-[13px] font-bold text-white hover:bg-[#123F69]"
        >
          <Plus className="h-4 w-4" />
          أمر صيانة جديد
        </button>
      </div>

      {tab === 'orders' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Orders List */}
          <div className="lg:col-span-4 space-y-2 max-h-[75vh] overflow-y-auto">
            {orders.length === 0 ? (
              <div className="rounded-[8px] border border-[#DCE2E8] bg-white p-8 text-center text-[13px] text-[#5A6875]">
                لا توجد أوامر صيانة مسجلة.
              </div>
            ) : (
              orders.map((o) => (
                <button
                  key={o.id}
                  type="button"
                  onClick={() => setSelectedId(o.id)}
                  className={`w-full rounded-[8px] border p-3 text-start transition ${
                    selectedId === o.id
                      ? 'border-[#17548C] bg-[#E8F0F8]/50'
                      : 'border-[#DCE2E8] bg-white hover:bg-[#FAFBFC]'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-[#17548C] text-[13px]">{o.orderNo}</span>
                    <ToneBadge tone={o.status === 'delivered' ? 'success' : o.status === 'ready' ? 'brand' : 'warn'}>
                      {REPAIR_STATUS_AR[o.status] || o.status}
                    </ToneBadge>
                  </div>
                  <div className="mt-1 text-[13px] font-bold text-[#16202A]">{o.deviceModel}</div>
                  <div className="mt-0.5 flex justify-between text-[11px] text-[#5A6875]">
                    <span>{o.customerName}</span>
                    <span>{formatEGP(o.repairPrice)}</span>
                  </div>
                </button>
              ))
            )}
          </div>

          {/* Detailed Order Workspace (PDF Reference Layout 3) */}
          <div className="lg:col-span-8">
            {!order ? (
              <div className="flex h-64 items-center justify-center rounded-[8px] border border-[#DCE2E8] bg-white text-[#5A6875]">
                <div className="text-center">
                  <Wrench className="h-8 w-8 mx-auto mb-2 opacity-50" />
                  <p className="text-[13px]">اختر أمر صيانة أو افتح أمراً جديداً</p>
                </div>
              </div>
            ) : (
              <div className="rounded-[8px] border border-[#DCE2E8] bg-white p-4 space-y-4">
                {/* Header */}
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#DCE2E8] pb-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-[17px] font-bold text-[#16202A]">
                        أمر صيانة <EntityLink type="repair" id={order.id}>{order.orderNo}</EntityLink>
                      </h3>
                      <ToneBadge tone={order.status === 'delivered' ? 'success' : 'brand'}>
                        {REPAIR_STATUS_AR[order.status] || order.status}
                      </ToneBadge>
                    </div>
                    <p className="text-[12px] text-[#5A6875] mt-0.5">
                      <EntityLink type="customer" id={order.customerId}>{order.customerName}</EntityLink> · {order.customerPhone} · {order.deviceModel} · {formatCairoDate(order.createdAt)}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <a
                      href={buildWhatsAppUrl(
                        order.customerPhone,
                        `مرحباً ${order.customerName}، جهازك (${order.deviceModel}) بأمر صيانة ${order.orderNo} حالته الحالية: ${REPAIR_STATUS_AR[order.status]}. التكلفة: ${formatEGP(order.repairPrice)}. Jacob Store.`,
                      )}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex h-8 items-center gap-1 rounded-[4px] border border-[#C6E3D3] bg-[#E7F3EC] px-2.5 text-[12px] font-semibold text-[#1E6B43]"
                    >
                      <MessageCircle className="h-3.5 w-3.5" />
                      واتساب
                    </a>
                    {order.status !== 'delivered' && (
                      <button
                        type="button"
                        onClick={() => setDeliverOpen(true)}
                        className="inline-flex h-8 items-center gap-1 rounded-[4px] bg-[#17548C] px-3 text-[12px] font-bold text-white"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        تسليم وتحصيل
                      </button>
                    )}
                  </div>
                </div>

                {/* 5-Step Status Bar (PDF p.87) */}
                <div className="grid grid-cols-5 gap-1.5">
                  {STEPS.map((st, idx) => {
                    const done = activeStepIdx >= idx;
                    return (
                      <button
                        key={st.key}
                        type="button"
                        disabled={order.status === 'delivered'}
                        onClick={() => st.key === 'delivered' ? setDeliverOpen(true) : handleStatusChange(st.key)}
                        className={`rounded-[4px] border py-2 text-[12px] font-bold transition ${
                          done
                            ? 'border-[#17548C] bg-[#17548C] text-white'
                            : 'border-[#DCE2E8] bg-[#FAFBFC] text-[#5A6875] hover:border-[#17548C]'
                        }`}
                      >
                        {idx + 1}. {st.label}
                      </button>
                    );
                  })}
                </div>

                {/* Fault & Intake Checklist */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div className="rounded-[6px] border border-[#DCE2E8] bg-[#FAFBFC] p-3 space-y-1 text-[12px]">
                    <div className="font-bold text-[#16202A]">وصف العطل</div>
                    <p className="text-[#16202A]">{order.reportedFault}</p>
                    <div className="pt-1 text-[#5A6875]">الملحقات المستلمة: {order.accessoriesReceived || 'لا يوجد'}</div>
                    <div className="text-[#5A6875]">IMEI / SN: {order.imei || order.serialNumber || '—'}</div>
                  </div>
                  <div className="rounded-[6px] border border-[#DCE2E8] bg-[#FAFBFC] p-3">
                    <div className="font-bold text-[#16202A] text-[12px] mb-2">حالة الجهاز عند الاستلام</div>
                    <div className="grid grid-cols-2 gap-1.5 text-[12px]">
                      {[
                        { key: 'powersOn', label: 'يعمل' },
                        { key: 'cameraOk', label: 'كاميرا سليمة' },
                        { key: 'chargingOk', label: 'شحن سليم' },
                        { key: 'screenCracked', label: 'كسر شاشة' },
                        { key: 'framePeeled', label: 'خدش/تقشير فريم' },
                        { key: 'waterSealOk', label: 'أثر سوائل' },
                      ].map((chk) => (
                        <label key={chk.key} className="flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={Boolean(order.intakeChecksJson?.[chk.key])}
                            onChange={() => handleToggleCheck(chk.key)}
                          />
                          <span>{chk.label}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Spare Parts Used */}
                <div className="rounded-[6px] border border-[#DCE2E8] p-3 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <div className="text-[13px] font-bold">قطع الغيار المستخدمة</div>
                    <span className="text-[12px] text-[#5A6875]">الإجمالي: {formatEGP(order.partsCost)}</span>
                  </div>
                  {(detail?.parts || []).length > 0 && (
                    <div className="space-y-1 text-[12px]">
                      {detail!.parts.map((pt: any) => (
                        <div key={pt.id} className="flex justify-between rounded-[4px] bg-[#FAFBFC] px-2.5 py-1.5 border border-[#DCE2E8]">
                          <span>
                            <EntityLink type="product" id={pt.productId}>{pt.productName}</EntityLink> × {Number(pt.qty)}
                          </span>
                          <span className="font-bold">{formatEGP(Number(pt.unitCost) * Number(pt.qty))}</span>
                        </div>
                      ))}
                    </div>
                  )}
                  {order.status !== 'delivered' && (
                    <form onSubmit={handleAddPart} className="flex flex-wrap items-center gap-2">
                      <select
                        required
                        value={partForm.productId}
                        onChange={(e) => setPartForm({ ...partForm, productId: e.target.value })}
                        className="h-8 flex-1 min-w-[160px] rounded-[4px] border border-[#DCE2E8] px-2 text-[12px]"
                      >
                        <option value="">اختر قطعة غيار من المخزون...</option>
                        {spareParts.map((sp) => (
                          <option key={sp.id} value={sp.id}>{sp.nameAr} (متاح: {sp.totalQty})</option>
                        ))}
                      </select>
                      <input
                        type="number"
                        min="1"
                        value={partForm.qty}
                        onChange={(e) => setPartForm({ ...partForm, qty: e.target.value })}
                        className="h-8 w-16 rounded-[4px] border border-[#DCE2E8] px-2 text-center text-[12px]"
                      />
                      <button type="submit" className="h-8 rounded-[4px] bg-[#17548C] px-3 text-[12px] font-bold text-white">
                        صرف
                      </button>
                    </form>
                  )}
                </div>

                {/* Live Profit & Technician Share */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 rounded-[6px] border border-[#DCE2E8] bg-[#FAFBFC] p-3 text-[12px]">
                  <div>
                    <span className="text-[#5A6875] block">سعر الإصلاح</span>
                    <strong className="text-[14px] text-[#16202A]">{formatEGP(order.repairPrice)}</strong>
                  </div>
                  <div>
                    <span className="text-[#5A6875] block">قطع الغيار</span>
                    <strong className="text-[14px] text-[#16202A]">{formatEGP(order.partsCost)}</strong>
                  </div>
                  <div>
                    <span className="text-[#5A6875] block">صافي الربح</span>
                    <strong className="text-[14px] text-[#1E6B43]">{formatEGP(order.profit)}</strong>
                  </div>
                  <div>
                    <span className="text-[#5A6875] block">نصيب الفني ({order.technicianName || '—'})</span>
                    <strong className="text-[14px] text-[#17548C]">{formatEGP(order.technicianShare)}</strong>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="rounded-[8px] border border-[#DCE2E8] bg-white overflow-x-auto">
          <table className="w-full text-[13px]">
            <thead className="border-b border-[#DCE2E8] bg-[#FAFBFC] text-[#5A6875]">
              <tr>
                <th className="p-2.5 text-start font-semibold">الفني</th>
                <th className="p-2.5 text-center font-semibold">الموبايل</th>
                <th className="p-2.5 text-center font-semibold">نسبة الربح</th>
                <th className="p-2.5 text-center font-semibold">الأوامر المسلّمة</th>
                <th className="p-2.5 text-end font-semibold">المستحق</th>
                <th className="p-2.5 text-end font-semibold">المصروف</th>
                <th className="p-2.5 text-end font-semibold">المتبقي</th>
                <th className="p-2.5 text-end font-semibold">إجراء</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#DCE2E8]">
              {technicians.map((t) => (
                <tr key={t.id} className="h-[42px]">
                  <td className="px-2.5 font-bold">{t.name}</td>
                  <td className="px-2.5 text-center font-mono text-[12px]">{t.phone}</td>
                  <td className="px-2.5 text-center">{Number(t.profitSharePercent)}%</td>
                  <td className="px-2.5 text-center">{t.orderCount}</td>
                  <td className="px-2.5 text-end">{formatEGP(t.earnedShare)}</td>
                  <td className="px-2.5 text-end">{formatEGP(t.paidAmount)}</td>
                  <td className="px-2.5 text-end font-bold text-[#17548C]">{formatEGP(t.remainingShare)}</td>
                  <td className="px-2.5 text-end">
                    {can(user, 'move_money') && Number(t.remainingShare) > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setPayoutTarget(t);
                          setPayoutAmount(t.remainingShare);
                        }}
                        className="inline-flex h-7 items-center gap-1 rounded-[4px] bg-[#17548C] px-2.5 text-[11px] font-bold text-white"
                      >
                        <DollarSign className="h-3 w-3" />
                        صرف
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* New Repair Modal */}
      <Modal open={newOrderOpen} onClose={() => setNewOrderOpen(false)} title="فتح أمر صيانة جديد" size="md">
        <form onSubmit={handleCreateOrder} className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[13px]">
          <div>
            <label className="mb-1 block text-[12px] font-semibold">العميل</label>
            <select required value={form.customerId} onChange={(e) => setForm({ ...form, customerId: e.target.value })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-2">
              <option value="">اختر عميلاً...</option>
              {customers.map((c) => <option key={c.id} value={c.id}>{c.name} · {c.phone}</option>)}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[12px] font-semibold">الفني المسؤول</label>
            <select value={form.technicianId} onChange={(e) => setForm({ ...form, technicianId: e.target.value })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-2">
              <option value="">غير محدد</option>
              {technicians.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[12px] font-semibold">نوع الجهاز</label>
            <input value={form.deviceType} onChange={(e) => setForm({ ...form, deviceType: e.target.value })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-2.5" />
          </div>
          <div>
            <label className="mb-1 block text-[12px] font-semibold">موديل الجهاز</label>
            <input required value={form.deviceModel} onChange={(e) => setForm({ ...form, deviceModel: e.target.value })} placeholder="iPhone 13 Pro" className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-2.5" />
          </div>
          <div>
            <label className="mb-1 block text-[12px] font-semibold">IMEI / السيريال</label>
            <input value={form.imei} onChange={(e) => setForm({ ...form, imei: e.target.value })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-2.5 font-mono" />
          </div>
          <div>
            <label className="mb-1 block text-[12px] font-semibold">سعر الإصلاح التقديري</label>
            <input type="number" step="0.01" value={form.repairPrice} onChange={(e) => setForm({ ...form, repairPrice: e.target.value })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-2.5" />
          </div>
          <div className="sm:col-span-2">
            <label className="mb-1 block text-[12px] font-semibold">وصف العطل</label>
            <textarea required rows={2} value={form.reportedFault} onChange={(e) => setForm({ ...form, reportedFault: e.target.value })} className="w-full rounded-[4px] border border-[#DCE2E8] p-2" />
          </div>
          <button type="submit" className="sm:col-span-2 h-10 rounded-[4px] bg-[#17548C] font-bold text-white">حفظ وفتح أمر الصيانة</button>
        </form>
      </Modal>

      {/* Deliver & Collect Modal */}
      <Modal open={deliverOpen} onClose={() => setDeliverOpen(false)} title="تسليم الجهاز وتحصيل قيمة الصيانة" size="sm">
        <form onSubmit={handleDeliver} className="space-y-3 text-[13px]">
          <p className="text-[12px] text-[#5A6875]">يُضاف التحصيل النقدي مباشرةً إلى درج الصيانة المستقل.</p>
          <div>
            <label className="mb-1 block text-[12px] font-semibold">المبلغ المحصّل</label>
            <input required type="number" step="0.01" value={deliverForm.paidAmount} onChange={(e) => setDeliverForm({ ...deliverForm, paidAmount: e.target.value })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-2.5 font-bold" />
          </div>
          <div>
            <label className="mb-1 block text-[12px] font-semibold">طريقة الدفع</label>
            <select value={deliverForm.paymentMethod} onChange={(e) => setDeliverForm({ ...deliverForm, paymentMethod: e.target.value })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-2">
              <option value="cash">نقدي (درج الصيانة)</option>
              <option value="wallet">محفظة</option>
              <option value="transfer">تحويل</option>
              <option value="deferred">آجل</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[12px] font-semibold">مدة الضمان (أشهر)</label>
            <input type="number" min="0" value={deliverForm.warrantyMonths} onChange={(e) => setDeliverForm({ ...deliverForm, warrantyMonths: e.target.value })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-2.5" />
          </div>
          <button type="submit" className="h-10 w-full rounded-[4px] bg-[#1E6B43] font-bold text-white">تأكيد التسليم والتحصيل</button>
        </form>
      </Modal>

      {/* Technician Payout Modal */}
      <Modal open={Boolean(payoutTarget)} onClose={() => setPayoutTarget(null)} title={`صرف مستحقات — ${payoutTarget?.name ?? ''}`} size="sm">
        <form onSubmit={handleTechPayout} className="space-y-3 text-[13px]">
          <div>
            <label className="mb-1 block text-[12px] font-semibold">المبلغ المصروف من درج الصيانة</label>
            <input required type="number" step="0.01" value={payoutAmount} onChange={(e) => setPayoutAmount(e.target.value)} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-2.5 font-bold" />
          </div>
          <button type="submit" className="h-9 w-full rounded-[4px] bg-[#17548C] font-bold text-white">تأكيد الصرف</button>
        </form>
      </Modal>
    </div>
  );
}
