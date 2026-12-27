import React, { useEffect, useState, useCallback } from 'react';
import { ArrowDownLeft, ArrowUpRight, Plus } from 'lucide-react';
import { api } from '@/src/lib/api';
import { formatEGP, formatCairoDateTime, WALLET_TX_TYPE_AR, can } from '@/src/lib/format';
import type { ErpUser, Wallet } from '@/src/types/erp';
import { Modal } from '@/src/components/ui/Modal';
import { ToneBadge } from '@/src/components/ui/StatusBadge';
import { EntityLink, useEntityInspector } from '@/src/components/ui/EntityInspectorContext';

export function WalletsView({
  user,
  activeBranchId,
  notify,
}: {
  user: ErpUser;
  activeBranchId: number | null;
  notify: (kind: 'success' | 'error' | 'info', text: string) => void;
}) {
  const [wallets, setWallets] = useState<Wallet[]>([]);
  const [txs, setTxs] = useState<any[]>([]);
  const [activeWallet, setActiveWallet] = useState<Wallet | null>(null);
  const [txForm, setTxForm] = useState({
    type: 'deposit',
    amount: '',
    feeAmount: '0',
    counterpartyPhone: '',
    refNo: '',
    isExternal: false,
    overrideReason: '',
  });

  const load = useCallback(async () => {
    try {
      const [wRows, tRows] = await Promise.all([
        api.get<Wallet[]>('/wallets', { branchId: activeBranchId }),
        api.get('/wallet-transactions', { branchId: activeBranchId }),
      ]);
      setWallets(wRows);
      setTxs(tRows);
    } catch (err) {
      notify('error', (err as Error).message);
    }
  }, [activeBranchId, notify]);

  const [createOpen, setCreateOpen] = useState(false);
  const [newWallet, setNewWallet] = useState({
    name: '',
    provider: 'Vodafone Cash',
    walletType: 'mobile_wallet',
    phoneNumber: '',
    dailyLimit: '60000',
    monthlyLimit: '200000',
  });
  const { refreshKey } = useEntityInspector();

  useEffect(() => {
    load();
  }, [load, refreshKey]);

  const handleCreateWallet = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeBranchId) {
      notify('error', 'يرجى تحديد الفرع أولاً.');
      return;
    }
    try {
      await api.post('/wallets', {
        branchId: activeBranchId,
        name: newWallet.name,
        provider: newWallet.provider,
        walletType: newWallet.walletType,
        phoneNumber: newWallet.phoneNumber,
        dailyLimit: Number(newWallet.dailyLimit) || 60000,
        monthlyLimit: Number(newWallet.monthlyLimit) || 200000,
      });
      notify('success', 'تم إضافة المحفظة بنجاح.');
      setCreateOpen(false);
      setNewWallet({ name: '', provider: 'Vodafone Cash', walletType: 'mobile_wallet', phoneNumber: '', dailyLimit: '60000', monthlyLimit: '200000' });
      load();
    } catch (err) {
      notify('error', (err as Error).message);
    }
  };

  const handleSubmitTx = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeWallet) return;
    try {
      await api.post('/wallet-transactions', {
        walletId: activeWallet.id,
        type: txForm.type,
        amount: Number(txForm.amount),
        feeAmount: Number(txForm.feeAmount) || 0,
        counterpartyPhone: txForm.counterpartyPhone || undefined,
        refNo: txForm.refNo || undefined,
        isExternal: txForm.isExternal,
        overrideReason: txForm.overrideReason || undefined,
      });
      notify('success', 'تم تسجيل حركة المحفظة بنجاح (مؤثرة على درج المحافظ فقط).');
      setActiveWallet(null);
      setTxForm({ type: 'deposit', amount: '', feeAmount: '0', counterpartyPhone: '', refNo: '', isExternal: false, overrideReason: '' });
      load();
    } catch (err) {
      notify('error', (err as Error).message);
    }
  };

  return (
    <div className="p-4 max-w-[1400px] mx-auto space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-[16px] font-bold text-[#16202A]">المحافظ والتحويلات الرقمية</h2>
          <p className="text-[12px] text-[#5A6875]">أرصدة وحدود مستقلة عن درج الكاش — رسوم الخدمة تُسجل في سطر مستقل</p>
        </div>
        {user.roleKey === 'admin' && (
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="inline-flex h-8 items-center gap-1 rounded-[4px] bg-[#17548C] px-3 text-[12px] font-bold text-white hover:bg-[#123F69] cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" /> محفظة جديدة
          </button>
        )}
      </div>

      {/* Wallet Capacity Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
        {wallets.map((w) => {
          const dayPct = Number(w.dailyLimit) > 0 ? Math.min(100, (Number(w.usedToday) / Number(w.dailyLimit)) * 100) : 0;
          const monPct = Number(w.monthlyLimit) > 0 ? Math.min(100, (Number(w.usedMonth) / Number(w.monthlyLimit)) * 100) : 0;
          return (
            <div key={w.id} className="rounded-[8px] border border-[#DCE2E8] bg-white p-4 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[14px] font-bold text-[#16202A] truncate">
                    <EntityLink type="wallet" id={w.id}>{w.name}</EntityLink>
                  </div>
                  <div className="text-[11px] text-[#5A6875]">{w.provider} · {w.phoneNumber || '—'}</div>
                </div>
                <EntityLink type="branch" id={w.branchId}>
                  <ToneBadge tone="brand">{w.branchName}</ToneBadge>
                </EntityLink>
              </div>
              <div className="text-[20px] font-bold text-[#17548C] tabular-nums">{formatEGP(w.balance)}</div>

              <div className="space-y-2 text-[11px]">
                <div>
                  <div className="flex justify-between mb-0.5">
                    <span className="text-[#5A6875]">المتبقي اليومي</span>
                    <span className="font-semibold">{formatEGP(w.remainingDailyCapacity, false)}</span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-[#EDF0F3] overflow-hidden">
                    <div className="h-full bg-[#17548C]" style={{ width: `${dayPct}%` }} />
                  </div>
                </div>
                <div>
                  <div className="flex justify-between mb-0.5">
                    <span className="text-[#5A6875]">المتبقي الشهري</span>
                    <span className="font-semibold">{formatEGP(w.remainingMonthlyCapacity, false)}</span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-[#EDF0F3] overflow-hidden">
                    <div className="h-full bg-[#1E6B43]" style={{ width: `${monPct}%` }} />
                  </div>
                </div>
                <div className="flex justify-between text-[#5A6875]">
                  <span>سعة الرصيد المتبقية:</span>
                  <strong className="text-[#16202A]">{formatEGP(w.remainingBalanceCapacity, false)}</strong>
                </div>
              </div>

              {can(user, 'move_money') && (
                <div className="grid grid-cols-2 gap-1.5 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setTxForm((f) => ({ ...f, type: 'deposit' }));
                      setActiveWallet(w);
                    }}
                    className="inline-flex h-8 items-center justify-center gap-1 rounded-[4px] bg-[#17548C] text-[12px] font-bold text-white"
                  >
                    <ArrowDownLeft className="h-3.5 w-3.5" /> إيداع
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setTxForm((f) => ({ ...f, type: 'withdraw' }));
                      setActiveWallet(w);
                    }}
                    className="inline-flex h-8 items-center justify-center gap-1 rounded-[4px] border border-[#C3CCD4] bg-white text-[12px] font-bold text-[#16202A]"
                  >
                    <ArrowUpRight className="h-3.5 w-3.5" /> سحب
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Ledger */}
      <div className="rounded-[8px] border border-[#DCE2E8] bg-white overflow-x-auto">
        <div className="border-b border-[#DCE2E8] bg-[#FAFBFC] px-4 py-2.5 text-[13px] font-bold">سجل حركات المحافظ</div>
        <table className="w-full text-[13px]">
          <thead className="border-b border-[#DCE2E8] text-[#5A6875]">
            <tr>
              <th className="p-2.5 text-start font-semibold">المحفظة</th>
              <th className="p-2.5 text-center font-semibold">النوع</th>
              <th className="p-2.5 text-end font-semibold">المبلغ</th>
              <th className="p-2.5 text-end font-semibold">الرسوم</th>
              <th className="p-2.5 text-center font-semibold">المرجع</th>
              <th className="p-2.5 text-center font-semibold">بواسطة</th>
              <th className="p-2.5 text-center font-semibold">التاريخ</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#DCE2E8]">
            {txs.length === 0 ? (
              <tr><td colSpan={7} className="py-8 text-center text-[#5A6875]">لا توجد حركات مسجلة بعد.</td></tr>
            ) : (
              txs.map((t) => (
                <tr key={t.id} className="h-[40px]">
                  <td className="px-2.5 font-semibold">
                    <EntityLink type="wallet" id={t.walletId}>{t.walletName}</EntityLink>
                  </td>
                  <td className="px-2.5 text-center">
                    <ToneBadge tone={t.type === 'fee' ? 'warn' : t.type === 'deposit' || t.type === 'transfer_in' ? 'success' : 'neutral'}>
                      {WALLET_TX_TYPE_AR[t.type] || t.type}
                    </ToneBadge>
                  </td>
                  <td className="px-2.5 text-end font-bold">{formatEGP(t.amount)}</td>
                  <td className="px-2.5 text-end text-[#8A5A06]">{formatEGP(t.feeAmount)}</td>
                  <td className="px-2.5 text-center font-mono text-[11px]">{t.refNo || '—'}</td>
                  <td className="px-2.5 text-center text-[12px]">
                    <EntityLink type="employee" id={t.userId}>{t.userName}</EntityLink>
                  </td>
                  <td className="px-2.5 text-center text-[12px] text-[#5A6875]">{formatCairoDateTime(t.createdAt)}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Wallet Operation Modal */}
      <Modal open={Boolean(activeWallet)} onClose={() => setActiveWallet(null)} title={`حركة محفظة — ${activeWallet?.name ?? ''}`} size="sm">
        <form onSubmit={handleSubmitTx} className="space-y-3 text-[13px]">
          <select value={txForm.type} onChange={(e) => setTxForm({ ...txForm, type: e.target.value })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-2">
            <option value="deposit">إيداع</option>
            <option value="withdraw">سحب</option>
            <option value="transfer_out">تحويل صادر</option>
            <option value="transfer_in">تحويل وارد</option>
            <option value="adjustment">تسوية</option>
          </select>
          <input required type="number" step="0.01" placeholder="المبلغ (ج.م)" value={txForm.amount} onChange={(e) => setTxForm({ ...txForm, amount: e.target.value })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-3 font-bold" />
          <input type="number" step="0.01" placeholder="رسوم الخدمة (سطر مستقل)" value={txForm.feeAmount} onChange={(e) => setTxForm({ ...txForm, feeAmount: e.target.value })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-3" />
          <input placeholder="رقم الطرف الآخر / المحفظة" value={txForm.counterpartyPhone} onChange={(e) => setTxForm({ ...txForm, counterpartyPhone: e.target.value })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-3" />
          <input placeholder="رقم العملية المرجعي" value={txForm.refNo} onChange={(e) => setTxForm({ ...txForm, refNo: e.target.value })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-3" />
          <label className="flex items-center gap-2 text-[12px]">
            <input type="checkbox" checked={txForm.isExternal} onChange={(e) => setTxForm({ ...txForm, isExternal: e.target.checked })} />
            عملية خارجية (تحسب ضمن الحد الخارجي اليومي)
          </label>
          {user.roleKey === 'admin' && (
            <input placeholder="سبب تجاوز الحد (للأدمن فقط عند الحاجة)" value={txForm.overrideReason} onChange={(e) => setTxForm({ ...txForm, overrideReason: e.target.value })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-3 text-[12px]" />
          )}
          <button type="submit" className="h-10 w-full rounded-[4px] bg-[#17548C] font-bold text-white">تنفيذ الحركة</button>
        </form>
      </Modal>

      {/* Create Wallet Modal (Admin) */}
      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="إضافة محفظة رقمية جديدة" size="sm">
        <form onSubmit={handleCreateWallet} className="space-y-2.5 text-[13px]">
          <input required placeholder="اسم المحفظة (مثال: فودافون كاش - فرع 1)" value={newWallet.name} onChange={(e) => setNewWallet({ ...newWallet, name: e.target.value })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-3" />
          <input required placeholder="المزود (Vodafone Cash / InstaPay / ...)" value={newWallet.provider} onChange={(e) => setNewWallet({ ...newWallet, provider: e.target.value })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-3" />
          <input required placeholder="رقم الخط أو الحساب" value={newWallet.phoneNumber} onChange={(e) => setNewWallet({ ...newWallet, phoneNumber: e.target.value })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-3 font-mono" />
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-[11px] text-[#5A6875]">الحد اليومي</label>
              <input type="number" min="0" value={newWallet.dailyLimit} onChange={(e) => setNewWallet({ ...newWallet, dailyLimit: e.target.value })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-2.5" />
            </div>
            <div>
              <label className="text-[11px] text-[#5A6875]">الحد الشهري</label>
              <input type="number" min="0" value={newWallet.monthlyLimit} onChange={(e) => setNewWallet({ ...newWallet, monthlyLimit: e.target.value })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-2.5" />
            </div>
          </div>
          <button type="submit" className="h-9 w-full rounded-[4px] bg-[#17548C] font-bold text-white">إنشاء المحفظة</button>
        </form>
      </Modal>
    </div>
  );
}
