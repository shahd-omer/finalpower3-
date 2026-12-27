import React, { useEffect, useState, useCallback } from 'react';
import { Clock, LogIn, LogOut, Unlock } from 'lucide-react';
import { api, setSessionToken } from '@/src/lib/api';
import { getOfflineQueue, clearOfflineQueue } from '@/src/lib/offlineQueue';
import type { ErpUser, Branch, NavTab, Language, AttendanceRecord, ShiftRecord } from '@/src/types/erp';
import { AppShell } from '@/src/components/ui/AppShell';
import { Modal, ToastStack, type ToastMessage } from '@/src/components/ui/Modal';
import { EntityInspectorProvider } from '@/src/components/ui/EntityInspectorContext';
import { GlobalEntityInspector } from '@/src/components/ui/GlobalEntityInspector';
import { AuthScreen } from '@/src/components/views/AuthScreen';
import { DashboardView } from '@/src/components/views/DashboardView';
import { PosView } from '@/src/components/views/PosView';
import { InventoryView } from '@/src/components/views/InventoryView';
import { MaintenanceView } from '@/src/components/views/MaintenanceView';
import { DayCloseView } from '@/src/components/views/DayCloseView';
import { PurchasesAndSuppliersView } from '@/src/components/views/PurchasesAndSuppliersView';
import { CustomersAndReceivablesView } from '@/src/components/views/CustomersAndReceivablesView';
import { WalletsView } from '@/src/components/views/WalletsView';
import { InstallmentsView } from '@/src/components/views/InstallmentsView';
import { FinanceAndReportsView } from '@/src/components/views/FinanceAndReportsView';
import { AdminAndIntegrationsView } from '@/src/components/views/AdminAndIntegrationsView';

