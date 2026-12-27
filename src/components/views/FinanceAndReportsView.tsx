import React, { useEffect, useState, useCallback } from 'react';
import { Download, Plus, CheckCircle2 } from 'lucide-react';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid } from 'recharts';
import { api } from '@/src/lib/api';
import { formatEGP, formatCairoDate, can, todayCairoISO } from '@/src/lib/format';
import type { ErpUser, ItemTreeNode } from '@/src/types/erp';
import { Modal } from '@/src/components/ui/Modal';
import { ToneBadge } from '@/src/components/ui/StatusBadge';
import { EntityLink, useEntityInspector } from '@/src/components/ui/EntityInspectorContext';

export function FinanceAndReportsView({
  user,
  activeBranchId,
  notify,
}: {
  user: ErpUser;
  activeBranchId: number | null;
  notify: (kind: 'success' | 'error' | 'info', text: string) => void;
}) {
  const [tab, setTab] = useState<'reports' | 'expenses' | 'income' | 'commissions' | 'partners'>('reports');
  const [summary, setSummary] = useState<any>(null);
  const [categories, setCategories] = useState<any[]>([]);
  const [expenses, setExpenses] = useState<any[]>([]);
  const [income, setIncome] = useState<any[]>([]);
  const [commRules, setCommRules] = useState<any[]>([]);
  const [treeNodes, setTreeNodes] = useState<ItemTreeNode[]>([]);
  const [partners, setPartners] = useState<any[]>([]);

  const [expOpen, setExpOpen] = useState(false);
  const [expForm, setExpForm] = useState({ categoryId: '', amount: '', status: 'paid', notes: '' });
  const [incOpen, setIncOpen] = useState(false);
  const [incForm, setIncForm] = useState({ categoryId: '', amount: '', notes: '' });
  const [commOpen, setCommOpen] = useState(false);
  const [commForm, setCommForm] = useState({ itemTreeId: '', percent: '2', effectiveFrom: todayCairoISO() });
  const [catOpen, setCatOpen] = useState(false);
  const [catForm, setCatForm] = useState({ name: '', type: 'expense' as 'expense' | 'income' });

  const load = useCallback(async () => {
    try {
      const [sum, cats, exps, incs, cr, tn] = await Promise.all([
        api.get('/reports/summary', { branchId: activeBranchId }),
        api.get('/expense-categories'),
        api.get('/expenses', { branchId: activeBranchId }),
        api.get('/other-income', { branchId: activeBranchId }),
        api.get('/commission-rules'),
        api.get<ItemTreeNode[]>('/item-tree'),
      ]);
      setSummary(sum);
      setCategories(cats);
      setExpenses(exps);
      setIncome(incs);
      setCommRules(cr);
      setTreeNodes(tn);
      if (user.roleKey === 'admin') {
        setPartners(await api.get('/partners'));
      }
    } catch (err) {
      notify('error', (err as Error).message);
    }
  }, [activeBranchId, user.roleKey, notify]);

  const { refreshKey } = useEntityInspector();

  useEffect(() => {
    load();
  }, [load, refreshKey]);

  const handleAddCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.post('/expense-categories', catForm);
      notify('success', 'تم إضافة البند المالي بنجاح.');
      setCatForm({ name: '', type: 'expense' });
      load();
    } catch (err) {
      notify('error', (err as Error).message);
    }
  };

  const handleToggleCategory = async (cat: any) => {
    try {
      await api.patch(`/expense-categories/${cat.id}`, { active: !cat.active });
      notify('success', cat.active ? 'تم تعطيل البند.' : 'تم تفعيل البند.');
      load();
    } catch (err) {
      notify('error', (err as Error).message);
    }
  };

  const handleAddExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeBranchId) return;
    try {
      await api.post('/expenses', {
        branchId: activeBranchId,
        categoryId: Number(expForm.categoryId),
        amount: Number(expForm.amount),
        status: expForm.status,
        notes: expForm.notes || undefined,
      });
      notify('success', 'تم تسجيل المصروف.');
      setExpOpen(false);
      setExpForm({ categoryId: '', amount: '', status: 'paid', notes: '' });
      load();
    } catch (err) {
      notify('error', (err as Error).message);
    }
  };

  const handlePayExpense = async (id: number) => {
    try {
      await api.post(`/expenses/${id}/pay`);
      notify('success', 'تم سداد المصروف المستحق من درج الكاش.');
      load();
    } catch (err) {
      notify('error', (err as Error).message);
    }
  };

  const handleAddIncome = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeBranchId) return;
    try {
      await api.post('/other-income', {
        branchId: activeBranchId,
        categoryId: Number(incForm.categoryId),
        amount: Number(incForm.amount),
        notes: incForm.notes || undefined,
      });
      notify('success', 'تم تسجيل الإيراد الإضافي.');
      setIncOpen(false);
      setIncForm({ categoryId: '', amount: '', notes: '' });
      load();
    } catch (err) {
      notify('error', (err as Error).message);
    }
  };

  const handleAddCommission = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.post('/commission-rules', {
        itemTreeId: Number(commForm.itemTreeId),
        percent: Number(commForm.percent),
        effectiveFrom: commForm.effectiveFrom,
      });
      notify('success', 'تم حفظ قاعدة العمولة.');
      setCommOpen(false);
      load();
    } catch (err) {
      notify('error', (err as Error).message);
    }
  };

  const expenseCats = categories.filter((c) => c.type === 'expense');
  const incomeCats = categories.filter((c) => c.type === 'income');

  return (
    <div className="p-4 max-w-[1400px] mx-auto space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: 'reports', label: 'التقارير وصافي الربح' },
            { id: 'expenses', label: 'المصروفات' },
            { id: 'income', label: 'إيرادات أخرى' },
            { id: 'commissions', label: 'العمولات' },
            ...(user.roleKey === 'admin' ? [{ id: 'partners', label: 'الشركاء والتسويات' }] : []),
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

        {can(user, 'export_reports') && (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => api.download('/exports/accountant', { format: 'xlsx', branchId: activeBranchId }, 'accountant-sales.xlsx')}
              className="inline-flex h-8 items-center gap-1 rounded-[4px] border border-[#DCE2E8] bg-white px-2.5 text-[12px] font-semibold"
            >
              <Download className="h-3.5 w-3.5" /> مبيعات Excel
            </button>
            <button
              type="button"
              onClick={() => api.download('/exports/profit', { format: 'csv', branchId: activeBranchId }, 'profit.csv')}
              className="inline-flex h-8 items-center gap-1 rounded-[4px] border border-[#DCE2E8] bg-white px-2.5 text-[12px] font-semibold"
            >
              <Download className="h-3.5 w-3.5" /> أرباح CSV
            </button>
          </div>
        )}
      </div>

      {tab === 'reports' && summary && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-[8px] border border-[#DCE2E8] bg-white p-4">
              <div className="text-[12px] text-[#5A6875]">إيراد المبيعات</div>
              <div className="text-[18px] font-bold tabular-nums">{formatEGP(summary.profit?.salesRevenue)}</div>
            </div>
            <div className="rounded-[8px] border border-[#DCE2E8] bg-white p-4">
              <div className="text-[12px] text-[#5A6875]">إيراد الصيانة</div>
              <div className="text-[18px] font-bold tabular-nums">{formatEGP(summary.profit?.repairRevenue)}</div>
            </div>
            <div className="rounded-[8px] border border-[#DCE2E8] bg-white p-4">
              <div className="text-[12px] text-[#5A6875]">تكلفة البضاعة + قطع الغيار</div>
              <div className="text-[18px] font-bold tabular-nums">
                {formatEGP(Number(summary.profit?.cogs || 0) + Number(summary.profit?.repairPartsCost || 0))}
              </div>
            </div>
            <div className="rounded-[8px] border border-[#DCE2E8] bg-white p-4">
              <div className="text-[12px] text-[#5A6875]">صافي الربح (profit_service)</div>
              <div className={`text-[18px] font-bold tabular-nums ${Number(summary.profit?.netProfit || 0) >= 0 ? 'text-[#1E6B43]' : 'text-[#A32A2A]'}`}>
                {formatEGP(summary.profit?.netProfit)}
              </div>
            </div>
          </div>

          {summary.branchComparison?.length > 0 && (
            <div className="rounded-[8px] border border-[#DCE2E8] bg-white p-4">
              <h3 className="mb-3 text-[14px] font-bold">مقارنة أرباح ومبيعات الفروع</h3>
              <div className="h-[260px]" dir="ltr">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={summary.branchComparison.map((b: any) => ({
                      name: b.branchName,
                      مبيعات: Number(b.salesRevenue),
                      مصروفات: Number(b.expensesTotal),
                      'صافي الربح': Number(b.netProfit),
                    }))}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#DCE2E8" vertical={false} />
                    <XAxis dataKey="name" tick={{ fontSize: 12 }} />
                    <YAxis tick={{ fontSize: 11 }} />
                    <Tooltip formatter={(v: unknown) => formatEGP(Number(v))} />
                    <Bar dataKey="مبيعات" fill="#17548C" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="مصروفات" fill="#A32A2A" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="صافي الربح" fill="#1E6B43" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}
        </div>
      )}

      {tab === 'expenses' && (
        <div className="space-y-3">
          {can(user, 'move_money') && (
            <div className="flex justify-end gap-2">
              {user.roleKey === 'admin' && (
                <button type="button" onClick={() => setCatOpen(true)} className="inline-flex h-8 items-center gap-1 rounded-[4px] border border-[#DCE2E8] bg-white px-3 text-[12px] font-semibold text-[#17548C] hover:bg-[#E8F0F8] cursor-pointer">
                  إدارة البنود
                </button>
              )}
              <button type="button" onClick={() => setExpOpen(true)} className="inline-flex h-8 items-center gap-1 rounded-[4px] bg-[#17548C] px-3 text-[12px] font-bold text-white">
                <Plus className="h-3.5 w-3.5" /> تسجيل مصروف
              </button>
            </div>
          )}
          <div className="rounded-[8px] border border-[#DCE2E8] bg-white overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead className="border-b border-[#DCE2E8] bg-[#FAFBFC] text-[#5A6875]">
                <tr>
                  <th className="p-2.5 text-start font-semibold">البند</th>
                  <th className="p-2.5 text-start font-semibold">ملاحظات</th>
                  <th className="p-2.5 text-end font-semibold">المبلغ</th>
                  <th className="p-2.5 text-center font-semibold">الحالة</th>
                  <th className="p-2.5 text-center font-semibold">التاريخ</th>
                  <th className="p-2.5 text-end font-semibold">إجراء</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DCE2E8]">
                {expenses.length === 0 ? (
                  <tr><td colSpan={6} className="py-8 text-center text-[#5A6875]">لا توجد مصروفات.</td></tr>
                ) : (
                  expenses.map((ex) => (
                    <tr key={ex.id} className="h-[40px]">
                      <td className="px-2.5 font-bold">{ex.categoryName}</td>
                      <td className="px-2.5 text-[12px] text-[#5A6875]">{ex.notes || '—'}</td>
                      <td className="px-2.5 text-end font-bold">{formatEGP(ex.amount)}</td>
                      <td className="px-2.5 text-center">
                        <ToneBadge tone={ex.status === 'paid' ? 'success' : 'warn'}>
                          {ex.status === 'paid' ? 'مدفوع' : 'مستحق'}
                        </ToneBadge>
                      </td>
                      <td className="px-2.5 text-center text-[12px]">{formatCairoDate(ex.createdAt)}</td>
                      <td className="px-2.5 text-end">
                        {ex.status === 'unpaid' && can(user, 'move_money') && (
                          <button
                            type="button"
                            onClick={() => handlePayExpense(ex.id)}
                            className="inline-flex h-7 items-center gap-1 rounded-[4px] bg-[#1E6B43] px-2 text-[11px] font-bold text-white"
                          >
                            <CheckCircle2 className="h-3 w-3" /> سداد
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

      {tab === 'income' && (
        <div className="space-y-3">
          {can(user, 'move_money') && (
            <div className="flex justify-end">
              <button type="button" onClick={() => setIncOpen(true)} className="inline-flex h-8 items-center gap-1 rounded-[4px] bg-[#17548C] px-3 text-[12px] font-bold text-white">
                <Plus className="h-3.5 w-3.5" /> تسجيل إيراد آخر
              </button>
            </div>
          )}
          <div className="rounded-[8px] border border-[#DCE2E8] bg-white overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead className="border-b border-[#DCE2E8] bg-[#FAFBFC] text-[#5A6875]">
                <tr>
                  <th className="p-2.5 text-start font-semibold">البند</th>
                  <th className="p-2.5 text-start font-semibold">الفرع</th>
                  <th className="p-2.5 text-start font-semibold">ملاحظات</th>
                  <th className="p-2.5 text-end font-semibold">المبلغ</th>
                  <th className="p-2.5 text-center font-semibold">التاريخ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DCE2E8]">
                {income.length === 0 ? (
                  <tr><td colSpan={5} className="py-8 text-center text-[#5A6875]">لا توجد إيرادات إضافية.</td></tr>
                ) : (
                  income.map((ic) => (
                    <tr key={ic.id} className="h-[40px]">
                      <td className="px-2.5 font-bold">{ic.categoryName}</td>
                      <td className="px-2.5"><EntityLink type="branch" id={ic.branchId}>{ic.branchName}</EntityLink></td>
                      <td className="px-2.5 text-[12px] text-[#5A6875]">{ic.notes || '—'}</td>
                      <td className="px-2.5 text-end font-bold text-[#1E6B43]">{formatEGP(ic.amount)}</td>
                      <td className="px-2.5 text-center text-[12px]">{formatCairoDate(ic.createdAt)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'commissions' && (
        <div className="space-y-3">
          {user.roleKey === 'admin' && (
            <div className="flex justify-end">
              <button type="button" onClick={() => setCommOpen(true)} className="inline-flex h-8 items-center gap-1 rounded-[4px] bg-[#17548C] px-3 text-[12px] font-bold text-white">
                <Plus className="h-3.5 w-3.5" /> قاعدة عمولة جديدة
              </button>
            </div>
          )}
          <div className="rounded-[8px] border border-[#DCE2E8] bg-white overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead className="border-b border-[#DCE2E8] bg-[#FAFBFC] text-[#5A6875]">
                <tr>
                  <th className="p-2.5 text-start font-semibold">البند في الشجرة</th>
                  <th className="p-2.5 text-center font-semibold">المستوى</th>
                  <th className="p-2.5 text-center font-semibold">الموظف</th>
                  <th className="p-2.5 text-center font-semibold">النسبة</th>
                  <th className="p-2.5 text-center font-semibold">سارية من</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DCE2E8]">
                {commRules.map((cr) => (
                  <tr key={cr.id} className="h-[40px]">
                    <td className="px-2.5 font-bold">{cr.nodeName}</td>
                    <td className="px-2.5 text-center">L{cr.level}</td>
                    <td className="px-2.5 text-center">{cr.employeeName || 'عام للجميع'}</td>
                    <td className="px-2.5 text-center font-bold text-[#17548C]">{Number(cr.percent)}%</td>
                    <td className="px-2.5 text-center font-mono text-[12px]">{cr.effectiveFrom}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'partners' && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {partners.map((p) => (
            <div key={p.id} className="rounded-[8px] border border-[#DCE2E8] bg-white p-4 space-y-2 text-[13px]">
              <div className="text-[15px] font-bold text-[#16202A]">{p.name}</div>
              <div className="text-[12px] text-[#5A6875]">الموبايل: {p.phone || '—'}</div>
              <div className="flex justify-between"><span>المستحق من صافي الربح:</span><strong>{formatEGP(p.earnedAmount)}</strong></div>
              <div className="flex justify-between"><span>المدفوع:</span><strong>{formatEGP(p.paidAmount)}</strong></div>
              <div className="flex justify-between border-t border-[#DCE2E8] pt-1.5"><span>المتبقي:</span><strong className="text-[#17548C]">{formatEGP(p.remainingAmount)}</strong></div>
            </div>
          ))}
        </div>
      )}

      {/* Modals */}
      <Modal open={expOpen} onClose={() => setExpOpen(false)} title="تسجيل مصروف" size="sm">
        <form onSubmit={handleAddExpense} className="space-y-3 text-[13px]">
          <select required value={expForm.categoryId} onChange={(e) => setExpForm({ ...expForm, categoryId: e.target.value })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-2">
            <option value="">اختر بند المصروف...</option>
            {expenseCats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <input required type="number" step="0.01" placeholder="المبلغ" value={expForm.amount} onChange={(e) => setExpForm({ ...expForm, amount: e.target.value })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-3 font-bold" />
          <select value={expForm.status} onChange={(e) => setExpForm({ ...expForm, status: e.target.value })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-2">
            <option value="paid">مدفوع فوراً (يُخصم من درج الكاش)</option>
            <option value="unpaid">مستحق غير مدفوع</option>
          </select>
          <input placeholder="ملاحظات" value={expForm.notes} onChange={(e) => setExpForm({ ...expForm, notes: e.target.value })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-3" />
          <button type="submit" className="h-9 w-full rounded-[4px] bg-[#17548C] font-bold text-white">حفظ المصروف</button>
        </form>
      </Modal>

      <Modal open={incOpen} onClose={() => setIncOpen(false)} title="تسجيل إيراد إضافي" size="sm">
        <form onSubmit={handleAddIncome} className="space-y-3 text-[13px]">
          <select required value={incForm.categoryId} onChange={(e) => setIncForm({ ...incForm, categoryId: e.target.value })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-2">
            <option value="">اختر بند الإيراد...</option>
            {incomeCats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <input required type="number" step="0.01" placeholder="المبلغ" value={incForm.amount} onChange={(e) => setIncForm({ ...incForm, amount: e.target.value })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-3 font-bold" />
          <input placeholder="ملاحظات" value={incForm.notes} onChange={(e) => setIncForm({ ...incForm, notes: e.target.value })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-3" />
          <button type="submit" className="h-9 w-full rounded-[4px] bg-[#1E6B43] font-bold text-white">حفظ الإيراد</button>
        </form>
      </Modal>

      <Modal open={commOpen} onClose={() => setCommOpen(false)} title="إضافة قاعدة عمولة" size="sm">
        <form onSubmit={handleAddCommission} className="space-y-3 text-[13px]">
          <select required value={commForm.itemTreeId} onChange={(e) => setCommForm({ ...commForm, itemTreeId: e.target.value })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-2">
            <option value="">اختر بنداً من الشجرة...</option>
            {treeNodes.map((n) => <option key={n.id} value={n.id}>L{n.level} — {n.nameAr}</option>)}
          </select>
          <input required type="number" step="0.1" placeholder="نسبة العمولة %" value={commForm.percent} onChange={(e) => setCommForm({ ...commForm, percent: e.target.value })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-3 font-bold" />
          <input required type="date" value={commForm.effectiveFrom} onChange={(e) => setCommForm({ ...commForm, effectiveFrom: e.target.value })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-3" />
          <button type="submit" className="h-9 w-full rounded-[4px] bg-[#17548C] font-bold text-white">حفظ القاعدة</button>
        </form>
      </Modal>

      <Modal open={catOpen} onClose={() => setCatOpen(false)} title="إدارة بنود المصروفات والإيرادات" size="md">
        <div className="space-y-4 text-[13px]">
          <form onSubmit={handleAddCategory} className="flex flex-wrap gap-2">
            <input required placeholder="اسم البند الجديد..." value={catForm.name} onChange={(e) => setCatForm({ ...catForm, name: e.target.value })} className="h-9 flex-1 min-w-[160px] rounded-[4px] border border-[#DCE2E8] px-3" />
            <select value={catForm.type} onChange={(e) => setCatForm({ ...catForm, type: e.target.value as 'expense' | 'income' })} className="h-9 rounded-[4px] border border-[#DCE2E8] px-2">
              <option value="expense">مصروف</option>
              <option value="income">إيراد</option>
            </select>
            <button type="submit" className="h-9 rounded-[4px] bg-[#17548C] px-4 font-bold text-white">إضافة</button>
          </form>
          <div className="divide-y divide-[#DCE2E8] border border-[#DCE2E8] rounded-[6px] max-h-72 overflow-y-auto">
            {categories.map((c) => (
              <div key={c.id} className="flex items-center justify-between px-3 py-2">
                <div className="flex items-center gap-2">
                  <span className="font-semibold">{c.name}</span>
                  <ToneBadge tone={c.type === 'expense' ? 'warn' : 'success'}>
                    {c.type === 'expense' ? 'مصروف' : 'إيراد'}
                  </ToneBadge>
                </div>
                <button
                  type="button"
                  onClick={() => handleToggleCategory(c)}
                  className="text-[11px] font-semibold text-[#17548C] hover:underline cursor-pointer"
                >
                  {c.active === false ? 'تفعيل' : 'تعطيل'}
                </button>
              </div>
            ))}
          </div>
        </div>
      </Modal>
    </div>
  );
}
