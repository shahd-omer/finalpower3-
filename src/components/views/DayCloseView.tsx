import React, { useEffect, useState, useCallback } from 'react';
import { CheckCircle2, Lock, Unlock, RefreshCw } from 'lucide-react';
import { api } from '@/src/lib/api';
import { formatEGP, DRAWER_LABELS_AR, can } from '@/src/lib/format';
import type { ErpUser, DrawerStatus, ShiftRecord } from '@/src/types/erp';
import { DrawerDiffBadge } from '@/src/components/ui/StatusBadge';
import { Modal } from '@/src/components/ui/Modal';

export function DayCloseView({
  user,
  activeBranchId,
  openShift,
  onRefreshAuth,
  notify,
}: {
  user: ErpUser;
  activeBranchId: number | null;
  openShift: ShiftRecord | null;
  onRefreshAuth: () => Promise<void>;
  notify: (kind: 'success' | 'error' | 'info', text: string) => void;
}) {
  const [date, setDate] = useState('');
  const [drawers, setDrawers] = useState<DrawerStatus[]>([]);
  const [dayClose, setDayClose] = useState<any>(null);
  const [countedMap, setCountedMap] = useState<Record<number, string>>({});
  const [notes, setNotes] = useState('');
  const [loading, setLoading] = useState(false);

  const [openDrawerTarget, setOpenDrawerTarget] = useState<DrawerStatus | null>(null);
  const [openingAmt, setOpeningAmt] = useState('0');
  const [closeSessTarget, setCloseSessTarget] = useState<DrawerStatus | null>(null);
  const [closeReason, setCloseReason] = useState('');

  const load = useCallback(async () => {
    if (!activeBranchId) return;
    setLoading(true);
    try {
      const res = await api.get<{ branchId: number; date: string; drawers: DrawerStatus[]; dayClose: any }>(
        '/drawers/status',
        { branchId: activeBranchId },
      );
      setDate(res.date);
      setDrawers(res.drawers);
      setDayClose(res.dayClose);
      setCountedMap((prev) => {
        const next = { ...prev };
        for (const d of res.drawers) {
          if (next[d.id] === undefined) next[d.id] = d.expectedBalance;
        }
        return next;
      });
    } catch (err) {
      notify('error', (err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [activeBranchId, notify]);

  useEffect(() => {
    load();
  }, [load]);

  const totalExpected = drawers.reduce((acc, d) => acc + Number(d.expectedBalance), 0);
  const totalCounted = drawers.reduce((acc, d) => acc + Number(countedMap[d.id] ?? d.expectedBalance), 0);
  const totalDiff = totalCounted - totalExpected;
  const hasDiff = Math.abs(totalDiff) >= 0.005;

  const handleOpenDrawer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!openDrawerTarget) return;
    try {
      await api.post(`/drawers/${openDrawerTarget.id}/open`, { openingBalance: Number(openingAmt) || 0 });
      notify('success', `تم فتح ${openDrawerTarget.name}`);
      setOpenDrawerTarget(null);
      setOpeningAmt('0');
      load();
    } catch (err) {
      notify('error', (err as Error).message);
    }
  };

  const handleCloseDrawerSession = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!closeSessTarget?.sessionId) return;
    try {
      await api.post(`/drawers/sessions/${closeSessTarget.sessionId}/close`, {
        countedBalance: Number(countedMap[closeSessTarget.id] ?? closeSessTarget.expectedBalance),
        differenceReason: closeReason || undefined,
      });
      notify('success', `تم إقفال جلسة ${closeSessTarget.name}`);
      setCloseSessTarget(null);
      setCloseReason('');
      load();
    } catch (err) {
      notify('error', (err as Error).message);
    }
  };

  const handleApproveDayClose = async () => {
    if (!activeBranchId) return;
    if (hasDiff && !notes.trim()) {
      notify('error', 'لا يُعتمد إغلاق بفرق قبل كتابة سبب الفرق في الملاحظات.');
      return;
    }
    try {
      await api.post('/day-close', {
        branchId: activeBranchId,
        counts: drawers.map((d) => ({
          drawerId: d.id,
          countedBalance: Number(countedMap[d.id] ?? d.expectedBalance),
        })),
        notes: notes.trim() || undefined,
      });
      notify('success', 'تم اعتماد إغلاق اليوم وإرسال الملخص للمالك.');
      load();
    } catch (err) {
      notify('error', (err as Error).message);
    }
  };

  const handleCloseShift = async () => {
    if (!openShift) return;
    try {
      await api.post(`/shifts/${openShift.id}/close`);
      notify('success', 'تم إقفال الوردية بنجاح.');
      await onRefreshAuth();
      load();
    } catch (err) {
      notify('error', (err as Error).message);
    }
  };

  return (
    <div className="p-4 max-w-[1400px] mx-auto space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-[16px] font-bold text-[#16202A]">إغلاق اليوم والدروج الأربعة</h2>
          <p className="text-[12px] text-[#5A6875]">
            تاريخ العمل: {date || '—'} · الدروج مستقلة تماماً (كاش · إكسسوار · صيانة · محافظ)
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={load}
            className="inline-flex h-9 items-center gap-1.5 rounded-[4px] border border-[#DCE2E8] bg-white px-3 text-[12px] font-semibold text-[#5A6875]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            تحديث
          </button>
          {openShift && can(user, 'close_drawer') && (
            <button
              type="button"
              onClick={handleCloseShift}
              className="inline-flex h-9 items-center gap-1.5 rounded-[4px] border border-[#EFD9AC] bg-[#FBF1DE] px-3 text-[12px] font-bold text-[#8A5A06]"
            >
              <Lock className="h-3.5 w-3.5" />
              إقفال الوردية الحالية
            </button>
          )}
        </div>
      </div>

      {/* 4 Drawer Cards in a Single Row (PDF Reference Layout 4) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {drawers.map((d) => {
          const counted = Number(countedMap[d.id] ?? d.expectedBalance);
          const diff = counted - Number(d.expectedBalance);
          return (
            <div key={d.id} className="rounded-[8px] border border-[#DCE2E8] bg-white p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="text-[14px] font-bold text-[#16202A]">
                  درج {DRAWER_LABELS_AR[d.type] || d.type}
                </div>
                <DrawerDiffBadge diff={diff} />
              </div>

              <div className="space-y-1 text-[12px]">
                <div className="flex justify-between">
                  <span className="text-[#5A6875]">افتتاحي:</span>
                  <span className="font-semibold tabular-nums">{formatEGP(d.openingBalance)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#5A6875]">وارد ({d.txCount} حركة):</span>
                  <span className="font-semibold text-[#1E6B43] tabular-nums">+ {formatEGP(d.totalIn)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#5A6875]">صادر:</span>
                  <span className="font-semibold text-[#A32A2A] tabular-nums">- {formatEGP(d.totalOut)}</span>
                </div>
                <div className="flex justify-between border-t border-[#DCE2E8] pt-1.5 text-[13px] font-bold">
                  <span>المتوقع:</span>
                  <span className="text-[#17548C] tabular-nums">{formatEGP(d.expectedBalance)}</span>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-semibold text-[#5A6875]">الرصيد الفعلي المعدود</label>
                <input
                  type="number"
                  step="0.01"
                  value={countedMap[d.id] ?? d.expectedBalance}
                  onChange={(e) => setCountedMap((prev) => ({ ...prev, [d.id]: e.target.value }))}
                  className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-2.5 text-end text-[13px] font-bold"
                />
              </div>

              <div className="flex justify-between text-[12px] font-semibold">
                <span className="text-[#5A6875]">الفرق:</span>
                <span className={Math.abs(diff) < 0.005 ? 'text-[#1E6B43]' : diff > 0 ? 'text-[#8A5A06]' : 'text-[#A32A2A]'}>
                  {diff > 0 ? '+' : ''}{formatEGP(diff)}
                </span>
              </div>

              {d.isOpen ? (
                can(user, 'close_drawer') && (
                  <button
                    type="button"
                    onClick={() => setCloseSessTarget(d)}
                    className="flex h-8 w-full items-center justify-center gap-1 rounded-[4px] border border-[#C3CCD4] bg-[#FAFBFC] text-[12px] font-semibold text-[#16202A] hover:bg-[#F4F6F8]"
                  >
                    <Lock className="h-3.5 w-3.5" />
                    إقفال جلسة الدرج
                  </button>
                )
              ) : (
                <button
                  type="button"
                  onClick={() => setOpenDrawerTarget(d)}
                  className="flex h-8 w-full items-center justify-center gap-1 rounded-[4px] border border-[#C6D8EC] bg-[#E8F0F8] text-[12px] font-semibold text-[#17548C]"
                >
                  <Unlock className="h-3.5 w-3.5" />
                  فتح الدرج
                </button>
              )}
            </div>
          );
        })}
      </div>

      {/* Totals & Mandatory Difference Reason Panel */}
      <div className="rounded-[8px] border border-[#DCE2E8] bg-white p-4 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-center">
          <div className="rounded-[6px] border border-[#DCE2E8] bg-[#FAFBFC] p-3">
            <div className="text-[12px] text-[#5A6875]">إجمالي المتوقع</div>
            <div className="text-[18px] font-bold text-[#16202A] tabular-nums">{formatEGP(totalExpected)}</div>
          </div>
          <div className="rounded-[6px] border border-[#DCE2E8] bg-[#FAFBFC] p-3">
            <div className="text-[12px] text-[#5A6875]">إجمالي الفعلي المعدود</div>
            <div className="text-[18px] font-bold text-[#17548C] tabular-nums">{formatEGP(totalCounted)}</div>
          </div>
          <div className="rounded-[6px] border border-[#DCE2E8] bg-[#FAFBFC] p-3">
            <div className="text-[12px] text-[#5A6875]">صافي الفرق</div>
            <div className={`text-[18px] font-bold tabular-nums ${!hasDiff ? 'text-[#1E6B43]' : totalDiff > 0 ? 'text-[#8A5A06]' : 'text-[#A32A2A]'}`}>
              {totalDiff > 0 ? '+' : ''}{formatEGP(totalDiff)}
            </div>
          </div>
        </div>

        <div>
          <label className="mb-1 block text-[12px] font-bold text-[#16202A]">
            ملاحظات / سبب الفرق {hasDiff && <span className="text-[#A32A2A]">(إلزامي لوجود فرق)</span>}
          </label>
          <textarea
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder={hasDiff ? 'اشرح سبب العجز أو الزيادة قبل اعتماد الإغلاق...' : 'ملاحظات اختيارية...'}
            className={`w-full rounded-[4px] border p-2.5 text-[13px] ${hasDiff && !notes.trim() ? 'border-[#A32A2A] bg-[#FBE9E9]/30' : 'border-[#DCE2E8]'}`}
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-[12px] text-[#5A6875]">
            {dayClose ? `آخر إغلاق معتمد بتاريخ ${dayClose.businessDate}` : 'لم يُعتمد إغلاق اليوم بعد لهذا الفرع.'}
          </div>
          {can(user, 'close_drawer') && (
            <button
              type="button"
              disabled={hasDiff && !notes.trim()}
              onClick={handleApproveDayClose}
              className="inline-flex h-10 items-center gap-1.5 rounded-[4px] bg-[#17548C] px-5 text-[13px] font-bold text-white hover:bg-[#123F69] disabled:opacity-50"
            >
              <CheckCircle2 className="h-4 w-4" />
              اعتماد إغلاق اليوم
            </button>
          )}
        </div>
      </div>

      {/* Open Drawer Modal */}
      <Modal open={Boolean(openDrawerTarget)} onClose={() => setOpenDrawerTarget(null)} title={`فتح ${openDrawerTarget?.name ?? ''}`} size="sm">
        <form onSubmit={handleOpenDrawer} className="space-y-3 text-[13px]">
          <div>
            <label className="mb-1 block text-[12px] font-semibold">العهدة / الرصيد الافتتاحي</label>
            <input required type="number" step="0.01" min="0" value={openingAmt} onChange={(e) => setOpeningAmt(e.target.value)} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-2.5 font-bold" />
          </div>
          <button type="submit" className="h-9 w-full rounded-[4px] bg-[#17548C] font-bold text-white">تأكيد الفتح</button>
        </form>
      </Modal>

      {/* Close Drawer Session Modal */}
      <Modal open={Boolean(closeSessTarget)} onClose={() => setCloseSessTarget(null)} title={`إقفال جلسة ${closeSessTarget?.name ?? ''}`} size="sm">
        <form onSubmit={handleCloseDrawerSession} className="space-y-3 text-[13px]">
          <div className="rounded-[4px] bg-[#FAFBFC] border border-[#DCE2E8] p-2.5 text-[12px] space-y-1">
            <div className="flex justify-between"><span>المتوقع:</span><strong>{formatEGP(closeSessTarget?.expectedBalance)}</strong></div>
            <div className="flex justify-between"><span>المعدود:</span><strong>{formatEGP(closeSessTarget ? countedMap[closeSessTarget.id] ?? closeSessTarget.expectedBalance : 0)}</strong></div>
          </div>
          <div>
            <label className="mb-1 block text-[12px] font-semibold">سبب الفرق (إلزامي عند وجود عجز/زيادة)</label>
            <input value={closeReason} onChange={(e) => setCloseReason(e.target.value)} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-2.5" />
          </div>
          <button type="submit" className="h-9 w-full rounded-[4px] bg-[#17548C] font-bold text-white">تأكيد إقفال الدرج</button>
        </form>
      </Modal>
    </div>
  );
}
