import React, { useEffect, useState, useCallback } from 'react';
import {
  X,
  ArrowRight,
  Edit3,
  Save,
  RotateCcw,
  Phone,
  MessageCircle,
  Power,
  Printer,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Building2,
  Package,
  User,
  Truck,
  FileText,
  Wallet as WalletIcon,
  Wrench,
  ShoppingCart,
  CalendarClock,
  BadgeDollarSign,
} from 'lucide-react';
import { api } from '../../lib/api';
import {
  formatEGP as fmtMoney,
  formatCairoDate as fmtDate,
  formatCairoDateTime as fmtDateTime,
  buildWhatsAppUrl,
} from '../../lib/format';
import { StatusBadge } from './StatusBadge';
import {
  useEntityInspector,
  EntityLink,
  ENTITY_TYPE_LABELS,
  type EntityType,
} from './EntityInspectorContext';
import type { ErpUser } from '@/src/types/erp';

const ENTITY_ICONS: Record<EntityType, React.ReactNode> = {
  customer: <User className="w-4 h-4" />,
  supplier: <Truck className="w-4 h-4" />,
  product: <Package className="w-4 h-4" />,
  employee: <BadgeDollarSign className="w-4 h-4" />,
  invoice: <FileText className="w-4 h-4" />,
  wallet: <WalletIcon className="w-4 h-4" />,
  branch: <Building2 className="w-4 h-4" />,
  repair: <Wrench className="w-4 h-4" />,
  purchase: <ShoppingCart className="w-4 h-4" />,
  contract: <CalendarClock className="w-4 h-4" />,
};

interface Props {
  user: ErpUser;
  onPrintInvoice?: (saleId: number) => void;
  onPrintContract?: (contractId: number) => void;
}

