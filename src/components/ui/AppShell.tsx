import React, { useState } from 'react';
import {
  LayoutDashboard,
  ShoppingCart,
  Package,
  Wrench,
  Calculator,
  Truck,
  Users,
  Wallet,
  CalendarClock,
  BarChart3,
  Settings,
  Menu,
  X,
  LogOut,
  WifiOff,
  Download,
  RefreshCw,
  Clock,
  Building2,
} from 'lucide-react';
import type { ErpUser, Branch, NavTab, Language, AttendanceRecord, ShiftRecord } from '@/src/types/erp';
import { can } from '@/src/lib/format';
import { usePWAInstall, useOnlineStatus } from '@/src/hooks/usePWA';
import { GlobalSearchButton } from './GlobalSearchPalette';

interface NavItem {
  id: NavTab;
  labelAr: string;
  labelEn: string;
  icon: React.ComponentType<{ className?: string }>;
  visible: (user: ErpUser) => boolean;
}

const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', labelAr: 'لوحة التحكم', labelEn: 'Dashboard', icon: LayoutDashboard, visible: () => true },
  { id: 'pos', labelAr: 'شاشة البيع (POS)', labelEn: 'POS', icon: ShoppingCart, visible: () => true },
  { id: 'inventory', labelAr: 'المخزون', labelEn: 'Inventory', icon: Package, visible: () => true },
  { id: 'maintenance', labelAr: 'أوامر الصيانة', labelEn: 'Maintenance', icon: Wrench, visible: () => true },
  { id: 'day-close', labelAr: 'إغلاق اليوم والوردية', labelEn: 'Day Close', icon: Calculator, visible: () => true },
  { id: 'purchases', labelAr: 'المشتريات والموردون', labelEn: 'Purchases', icon: Truck, visible: () => true },
  { id: 'customers', labelAr: 'العملاء والآجل', labelEn: 'Customers', icon: Users, visible: () => true },
  { id: 'wallets', labelAr: 'المحافظ والتحويلات', labelEn: 'Wallets', icon: Wallet, visible: () => true },
  {
    id: 'installments',
    labelAr: 'نظام التقسيط',
    labelEn: 'Installments',
    icon: CalendarClock,
    visible: (u) => can(u, 'installment.view'),
  },
  { id: 'finance', labelAr: 'المالية والتقارير', labelEn: 'Finance & Reports', icon: BarChart3, visible: () => true },
  {
    id: 'admin',
    labelAr: 'الإدارة والتكاملات',
    labelEn: 'Admin & Integrations',
    icon: Settings,
    visible: (u) => u.roleKey === 'admin' || can(u, 'manage_users') || can(u, 'manage_settings'),
  },
];

