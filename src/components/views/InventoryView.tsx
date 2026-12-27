import React, { useEffect, useState, useCallback, useMemo } from 'react';
import {
  Plus,
  Search,
  Download,
  Barcode,
  ArrowLeftRight,
  ClipboardCheck,
  CheckCircle2,
  ShieldAlert,
  FolderTree,
} from 'lucide-react';
import { api } from '@/src/lib/api';
import { formatEGP, formatCairoDate, can } from '@/src/lib/format';
import type { ErpUser, Branch, Product, ItemTreeNode, SerialUnit } from '@/src/types/erp';
import { StatusBadge, ToneBadge } from '@/src/components/ui/StatusBadge';
import { Modal } from '@/src/components/ui/Modal';
import { BarcodeLabelsPrintModal } from '@/src/components/ui/PrintViews';
import { EntityLink, useEntityInspector } from '@/src/components/ui/EntityInspectorContext';

type InvTab = 'products' | 'dead' | 'transfers' | 'counts' | 'tree' | 'serial-lookup';

export function InventoryView({
  user,
  branches,
  activeBranchId,
  notify,
}: {
  user: ErpUser;
  branches: Branch[];
  activeBranchId: number | null;
  notify: (kind: 'success' | 'error' | 'info', text: string) => void;
}) {
  const [tab, setTab] = useState<InvTab>('products');
  const [products, setProducts] = useState<Product[]>([]);
  const [canViewCost, setCanViewCost] = useState(false);
  const [treeNodes, setTreeNodes] = useState<ItemTreeNode[]>([]);
  const [searchQ, setSearchQ] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'available' | 'low' | 'out' | 'dead' | 'spare'>('all');
  const [groupFilter, setGroupFilter] = useState<number | null>(null);
  const [deadStock, setDeadStock] = useState<{ thresholdDays: number; items: Array<{ id: number; productName: string; serialNumber: string; branchName: string; daysIdle: number; costPrice?: string }> }>({ thresholdDays: 45, items: [] });
  const [transfers, setTransfers] = useState<any[]>([]);
  const [counts, setCounts] = useState<any[]>([]);
  const [serials, setSerials] = useState<SerialUnit[]>([]);
  const [recon, setRecon] = useState<{ checkedCount: number; discrepancyCount: number; discrepancies: any[] } | null>(null);

  // Modals
  const [addProdOpen, setAddProdOpen] = useState(false);
  const [addTransferOpen, setAddTransferOpen] = useState(false);
  const [addCountOpen, setAddCountOpen] = useState(false);
  const [addTreeOpen, setAddTreeOpen] = useState(false);
  const [labelsOpen, setLabelsOpen] = useState(false);
  const [lookupCode, setLookupCode] = useState('');
  const [lookupResult, setLookupResult] = useState<any>(null);

  // Forms
  const [prodForm, setProdForm] = useState({
    sku: '',
    nameAr: '',
    nameEn: '',
    itemTreeId: '',
    trackingType: 'quantity' as 'quantity' | 'serialized',
    costPrice: '',
    salePrice: '',
    minSalePrice: '',
    barcode: '',
    warrantyMonths: '0',
    isSparePart: false,
  });
  const [transferForm, setTransferForm] = useState({
    fromBranchId: String(activeBranchId ?? ''),
    toBranchId: '',
    productId: '',
    qty: '1',
    serialUnitId: '',
    notes: '',
  });
  const [countForm, setCountForm] = useState({ productId: '', countedQty: '' });
  const [treeForm, setTreeForm] = useState({ level: '3', parentId: '', nameAr: '', nameEn: '' });

  const loadProducts = useCallback(async () => {
    try {
      const [pRes, tRes, sRes] = await Promise.all([
        api.get<{ products: Product[]; canViewCost: boolean }>('/products', {
          branchId: activeBranchId,
          q: searchQ || undefined,
          groupId: groupFilter || undefined,
          status: statusFilter,
        }),
        api.get<ItemTreeNode[]>('/item-tree'),
        api.get<SerialUnit[]>('/serial-units', { branchId: activeBranchId, status: 'in_stock' }),
      ]);
      setProducts(pRes.products);
      setCanViewCost(pRes.canViewCost);
      setTreeNodes(tRes);
      setSerials(sRes);
    } catch (err) {
      notify('error', (err as Error).message);
    }
  }, [activeBranchId, searchQ, groupFilter, statusFilter, notify]);

  const loadSecondary = useCallback(async () => {
    try {
      if (tab === 'dead') {
        const res = await api.get<typeof deadStock>('/dead-stock', { branchId: activeBranchId });
        setDeadStock(res);
      } else if (tab === 'transfers') {
        setTransfers(await api.get('/transfers'));
      } else if (tab === 'counts') {
        setCounts(await api.get('/stock-counts', { branchId: activeBranchId }));
      }
    } catch (err) {
      notify('error', (err as Error).message);
    }
  }, [tab, activeBranchId, notify]);

  const { refreshKey } = useEntityInspector();

  useEffect(() => {
    loadProducts();
  }, [loadProducts, refreshKey]);

  useEffect(() => {
    loadSecondary();
  }, [loadSecondary, refreshKey]);

  const level1Groups = useMemo(() => treeNodes.filter((n) => n.level === 1), [treeNodes]);
  const level3Nodes = useMemo(() => treeNodes.filter((n) => n.level === 3), [treeNodes]);

  const handleCreateProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.post('/products', {
        ...prodForm,
        itemTreeId: Number(prodForm.itemTreeId),
        costPrice: Number(prodForm.costPrice),
        salePrice: Number(prodForm.salePrice),
        minSalePrice: Number(prodForm.minSalePrice),
        warrantyMonths: Number(prodForm.warrantyMonths),
      });
      notify('success', 'تم إضافة الصنف بنجاح.');
      setAddProdOpen(false);
      setProdForm({ sku: '', nameAr: '', nameEn: '', itemTreeId: '', trackingType: 'quantity', costPrice: '', salePrice: '', minSalePrice: '', barcode: '', warrantyMonths: '0', isSparePart: false });
      loadProducts();
    } catch (err) {
      notify('error', (err as Error).message);
    }
  };

  const handleCreateTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.post('/transfers', {
        fromBranchId: Number(transferForm.fromBranchId),
        toBranchId: Number(transferForm.toBranchId),
        notes: transferForm.notes || undefined,
        items: [
          {
            productId: Number(transferForm.productId),
            qty: Number(transferForm.qty) || 1,
            serialUnitId: transferForm.serialUnitId ? Number(transferForm.serialUnitId) : null,
          },
        ],
      });
      notify('success', 'تم تنفيذ التحويل بين الفروع بنجاح.');
      setAddTransferOpen(false);
      loadSecondary();
      loadProducts();
    } catch (err) {
      notify('error', (err as Error).message);
    }
  };

  const handleCreateCount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeBranchId) return;
    try {
      await api.post('/stock-counts', {
        branchId: activeBranchId,
        items: [{ productId: Number(countForm.productId), countedQty: Number(countForm.countedQty) }],
      });
      notify('success', 'تم إنشاء مسودة الجرد.');
      setAddCountOpen(false);
      loadSecondary();
    } catch (err) {
      notify('error', (err as Error).message);
    }
  };

  const handleApproveCount = async (id: number) => {
    try {
      await api.post(`/stock-counts/${id}/approve`);
      notify('success', 'تم اعتماد الجرد وتسوية الأرصدة تلقائياً.');
      loadSecondary();
      loadProducts();
    } catch (err) {
      notify('error', (err as Error).message);
    }
  };

  const handleAddTreeNode = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.post('/item-tree', {
        level: Number(treeForm.level),
        parentId: Number(treeForm.level) === 1 ? null : Number(treeForm.parentId),
        nameAr: treeForm.nameAr,
        nameEn: treeForm.nameEn,
      });
      notify('success', 'تمت إضافة العنصر لشجرة البنود.');
      setAddTreeOpen(false);
      setTreeForm({ level: '3', parentId: '', nameAr: '', nameEn: '' });
      loadProducts();
    } catch (err) {
      notify('error', (err as Error).message);
    }
  };

  const handleSerialLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lookupCode.trim()) return;
    try {
      const res = await api.get('/serial-lookup', { code: lookupCode.trim() });
      setLookupResult(res);
    } catch (err) {
      setLookupResult(null);
      notify('error', (err as Error).message);
    }
  };

  const handleReconcile = async () => {
    try {
      const res = await api.get<typeof recon>('/stock-reconciliation');
      setRecon(res);
      notify(res?.discrepancyCount === 0 ? 'success' : 'error', `تم فحص ${res?.checkedCount} رصيد — الفروقات: ${res?.discrepancyCount}`);
    } catch (err) {
      notify('error', (err as Error).message);
    }
  };

  const transferSelectedProd = products.find((p) => p.id === Number(transferForm.productId));

  return (
    <div className="p-4 max-w-[1400px] mx-auto space-y-3">
      {/* Single-row Header (PDF Reference Layout 2) */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-[16px] font-bold text-[#16202A]">
          المخزون <span className="text-[#5A6875] font-medium">· {products.length}</span>
        </h2>
        <div className="flex flex-wrap items-center gap-1.5">
          {user.roleKey === 'admin' && (
            <button
              type="button"
              onClick={handleReconcile}
              className="inline-flex h-8 items-center gap-1 rounded-[4px] border border-[#DCE2E8] bg-white px-2.5 text-[12px] font-semibold text-[#5A6875] hover:bg-[#FAFBFC]"
            >
              <ShieldAlert className="h-3.5 w-3.5" />
              مطابقة الرصيد
            </button>
          )}
          <button
            type="button"
            onClick={() => setLabelsOpen(true)}
            className="inline-flex h-8 items-center gap-1 rounded-[4px] border border-[#DCE2E8] bg-white px-2.5 text-[12px] font-semibold text-[#16202A] hover:bg-[#FAFBFC]"
          >
            <Barcode className="h-3.5 w-3.5" />
            ملصقات باركود
          </button>
          {can(user, 'export_reports') && (
            <button
              type="button"
              onClick={() => api.download('/exports/inventory', { format: 'xlsx', branchId: activeBranchId }, 'inventory.xlsx')}
              className="inline-flex h-8 items-center gap-1 rounded-[4px] border border-[#DCE2E8] bg-white px-2.5 text-[12px] font-semibold text-[#16202A] hover:bg-[#FAFBFC]"
            >
              <Download className="h-3.5 w-3.5" />
              Excel
            </button>
          )}
          {user.roleKey === 'admin' && (
            <button
              type="button"
              onClick={() => setAddProdOpen(true)}
              className="inline-flex h-8 items-center gap-1 rounded-[4px] bg-[#17548C] px-3 text-[12px] font-bold text-white hover:bg-[#123F69]"
            >
              <Plus className="h-3.5 w-3.5" />
              صنف جديد
            </button>
          )}
        </div>
      </div>

      {/* Main Module Tabs */}
      <div className="flex flex-wrap items-center gap-1 border-b border-[#DCE2E8] pb-2">
        {[
          { id: 'products' as InvTab, label: 'الأصناف والأرصدة' },
          { id: 'dead' as InvTab, label: 'المخزون الراكد' },
          { id: 'transfers' as InvTab, label: 'التحويلات بين الفروع' },
          { id: 'counts' as InvTab, label: 'الجرد الدوري' },
          { id: 'serial-lookup' as InvTab, label: 'بحث سيريال / IMEI' },
          { id: 'tree' as InvTab, label: 'شجرة البنود (3 مستويات)' },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`h-8 rounded-[4px] px-3 text-[12px] font-semibold transition whitespace-nowrap ${
              tab === t.id ? 'bg-[#E8F0F8] text-[#17548C]' : 'text-[#5A6875] hover:bg-white'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {recon && (
        <div className={`rounded-[6px] border px-3 py-2 text-[12px] font-semibold ${recon.discrepancyCount === 0 ? 'border-[#C6E3D3] bg-[#E7F3EC] text-[#1E6B43]' : 'border-[#F0C9C9] bg-[#FBE9E9] text-[#A32A2A]'}`}>
          نتيجة المطابقة التلقائية: تم فحص {recon.checkedCount} سجل مخزون — عدد الفروقات: {recon.discrepancyCount}
        </div>
      )}

      {tab === 'products' && (
        <div className="space-y-3">
          {/* Single-row Filter Bar */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="pointer-events-none absolute start-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#5A6875]" />
              <input
                value={searchQ}
                onChange={(e) => setSearchQ(e.target.value)}
                placeholder="بحث بالاسم، الكود، الباركود، أو IMEI..."
                className="h-9 w-full rounded-[4px] border border-[#DCE2E8] bg-white ps-9 pe-3 text-[13px] focus:border-[#17548C] focus:outline-none"
              />
            </div>
            <select
              value={groupFilter ?? ''}
              onChange={(e) => setGroupFilter(e.target.value ? Number(e.target.value) : null)}
              className="h-9 rounded-[4px] border border-[#DCE2E8] bg-white px-2.5 text-[12px] font-semibold"
            >
              <option value="">كل المجموعات</option>
              {level1Groups.map((g) => (
                <option key={g.id} value={g.id}>{g.nameAr}</option>
              ))}
            </select>
            <div className="flex items-center gap-1 overflow-x-auto">
              {[
                { id: 'all', label: 'الكل' },
                { id: 'available', label: 'متوفر' },
                { id: 'low', label: 'ناقص' },
                { id: 'out', label: 'خلص' },
                { id: 'dead', label: 'راكد' },
                { id: 'spare', label: 'قطع غيار' },
              ].map((st) => (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => setStatusFilter(st.id as any)}
                  className={`h-8 rounded-[4px] border px-2.5 text-[12px] font-semibold whitespace-nowrap ${
                    statusFilter === st.id
                      ? 'border-[#17548C] bg-[#E8F0F8] text-[#17548C]'
                      : 'border-[#DCE2E8] bg-white text-[#5A6875]'
                  }`}
                >
                  {st.label}
                </button>
              ))}
            </div>
          </div>

          {/* 6-Column Clean Table (PDF p.86 — no horizontal clutter) */}
          <div className="rounded-[8px] border border-[#DCE2E8] bg-white overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead className="border-b border-[#DCE2E8] bg-[#FAFBFC] text-[#5A6875]">
                <tr>
                  <th className="p-2.5 text-start font-semibold">الصنف</th>
                  <th className="p-2.5 text-start font-semibold">التصنيف</th>
                  <th className="p-2.5 text-center font-semibold">المتاح</th>
                  <th className="p-2.5 text-end font-semibold">سعر البيع</th>
                  {canViewCost && <th className="p-2.5 text-end font-semibold">التكلفة</th>}
                  <th className="p-2.5 text-center font-semibold">الحالة</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DCE2E8]">
                {products.length === 0 ? (
                  <tr>
                    <td colSpan={canViewCost ? 6 : 5} className="py-10 text-center text-[#5A6875]">
                      لا توجد أصناف مطابقة للبحث.
                    </td>
                  </tr>
                ) : (
                  products.map((p) => (
                    <tr key={p.id} className="h-[44px] hover:bg-[#FAFBFC]">
                      <td className="px-2.5 py-2">
                        <div className="font-bold text-[#16202A]">
                          <EntityLink type="product" id={p.id}>{p.nameAr}</EntityLink>
                        </div>
                        <div className="text-[11px] text-[#5A6875] font-mono">
                          {p.sku} · {p.trackingType === 'serialized' ? 'سيريال' : 'كمية'}
                        </div>
                      </td>
                      <td className="px-2.5 text-[12px] text-[#5A6875]">
                        {p.groupName} {p.typeName ? `/ ${p.typeName}` : ''}
                      </td>
                      <td className="px-2.5 text-center font-bold tabular-nums">{p.totalQty}</td>
                      <td className="px-2.5 text-end font-bold text-[#17548C] tabular-nums">{formatEGP(p.salePrice, false)}</td>
                      {canViewCost && (
                        <td className="px-2.5 text-end text-[#5A6875] tabular-nums">
                          {formatEGP(p.costPrice, false)}
                        </td>
                      )}
                      <td className="px-2.5 text-center">
                        <StatusBadge status={p.stockStatus} />
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'dead' && (
        <div className="rounded-[8px] border border-[#DCE2E8] bg-white overflow-x-auto">
          <div className="border-b border-[#DCE2E8] bg-[#FAFBFC] px-4 py-2.5 text-[12px] font-semibold text-[#5A6875]">
            الأجهزة المسلسلة التي تجاوزت {deadStock.thresholdDays} يوماً دون بيع
          </div>
          <table className="w-full text-[13px]">
            <thead className="border-b border-[#DCE2E8] text-[#5A6875]">
              <tr>
                <th className="p-2.5 text-start font-semibold">الصنف</th>
                <th className="p-2.5 text-center font-semibold">السيريال</th>
                <th className="p-2.5 text-center font-semibold">الفرع</th>
                <th className="p-2.5 text-center font-semibold">أيام الركود</th>
                {canViewCost && <th className="p-2.5 text-end font-semibold">التكلفة المجمدة</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#DCE2E8]">
              {deadStock.items.length === 0 ? (
                <tr><td colSpan={5} className="py-8 text-center text-[#5A6875]">لا يوجد مخزون راكد حالياً.</td></tr>
              ) : (
                deadStock.items.map((d) => (
                  <tr key={d.id} className="h-[40px]">
                    <td className="px-2.5 font-semibold">{d.productName}</td>
                    <td className="px-2.5 text-center font-mono text-[12px]">{d.serialNumber}</td>
                    <td className="px-2.5 text-center">{d.branchName}</td>
                    <td className="px-2.5 text-center"><StatusBadge status="dead" labelOverride={`${d.daysIdle} يوم`} /></td>
                    {canViewCost && <td className="px-2.5 text-end font-bold">{formatEGP(d.costPrice)}</td>}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'transfers' && (
        <div className="space-y-3">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => {
                setTransferForm((f) => ({ ...f, fromBranchId: String(activeBranchId ?? branches[0]?.id ?? ''), toBranchId: String(branches.find((b) => b.id !== activeBranchId)?.id ?? '') }));
                setAddTransferOpen(true);
              }}
              className="inline-flex h-9 items-center gap-1.5 rounded-[4px] bg-[#17548C] px-3 text-[13px] font-bold text-white"
            >
              <ArrowLeftRight className="h-4 w-4" />
              تحويل مخزون جديد
            </button>
          </div>
          <div className="rounded-[8px] border border-[#DCE2E8] bg-white overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead className="border-b border-[#DCE2E8] bg-[#FAFBFC] text-[#5A6875]">
                <tr>
                  <th className="p-2.5 text-start font-semibold">رقم التحويل</th>
                  <th className="p-2.5 text-start font-semibold">من فرع</th>
                  <th className="p-2.5 text-start font-semibold">إلى فرع</th>
                  <th className="p-2.5 text-start font-semibold">الأصناف</th>
                  <th className="p-2.5 text-center font-semibold">الحالة</th>
                  <th className="p-2.5 text-center font-semibold">التاريخ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DCE2E8]">
                {transfers.length === 0 ? (
                  <tr><td colSpan={6} className="py-8 text-center text-[#5A6875]">لا توجد تحويلات مسجلة.</td></tr>
                ) : (
                  transfers.map((tr) => (
                    <tr key={tr.id} className="h-[40px]">
                      <td className="px-2.5 font-bold text-[#17548C]">{tr.transferNo}</td>
                      <td className="px-2.5"><EntityLink type="branch" id={tr.fromBranchId}>{tr.fromBranchName}</EntityLink></td>
                      <td className="px-2.5"><EntityLink type="branch" id={tr.toBranchId}>{tr.toBranchName}</EntityLink></td>
                      <td className="px-2.5 text-[12px]">{tr.items?.map((i: any) => `${i.productName} (${Number(i.qty)})`).join(' · ')}</td>
                      <td className="px-2.5 text-center"><ToneBadge tone={tr.status === 'completed' ? 'success' : 'danger'}>{tr.status === 'completed' ? 'مكتمل' : 'ملغي'}</ToneBadge></td>
                      <td className="px-2.5 text-center text-[12px] text-[#5A6875]">{formatCairoDate(tr.createdAt)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'counts' && (
        <div className="space-y-3">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setAddCountOpen(true)}
              className="inline-flex h-9 items-center gap-1.5 rounded-[4px] bg-[#17548C] px-3 text-[13px] font-bold text-white"
            >
              <ClipboardCheck className="h-4 w-4" />
              جلسة جرد جديدة
            </button>
          </div>
          <div className="space-y-2.5">
            {counts.length === 0 ? (
              <div className="rounded-[8px] border border-[#DCE2E8] bg-white py-10 text-center text-[#5A6875]">لا توجد جلسات جرد.</div>
            ) : (
              counts.map((sc) => (
                <div key={sc.id} className="rounded-[8px] border border-[#DCE2E8] bg-white p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                    <div>
                      <span className="font-bold text-[#17548C]">{sc.countNo}</span>
                      <span className="mx-2 text-[#C3CCD4]">·</span>
                      <span className="text-[12px] text-[#5A6875]">{sc.branchName} · {sc.countedByName}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <ToneBadge tone={sc.status === 'approved' ? 'success' : 'warn'}>
                        {sc.status === 'approved' ? 'معتمد' : 'مسودة'}
                      </ToneBadge>
                      {sc.status === 'draft' && can(user, 'adjust_stock') && (
                        <button
                          type="button"
                          onClick={() => handleApproveCount(sc.id)}
                          className="inline-flex h-7 items-center gap-1 rounded-[4px] bg-[#1E6B43] px-2.5 text-[11px] font-bold text-white"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          اعتماد وتسوية
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="text-[12px] space-y-1">
                    {sc.items?.map((it: any) => (
                      <div key={it.id} className="flex justify-between border-t border-[#DCE2E8] pt-1">
                        <span>{it.productName}</span>
                        <span>مسجّل: {Number(it.recordedQty)} · فعلي: {Number(it.countedQty)} · فرق: <strong className={Number(it.difference) === 0 ? 'text-[#1E6B43]' : 'text-[#A32A2A]'}>{Number(it.difference)}</strong></span>
                      </div>
                    ))}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {tab === 'serial-lookup' && (
        <div className="space-y-3">
          <form onSubmit={handleSerialLookup} className="flex items-center gap-2 max-w-xl">
            <input
              value={lookupCode}
              onChange={(e) => setLookupCode(e.target.value)}
              placeholder="أدخل السيريال أو رقم الـ IMEI لتتبع تاريخ الجهاز..."
              className="h-10 flex-1 rounded-[4px] border border-[#DCE2E8] bg-white px-3 text-[13px] font-mono"
            />
            <button type="submit" className="h-10 rounded-[4px] bg-[#17548C] px-4 text-[13px] font-bold text-white">
              بحث
            </button>
          </form>
          {lookupResult && (
            <div className="rounded-[8px] border border-[#DCE2E8] bg-white p-4 space-y-3 text-[13px]">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DCE2E8] pb-2">
                <div>
                  <div className="text-[15px] font-bold">
                    <EntityLink type="product" id={lookupResult.product?.id}>{lookupResult.product?.nameAr}</EntityLink>
                  </div>
                  <div className="font-mono text-[12px] text-[#5A6875]">SN: {lookupResult.unit.serialNumber} · IMEI: {lookupResult.unit.imei || '—'}</div>
                </div>
                <ToneBadge tone={lookupResult.unit.status === 'in_stock' ? 'success' : 'brand'}>{lookupResult.unit.status}</ToneBadge>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-[12px]">
                <div><span className="text-[#5A6875] block">الفرع الحالي</span><strong><EntityLink type="branch" id={lookupResult.branch?.id}>{lookupResult.branch?.nameAr}</EntityLink></strong></div>
                <div><span className="text-[#5A6875] block">المصدر</span><strong>{lookupResult.unit.acquisitionType === 'customer' ? 'مستعمل من عميل' : 'مورد'}</strong></div>
                <div><span className="text-[#5A6875] block">المورد</span><strong>{lookupResult.supplier?.id ? <EntityLink type="supplier" id={lookupResult.supplier.id}>{lookupResult.supplier.name}</EntityLink> : '—'}</strong></div>
                <div><span className="text-[#5A6875] block">العميل المشتري</span><strong>{lookupResult.customer?.id ? <EntityLink type="customer" id={lookupResult.customer.id}>{lookupResult.customer.name}</EntityLink> : '—'}</strong></div>
              </div>
              <div>
                <div className="font-bold text-[12px] mb-1">سجل الحركات ({lookupResult.movements?.length || 0})</div>
                <div className="space-y-1 text-[12px]">
                  {(lookupResult.movements || []).map((m: any) => (
                    <div key={m.id} className="flex justify-between rounded-[4px] bg-[#FAFBFC] px-2.5 py-1.5 border border-[#DCE2E8]">
                      <span>{m.reason} — {m.direction === 'in' ? 'وارد' : 'صادر'} ({m.note || ''})</span>
                      <span className="text-[#5A6875]">{formatCairoDate(m.createdAt)}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {tab === 'tree' && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <p className="text-[12px] text-[#5A6875]">شجرة البنود الثلاثية: مجموعة الصنف ← نوع الصنف ← اسم الصنف (تُربط الأصناف بالمستوى 3 فقط)</p>
            {user.roleKey === 'admin' && (
              <button
                type="button"
                onClick={() => setAddTreeOpen(true)}
                className="inline-flex h-8 items-center gap-1 rounded-[4px] bg-[#17548C] px-3 text-[12px] font-bold text-white"
              >
                <FolderTree className="h-3.5 w-3.5" />
                إضافة عقدة
              </button>
            )}
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {[1, 2, 3].map((lvl) => (
              <div key={lvl} className="rounded-[8px] border border-[#DCE2E8] bg-white p-3">
                <div className="mb-2 border-b border-[#DCE2E8] pb-1.5 text-[13px] font-bold text-[#17548C]">
                  {lvl === 1 ? 'المستوى 1: مجموعة الصنف' : lvl === 2 ? 'المستوى 2: نوع الصنف' : 'المستوى 3: اسم الصنف'}
                </div>
                <div className="space-y-1 max-h-[360px] overflow-y-auto text-[12px]">
                  {treeNodes
                    .filter((n) => n.level === lvl)
                    .map((n) => (
                      <div key={n.id} className="flex justify-between rounded-[4px] bg-[#FAFBFC] px-2.5 py-1.5 border border-[#DCE2E8]">
                        <span className="font-semibold">{n.nameAr}</span>
                        <span className="text-[#5A6875]">{n.nameEn}</span>
                      </div>
                    ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Add Product Modal */}
      <Modal open={addProdOpen} onClose={() => setAddProdOpen(false)} title="إضافة صنف جديد (على المستوى 3 فقط)" size="md">
        <form onSubmit={handleCreateProduct} className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[13px]">
          <div>
            <label className="mb-1 block text-[12px] font-semibold">كود SKU</label>
            <input required value={prodForm.sku} onChange={(e) => setProdForm({ ...prodForm, sku: e.target.value })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-2.5" />
          </div>
          <div>
            <label className="mb-1 block text-[12px] font-semibold">العقدة في الشجرة (المستوى 3)</label>
            <select required value={prodForm.itemTreeId} onChange={(e) => setProdForm({ ...prodForm, itemTreeId: e.target.value })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-2">
              <option value="">اختر...</option>
              {level3Nodes.map((n) => <option key={n.id} value={n.id}>{n.nameAr}</option>)}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[12px] font-semibold">الاسم بالعربية</label>
            <input required value={prodForm.nameAr} onChange={(e) => setProdForm({ ...prodForm, nameAr: e.target.value })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-2.5" />
          </div>
          <div>
            <label className="mb-1 block text-[12px] font-semibold">الاسم بالإنجليزية</label>
            <input required value={prodForm.nameEn} onChange={(e) => setProdForm({ ...prodForm, nameEn: e.target.value })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-2.5" />
          </div>
          <div>
            <label className="mb-1 block text-[12px] font-semibold">نوع التتبع</label>
            <select value={prodForm.trackingType} onChange={(e) => setProdForm({ ...prodForm, trackingType: e.target.value as any })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-2">
              <option value="quantity">بالكمية</option>
              <option value="serialized">بالسيريال / IMEI</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[12px] font-semibold">الباركود (اختياري)</label>
            <input value={prodForm.barcode} onChange={(e) => setProdForm({ ...prodForm, barcode: e.target.value })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-2.5" />
          </div>
          <div>
            <label className="mb-1 block text-[12px] font-semibold">سعر التكلفة</label>
            <input required type="number" step="0.01" value={prodForm.costPrice} onChange={(e) => setProdForm({ ...prodForm, costPrice: e.target.value })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-2.5" />
          </div>
          <div>
            <label className="mb-1 block text-[12px] font-semibold">سعر البيع</label>
            <input required type="number" step="0.01" value={prodForm.salePrice} onChange={(e) => setProdForm({ ...prodForm, salePrice: e.target.value })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-2.5" />
          </div>
          <div>
            <label className="mb-1 block text-[12px] font-semibold">الحد الأدنى للبيع</label>
            <input required type="number" step="0.01" value={prodForm.minSalePrice} onChange={(e) => setProdForm({ ...prodForm, minSalePrice: e.target.value })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-2.5" />
          </div>
          <div>
            <label className="mb-1 block text-[12px] font-semibold">مدة الضمان (أشهر)</label>
            <input type="number" value={prodForm.warrantyMonths} onChange={(e) => setProdForm({ ...prodForm, warrantyMonths: e.target.value })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-2.5" />
          </div>
          <label className="sm:col-span-2 flex items-center gap-2 text-[12px] font-semibold">
            <input type="checkbox" checked={prodForm.isSparePart} onChange={(e) => setProdForm({ ...prodForm, isSparePart: e.target.checked })} />
            قطعة غيار صيانة
          </label>
          <button type="submit" className="sm:col-span-2 h-10 rounded-[4px] bg-[#17548C] font-bold text-white">حفظ الصنف</button>
        </form>
      </Modal>

      {/* Transfer Modal */}
      <Modal open={addTransferOpen} onClose={() => setAddTransferOpen(false)} title="تحويل مخزون بين الفروع" size="sm">
        <form onSubmit={handleCreateTransfer} className="space-y-3 text-[13px]">
          <div>
            <label className="mb-1 block text-[12px] font-semibold">من فرع</label>
            <select value={transferForm.fromBranchId} onChange={(e) => setTransferForm({ ...transferForm, fromBranchId: e.target.value })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-2">
              {branches.map((b) => <option key={b.id} value={b.id}>{b.nameAr}</option>)}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[12px] font-semibold">إلى فرع</label>
            <select value={transferForm.toBranchId} onChange={(e) => setTransferForm({ ...transferForm, toBranchId: e.target.value })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-2">
              {branches.map((b) => <option key={b.id} value={b.id}>{b.nameAr}</option>)}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[12px] font-semibold">الصنف</label>
            <select required value={transferForm.productId} onChange={(e) => setTransferForm({ ...transferForm, productId: e.target.value, serialUnitId: '' })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-2">
              <option value="">اختر صنف...</option>
              {products.map((p) => <option key={p.id} value={p.id}>{p.nameAr}</option>)}
            </select>
          </div>
          {transferSelectedProd?.trackingType === 'serialized' ? (
            <div>
              <label className="mb-1 block text-[12px] font-semibold">الوحدة المسلسلة</label>
              <select required value={transferForm.serialUnitId} onChange={(e) => setTransferForm({ ...transferForm, serialUnitId: e.target.value })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-2">
                <option value="">اختر سيريال...</option>
                {serials.filter((s) => s.productId === transferSelectedProd.id).map((s) => (
                  <option key={s.id} value={s.id}>{s.serialNumber}</option>
                ))}
              </select>
            </div>
          ) : (
            <div>
              <label className="mb-1 block text-[12px] font-semibold">الكمية</label>
              <input type="number" min="1" value={transferForm.qty} onChange={(e) => setTransferForm({ ...transferForm, qty: e.target.value })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-2.5" />
            </div>
          )}
          <button type="submit" className="h-9 w-full rounded-[4px] bg-[#17548C] font-bold text-white">تنفيذ التحويل</button>
        </form>
      </Modal>

      {/* Stock Count Modal */}
      <Modal open={addCountOpen} onClose={() => setAddCountOpen(false)} title="تسجيل جرد صنف (مسودة)" size="sm">
        <form onSubmit={handleCreateCount} className="space-y-3 text-[13px]">
          <div>
            <label className="mb-1 block text-[12px] font-semibold">الصنف (كمي)</label>
            <select required value={countForm.productId} onChange={(e) => setCountForm({ ...countForm, productId: e.target.value })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-2">
              <option value="">اختر...</option>
              {products.filter((p) => p.trackingType === 'quantity').map((p) => <option key={p.id} value={p.id}>{p.nameAr}</option>)}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[12px] font-semibold">الكمية الفعلية المعدودة</label>
            <input required type="number" min="0" value={countForm.countedQty} onChange={(e) => setCountForm({ ...countForm, countedQty: e.target.value })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-2.5" />
          </div>
          <button type="submit" className="h-9 w-full rounded-[4px] bg-[#17548C] font-bold text-white">حفظ مسودة الجرد</button>
        </form>
      </Modal>

      {/* Add Tree Node Modal */}
      <Modal open={addTreeOpen} onClose={() => setAddTreeOpen(false)} title="إضافة عنصر في شجرة البنود" size="sm">
        <form onSubmit={handleAddTreeNode} className="space-y-3 text-[13px]">
          <div>
            <label className="mb-1 block text-[12px] font-semibold">المستوى</label>
            <select value={treeForm.level} onChange={(e) => setTreeForm({ ...treeForm, level: e.target.value, parentId: '' })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-2">
              <option value="1">1 — مجموعة الصنف</option>
              <option value="2">2 — نوع الصنف</option>
              <option value="3">3 — اسم الصنف</option>
            </select>
          </div>
          {Number(treeForm.level) > 1 && (
            <div>
              <label className="mb-1 block text-[12px] font-semibold">العنصر الأب</label>
              <select required value={treeForm.parentId} onChange={(e) => setTreeForm({ ...treeForm, parentId: e.target.value })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-2">
                <option value="">اختر...</option>
                {treeNodes.filter((n) => n.level === Number(treeForm.level) - 1).map((n) => (
                  <option key={n.id} value={n.id}>{n.nameAr}</option>
                ))}
              </select>
            </div>
          )}
          <div>
            <label className="mb-1 block text-[12px] font-semibold">الاسم بالعربية</label>
            <input required value={treeForm.nameAr} onChange={(e) => setTreeForm({ ...treeForm, nameAr: e.target.value })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-2.5" />
          </div>
          <div>
            <label className="mb-1 block text-[12px] font-semibold">الاسم بالإنجليزية</label>
            <input required value={treeForm.nameEn} onChange={(e) => setTreeForm({ ...treeForm, nameEn: e.target.value })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-2.5" />
          </div>
          <button type="submit" className="h-9 w-full rounded-[4px] bg-[#17548C] font-bold text-white">حفظ</button>
        </form>
      </Modal>

      <BarcodeLabelsPrintModal open={labelsOpen} onClose={() => setLabelsOpen(false)} products={products.slice(0, 12)} />
    </div>
  );
}