export function GlobalEntityInspector({ user, onPrintInvoice, onPrintContract }: Props) {
  const { stack, current, goBack, close, triggerGlobalRefresh } = useEntityInspector();
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [form, setForm] = useState<Record<string, any>>({});

  const isAdmin = user.roleKey === 'admin';
  const canEditContract = isAdmin || Boolean(user.permissions['installment.contract.edit_terms']);

  const loadEntity = useCallback(async () => {
    if (!current) return;
    setLoading(true);
    setError('');
    setMsg(null);
    setEditing(false);
    try {
      let res: any;
      switch (current.type) {
        case 'customer':
          res = await api.get(`/customers/${current.id}/profile`);
          setForm({
            name: res.customer?.name ?? '',
            phone: res.customer?.phone ?? '',
            nationalId: res.customer?.nationalId ?? '',
            address: res.customer?.address ?? '',
            notes: res.customer?.notes ?? '',
            creditLimit: res.customer?.creditLimit ?? '0.00',
          });
          break;
        case 'supplier':
          res = await api.get(`/suppliers/${current.id}/statement`);
          setForm({
            name: res.supplier?.name ?? '',
            phone: res.supplier?.phone ?? '',
            address: res.supplier?.address ?? '',
          });
          break;
        case 'product':
          res = await api.get(`/products/${current.id}/detail`);
          setForm({
            nameAr: res.product?.nameAr ?? '',
            nameEn: res.product?.nameEn ?? '',
            salePrice: res.product?.salePrice ?? '0.00',
            minSalePrice: res.product?.minSalePrice ?? '0.00',
            costPrice: res.product?.costPrice ?? '0.00',
            warrantyMonths: res.product?.warrantyMonths ?? 0,
            barcode: res.product?.barcode ?? '',
          });
          break;
        case 'employee':
          res = await api.get(`/employees/${current.id}/detail${current.by === 'employee' ? '?by=employee' : ''}`);
          setForm({
            name: res.employee?.name ?? res.user?.name ?? '',
            phone: res.employee?.phone ?? res.user?.phone ?? '',
          });
          break;
        case 'invoice':
          res = await api.get(`/sales/${current.id}`);
          setForm({});
          break;
        case 'wallet':
          res = await api.get(`/wallets/${current.id}/detail`);
          setForm({
            name: res.wallet?.name ?? '',
            provider: res.wallet?.provider ?? '',
            walletType: res.wallet?.walletType ?? 'mobile_wallet',
            phoneNumber: res.wallet?.phoneNumber ?? '',
            maxBalance: res.wallet?.maxBalance ?? '200000.00',
            minDeposit: res.wallet?.minDeposit ?? '10.00',
            maxDeposit: res.wallet?.maxDeposit ?? '60000.00',
            minWithdraw: res.wallet?.minWithdraw ?? '10.00',
            maxWithdraw: res.wallet?.maxWithdraw ?? '60000.00',
            dailyLimit: res.wallet?.dailyLimit ?? '60000.00',
            monthlyLimit: res.wallet?.monthlyLimit ?? '200000.00',
            internalDailyLimit: res.wallet?.internalDailyLimit ?? '60000.00',
            externalDailyLimit: res.wallet?.externalDailyLimit ?? '60000.00',
          });
          break;
        case 'branch':
          res = await api.get(`/branches/${current.id}/detail`);
          setForm({
            nameAr: res.branch?.nameAr ?? '',
            nameEn: res.branch?.nameEn ?? '',
            address: res.branch?.address ?? '',
            phone: res.branch?.phone ?? '',
          });
          break;
        case 'repair':
          res = await api.get(`/repairs/${current.id}`);
          setForm({
            reportedFault: res.order?.reportedFault ?? '',
            repairPrice: res.order?.repairPrice ?? '0.00',
            techNotes: res.order?.techNotes ?? '',
            promisedAt: res.order?.promisedAt ? String(res.order.promisedAt).slice(0, 10) : '',
          });
          break;
        case 'purchase':
          res = await api.get(`/purchases/${current.id}/detail`);
          setForm({});
          break;
        case 'contract':
          res = await api.get(`/installments/contracts/${current.id}`);
          setForm({
            guarantorName: res.contract?.guarantorName ?? '',
            guarantorPhone: res.contract?.guarantorPhone ?? '',
            guarantorNationalId: res.contract?.guarantorNationalId ?? '',
          });
          break;
      }
      setData(res);
    } catch (err: any) {
      setError(err?.message || 'تعذر تحميل تفاصيل السجل.');
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [current]);

  useEffect(() => {
    loadEntity();
  }, [loadEntity]);

  useEffect(() => {
    if (!current) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [current, close]);

  if (!current) return null;

  const canEdit = (() => {
    if (current.type === 'customer' || current.type === 'repair') return true;
    if (current.type === 'contract') return canEditContract;
    if (current.type === 'invoice' || current.type === 'purchase') return false;
    return isAdmin;
  })();

  const handleSave = async () => {
    setSaving(true);
    setMsg(null);
    try {
      switch (current.type) {
        case 'customer':
          await api.patch(`/customers/${current.id}`, form);
          break;
        case 'supplier':
          await api.patch(`/suppliers/${current.id}`, form);
          break;
        case 'product':
          await api.patch(`/products/${current.id}`, {
            nameAr: form.nameAr,
            nameEn: form.nameEn,
            salePrice: Number(form.salePrice),
            minSalePrice: Number(form.minSalePrice),
            ...(data?.canViewCost ? { costPrice: Number(form.costPrice) } : {}),
            warrantyMonths: Number(form.warrantyMonths),
            barcode: form.barcode || null,
          });
          break;
        case 'employee':
          await api.patch(`/employees/${current.id}`, form);
          break;
        case 'wallet':
          await api.patch(`/wallets/${current.id}`, form);
          break;
        case 'branch':
          await api.patch(`/branches/${current.id}`, form);
          break;
        case 'repair':
          await api.patch(`/repairs/${current.id}`, {
            reportedFault: form.reportedFault,
            repairPrice: Number(form.repairPrice),
            techNotes: form.techNotes,
            promisedAt: form.promisedAt || null,
          });
          break;
        case 'contract':
          await api.patch(`/installments/contracts/${current.id}`, form);
          break;
      }
      await loadEntity();
      triggerGlobalRefresh();
      setMsg({ type: 'ok', text: 'تم حفظ التعديلات بنجاح وتوثيقها في سجل المراجعة.' });
    } catch (err: any) {
      setMsg({ type: 'err', text: err?.message || 'تعذر حفظ التعديلات.' });
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (nextActive: boolean) => {
    setSaving(true);
    setMsg(null);
    try {
      const endpointMap: Partial<Record<EntityType, string>> = {
        supplier: `/suppliers/${current.id}`,
        product: `/products/${current.id}`,
        employee: `/employees/${current.id}`,
        wallet: `/wallets/${current.id}`,
        branch: `/branches/${current.id}`,
      };
      const ep = endpointMap[current.type];
      if (!ep) return;
      await api.patch(ep, { active: nextActive });
      await loadEntity();
      triggerGlobalRefresh();
      setMsg({ type: 'ok', text: nextActive ? 'تم تفعيل السجل بنجاح.' : 'تم تعطيل/أرشفة السجل بأمان دون حذف تاريخه.' });
    } catch (err: any) {
      setMsg({ type: 'err', text: err?.message || 'تعذر تغيير حالة السجل.' });
    } finally {
      setSaving(false);
    }
  };

  const activeFlag: boolean | null = (() => {
    if (!data) return null;
    if (current.type === 'supplier') return Boolean(data.supplier?.active);
    if (current.type === 'product') return Boolean(data.product?.active);
    if (current.type === 'employee') return Boolean(data.employee?.active ?? data.user?.active);
    if (current.type === 'wallet') return Boolean(data.wallet?.active);
    if (current.type === 'branch') return Boolean(data.branch?.active);
    return null;
  })();

  const phoneForContact: string | null = (() => {
    if (!data) return null;
    if (current.type === 'customer') return data.customer?.phone;
    if (current.type === 'supplier') return data.supplier?.phone;
    if (current.type === 'employee') return data.employee?.phone ?? data.user?.phone;
    if (current.type === 'wallet') return data.wallet?.phoneNumber;
    if (current.type === 'branch') return data.branch?.phone;
    if (current.type === 'repair') return data.order?.customerPhone;
    if (current.type === 'contract') return data.contract?.customerPhone;
    return null;
  })();

  const headerTitle = (() => {
    if (current.label && !data) return current.label;
    if (!data) return `${ENTITY_TYPE_LABELS[current.type]} #${current.id}`;
    switch (current.type) {
      case 'customer': return data.customer?.name || 'عميل';
      case 'supplier': return data.supplier?.name || 'مورد';
      case 'product': return data.product?.nameAr || 'صنف';
      case 'employee': return data.user?.name || data.employee?.name || 'موظف';
      case 'invoice': return `فاتورة ${data.sale?.invoiceNo || ''}`;
      case 'wallet': return data.wallet?.name || 'محفظة';
      case 'branch': return data.branch?.nameAr || 'فرع';
      case 'repair': return `أمر صيانة ${data.order?.orderNo || ''}`;
      case 'purchase': return `شراء ${data.purchase?.purchaseNo || ''}`;
      case 'contract': return `عقد ${data.contract?.contractNo || ''}`;
    }
  })();

  const waHref = phoneForContact ? buildWhatsAppUrl(phoneForContact, `مرحباً من Jacob Store.`) : null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-[#16202A]/40" onClick={close} dir="rtl">
      <aside
        className="w-full max-w-3xl h-full bg-[#F4F6F8] border-r border-[#DCE2E8] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Header */}
        <div className="bg-white border-b border-[#DCE2E8] px-4 py-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            {stack.length > 1 && (
              <button
                type="button"
                onClick={goBack}
                title="العودة للسجل السابق"
                className="p-1.5 rounded border border-[#DCE2E8] text-[#16202A] hover:bg-[#E8F0F8] cursor-pointer shrink-0"
              >
                <ArrowRight className="w-4 h-4" />
              </button>
            )}
            <span className="p-1.5 rounded bg-[#E8F0F8] text-[#17548C] shrink-0">
              {ENTITY_ICONS[current.type]}
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-[11px] text-[#5A6875]">
                <span>{ENTITY_TYPE_LABELS[current.type]}</span>
                {stack.length > 1 && <span>· {stack.length} سجلات متتالية</span>}
              </div>
              <h2 className="text-[15px] font-bold text-[#16202A] truncate">{headerTitle}</h2>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {waHref && (
              <a
                href={waHref}
                target="_blank"
                rel="noopener noreferrer"
                title="مراسلة واتساب"
                className="px-2.5 py-1.5 rounded border border-[#1E824C]/30 bg-[#1E824C]/10 text-[#1E824C] text-[12px] font-semibold inline-flex items-center gap-1 hover:bg-[#1E824C]/20"
              >
                <MessageCircle className="w-3.5 h-3.5" />
                واتساب
              </a>
            )}
            {current.type === 'invoice' && onPrintInvoice && data?.sale && (
              <button
                type="button"
                onClick={() => onPrintInvoice(data.sale.id)}
                className="px-2.5 py-1.5 rounded bg-[#17548C] text-white text-[12px] font-semibold inline-flex items-center gap-1 hover:bg-[#123F69] cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                طباعة
              </button>
            )}
            {current.type === 'contract' && onPrintContract && data?.contract && (
              <button
                type="button"
                onClick={() => onPrintContract(data.contract.id)}
                className="px-2.5 py-1.5 rounded bg-[#17548C] text-white text-[12px] font-semibold inline-flex items-center gap-1 hover:bg-[#123F69] cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                طباعة العقد
              </button>
            )}
            {canEdit && !loading && data && !editing && (
              <button
                type="button"
                onClick={() => {
                  setEditing(true);
                  setMsg(null);
                }}
                className="px-2.5 py-1.5 rounded border border-[#17548C] text-[#17548C] bg-white text-[12px] font-semibold inline-flex items-center gap-1 hover:bg-[#E8F0F8] cursor-pointer"
              >
                <Edit3 className="w-3.5 h-3.5" />
                تعديل
              </button>
            )}
            {editing && (
              <>
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleSave}
                  className="px-2.5 py-1.5 rounded bg-[#17548C] text-white text-[12px] font-semibold inline-flex items-center gap-1 hover:bg-[#123F69] disabled:opacity-50 cursor-pointer"
                >
                  {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                  حفظ
                </button>
                <button
                  type="button"
                  onClick={() => setEditing(false)}
                  className="px-2 py-1.5 rounded border border-[#DCE2E8] bg-white text-[#5A6875] text-[12px] hover:bg-[#F4F6F8] cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              </>
            )}
            {isAdmin && activeFlag !== null && !loading && data && (
              <button
                type="button"
                disabled={saving}
                onClick={() => handleToggleActive(!activeFlag)}
                title={activeFlag ? 'تعطيل/أرشفة السجل' : 'إعادة تفعيل السجل'}
                className={`px-2 py-1.5 rounded border text-[12px] font-semibold inline-flex items-center gap-1 cursor-pointer ${
                  activeFlag
                    ? 'border-[#C62828]/40 text-[#C62828] bg-white hover:bg-[#C62828]/10'
                    : 'border-[#1E824C]/40 text-[#1E824C] bg-white hover:bg-[#1E824C]/10'
                }`}
              >
                <Power className="w-3.5 h-3.5" />
                {activeFlag ? 'تعطيل' : 'تفعيل'}
              </button>
            )}
            <button
              type="button"
              onClick={close}
              className="p-1.5 rounded border border-[#DCE2E8] text-[#5A6875] hover:text-[#16202A] hover:bg-[#F4F6F8] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Navigation Breadcrumb when stacked */}
        {stack.length > 1 && (
          <div className="bg-[#E8F0F8]/60 border-b border-[#DCE2E8] px-4 py-1.5 flex items-center gap-1.5 overflow-x-auto text-[11px]">
            {stack.map((item, idx) => (
              <React.Fragment key={`${item.type}-${item.id}-${idx}`}>
                {idx > 0 && <span className="text-[#5A6875]">/</span>}
                <span className={idx === stack.length - 1 ? 'font-bold text-[#123F69]' : 'text-[#5A6875]'}>
                  {item.label || `${ENTITY_TYPE_LABELS[item.type]} #${item.id}`}
                </span>
              </React.Fragment>
            ))}
          </div>
        )}

        {/* Alert banner */}
        {msg && (
          <div
            className={`mx-4 mt-3 px-3 py-2 rounded border text-[12px] flex items-center gap-2 ${
              msg.type === 'ok'
                ? 'bg-[#1E824C]/10 border-[#1E824C]/30 text-[#1E824C]'
                : 'bg-[#C62828]/10 border-[#C62828]/30 text-[#C62828]'
            }`}
          >
            {msg.type === 'ok' ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
            <span>{msg.text}</span>
          </div>
        )}

        {/* Content body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4 text-[13px]">
          {loading && (
            <div className="py-16 flex flex-col items-center justify-center gap-2 text-[#5A6875]">
              <Loader2 className="w-6 h-6 animate-spin text-[#17548C]" />
              <span>جارٍ تحميل التفاصيل...</span>
            </div>
          )}
          {!loading && error && (
            <div className="p-4 rounded border border-[#C62828]/30 bg-white text-[#C62828] flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}
          {!loading && !error && data && (
            <>
              {current.type === 'customer' && <CustomerPanel data={data} editing={editing} form={form} setForm={setForm} />}
              {current.type === 'supplier' && <SupplierPanel data={data} editing={editing} form={form} setForm={setForm} />}
              {current.type === 'product' && <ProductPanel data={data} editing={editing} form={form} setForm={setForm} />}
              {current.type === 'employee' && <EmployeePanel data={data} editing={editing} form={form} setForm={setForm} />}
              {current.type === 'invoice' && <InvoicePanel data={data} />}
              {current.type === 'wallet' && <WalletPanel data={data} editing={editing} form={form} setForm={setForm} />}
              {current.type === 'branch' && <BranchPanel data={data} editing={editing} form={form} setForm={setForm} />}
              {current.type === 'repair' && <RepairPanel data={data} editing={editing} form={form} setForm={setForm} />}
              {current.type === 'purchase' && <PurchasePanel data={data} />}
              {current.type === 'contract' && <ContractPanel data={data} editing={editing} form={form} setForm={setForm} />}
            </>
          )}
        </div>
      </aside>
    </div>
  );
}

/* ---------- Reusable tiny UI atoms ---------- */
function SectionCard({ title, children, badge }: { title: string; children: React.ReactNode; badge?: React.ReactNode }) {
  return (
    <div className="bg-white border border-[#DCE2E8] rounded">
      <div className="px-3 py-2 border-b border-[#DCE2E8] flex items-center justify-between bg-[#F4F6F8]/60">
        <h3 className="text-[12px] font-bold text-[#16202A]">{title}</h3>
        {badge}
      </div>
      <div className="p-3">{children}</div>
    </div>
  );
}

function FieldRow({ label, value, mono }: { label: string; value: React.ReactNode; mono?: boolean }) {
  return (
    <div className="flex flex-col gap-0.5">
      <span className="text-[11px] text-[#5A6875]">{label}</span>
      <span className={`text-[13px] font-medium text-[#16202A] ${mono ? 'tabular-nums font-mono' : ''}`}>{value ?? '—'}</span>
    </div>
  );
}

function InputField({
  label,
  value,
  onChange,
  type = 'text',
}: {
  label: string;
  value: any;
  onChange: (v: string) => void;
  type?: string;
}) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-[11px] text-[#5A6875]">{label}</span>
      <input
        type={type}
        value={value ?? ''}
        onChange={(e) => onChange(e.target.value)}
        className="w-full px-2.5 py-1.5 rounded border border-[#DCE2E8] bg-white text-[13px] text-[#16202A] focus:outline-none focus:border-[#17548C]"
      />
    </label>
  );
}

function KpiTile({ label, value, tone }: { label: string; value: string | number; tone?: 'blue' | 'green' | 'red' }) {
  const color = tone === 'green' ? 'text-[#1E824C]' : tone === 'red' ? 'text-[#C62828]' : 'text-[#17548C]';
  return (
    <div className="bg-white border border-[#DCE2E8] rounded px-3 py-2">
      <div className="text-[11px] text-[#5A6875]">{label}</div>
      <div className={`text-[15px] font-bold tabular-nums ${color}`}>{value}</div>
    </div>
  );
}

/* ---------- 1. CUSTOMER PANEL ---------- */
function CustomerPanel({ data, editing, form, setForm }: any) {
  const c = data.customer;
  const totalReceivable = (data.receivables || []).reduce(
    (sum: number, r: any) => sum + (r.status !== 'paid' ? Number(r.remainingAmount || 0) : 0),
    0,
  );
  return (
    <>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <KpiTile label="عدد الفواتير" value={(data.sales || []).length} />
        <KpiTile label="أوامر الصيانة" value={(data.repairs || []).length} />
        <KpiTile label="عقود التقسيط" value={(data.installmentContracts || []).length} />
        <KpiTile label="إجمالي المتبقي" value={fmtMoney(totalReceivable)} tone={totalReceivable > 0 ? 'red' : 'green'} />
      </div>

      <SectionCard title="بيانات العميل">
        {editing ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <InputField label="الاسم" value={form.name} onChange={(v) => setForm({ ...form, name: v })} />
            <InputField label="رقم الهاتف" value={form.phone} onChange={(v) => setForm({ ...form, phone: v })} />
            <InputField label="الرقم القومي" value={form.nationalId} onChange={(v) => setForm({ ...form, nationalId: v })} />
            <InputField label="الحد الائتماني (ج.م)" type="number" value={form.creditLimit} onChange={(v) => setForm({ ...form, creditLimit: v })} />
            <div className="sm:col-span-2">
              <InputField label="العنوان" value={form.address} onChange={(v) => setForm({ ...form, address: v })} />
            </div>
            <div className="sm:col-span-2">
              <InputField label="ملاحظات" value={form.notes} onChange={(v) => setForm({ ...form, notes: v })} />
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <FieldRow label="الاسم" value={c.name} />
            <FieldRow
              label="الهاتف"
              value={
                <span className="inline-flex items-center gap-1 tabular-nums">
                  <Phone className="w-3 h-3 text-[#5A6875]" />
                  {c.phone}
                </span>
              }
            />
            <FieldRow label="الرقم القومي" value={c.nationalId || '—'} mono />
            <FieldRow label="الحد الائتماني" value={fmtMoney(c.creditLimit)} mono />
            <FieldRow label="العنوان" value={c.address || '—'} />
            <FieldRow label="تاريخ الإضافة" value={fmtDate(c.createdAt)} />
            {c.notes && <div className="col-span-2 sm:col-span-3"><FieldRow label="ملاحظات" value={c.notes} /></div>}
          </div>
        )}
      </SectionCard>

      {(data.sales || []).length > 0 && (
        <SectionCard title={`فواتير البيع (${data.sales.length})`}>
          <div className="overflow-x-auto">
            <table className="w-full text-[12px]">
              <thead className="text-[#5A6875] border-b border-[#DCE2E8]">
                <tr>
                  <th className="py-1.5 text-start">رقم الفاتورة</th>
                  <th className="py-1.5 text-start">الفرع</th>
                  <th className="py-1.5 text-start">الإجمالي</th>
                  <th className="py-1.5 text-start">الحالة</th>
                  <th className="py-1.5 text-start">التاريخ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DCE2E8]">
                {data.sales.slice(0, 15).map((s: any) => (
                  <tr key={s.id}>
                    <td className="py-1.5"><EntityLink type="invoice" id={s.id} label={s.invoiceNo}>{s.invoiceNo}</EntityLink></td>
                    <td className="py-1.5"><EntityLink type="branch" id={s.branchId}>فرع #{s.branchId}</EntityLink></td>
                    <td className="py-1.5 tabular-nums font-medium">{fmtMoney(s.total)}</td>
                    <td className="py-1.5"><StatusBadge status={s.status} /></td>
                    <td className="py-1.5 text-[#5A6875]">{fmtDate(s.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </SectionCard>
      )}

      {(data.installmentContracts || []).length > 0 && (
        <SectionCard title={`عقود التقسيط (${data.installmentContracts.length})`}>
          <div className="space-y-1.5">
            {data.installmentContracts.map((co: any) => (
              <div key={co.id} className="flex items-center justify-between py-1.5 border-b last:border-0 border-[#DCE2E8]">
                <div className="flex items-center gap-2">
                  <EntityLink type="contract" id={co.id} label={co.contractNo}>{co.contractNo}</EntityLink>
                  <StatusBadge status={co.status} />
                </div>
                <span className="tabular-nums font-semibold">{fmtMoney(co.totalSalePrice)}</span>
              </div>
            ))}
          </div>
        </SectionCard>
      )}

      {(data.repairs || []).length > 0 && (
        <SectionCard title={`أوامر الصيانة (${data.repairs.length})`}>
          <div className="space-y-1.5">
            {data.repairs.map((r: any) => (
              <div key={r.id} className="flex items-center justify-between py-1.5 border-b last:border-0 border-[#DCE2E8]">
                <div className="flex items-center gap-2">
                  <EntityLink type="repair" id={r.id} label={r.orderNo}>{r.orderNo}</EntityLink>
                  <span className="text-[#5A6875]">{r.deviceModel}</span>
                  <StatusBadge status={r.status} />
                </div>
                <span className="tabular-nums">{fmtMoney(r.repairPrice)}</span>
              </div>
            ))}
          </div>
        </SectionCard>
      )}
    </>
  );
}

/* ---------- 2. SUPPLIER PANEL ---------- */
function SupplierPanel({ data, editing, form, setForm }: any) {
  const s = data.supplier;
  const totalPurchased = (data.purchases || []).reduce((a: number, p: any) => a + Number(p.total || 0), 0);
  const totalPaid = (data.payments || []).reduce((a: number, p: any) => a + Number(p.amount || 0), 0);
  return (
    <>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <KpiTile label="الحالة" value={s.active ? 'نشط' : 'موقوف'} tone={s.active ? 'green' : 'red'} />
        <KpiTile label="الرصيد الافتتاحي" value={fmtMoney(s.openingBalance)} />
        <KpiTile label="إجمالي المشتريات" value={fmtMoney(totalPurchased)} />
        <KpiTile label="إجمالي السداد" value={fmtMoney(totalPaid)} tone="green" />
      </div>

      <SectionCard title="بيانات المورد">
        {editing ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <InputField label="اسم المورد" value={form.name} onChange={(v) => setForm({ ...form, name: v })} />
            <InputField label="الهاتف" value={form.phone} onChange={(v) => setForm({ ...form, phone: v })} />
            <div className="sm:col-span-2">
              <InputField label="العنوان" value={form.address} onChange={(v) => setForm({ ...form, address: v })} />
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <FieldRow label="الاسم" value={s.name} />
            <FieldRow label="الهاتف" value={s.phone || '—'} mono />
            <FieldRow label="العنوان" value={s.address || '—'} />
          </div>
        )}
      </SectionCard>

      <SectionCard title={`فواتير الشراء (${(data.purchases || []).length})`}>
        {(data.purchases || []).length === 0 ? (
          <p className="text-[#5A6875] text-[12px]">لا توجد فواتير شراء مسجلة.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-[12px]">
              <thead className="text-[#5A6875] border-b border-[#DCE2E8]">
                <tr>
                  <th className="py-1.5 text-start">رقم الفاتورة</th>
                  <th className="py-1.5 text-start">الإجمالي</th>
                  <th className="py-1.5 text-start">المدفوع</th>
                  <th className="py-1.5 text-start">الحالة</th>
                  <th className="py-1.5 text-start">التاريخ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DCE2E8]">
                {data.purchases.slice(0, 20).map((p: any) => (
                  <tr key={p.id}>
                    <td className="py-1.5"><EntityLink type="purchase" id={p.id} label={p.purchaseNo}>{p.purchaseNo}</EntityLink></td>
                    <td className="py-1.5 tabular-nums">{fmtMoney(p.total)}</td>
                    <td className="py-1.5 tabular-nums text-[#1E824C]">{fmtMoney(p.paidAmount)}</td>
                    <td className="py-1.5"><StatusBadge status={p.receiveStatus || p.status} /></td>
                    <td className="py-1.5 text-[#5A6875]">{fmtDate(p.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </SectionCard>
    </>
  );
}

/* ---------- 3. PRODUCT PANEL ---------- */
function ProductPanel({ data, editing, form, setForm }: any) {
  const p = data.product;
  return (
    <>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <KpiTile label="سعر البيع" value={fmtMoney(p.salePrice)} />
        <KpiTile label="الحد الأدنى" value={fmtMoney(p.minSalePrice)} />
        <KpiTile label="التكلفة" value={data.canViewCost ? fmtMoney(p.costPrice) : 'مخفي'} />
        <KpiTile label="الحالة" value={p.active ? 'نشط' : 'موقوف'} tone={p.active ? 'green' : 'red'} />
      </div>

      <SectionCard title="بيانات الصنف" badge={<span className="text-[11px] font-mono text-[#5A6875]">{p.sku}</span>}>
        {editing ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <InputField label="الاسم بالعربية" value={form.nameAr} onChange={(v) => setForm({ ...form, nameAr: v })} />
            <InputField label="الاسم بالإنجليزية" value={form.nameEn} onChange={(v) => setForm({ ...form, nameEn: v })} />
            <InputField label="سعر البيع" type="number" value={form.salePrice} onChange={(v) => setForm({ ...form, salePrice: v })} />
            <InputField label="أقل سعر بيع" type="number" value={form.minSalePrice} onChange={(v) => setForm({ ...form, minSalePrice: v })} />
            {data.canViewCost && (
              <InputField label="سعر التكلفة" type="number" value={form.costPrice} onChange={(v) => setForm({ ...form, costPrice: v })} />
            )}
            <InputField label="الضمان (شهور)" type="number" value={form.warrantyMonths} onChange={(v) => setForm({ ...form, warrantyMonths: v })} />
            <InputField label="الباركود" value={form.barcode} onChange={(v) => setForm({ ...form, barcode: v })} />
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <FieldRow label="الاسم" value={p.nameAr} />
            <FieldRow label="التصنيف" value={data.category?.nameAr || '—'} />
            <FieldRow label="التتبع" value={p.trackingType === 'serialized' ? 'سيريال/IMEI' : 'بالكمية'} />
            <FieldRow label="الباركود" value={p.barcode || '—'} mono />
            <FieldRow label="الضمان" value={`${p.warrantyMonths || 0} شهر`} />
            <FieldRow label="قطعة غيار؟" value={p.isSparePart ? 'نعم' : 'لا'} />
          </div>
        )}
      </SectionCard>

      <SectionCard title="الأرصدة حسب الفروع">
        <div className="overflow-x-auto">
          <table className="w-full text-[12px]">
            <thead className="text-[#5A6875] border-b border-[#DCE2E8]">
              <tr>
                <th className="py-1.5 text-start">الفرع</th>
                <th className="py-1.5 text-start">المتاح</th>
                <th className="py-1.5 text-start">حد الطلب</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#DCE2E8]">
              {(data.branchStock || []).map((bs: any) => (
                <tr key={bs.branchId}>
                  <td className="py-1.5"><EntityLink type="branch" id={bs.branchId}>{bs.branchName}</EntityLink></td>
                  <td className="py-1.5 tabular-nums font-bold">{bs.qtyOnHand}</td>
                  <td className="py-1.5 tabular-nums text-[#5A6875]">{bs.reorderLevel}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </SectionCard>

      {(data.recentSales || []).length > 0 && (
        <SectionCard title="أحدث المبيعات لهذا الصنف">
          <div className="overflow-x-auto">
            <table className="w-full text-[12px]">
              <thead className="text-[#5A6875] border-b border-[#DCE2E8]">
                <tr>
                  <th className="py-1.5 text-start">الفاتورة</th>
                  <th className="py-1.5 text-start">العميل</th>
                  <th className="py-1.5 text-start">الكمية</th>
                  <th className="py-1.5 text-start">الإجمالي</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DCE2E8]">
                {data.recentSales.map((rs: any, idx: number) => (
                  <tr key={idx}>
                    <td className="py-1.5"><EntityLink type="invoice" id={rs.saleId}>{rs.invoiceNo}</EntityLink></td>
                    <td className="py-1.5">
                      {rs.customerId ? <EntityLink type="customer" id={rs.customerId}>{rs.customerName}</EntityLink> : 'نقدي'}
                    </td>
                    <td className="py-1.5 tabular-nums">{rs.qty}</td>
                    <td className="py-1.5 tabular-nums">{fmtMoney(rs.lineTotal)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </SectionCard>
      )}

      {(data.serials || []).length > 0 && (
        <SectionCard title={`الوحدات المسلسلة (${data.serials.length})`}>
          <div className="overflow-x-auto max-h-56 overflow-y-auto">
            <table className="w-full text-[12px]">
              <thead className="text-[#5A6875] border-b border-[#DCE2E8]">
                <tr>
                  <th className="py-1.5 text-start">السيريال</th>
                  <th className="py-1.5 text-start">الفرع</th>
                  <th className="py-1.5 text-start">الحالة</th>
                  <th className="py-1.5 text-start">فاتورة البيع</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DCE2E8]">
                {data.serials.map((su: any) => (
                  <tr key={su.id}>
                    <td className="py-1.5 font-mono text-[11px]">{su.serialNumber}</td>
                    <td className="py-1.5"><EntityLink type="branch" id={su.branchId}>{su.branchName}</EntityLink></td>
                    <td className="py-1.5"><StatusBadge status={su.status} /></td>
                    <td className="py-1.5">
                      {su.soldInvoiceId ? <EntityLink type="invoice" id={su.soldInvoiceId}>#{su.soldInvoiceId}</EntityLink> : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </SectionCard>
      )}
    </>
  );
}

/* ---------- 4. EMPLOYEE PANEL ---------- */
function EmployeePanel({ data, editing, form, setForm }: any) {
  const usr = data.user;
  const emp = data.employee;
  return (
    <>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <KpiTile label="عدد الفواتير" value={data.summary?.salesCount ?? 0} />
        <KpiTile label="إجمالي المبيعات" value={fmtMoney(data.summary?.salesTotal ?? 0)} />
        <KpiTile label="إجمالي العمولات" value={fmtMoney(data.summary?.totalCommission ?? 0)} tone="green" />
        <KpiTile label="الحالة" value={(emp?.active ?? usr?.active) ? 'نشط' : 'موقوف'} tone={(emp?.active ?? usr?.active) ? 'green' : 'red'} />
      </div>

      <SectionCard title="بيانات الموظف والصلاحيات">
        {editing ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <InputField label="الاسم" value={form.name} onChange={(v) => setForm({ ...form, name: v })} />
            <InputField label="الهاتف" value={form.phone} onChange={(v) => setForm({ ...form, phone: v })} />
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <FieldRow label="الاسم" value={emp?.name ?? usr?.name} />
            <FieldRow label="الهاتف" value={emp?.phone ?? usr?.phone} mono />
            <FieldRow label="الدور" value={usr?.roleName || '—'} />
            <FieldRow label="البريد" value={usr?.email || '—'} />
            <div className="col-span-2">
              <span className="text-[11px] text-[#5A6875] block mb-1">الفروع المصرح بها</span>
              <div className="flex flex-wrap gap-1.5">
                {(data.branches || []).map((b: any) => (
                  <EntityLink key={b.id} type="branch" id={b.id} className="px-2 py-0.5 rounded bg-[#E8F0F8] text-[12px]">
                    {b.nameAr}
                  </EntityLink>
                ))}
              </div>
            </div>
          </div>
        )}
      </SectionCard>

      {(data.recentSales || []).length > 0 && (
        <SectionCard title="أحدث الفواتير المنفذة">
          <div className="overflow-x-auto">
            <table className="w-full text-[12px]">
              <thead className="text-[#5A6875] border-b border-[#DCE2E8]">
                <tr>
                  <th className="py-1.5 text-start">الفاتورة</th>
                  <th className="py-1.5 text-start">العميل</th>
                  <th className="py-1.5 text-start">الإجمالي</th>
                  <th className="py-1.5 text-start">التاريخ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DCE2E8]">
                {data.recentSales.map((s: any) => (
                  <tr key={s.id}>
                    <td className="py-1.5"><EntityLink type="invoice" id={s.id}>{s.invoiceNo}</EntityLink></td>
                    <td className="py-1.5">{s.customerId ? <EntityLink type="customer" id={s.customerId}>{s.customerName}</EntityLink> : 'نقدي'}</td>
                    <td className="py-1.5 tabular-nums">{fmtMoney(s.total)}</td>
                    <td className="py-1.5 text-[#5A6875]">{fmtDate(s.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </SectionCard>
      )}
    </>
  );
}

/* ---------- 5. INVOICE PANEL ---------- */
function InvoicePanel({ data }: any) {
  const s = data.sale;
  return (
    <>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <KpiTile label="الإجمالي" value={fmtMoney(s.total)} />
        <KpiTile label="المدفوع" value={fmtMoney(s.paidAmount)} tone="green" />
        <KpiTile label="المتبقي" value={fmtMoney(s.remainingAmount)} tone={Number(s.remainingAmount) > 0 ? 'red' : 'green'} />
        <KpiTile label="الحالة" value={s.status} />
      </div>

      <SectionCard title="بيانات الفاتورة">
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          <FieldRow label="رقم الفاتورة" value={s.invoiceNo} mono />
          <FieldRow label="الفرع" value={<EntityLink type="branch" id={s.branchId}>{s.branchName}</EntityLink>} />
          <FieldRow label="الكاشير" value={<EntityLink type="employee" id={s.cashierId}>{s.cashierName}</EntityLink>} />
          <FieldRow
            label="العميل"
            value={s.customerId ? <EntityLink type="customer" id={s.customerId}>{s.customerName}</EntityLink> : 'عميل نقدي'}
          />
          <FieldRow label="طريقة الدفع" value={s.paymentType} />
          <FieldRow label="التاريخ" value={fmtDateTime(s.createdAt)} />
        </div>
      </SectionCard>

      <SectionCard title={`الأصناف (${(data.items || []).length})`}>
        <div className="overflow-x-auto">
          <table className="w-full text-[12px]">
            <thead className="text-[#5A6875] border-b border-[#DCE2E8]">
              <tr>
                <th className="py-1.5 text-start">الصنف</th>
                <th className="py-1.5 text-start">الكمية</th>
                <th className="py-1.5 text-start">السعر</th>
                <th className="py-1.5 text-start">الإجمالي</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#DCE2E8]">
              {(data.items || []).map((i: any) => (
                <tr key={i.id}>
                  <td className="py-1.5">
                    <EntityLink type="product" id={i.productId}>{i.productName}</EntityLink>
                    {i.serialNumber && <div className="text-[10px] font-mono text-[#5A6875]">{i.serialNumber}</div>}
                  </td>
                  <td className="py-1.5 tabular-nums">{i.qty}</td>
                  <td className="py-1.5 tabular-nums">{fmtMoney(i.unitPrice)}</td>
                  <td className="py-1.5 tabular-nums font-semibold">{fmtMoney(i.lineTotal)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </SectionCard>
    </>
  );
}

/* ---------- 6. WALLET PANEL ---------- */
function WalletPanel({ data, editing, form, setForm }: any) {
  const w = data.wallet;
  return (
    <>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <KpiTile label="الرصيد الحالي (دفتر)" value={fmtMoney(w.balance)} />
        <KpiTile label="الحد اليومي" value={fmtMoney(w.dailyLimit)} />
        <KpiTile label="الحد الشهري" value={fmtMoney(w.monthlyLimit)} />
        <KpiTile label="الحالة" value={w.active ? 'نشطة' : 'موقوفة'} tone={w.active ? 'green' : 'red'} />
      </div>

      <SectionCard title="بيانات وحدود المحفظة">
        {editing ? (
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <InputField label="اسم المحفظة" value={form.name} onChange={(v) => setForm({ ...form, name: v })} />
            <InputField label="المزود" value={form.provider} onChange={(v) => setForm({ ...form, provider: v })} />
            <InputField label="رقم الخط/الحساب" value={form.phoneNumber} onChange={(v) => setForm({ ...form, phoneNumber: v })} />
            <InputField label="أقصى رصيد" type="number" value={form.maxBalance} onChange={(v) => setForm({ ...form, maxBalance: v })} />
            <InputField label="الحد اليومي" type="number" value={form.dailyLimit} onChange={(v) => setForm({ ...form, dailyLimit: v })} />
            <InputField label="الحد الشهري" type="number" value={form.monthlyLimit} onChange={(v) => setForm({ ...form, monthlyLimit: v })} />
            <InputField label="حد السحب" type="number" value={form.maxWithdraw} onChange={(v) => setForm({ ...form, maxWithdraw: v })} />
            <InputField label="حد الإيداع" type="number" value={form.maxDeposit} onChange={(v) => setForm({ ...form, maxDeposit: v })} />
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <FieldRow label="المزود" value={w.provider} />
            <FieldRow label="الرقم" value={w.phoneNumber} mono />
            <FieldRow label="الفرع" value={<EntityLink type="branch" id={w.branchId}>{w.branchName}</EntityLink>} />
            <FieldRow
              label="المسؤول"
              value={
                data.responsible ? (
                  <EntityLink type="employee" id={data.responsible.userId || data.responsible.id}>
                    {data.responsible.name}
                  </EntityLink>
                ) : (
                  '—'
                )
              }
            />
            <FieldRow label="الحد الداخلي/اليوم" value={fmtMoney(w.internalDailyLimit)} mono />
            <FieldRow label="الحد الخارجي/اليوم" value={fmtMoney(w.externalDailyLimit)} mono />
          </div>
        )}
      </SectionCard>

      <SectionCard title={`أحدث الحركات (${(data.transactions || []).length})`}>
        {(data.transactions || []).length === 0 ? (
          <p className="text-[#5A6875] text-[12px]">لا توجد حركات مسجلة.</p>
        ) : (
          <div className="overflow-x-auto max-h-64 overflow-y-auto">
            <table className="w-full text-[12px]">
              <thead className="text-[#5A6875] border-b border-[#DCE2E8]">
                <tr>
                  <th className="py-1.5 text-start">النوع</th>
                  <th className="py-1.5 text-start">المبلغ</th>
                  <th className="py-1.5 text-start">المنفذ</th>
                  <th className="py-1.5 text-start">التاريخ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DCE2E8]">
                {data.transactions.map((t: any) => (
                  <tr key={t.id}>
                    <td className="py-1.5"><StatusBadge status={t.type} /></td>
                    <td className="py-1.5 tabular-nums font-semibold">{fmtMoney(t.amount)}</td>
                    <td className="py-1.5"><EntityLink type="employee" id={t.userId}>{t.userName}</EntityLink></td>
                    <td className="py-1.5 text-[#5A6875]">{fmtDateTime(t.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </SectionCard>
    </>
  );
}

/* ---------- 7. BRANCH PANEL ---------- */
function BranchPanel({ data, editing, form, setForm }: any) {
  const b = data.branch;
  return (
    <>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <KpiTile label="إجمالي المبيعات" value={fmtMoney(data.summary?.totalSales ?? 0)} />
        <KpiTile label="عدد الفواتير" value={data.summary?.invoiceCount ?? 0} />
        <KpiTile label="أصناف متوفرة" value={data.summary?.skuCount ?? 0} />
        <KpiTile label="صيانة مفتوحة" value={data.summary?.openRepairs ?? 0} />
      </div>

      <SectionCard title="بيانات الفرع">
        {editing ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <InputField label="الاسم بالعربية" value={form.nameAr} onChange={(v) => setForm({ ...form, nameAr: v })} />
            <InputField label="الاسم بالإنجليزية" value={form.nameEn} onChange={(v) => setForm({ ...form, nameEn: v })} />
            <InputField label="الهاتف" value={form.phone} onChange={(v) => setForm({ ...form, phone: v })} />
            <InputField label="العنوان" value={form.address} onChange={(v) => setForm({ ...form, address: v })} />
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3">
            <FieldRow label="الاسم بالعربية" value={b.nameAr} />
            <FieldRow label="الاسم بالإنجليزية" value={b.nameEn} />
            <FieldRow label="الهاتف" value={b.phone || '—'} mono />
            <FieldRow label="العنوان" value={b.address || '—'} />
          </div>
        )}
      </SectionCard>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <SectionCard title={`الموظفون (${(data.users || []).length})`}>
          <div className="space-y-1.5">
            {(data.users || []).map((u: any) => (
              <div key={u.userId} className="flex items-center justify-between text-[12px] py-1 border-b last:border-0 border-[#DCE2E8]">
                <EntityLink type="employee" id={u.userId}>{u.name}</EntityLink>
                <span className="text-[#5A6875]">{u.roleName}</span>
              </div>
            ))}
          </div>
        </SectionCard>
        <SectionCard title={`المحافظ (${(data.wallets || []).length})`}>
          <div className="space-y-1.5">
            {(data.wallets || []).map((w: any) => (
              <div key={w.id} className="flex items-center justify-between text-[12px] py-1 border-b last:border-0 border-[#DCE2E8]">
                <EntityLink type="wallet" id={w.id}>{w.name}</EntityLink>
                <span className="tabular-nums font-semibold">{fmtMoney(w.balance)}</span>
              </div>
            ))}
          </div>
        </SectionCard>
      </div>
    </>
  );
}

/* ---------- 8. REPAIR PANEL ---------- */
function RepairPanel({ data, editing, form, setForm }: any) {
  const r = data.order;
  return (
    <>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <KpiTile label="سعر الإصلاح" value={fmtMoney(r.repairPrice)} />
        <KpiTile label="تكلفة القطع" value={fmtMoney(r.partsCost)} />
        <KpiTile label="صافي الربح" value={fmtMoney(r.profit)} tone="green" />
        <KpiTile label="المدفوع" value={fmtMoney(r.paidAmount)} />
      </div>

      <SectionCard title="بيانات أمر الصيانة" badge={<StatusBadge status={r.status} />}>
        {editing ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <InputField label="سعر الإصلاح" type="number" value={form.repairPrice} onChange={(v) => setForm({ ...form, repairPrice: v })} />
            <InputField label="موعد التسليم المتوقع" type="date" value={form.promisedAt} onChange={(v) => setForm({ ...form, promisedAt: v })} />
            <div className="sm:col-span-2">
              <InputField label="العطل المبلغ عنه" value={form.reportedFault} onChange={(v) => setForm({ ...form, reportedFault: v })} />
            </div>
            <div className="sm:col-span-2">
              <InputField label="ملاحظات الفني" value={form.techNotes} onChange={(v) => setForm({ ...form, techNotes: v })} />
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <FieldRow label="العميل" value={<EntityLink type="customer" id={r.customerId}>{r.customerName}</EntityLink>} />
            <FieldRow label="الفرع" value={<EntityLink type="branch" id={r.branchId}>{r.branchName}</EntityLink>} />
            <FieldRow label="الجهاز" value={`${r.deviceType} · ${r.deviceModel}`} />
            <FieldRow label="السيريال/IMEI" value={r.serialNumber || r.imei || '—'} mono />
            <FieldRow label="الفني" value={r.technicianName || 'غير مسند'} />
            <FieldRow label="موعد التسليم" value={r.promisedAt ? fmtDate(r.promisedAt) : '—'} />
            <div className="col-span-2 sm:col-span-3"><FieldRow label="العطل" value={r.reportedFault} /></div>
          </div>
        )}
      </SectionCard>

      {(data.parts || []).length > 0 && (
        <SectionCard title="قطع الغيار المستخدمة">
          <div className="space-y-1.5">
            {data.parts.map((pt: any) => (
              <div key={pt.id} className="flex items-center justify-between text-[12px] py-1 border-b last:border-0 border-[#DCE2E8]">
                <EntityLink type="product" id={pt.productId}>{pt.productName}</EntityLink>
                <span className="tabular-nums">× {pt.qty} ({fmtMoney(pt.unitCost)})</span>
              </div>
            ))}
          </div>
        </SectionCard>
      )}
    </>
  );
}

/* ---------- 9. PURCHASE PANEL ---------- */
function PurchasePanel({ data }: any) {
  const p = data.purchase;
  return (
    <>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <KpiTile label="الإجمالي" value={data.canViewCost ? fmtMoney(p.total) : 'مخفي'} />
        <KpiTile label="المدفوع" value={data.canViewCost ? fmtMoney(p.paidAmount) : 'مخفي'} tone="green" />
        <KpiTile label="المتبقي" value={data.canViewCost ? fmtMoney(p.remainingAmount) : 'مخفي'} tone="red" />
        <KpiTile label="الاستلام" value={p.receiveStatus} />
      </div>

      <SectionCard title="بيانات فاتورة الشراء">
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          <FieldRow label="رقم الفاتورة" value={p.purchaseNo} mono />
          <FieldRow label="المورد" value={<EntityLink type="supplier" id={p.supplierId}>{p.supplierName}</EntityLink>} />
          <FieldRow label="الفرع" value={<EntityLink type="branch" id={p.branchId}>{p.branchName}</EntityLink>} />
          <FieldRow label="المرجع" value={p.supplierInvoiceRef || '—'} mono />
          <FieldRow label="المنفذ" value={<EntityLink type="employee" id={p.userId}>{p.userName}</EntityLink>} />
          <FieldRow label="التاريخ" value={fmtDate(p.createdAt)} />
        </div>
      </SectionCard>

      <SectionCard title={`الأصناف (${(data.items || []).length})`}>
        <table className="w-full text-[12px]">
          <thead className="text-[#5A6875] border-b border-[#DCE2E8]">
            <tr>
              <th className="py-1.5 text-start">الصنف</th>
              <th className="py-1.5 text-start">المطلوب</th>
              <th className="py-1.5 text-start">المستلم</th>
              {data.canViewCost && <th className="py-1.5 text-start">التكلفة</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-[#DCE2E8]">
            {(data.items || []).map((i: any) => (
              <tr key={i.id}>
                <td className="py-1.5"><EntityLink type="product" id={i.productId}>{i.productName}</EntityLink></td>
                <td className="py-1.5 tabular-nums">{i.qty}</td>
                <td className="py-1.5 tabular-nums text-[#1E824C]">{i.receivedQty}</td>
                {data.canViewCost && <td className="py-1.5 tabular-nums">{fmtMoney(i.unitCost)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </SectionCard>

      {(data.receipts || []).length > 0 && (
        <SectionCard title={`إذون الاستلام (${data.receipts.length})`}>
          <div className="space-y-2">
            {data.receipts.map((rc: any) => (
              <div key={rc.id} className="p-2 rounded border border-[#DCE2E8] bg-[#F4F6F8]/50 text-[12px]">
                <div className="flex justify-between font-semibold">
                  <span className="font-mono">{rc.receiptNo}</span>
                  <span className="text-[#5A6875]">{fmtDateTime(rc.createdAt)}</span>
                </div>
                <div className="text-[#5A6875] mt-1">
                  المستلم: <EntityLink type="employee" id={rc.receivedById}>{rc.receivedByName}</EntityLink>
                </div>
              </div>
            ))}
          </div>
        </SectionCard>
      )}
    </>
  );
}

/* ---------- 10. CONTRACT PANEL ---------- */
function ContractPanel({ data, editing, form, setForm }: any) {
  const c = data.contract;
  return (
    <>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <KpiTile label="سعر الكاش" value={fmtMoney(c.cashPrice)} />
        <KpiTile label="المقدم" value={fmtMoney(c.downPayment)} tone="green" />
        <KpiTile label="إجمالي التقسيط" value={fmtMoney(c.totalSalePrice)} />
        <KpiTile label="القسط الشهري" value={fmtMoney(c.installmentAmount)} />
      </div>

      <SectionCard title="بيانات عقد التقسيط" badge={<StatusBadge status={c.status} />}>
        {editing ? (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <InputField label="اسم الضامن" value={form.guarantorName} onChange={(v) => setForm({ ...form, guarantorName: v })} />
            <InputField label="هاتف الضامن" value={form.guarantorPhone} onChange={(v) => setForm({ ...form, guarantorPhone: v })} />
            <InputField label="رقم قومي الضامن" value={form.guarantorNationalId} onChange={(v) => setForm({ ...form, guarantorNationalId: v })} />
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <FieldRow label="العميل" value={<EntityLink type="customer" id={c.customerId}>{c.customerName}</EntityLink>} />
            <FieldRow label="الفرع" value={<EntityLink type="branch" id={c.branchId}>{c.branchName}</EntityLink>} />
            <FieldRow label="الفاتورة المرتبطة" value={<EntityLink type="invoice" id={c.saleId}>فاتورة #{c.saleId}</EntityLink>} />
            <FieldRow label="المدة" value={`${c.durationMonths} شهر`} />
            <FieldRow label="الضامن" value={c.guarantorName || '—'} />
            <FieldRow label="هاتف الضامن" value={c.guarantorPhone || '—'} mono />
          </div>
        )}
      </SectionCard>

      <SectionCard title={`جدول الأقساط (${(data.schedule || []).length})`}>
        <div className="overflow-x-auto max-h-64 overflow-y-auto">
          <table className="w-full text-[12px]">
            <thead className="text-[#5A6875] border-b border-[#DCE2E8]">
              <tr>
                <th className="py-1.5 text-start">#</th>
                <th className="py-1.5 text-start">الاستحقاق</th>
                <th className="py-1.5 text-start">المبلغ</th>
                <th className="py-1.5 text-start">المدفوع</th>
                <th className="py-1.5 text-start">الحالة</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#DCE2E8]">
              {(data.schedule || []).map((inst: any) => (
                <tr key={inst.id}>
                  <td className="py-1.5 tabular-nums">{inst.seq}</td>
                  <td className="py-1.5 tabular-nums">{fmtDate(inst.dueDate)}</td>
                  <td className="py-1.5 tabular-nums font-semibold">{fmtMoney(inst.totalDue)}</td>
                  <td className="py-1.5 tabular-nums text-[#1E824C]">{fmtMoney(inst.paidAmount)}</td>
                  <td className="py-1.5"><StatusBadge status={inst.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </SectionCard>
    </>
  );
}
