import React, { useEffect, useState, useCallback } from 'react';
import { Calculator, Printer, Plus, MessageCircle, DollarSign, Edit3 } from 'lucide-react';
import { api } from '@/src/lib/api';
import {
  formatEGP,
  formatCairoDate,
  nextMonthCairoISO,
  buildWhatsAppUrl,
  CONTRACT_STATUS_AR,
  INSTALLMENT_STATUS_AR,
  can,
} from '@/src/lib/format';
import type { ErpUser, InstallmentPlan, InstallmentContract, Customer, Product, SerialUnit } from '@/src/types/erp';
import { Modal } from '@/src/components/ui/Modal';
import { ToneBadge } from '@/src/components/ui/StatusBadge';
import { InstallmentContractPrintModal } from '@/src/components/ui/PrintViews';
import { EntityLink, useEntityInspector } from '@/src/components/ui/EntityInspectorContext';

export function InstallmentsView({
  user,
  activeBranchId,
  notify,
}: {
  user: ErpUser;
  activeBranchId: number | null;
  notify: (kind: 'success' | 'error' | 'info', text: string) => void;
}) {
  const [tab, setTab] = useState<'contracts' | 'calculator' | 'overdue' | 'plans'>('contracts');
  const [plans, setPlans] = useState<InstallmentPlan[]>([]);
  const [contracts, setContracts] = useState<InstallmentContract[]>([]);
  const [overdue, setOverdue] = useState<{ items: any[]; buckets: { d1_15: string; d16_30: string; d31_60: string; d60_plus: string } }>({
    items: [],
    buckets: { d1_15: '0.00', d16_30: '0.00', d31_60: '0.00', d60_plus: '0.00' },
  });
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [serials, setSerials] = useState<SerialUnit[]>([]);

  // Detail & Print
  const [detail, setDetail] = useState<any>(null);
  const [printOpen, setPrintOpen] = useState(false);
  const [collectTarget, setCollectTarget] = useState<any>(null);
  const [collectAmt, setCollectAmt] = useState('');
  const [followupNote, setFollowupNote] = useState('');

  // Calculator & Wizard State (defaults match PDF IN-2026-0042 worked example!)
  const [calcInput, setCalcInput] = useState({
    cashPrice: '29000',
    downPayment: '5000',
    annualReturnPct: '24',
    durationMonths: '12',
    firstDueDate: nextMonthCairoISO(1),
  });
  const [calcPreview, setCalcPreview] = useState<any>(null);

  const [newContractOpen, setNewContractOpen] = useState(false);
  const [contractForm, setContractForm] = useState({
    customerId: '',
    planId: '',
    productId: '',
    serialUnitId: '',
    cashPrice: '29000',
    downPayment: '5000',
    firstDueDate: nextMonthCairoISO(1),
    guarantorName: '',
    guarantorPhone: '',
    guarantorNationalId: '',
  });

  const [newPlanOpen, setNewPlanOpen] = useState(false);
  const [editingPlanId, setEditingPlanId] = useState<number | null>(null);
  const [planForm, setPlanForm] = useState({
    nameAr: '',
    durationMonths: '12',
    annualReturnPct: '24',
    downPaymentMinPct: '15',
    graceDays: '3',
    guarantorRequired: false,
  });

  const load = useCallback(async () => {
    try {
      const [pl, ct, ov, cu, pr, su] = await Promise.all([
        api.get<InstallmentPlan[]>('/installments/plans'),
        api.get<InstallmentContract[]>('/installments/contracts', { branchId: activeBranchId }),
        api.get<typeof overdue>('/installments/overdue', { branchId: activeBranchId }),
        api.get<Customer[]>('/customers'),
        api.get<{ products: Product[] }>('/products', { branchId: activeBranchId }),
        api.get<SerialUnit[]>('/serial-units', { branchId: activeBranchId, status: 'in_stock' }),
      ]);
      setPlans(pl);
      setContracts(ct);
      setOverdue(ov);
      setCustomers(cu);
      setProducts(pr.products);
      setSerials(su);
      if (pl.length > 0 && !contractForm.planId) {
        setContractForm((f) => ({ ...f, planId: String(pl[0].id) }));
      }
    } catch (err) {
      notify('error', (err as Error).message);
    }
  }, [activeBranchId, notify, contractForm.planId]);

  const { refreshKey } = useEntityInspector();

  useEffect(() => {
    load();
  }, [load, refreshKey]);

  const runCalculate = async () => {
    try {
      const res = await api.post('/installments/calculate', {
        cashPrice: Number(calcInput.cashPrice),
        downPayment: Number(calcInput.downPayment),
        annualReturnPct: Number(calcInput.annualReturnPct),
        durationMonths: Number(calcInput.durationMonths),
        firstDueDate: calcInput.firstDueDate,
      });
      setCalcPreview(res);
    } catch (err) {
      notify('error', (err as Error).message);
    }
  };

  useEffect(() => {
    if (tab === 'calculator') runCalculate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab]);

  const openContractDetail = async (id: number) => {
    try {
      setDetail(await api.get(`/installments/contracts/${id}`));
    } catch (err) {
      notify('error', (err as Error).message);
    }
  };

  const handleCreateContract = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeBranchId) return;
    try {
      const created = await api.post<InstallmentContract>('/installments/contracts', {
        branchId: activeBranchId,
        customerId: Number(contractForm.customerId),
        planId: Number(contractForm.planId),
        productId: Number(contractForm.productId),
        serialUnitId: contractForm.serialUnitId ? Number(contractForm.serialUnitId) : null,
        cashPrice: Number(contractForm.cashPrice),
        downPayment: Number(contractForm.downPayment),
        firstDueDate: contractForm.firstDueDate,
        guarantorName: contractForm.guarantorName || undefined,
        guarantorPhone: contractForm.guarantorPhone || undefined,
        guarantorNationalId: contractForm.guarantorNationalId || undefined,
      });
      notify('success', `تم إنشاء عقد التقسيط ${created.contractNo} وجدول الأقساط.`);
      setNewContractOpen(false);
      load();
      openContractDetail(created.id);
    } catch (err) {
      notify('error', (err as Error).message);
    }
  };

  const handleCollectInstallment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!collectTarget) return;
    try {
      await api.post(`/installments/${collectTarget.id}/collect`, {
        amount: Number(collectAmt),
        method: 'cash',
      });
      notify('success', `تم تحصيل القسط #${collectTarget.seq}`);
      setCollectTarget(null);
      if (detail?.contract?.id) openContractDetail(detail.contract.id);
      load();
    } catch (err) {
      notify('error', (err as Error).message);
    }
  };

  const handleAddFollowup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail?.contract?.id || !followupNote.trim()) return;
    try {
      await api.post(`/installments/contracts/${detail.contract.id}/followups`, {
        type: 'call',
        result: followupNote.trim(),
      });
      setFollowupNote('');
      notify('success', 'تم تسجيل المتابعة.');
      openContractDetail(detail.contract.id);
    } catch (err) {
      notify('error', (err as Error).message);
    }
  };

  const handleCreatePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const payload = {
        nameAr: planForm.nameAr,
        durationMonths: Number(planForm.durationMonths),
        annualReturnPct: Number(planForm.annualReturnPct),
        downPaymentMinPct: Number(planForm.downPaymentMinPct),
        graceDays: Number(planForm.graceDays),
        guarantorRequired: planForm.guarantorRequired,
      };
      if (editingPlanId) {
        await api.patch(`/installments/plans/${editingPlanId}`, payload);
        notify('success', 'تم تعديل خطة التقسيط بنجاح.');
      } else {
        await api.post('/installments/plans', payload);
        notify('success', 'تم إضافة خطة التقسيط.');
      }
      setNewPlanOpen(false);
      setEditingPlanId(null);
      load();
    } catch (err) {
      notify('error', (err as Error).message);
    }
  };

  const selectedContractProd = products.find((p) => p.id === Number(contractForm.productId));

  return (
    <div className="p-4 max-w-[1400px] mx-auto space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: 'contracts', label: `عقود التقسيط (${contracts.length})` },
            { id: 'calculator', label: 'الحاسبة' },
            { id: 'overdue', label: `المتأخرات (${overdue.items.length})` },
            { id: 'plans', label: 'خطط التقسيط' },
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
        {can(user, 'installment.contract.create') && (
          <button
            type="button"
            onClick={() => setNewContractOpen(true)}
            className="inline-flex h-9 items-center gap-1.5 rounded-[4px] bg-[#17548C] px-3.5 text-[13px] font-bold text-white"
          >
            <Plus className="h-4 w-4" /> عقد تقسيط جديد
          </button>
        )}
      </div>

      {/* Mandatory Legal Notice */}
      <div className="rounded-[6px] border border-[#EFD9AC] bg-[#FBF1DE] px-3 py-2 text-[12px] font-semibold text-[#8A5A06]">
        تنبيه قانوني: غرامات التأخير معطّلة افتراضياً والضامن اختياري. يُوصى بمراجعة صيغة العقد مع محامٍ مصري قبل التوقيع الفعلي.
      </div>

      {tab === 'contracts' && (
        <div className="rounded-[8px] border border-[#DCE2E8] bg-white overflow-x-auto">
          <table className="w-full text-[13px]">
            <thead className="border-b border-[#DCE2E8] bg-[#FAFBFC] text-[#5A6875]">
              <tr>
                <th className="p-2.5 text-start font-semibold">رقم العقد</th>
                <th className="p-2.5 text-start font-semibold">العميل</th>
                <th className="p-2.5 text-end font-semibold">المقدم</th>
                <th className="p-2.5 text-end font-semibold">المموّل</th>
                <th className="p-2.5 text-end font-semibold">إجمالي الأقساط</th>
                <th className="p-2.5 text-end font-semibold">إجمالي ما يُدفع</th>
                <th className="p-2.5 text-center font-semibold">الحالة</th>
                <th className="p-2.5 text-end font-semibold">عرض</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#DCE2E8]">
              {contracts.length === 0 ? (
                <tr><td colSpan={8} className="py-10 text-center text-[#5A6875]">لا توجد عقود تقسيط مسجلة.</td></tr>
              ) : (
                contracts.map((c) => (
                  <tr key={c.id} className="h-[42px] hover:bg-[#FAFBFC]">
                    <td className="px-2.5 font-bold">
                      <EntityLink type="contract" id={c.id}>{c.contractNo}</EntityLink>
                    </td>
                    <td className="px-2.5">
                      <EntityLink type="customer" id={c.customerId}>{c.customerName}</EntityLink>
                    </td>
                    <td className="px-2.5 text-end">{formatEGP(c.downPayment)}</td>
                    <td className="px-2.5 text-end">{formatEGP(c.financedAmount)}</td>
                    <td className="px-2.5 text-end font-bold text-[#17548C]">{formatEGP(c.totalInstallmentAmount)}</td>
                    <td className="px-2.5 text-end font-bold">{formatEGP(c.totalCustomerPayment)}</td>
                    <td className="px-2.5 text-center">
                      <ToneBadge tone={c.status === 'settled' ? 'success' : c.status === 'active' ? 'brand' : 'warn'}>
                        {CONTRACT_STATUS_AR[c.status] || c.status}
                      </ToneBadge>
                    </td>
                    <td className="px-2.5 text-end">
                      <button
                        type="button"
                        onClick={() => openContractDetail(c.id)}
                        className="h-7 rounded-[4px] border border-[#DCE2E8] bg-white px-2.5 text-[11px] font-semibold hover:bg-[#E8F0F8]"
                      >
                        التفاصيل
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'calculator' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-5 rounded-[8px] border border-[#DCE2E8] bg-white p-4 space-y-3 text-[13px]">
            <h3 className="flex items-center gap-1.5 text-[14px] font-bold">
              <Calculator className="h-4 w-4 text-[#17548C]" />
              حاسبة التقسيط الدقيقة (عائد ثابت)
            </h3>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-[12px] font-semibold">السعر النقدي</label>
                <input type="number" value={calcInput.cashPrice} onChange={(e) => setCalcInput({ ...calcInput, cashPrice: e.target.value })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-2.5 font-bold" />
              </div>
              <div>
                <label className="mb-1 block text-[12px] font-semibold">المقدم</label>
                <input type="number" value={calcInput.downPayment} onChange={(e) => setCalcInput({ ...calcInput, downPayment: e.target.value })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-2.5 font-bold" />
              </div>
              <div>
                <label className="mb-1 block text-[12px] font-semibold">نسبة العائد السنوية %</label>
                <input type="number" step="0.1" value={calcInput.annualReturnPct} onChange={(e) => setCalcInput({ ...calcInput, annualReturnPct: e.target.value })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-2.5" />
              </div>
              <div>
                <label className="mb-1 block text-[12px] font-semibold">المدة (أشهر)</label>
                <input type="number" value={calcInput.durationMonths} onChange={(e) => setCalcInput({ ...calcInput, durationMonths: e.target.value })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-2.5" />
              </div>
              <div className="col-span-2">
                <label className="mb-1 block text-[12px] font-semibold">تاريخ أول قسط</label>
                <input type="date" value={calcInput.firstDueDate} onChange={(e) => setCalcInput({ ...calcInput, firstDueDate: e.target.value })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-2.5" />
              </div>
            </div>
            <button type="button" onClick={runCalculate} className="h-10 w-full rounded-[4px] bg-[#17548C] font-bold text-white">
              احسب الجدول
            </button>
          </div>

          <div className="lg:col-span-7 rounded-[8px] border border-[#DCE2E8] bg-white p-4 space-y-3">
            {calcPreview && (
              <>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-[12px]">
                  <div className="rounded-[6px] border border-[#DCE2E8] bg-[#FAFBFC] p-2.5">المقدم (يدفع فوراً) <strong className="block text-[15px]">{formatEGP(calcPreview.downPayment)}</strong></div>
                  <div className="rounded-[6px] border border-[#DCE2E8] bg-[#FAFBFC] p-2.5">المبلغ المموّل <strong className="block text-[15px]">{formatEGP(calcPreview.financedAmount)}</strong></div>
                  <div className="rounded-[6px] border border-[#DCE2E8] bg-[#FAFBFC] p-2.5">إجمالي العائد <strong className="block text-[15px]">{formatEGP(calcPreview.totalReturnAmount)}</strong></div>
                  <div className="rounded-[6px] border border-[#C6D8EC] bg-[#E8F0F8] p-2.5 text-[#17548C]">إجمالي الأقساط (الرصيد) <strong className="block text-[15px]">{formatEGP(calcPreview.totalInstallmentAmount)}</strong></div>
                  <div className="rounded-[6px] border border-[#DCE2E8] bg-[#FAFBFC] p-2.5">إجمالي ما يدفعه العميل <strong className="block text-[15px]">{formatEGP(calcPreview.totalCustomerPayment)}</strong></div>
                  <div className="rounded-[6px] border border-[#C6E3D3] bg-[#E7F3EC] p-2.5 text-[#1E6B43]">القسط الشهري <strong className="block text-[15px]">{formatEGP(calcPreview.installmentAmount)}</strong></div>
                </div>
                <div className="max-h-72 overflow-y-auto border border-[#DCE2E8] rounded-[6px]">
                  <table className="w-full text-[12px]">
                    <thead className="bg-[#FAFBFC] border-b border-[#DCE2E8]">
                      <tr>
                        <th className="p-2 text-center">#</th>
                        <th className="p-2 text-center">الاستحقاق</th>
                        <th className="p-2 text-end">القسط</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#DCE2E8]">
                      {calcPreview.schedule.map((row: any) => (
                        <tr key={row.seq}>
                          <td className="p-1.5 text-center font-semibold">{row.seq}</td>
                          <td className="p-1.5 text-center font-mono">{row.dueDate}</td>
                          <td className="p-1.5 text-end font-bold">{formatEGP(row.amount)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {tab === 'overdue' && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[12px]">
            <div className="rounded-[6px] border border-[#DCE2E8] bg-white p-3">1–15 يوم <strong className="block text-[15px]">{formatEGP(overdue.buckets.d1_15)}</strong></div>
            <div className="rounded-[6px] border border-[#EFD9AC] bg-[#FBF1DE] p-3 text-[#8A5A06]">16–30 يوم <strong className="block text-[15px]">{formatEGP(overdue.buckets.d16_30)}</strong></div>
            <div className="rounded-[6px] border border-[#F0C9C9] bg-[#FBE9E9] p-3 text-[#A32A2A]">31–60 يوم <strong className="block text-[15px]">{formatEGP(overdue.buckets.d31_60)}</strong></div>
            <div className="rounded-[6px] border border-[#A32A2A]/40 bg-[#FBE9E9] p-3 text-[#A32A2A]">+60 يوم <strong className="block text-[15px]">{formatEGP(overdue.buckets.d60_plus)}</strong></div>
          </div>
          <div className="rounded-[8px] border border-[#DCE2E8] bg-white overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead className="border-b border-[#DCE2E8] bg-[#FAFBFC] text-[#5A6875]">
                <tr>
                  <th className="p-2.5 text-start font-semibold">العقد</th>
                  <th className="p-2.5 text-start font-semibold">العميل</th>
                  <th className="p-2.5 text-center font-semibold">القسط</th>
                  <th className="p-2.5 text-center font-semibold">تاريخ الاستحقاق</th>
                  <th className="p-2.5 text-center font-semibold">التأخير</th>
                  <th className="p-2.5 text-end font-semibold">المتبقي</th>
                  <th className="p-2.5 text-end font-semibold">إجراء</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DCE2E8]">
                {overdue.items.length === 0 ? (
                  <tr><td colSpan={7} className="py-8 text-center text-[#5A6875]">لا توجد أقساط متأخرة أو مستحقة اليوم.</td></tr>
                ) : (
                  overdue.items.map((it) => (
                    <tr key={it.installmentId} className="h-[40px]">
                      <td className="px-2.5 font-bold">
                        <EntityLink type="contract" id={it.contractId}>{it.contractNo}</EntityLink>
                      </td>
                      <td className="px-2.5">
                        <EntityLink type="customer" id={it.customerId}>{it.customerName}</EntityLink>
                      </td>
                      <td className="px-2.5 text-center">#{it.seq}</td>
                      <td className="px-2.5 text-center font-mono text-[12px]">{it.dueDate}</td>
                      <td className="px-2.5 text-center"><ToneBadge tone={it.daysLate > 0 ? 'danger' : 'warn'}>{it.daysLate} يوم</ToneBadge></td>
                      <td className="px-2.5 text-end font-bold text-[#A32A2A]">{formatEGP(it.remaining)}</td>
                      <td className="px-2.5 text-end">
                        <div className="inline-flex gap-1">
                          <a
                            href={buildWhatsAppUrl(it.customerPhone, `مرحباً ${it.customerName}، تذكير بموعد القسط رقم ${it.seq} بقيمة ${formatEGP(it.remaining)} لعقد ${it.contractNo}. Jacob Store.`)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex h-7 items-center rounded-[4px] border border-[#C6E3D3] bg-[#E7F3EC] px-2 text-[#1E6B43]"
                          >
                            <MessageCircle className="h-3.5 w-3.5" />
                          </a>
                          <button
                            type="button"
                            onClick={() => openContractDetail(it.contractId)}
                            className="h-7 rounded-[4px] bg-[#17548C] px-2.5 text-[11px] font-bold text-white"
                          >
                            فتح العقد
                          </button>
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

      {tab === 'plans' && (
        <div className="space-y-3">
          {can(user, 'installment.plan.manage') && (
            <div className="flex justify-end">
              <button type="button" onClick={() => setNewPlanOpen(true)} className="inline-flex h-8 items-center gap-1 rounded-[4px] bg-[#17548C] px-3 text-[12px] font-bold text-white">
                <Plus className="h-3.5 w-3.5" /> خطة جديدة
              </button>
            </div>
          )}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {plans.map((p) => (
              <div key={p.id} className="rounded-[8px] border border-[#DCE2E8] bg-white p-4 space-y-1.5 text-[13px]">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-[15px] font-bold text-[#17548C]">{p.nameAr}</div>
                  {can(user, 'installment.plan.manage') && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingPlanId(p.id);
                        setPlanForm({
                          nameAr: p.nameAr,
                          durationMonths: String(p.durationMonths),
                          annualReturnPct: String(p.annualReturnPct),
                          downPaymentMinPct: String(p.downPaymentMinPct),
                          graceDays: String(p.graceDays),
                          guarantorRequired: Boolean(p.guarantorRequired),
                        });
                        setNewPlanOpen(true);
                      }}
                      className="inline-flex h-7 items-center gap-1 rounded-[4px] border border-[#DCE2E8] px-2 text-[11px] font-semibold text-[#17548C] hover:bg-[#E8F0F8] cursor-pointer"
                    >
                      <Edit3 className="h-3 w-3" /> تعديل
                    </button>
                  )}
                </div>
                <div>المدة: <strong>{p.durationMonths} شهر</strong></div>
                <div>العائد السنوي: <strong>{Number(p.annualReturnPct)}%</strong></div>
                <div>الحد الأدنى للمقدم: <strong>{Number(p.downPaymentMinPct)}%</strong></div>
                <div>فترة السماح: <strong>{p.graceDays} أيام</strong> · الضامن: <strong>{p.guarantorRequired ? 'مطلوب' : 'اختياري'}</strong></div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Contract Detail Modal */}
      <Modal
        open={Boolean(detail)}
        onClose={() => setDetail(null)}
        title={`عقد تقسيط ${detail?.contract?.contractNo ?? ''}`}
        size="xl"
        footer={
          detail && (
            <button
              type="button"
              onClick={() => setPrintOpen(true)}
              className="inline-flex h-9 items-center gap-1.5 rounded-[4px] bg-[#17548C] px-4 text-[13px] font-bold text-white"
            >
              <Printer className="h-4 w-4" /> طباعة العقد A4
            </button>
          )
        }
      >
        {detail && (
          <div className="space-y-4 text-[13px]">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[12px]">
              <div className="rounded-[4px] border border-[#DCE2E8] bg-[#FAFBFC] p-2.5">العميل: <strong className="block">{detail.contract.customerName}</strong></div>
              <div className="rounded-[4px] border border-[#DCE2E8] bg-[#FAFBFC] p-2.5">المقدم: <strong className="block">{formatEGP(detail.contract.downPayment)}</strong></div>
              <div className="rounded-[4px] border border-[#C6D8EC] bg-[#E8F0F8] p-2.5 text-[#17548C]">إجمالي الأقساط: <strong className="block">{formatEGP(detail.contract.totalInstallmentAmount)}</strong></div>
              <div className="rounded-[4px] border border-[#DCE2E8] bg-[#FAFBFC] p-2.5">إجمالي ما يُدفع: <strong className="block">{formatEGP(detail.contract.totalCustomerPayment)}</strong></div>
            </div>

            <div className="max-h-64 overflow-y-auto rounded-[6px] border border-[#DCE2E8]">
              <table className="w-full text-[12px]">
                <thead className="bg-[#FAFBFC] border-b border-[#DCE2E8]">
                  <tr>
                    <th className="p-2 text-center">#</th>
                    <th className="p-2 text-center">الاستحقاق</th>
                    <th className="p-2 text-end">المبلغ</th>
                    <th className="p-2 text-end">المدفوع</th>
                    <th className="p-2 text-center">الحالة</th>
                    <th className="p-2 text-end">تحصيل</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#DCE2E8]">
                  {detail.schedule.map((s: any) => (
                    <tr key={s.id}>
                      <td className="p-2 text-center font-semibold">{s.seq}</td>
                      <td className="p-2 text-center font-mono">{s.dueDate}</td>
                      <td className="p-2 text-end font-bold">{formatEGP(s.amount)}</td>
                      <td className="p-2 text-end">{formatEGP(s.paidAmount)}</td>
                      <td className="p-2 text-center">
                        <ToneBadge tone={s.status === 'paid' ? 'success' : s.status === 'partial' ? 'warn' : 'neutral'}>
                          {INSTALLMENT_STATUS_AR[s.status] || s.status}
                        </ToneBadge>
                      </td>
                      <td className="p-2 text-end">
                        {s.status !== 'paid' && can(user, 'installment.collect') && (
                          <button
                            type="button"
                            onClick={() => {
                              setCollectTarget(s);
                              setCollectAmt((Number(s.amount) - Number(s.paidAmount)).toFixed(2));
                            }}
                            className="inline-flex h-7 items-center gap-1 rounded-[4px] bg-[#1E6B43] px-2 text-[11px] font-bold text-white"
                          >
                            <DollarSign className="h-3 w-3" /> تحصيل
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="space-y-2">
              <div className="font-bold text-[12px]">سجل المتابعات ({detail.followups.length})</div>
              <form onSubmit={handleAddFollowup} className="flex gap-2">
                <input
                  value={followupNote}
                  onChange={(e) => setFollowupNote(e.target.value)}
                  placeholder="أضف نتيجة مكالمة أو ملاحظة متابعة..."
                  className="h-8 flex-1 rounded-[4px] border border-[#DCE2E8] px-2.5 text-[12px]"
                />
                <button type="submit" className="h-8 rounded-[4px] bg-[#17548C] px-3 text-[12px] font-bold text-white">تسجيل</button>
              </form>
              <div className="space-y-1 max-h-28 overflow-y-auto text-[11px]">
                {detail.followups.map((f: any) => (
                  <div key={f.id} className="flex justify-between rounded-[4px] bg-[#FAFBFC] border border-[#DCE2E8] px-2.5 py-1">
                    <span>{f.result}</span>
                    <span className="text-[#5A6875]">{formatCairoDate(f.at)}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* New Contract Wizard Modal */}
      <Modal open={newContractOpen} onClose={() => setNewContractOpen(false)} title="إنشاء عقد تقسيط جديد" size="md">
        <form onSubmit={handleCreateContract} className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[13px]">
          <div>
            <label className="mb-1 block text-[12px] font-semibold">العميل</label>
            <select required value={contractForm.customerId} onChange={(e) => setContractForm({ ...contractForm, customerId: e.target.value })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-2">
              <option value="">اختر...</option>
              {customers.map((c) => <option key={c.id} value={c.id}>{c.name} · {c.phone}</option>)}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[12px] font-semibold">خطة التقسيط</label>
            <select required value={contractForm.planId} onChange={(e) => setContractForm({ ...contractForm, planId: e.target.value })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-2">
              {plans.map((p) => <option key={p.id} value={p.id}>{p.nameAr} ({p.durationMonths} ش · {Number(p.annualReturnPct)}%)</option>)}
            </select>
          </div>
          <div className="sm:col-span-2">
            <label className="mb-1 block text-[12px] font-semibold">الصنف</label>
            <select required value={contractForm.productId} onChange={(e) => {
              const pr = products.find((p) => p.id === Number(e.target.value));
              setContractForm({ ...contractForm, productId: e.target.value, serialUnitId: '', cashPrice: pr ? pr.salePrice : contractForm.cashPrice });
            }} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-2">
              <option value="">اختر صنفاً...</option>
              {products.map((p) => <option key={p.id} value={p.id}>{p.nameAr} — {formatEGP(p.salePrice)}</option>)}
            </select>
          </div>
          {selectedContractProd?.trackingType === 'serialized' && (
            <div className="sm:col-span-2">
              <label className="mb-1 block text-[12px] font-semibold">الوحدة المسلسلة (IMEI / SN)</label>
              <select required value={contractForm.serialUnitId} onChange={(e) => setContractForm({ ...contractForm, serialUnitId: e.target.value })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-2">
                <option value="">اختر...</option>
                {serials.filter((s) => s.productId === selectedContractProd.id).map((s) => <option key={s.id} value={s.id}>{s.serialNumber}</option>)}
              </select>
            </div>
          )}
          <div>
            <label className="mb-1 block text-[12px] font-semibold">السعر النقدي</label>
            <input required type="number" step="0.01" value={contractForm.cashPrice} onChange={(e) => setContractForm({ ...contractForm, cashPrice: e.target.value })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-2.5 font-bold" />
          </div>
          <div>
            <label className="mb-1 block text-[12px] font-semibold">المقدم</label>
            <input required type="number" step="0.01" value={contractForm.downPayment} onChange={(e) => setContractForm({ ...contractForm, downPayment: e.target.value })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-2.5 font-bold" />
          </div>
          <div>
            <label className="mb-1 block text-[12px] font-semibold">تاريخ أول قسط</label>
            <input required type="date" value={contractForm.firstDueDate} onChange={(e) => setContractForm({ ...contractForm, firstDueDate: e.target.value })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-2.5" />
          </div>
          <div>
            <label className="mb-1 block text-[12px] font-semibold">اسم الضامن (اختياري)</label>
            <input value={contractForm.guarantorName} onChange={(e) => setContractForm({ ...contractForm, guarantorName: e.target.value })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-2.5" />
          </div>
          <button type="submit" className="sm:col-span-2 h-10 rounded-[4px] bg-[#17548C] font-bold text-white">إنشاء وتفعيل العقد</button>
        </form>
      </Modal>

      {/* Collect Installment Modal */}
      <Modal open={Boolean(collectTarget)} onClose={() => setCollectTarget(null)} title={`تحصيل قسط #${collectTarget?.seq ?? ''}`} size="sm">
        <form onSubmit={handleCollectInstallment} className="space-y-3 text-[13px]">
          <input required type="number" step="0.01" value={collectAmt} onChange={(e) => setCollectAmt(e.target.value)} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-3 font-bold" />
          <button type="submit" className="h-9 w-full rounded-[4px] bg-[#1E6B43] font-bold text-white">تأكيد التحصيل وإصدار إيصال</button>
        </form>
      </Modal>

      {/* New / Edit Plan Modal */}
      <Modal open={newPlanOpen} onClose={() => { setNewPlanOpen(false); setEditingPlanId(null); }} title={editingPlanId ? 'تعديل خطة تقسيط' : 'إضافة خطة تقسيط'} size="sm">
        <form onSubmit={handleCreatePlan} className="space-y-2.5 text-[13px]">
          <input required placeholder="اسم الخطة (مثال: 18 شهر)" value={planForm.nameAr} onChange={(e) => setPlanForm({ ...planForm, nameAr: e.target.value })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-3" />
          <input required type="number" placeholder="المدة بالأشهر" value={planForm.durationMonths} onChange={(e) => setPlanForm({ ...planForm, durationMonths: e.target.value })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-3" />
          <input required type="number" step="0.1" placeholder="العائد السنوي %" value={planForm.annualReturnPct} onChange={(e) => setPlanForm({ ...planForm, annualReturnPct: e.target.value })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-3" />
          <input type="number" placeholder="الحد الأدنى للمقدم %" value={planForm.downPaymentMinPct} onChange={(e) => setPlanForm({ ...planForm, downPaymentMinPct: e.target.value })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-3" />
          <label className="flex items-center gap-2 text-[12px]">
            <input type="checkbox" checked={planForm.guarantorRequired} onChange={(e) => setPlanForm({ ...planForm, guarantorRequired: e.target.checked })} />
            إلزامية الضامن
          </label>
          <button type="submit" className="h-9 w-full rounded-[4px] bg-[#17548C] font-bold text-white">
            {editingPlanId ? 'حفظ التعديلات' : 'حفظ الخطة'}
          </button>
        </form>
      </Modal>

      <InstallmentContractPrintModal
        open={printOpen}
        onClose={() => setPrintOpen(false)}
        contract={detail?.contract ?? null}
        items={detail?.items ?? []}
        schedule={detail?.schedule ?? []}
      />
    </div>
  );
}