export default function App() {
  const [booting, setBooting] = useState(true);
  const [bootstrapped, setBootstrapped] = useState(true);
  const [user, setUser] = useState<ErpUser | null>(null);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [activeBranchId, setActiveBranchId] = useState<number | null>(null);
  const [openAttendance, setOpenAttendance] = useState<AttendanceRecord | null>(null);
  const [openShift, setOpenShift] = useState<ShiftRecord | null>(null);
  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [lang, setLang] = useState<Language>('ar');
  const [pendingSyncCount, setPendingSyncCount] = useState(0);
  const [shiftModalOpen, setShiftModalOpen] = useState(false);
  const [openingBalance, setOpeningBalance] = useState('0');
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const notify = useCallback((kind: 'success' | 'error' | 'info', text: string) => {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    setToasts((prev) => [...prev.slice(-3), { id, kind, text }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  }, [lang]);

  const refreshQueueCount = useCallback(async () => {
    const q = await getOfflineQueue();
    setPendingSyncCount(q.length);
  }, []);

  const loadSession = useCallback(async () => {
    try {
      const statusRes = await api.get<{ bootstrapped: boolean }>('/auth/status');
      setBootstrapped(statusRes.bootstrapped);
      if (!statusRes.bootstrapped) {
        setUser(null);
        return;
      }
      const me = await api.get<{
        user: ErpUser;
        branches: Branch[];
        openAttendance: AttendanceRecord | null;
        openShift: ShiftRecord | null;
      }>('/auth/me');
      setUser(me.user);
      setBranches(me.branches);
      setActiveBranchId(me.user.activeBranchId ?? me.branches[0]?.id ?? null);
      setOpenAttendance(me.openAttendance);
      setOpenShift(me.openShift);
    } catch {
      setUser(null);
    } finally {
      setBooting(false);
    }
  }, []);

  useEffect(() => {
    loadSession();
    refreshQueueCount();
  }, [loadSession, refreshQueueCount]);

  const handleSyncNow = async () => {
    try {
      const items = await getOfflineQueue();
      if (items.length === 0) return;
      await api.post('/sync/push', {
        items: items.map((it) => ({ entity: it.entity, payload: it.payload })),
      });
      await clearOfflineQueue();
      setPendingSyncCount(0);
      notify('success', `تمت مزامنة ${items.length} عملية بنجاح.`);
    } catch (err) {
      notify('error', (err as Error).message);
    }
  };

  const handleSwitchBranch = async (branchId: number) => {
    try {
      await api.post('/auth/switch-branch', { branchId });
      setActiveBranchId(branchId);
      notify('info', 'تم تبديل الفرع النشط.');
    } catch (err) {
      notify('error', (err as Error).message);
    }
  };

  const handleLogout = async () => {
    try {
      await api.post('/auth/logout');
    } catch {
      // ignore
    }
    setSessionToken(null);
    setUser(null);
    setActiveTab('dashboard');
  };

  const handleCheckIn = async () => {
    if (!activeBranchId) return;
    try {
      await api.post('/attendance/check-in', { branchId: activeBranchId });
      notify('success', 'تم تسجيل الحضور بنجاح (بتوقيت الخادم).');
      await loadSession();
    } catch (err) {
      notify('error', (err as Error).message);
    }
  };

  const handleCheckOut = async () => {
    try {
      await api.post('/attendance/check-out');
      notify('success', 'تم تسجيل الانصراف بنجاح.');
      await loadSession();
      setShiftModalOpen(false);
    } catch (err) {
      notify('error', (err as Error).message);
    }
  };

  const handleOpenShift = async () => {
    if (!activeBranchId) return;
    try {
      await api.post('/shifts/open', {
        branchId: activeBranchId,
        openingBalance: Number(openingBalance) || 0,
      });
      notify('success', 'تم فتح الوردية ودرج الكاش بنجاح.');
      await loadSession();
      setShiftModalOpen(false);
    } catch (err) {
      notify('error', (err as Error).message);
    }
  };

  if (booting) {
    return (
      <div className="flex h-screen items-center justify-center bg-[#F4F6F8]">
        <div className="text-center space-y-2">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-[8px] bg-[#17548C] text-[16px] font-bold text-white">
            JS
          </div>
          <div className="text-[13px] font-semibold text-[#5A6875]">جاري تحميل Jacob Store ERP...</div>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <>
        <AuthScreen bootstrapped={bootstrapped} onAuthenticated={loadSession} />
        <ToastStack toasts={toasts} onDismiss={(id) => setToasts((p) => p.filter((t) => t.id !== id))} />
      </>
    );
  }

  return (
    <EntityInspectorProvider onDataChanged={loadSession}>
      <AppShell
        user={user}
        branches={branches}
        activeBranchId={activeBranchId}
        onSwitchBranch={handleSwitchBranch}
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        lang={lang}
        onToggleLang={() => setLang((l) => (l === 'ar' ? 'en' : 'ar'))}
        openAttendance={openAttendance}
        openShift={openShift}
        pendingSyncCount={pendingSyncCount}
        onSyncNow={handleSyncNow}
        onLogout={handleLogout}
        onOpenShiftModal={() => setShiftModalOpen(true)}
      >
        {activeTab === 'dashboard' && (
          <DashboardView
            user={user}
            activeBranchId={activeBranchId}
            openAttendance={openAttendance}
            openShift={openShift}
            onNavigate={setActiveTab}
            onOpenShiftModal={() => setShiftModalOpen(true)}
            notify={notify}
          />
        )}
        {activeTab === 'pos' && (
          <PosView
            user={user}
            activeBranchId={activeBranchId}
            openShift={openShift}
            onOpenShiftModal={() => setShiftModalOpen(true)}
            onQueueChanged={refreshQueueCount}
            notify={notify}
          />
        )}
        {activeTab === 'inventory' && (
          <InventoryView user={user} branches={branches} activeBranchId={activeBranchId} notify={notify} />
        )}
        {activeTab === 'maintenance' && (
          <MaintenanceView user={user} activeBranchId={activeBranchId} notify={notify} />
        )}
        {activeTab === 'day-close' && (
          <DayCloseView
            user={user}
            activeBranchId={activeBranchId}
            openShift={openShift}
            onRefreshAuth={loadSession}
            notify={notify}
          />
        )}
        {activeTab === 'purchases' && (
          <PurchasesAndSuppliersView user={user} activeBranchId={activeBranchId} notify={notify} />
        )}
        {activeTab === 'customers' && (
          <CustomersAndReceivablesView activeBranchId={activeBranchId} notify={notify} />
        )}
        {activeTab === 'wallets' && <WalletsView user={user} activeBranchId={activeBranchId} notify={notify} />}
        {activeTab === 'installments' && (
          <InstallmentsView user={user} activeBranchId={activeBranchId} notify={notify} />
        )}
        {activeTab === 'finance' && (
          <FinanceAndReportsView user={user} activeBranchId={activeBranchId} notify={notify} />
        )}
        {activeTab === 'admin' && (
          <AdminAndIntegrationsView branches={branches} onReloadBranches={loadSession} notify={notify} />
        )}
      </AppShell>

      {/* Attendance & Shift Modal */}
      <Modal
        open={shiftModalOpen}
        onClose={() => setShiftModalOpen(false)}
        title="إدارة الحضور والوردية"
        subtitle="النظام يعتمد وقت الخادم الفعلي — لا يمكن فتح وردية بدون تسجيل حضور"
        size="sm"
      >
        <div className="space-y-4 text-[13px]">
          <div className="rounded-[6px] border border-[#DCE2E8] bg-[#FAFBFC] p-3 space-y-1.5">
            <div className="flex items-center gap-2 font-bold">
              <Clock className="h-4 w-4 text-[#17548C]" />
              الحالة الحالية
            </div>
            <div>الحضور: <strong>{openAttendance ? 'مسجل (نشط)' : 'غير مسجل'}</strong></div>
            <div>الوردية: <strong>{openShift ? `مفتوحة (#${openShift.id})` : 'مغلقة'}</strong></div>
          </div>

          {!openAttendance ? (
            <button
              type="button"
              onClick={handleCheckIn}
              className="flex h-10 w-full items-center justify-center gap-2 rounded-[4px] bg-[#17548C] font-bold text-white"
            >
              <LogIn className="h-4 w-4" />
              تسجيل حضور الآن
            </button>
          ) : !openShift ? (
            <div className="space-y-2.5">
              <div>
                <label className="mb-1 block text-[12px] font-semibold">عهدة فتح درج الكاش (ج.م)</label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={openingBalance}
                  onChange={(e) => setOpeningBalance(e.target.value)}
                  className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-3 font-bold"
                />
              </div>
              <button
                type="button"
                onClick={handleOpenShift}
                className="flex h-10 w-full items-center justify-center gap-2 rounded-[4px] bg-[#1E6B43] font-bold text-white"
              >
                <Unlock className="h-4 w-4" />
                فتح الوردية وبدء البيع
              </button>
              <button
                type="button"
                onClick={handleCheckOut}
                className="flex h-9 w-full items-center justify-center gap-2 rounded-[4px] border border-[#C3CCD4] bg-white font-semibold text-[#5A6875]"
              >
                <LogOut className="h-4 w-4" />
                تسجيل انصراف
              </button>
            </div>
          ) : (
            <div className="space-y-2">
              <button
                type="button"
                onClick={() => {
                  setShiftModalOpen(false);
                  setActiveTab('day-close');
                }}
                className="h-10 w-full rounded-[4px] bg-[#17548C] font-bold text-white"
              >
                الانتقال لإغلاق الدروج والوردية
              </button>
            </div>
          )}
        </div>
      </Modal>

      <GlobalEntityInspector user={user} />
      <ToastStack toasts={toasts} onDismiss={(id) => setToasts((p) => p.filter((t) => t.id !== id))} />
    </EntityInspectorProvider>
  );
}