export function AppShell({
  user,
  branches,
  activeBranchId,
  onSwitchBranch,
  activeTab,
  onSelectTab,
  lang,
  onToggleLang,
  openAttendance,
  openShift,
  pendingSyncCount,
  onSyncNow,
  onLogout,
  onOpenShiftModal,
  children,
}: {
  user: ErpUser;
  branches: Branch[];
  activeBranchId: number | null;
  onSwitchBranch: (branchId: number) => void;
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  lang: Language;
  onToggleLang: () => void;
  openAttendance: AttendanceRecord | null;
  openShift: ShiftRecord | null;
  pendingSyncCount: number;
  onSyncNow: () => void;
  onLogout: () => void;
  onOpenShiftModal: () => void;
  children: React.ReactNode;
}) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const isOnline = useOnlineStatus();
  const { canInstall, promptInstall } = usePWAInstall();

  const visibleItems = NAV_ITEMS.filter((it) => it.visible(user));
  const currentTitle = visibleItems.find((it) => it.id === activeTab);

  const sidebarContent = (
    <div className="flex h-full flex-col bg-white">
      <div className="flex h-[44px] items-center justify-between border-b border-[#DCE2E8] px-4 shrink-0">
        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-[4px] bg-[#17548C] text-[11px] font-bold text-white">
            JS
          </div>
          <div className="leading-tight">
            <div className="text-[14px] font-bold text-[#16202A]">Jacob Store</div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          className="lg:hidden rounded-[4px] p-1 text-[#5A6875] hover:bg-[#F4F6F8]"
          aria-label="إغلاق القائمة"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto py-2 px-2 space-y-0.5">
        {visibleItems.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onSelectTab(item.id);
                setMobileMenuOpen(false);
              }}
              className={`flex w-full items-center gap-2.5 rounded-[4px] px-3 py-2 text-[13px] font-semibold transition whitespace-nowrap ${
                active
                  ? 'bg-[#E8F0F8] text-[#17548C]'
                  : 'text-[#5A6875] hover:bg-[#F4F6F8] hover:text-[#16202A]'
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span className="truncate">{lang === 'ar' ? item.labelAr : item.labelEn}</span>
            </button>
          );
        })}
      </nav>

      <div className="border-t border-[#DCE2E8] p-3 shrink-0 space-y-2 bg-[#FAFBFC]">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[13px] font-bold text-[#16202A] truncate">{user.name}</div>
            <div className="text-[11px] text-[#5A6875] truncate">{user.roleName}</div>
          </div>
          <button
            type="button"
            onClick={onLogout}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[4px] border border-[#DCE2E8] bg-white text-[#5A6875] hover:border-[#F0C9C9] hover:bg-[#FBE9E9] hover:text-[#A32A2A] transition"
            title={lang === 'ar' ? 'تسجيل الخروج' : 'Logout'}
          >
            <LogOut className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex h-screen w-full overflow-hidden bg-[#F4F6F8] text-[#16202A]">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-[224px] shrink-0 border-e border-[#DCE2E8] no-print">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden no-print">
          <div className="w-[248px] max-w-[82vw] border-e border-[#DCE2E8] shadow-xl">{sidebarContent}</div>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            className="flex-1 bg-[#16202A]/40"
            aria-label="Close overlay"
          />
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex flex-1 flex-col min-w-0 overflow-hidden">
        {/* Compact 44px Header */}
        <header className="flex h-[44px] shrink-0 items-center justify-between gap-2 border-b border-[#DCE2E8] bg-white px-3 no-print">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden flex h-8 w-8 items-center justify-center rounded-[4px] border border-[#DCE2E8] text-[#16202A] hover:bg-[#F4F6F8]"
              aria-label="فتح القائمة"
            >
              <Menu className="h-4 w-4" />
            </button>
            <h1 className="text-[14px] font-bold text-[#16202A] truncate">
              {currentTitle ? (lang === 'ar' ? currentTitle.labelAr : currentTitle.labelEn) : 'Jacob Store ERP'}
            </h1>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <GlobalSearchButton lang={lang} />
            {/* Branch Switcher */}
            {branches.length > 0 && (
              <div className="flex items-center gap-1 rounded-[4px] border border-[#DCE2E8] bg-[#FAFBFC] px-2 h-8">
                <Building2 className="h-3.5 w-3.5 text-[#5A6875] hidden sm:block" />
                <select
                  value={activeBranchId ?? ''}
                  onChange={(e) => onSwitchBranch(Number(e.target.value))}
                  className="bg-transparent text-[12px] font-semibold text-[#16202A] focus:outline-none max-w-[130px] sm:max-w-[170px]"
                  aria-label="الفرع النشط"
                >
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {lang === 'ar' ? b.nameAr : b.nameEn}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Attendance / Shift Quick Button */}
            <button
              type="button"
              onClick={onOpenShiftModal}
              className={`hidden sm:inline-flex h-8 items-center gap-1.5 rounded-[4px] border px-2.5 text-[12px] font-semibold transition whitespace-nowrap ${
                openShift
                  ? 'border-[#C6E3D3] bg-[#E7F3EC] text-[#1E6B43]'
                  : openAttendance
                    ? 'border-[#EFD9AC] bg-[#FBF1DE] text-[#8A5A06]'
                    : 'border-[#DCE2E8] bg-white text-[#5A6875] hover:bg-[#F4F6F8]'
              }`}
            >
              <Clock className="h-3.5 w-3.5" />
              {openShift ? (lang === 'ar' ? 'وردية مفتوحة' : 'Shift Open') : openAttendance ? (lang === 'ar' ? 'حضور مسجل' : 'Checked In') : lang === 'ar' ? 'تسجيل حضور' : 'Check In'}
            </button>

            {/* Offline / Sync Queue */}
            {!isOnline && (
              <span className="inline-flex h-8 items-center gap-1 rounded-[4px] border border-[#F0C9C9] bg-[#FBE9E9] px-2 text-[11px] font-semibold text-[#A32A2A]">
                <WifiOff className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">أوفلاين</span>
              </span>
            )}
            {pendingSyncCount > 0 && isOnline && (
              <button
                type="button"
                onClick={onSyncNow}
                className="inline-flex h-8 items-center gap-1 rounded-[4px] border border-[#EFD9AC] bg-[#FBF1DE] px-2 text-[11px] font-semibold text-[#8A5A06] hover:opacity-90"
              >
                <RefreshCw className="h-3 w-3" />
                مزامنة ({pendingSyncCount})
              </button>
            )}

            {/* PWA Install Button */}
            {canInstall && (
              <button
                type="button"
                onClick={promptInstall}
                className="hidden md:inline-flex h-8 items-center gap-1 rounded-[4px] border border-[#C6D8EC] bg-[#E8F0F8] px-2.5 text-[12px] font-semibold text-[#17548C] hover:opacity-90"
              >
                <Download className="h-3.5 w-3.5" />
                تثبيت
              </button>
            )}

            {/* Language Toggle AR/EN */}
            <button
              type="button"
              onClick={onToggleLang}
              className="h-8 rounded-[4px] border border-[#DCE2E8] bg-white px-2 text-[11px] font-bold text-[#5A6875] hover:bg-[#F4F6F8] hover:text-[#16202A]"
              title="تبديل اللغة / Switch Language"
            >
              {lang === 'ar' ? 'EN' : 'AR'}
            </button>
          </div>
        </header>

        {/* Scrollable Workspace */}
        <main className="flex-1 overflow-y-auto overflow-x-hidden pb-safe">
          {children}
        </main>
      </div>
    </div>
  );
}
