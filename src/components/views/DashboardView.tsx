import React, { useEffect, useState, useCallback } from 'react';
import {
  ShoppingCart,
  Package,
  Wrench,
  Calculator,
  AlertTriangle,
  Clock,
  ArrowUpRight,
  RefreshCw,
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import { api } from '@/src/lib/api';
import { formatEGP, can, todayCairoISO } from '@/src/lib/format';
import type { ErpUser, NavTab, AttendanceRecord, ShiftRecord, ProfitBreakdown } from '@/src/types/erp';
import { StatusBadge } from '@/src/components/ui/StatusBadge';
import { EntityLink, useEntityInspector } from '@/src/components/ui/EntityInspectorContext';

interface SummaryResponse {
  invoiceCount: number;
  cashTotal: string;
  deferredTotal: string;
  profit: ProfitBreakdown;
  branchComparison: Array<{
    branchId: number;
    branchName: string;
    salesRevenue: string;
    repairRevenue: string;
    expensesTotal: string;
    netProfit: string;
  }>;
  employeePerformance: Array<{
    cashierId: number;
    cashierName: string;
    invoiceCount: number;
    salesTotal: string;
  }>;
}

export function DashboardView({
  user,
  activeBranchId,
  openAttendance,
  openShift,
  onNavigate,
  onOpenShiftModal,
  notify,
}: {
  user: ErpUser;
  activeBranchId: number | null;
  openAttendance: AttendanceRecord | null;
  openShift: ShiftRecord | null;
  onNavigate: (tab: NavTab) => void;
  onOpenShiftModal: () => void;
  notify: (kind: 'success' | 'error' | 'info', text: string) => void;
}) {
  const [summary, setSummary] = useState<SummaryResponse | null>(null);
  const [lowCount, setLowCount] = useState(0);
  const [deadCount, setDeadCount] = useState(0);
  const [openRepairsCount, setOpenRepairsCount] = useState(0);
  const [overdueCount, setOverdueCount] = useState(0);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [sumRes, prodRes, deadRes, repRes] = await Promise.all([
        api.get<SummaryResponse>('/reports/summary', { branchId: activeBranchId }),
        api.get<{ products: Array<{ stockStatus: string }> }>('/products', { branchId: activeBranchId }),
        api.get<{ items: unknown[] }>('/dead-stock', { branchId: activeBranchId }),
        api.get<Array<{ status: string }>>('/repairs', { branchId: activeBranchId }),
      ]);
      setSummary(sumRes);
      setLowCount(prodRes.products.filter((p) => p.stockStatus === 'low' || p.stockStatus === 'out').length);
      setDeadCount(deadRes.items.length);
      setOpenRepairsCount(repRes.filter((r) => !['delivered', 'cancelled'].includes(r.status)).length);

      if (can(user, 'installment.view')) {
        try {
          const ov = await api.get<{ items: unknown[] }>('/installments/overdue', { branchId: activeBranchId });
          setOverdueCount(ov.items.length);
        } catch {
          // ignore
        }
      }
    } catch (err) {
      notify('error', (err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [activeBranchId, user, notify]);

  const { refreshKey } = useEntityInspector();

  useEffect(() => {
    load();
  }, [load, refreshKey]);

  const showProfit = can(user, 'view_profit') || user.roleKey === 'admin';
  const chartData = (summary?.branchComparison || []).map((b) => ({
    name: b.branchName,
    المبيعات: Number(b.salesRevenue),
    الصيانة: Number(b.repairRevenue),
    'صافي الربح': Number(b.netProfit),
  }));

  return (
    <div className="p-4 max-w-[1400px] mx-auto space-y-4">
      {/* Compact Context Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-[#DCE2E8] bg-white px-4 py-3">
        <div>
          <h2 className="text-[16px] font-bold text-[#16202A]">مرحباً، {user.name}</h2>
          <p className="text-[12px] text-[#5A6875]">
            {todayCairoISO()} · {openShift ? 'الوردية مفتوحة وجاهزة للبيع' : openAttendance ? 'تم تسجيل الحضور — افتح الوردية لبدء البيع' : 'لم يُسجل حضور بعد'}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={load}
            className="inline-flex h-9 items-center gap-1.5 rounded-[4px] border border-[#DCE2E8] bg-white px-3 text-[12px] font-semibold text-[#5A6875] hover:bg-[#FAFBFC]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            تحديث
          </button>
          <button
            type="button"
            onClick={onOpenShiftModal}
            className="inline-flex h-9 items-center gap-1.5 rounded-[4px] border border-[#C6D8EC] bg-[#E8F0F8] px-3 text-[12px] font-semibold text-[#17548C] hover:opacity-90"
          >
            <Clock className="h-3.5 w-3.5" />
            إدارة الحضور والوردية
          </button>
          <button
            type="button"
            onClick={() => onNavigate('pos')}
            className="inline-flex h-9 items-center gap-1.5 rounded-[4px] bg-[#17548C] px-4 text-[13px] font-bold text-white hover:bg-[#123F69]"
          >
            <ShoppingCart className="h-4 w-4" />
            فتح شاشة البيع
          </button>
        </div>
      </div>

      {/* Authoritative KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-[8px] border border-[#DCE2E8] bg-white p-4">
          <div className="text-[12px] font-medium text-[#5A6875]">إيراد المبيعات</div>
          <div className="mt-1 text-[20px] font-bold text-[#16202A] tabular-nums">
            {formatEGP(summary?.profit?.salesRevenue ?? 0)}
          </div>
          <div className="mt-1 text-[11px] text-[#5A6875]">عدد الفواتير: {summary?.invoiceCount ?? 0}</div>
        </div>

        <div className="rounded-[8px] border border-[#DCE2E8] bg-white p-4">
          <div className="text-[12px] font-medium text-[#5A6875]">مبيعات آجلة (متبقي)</div>
          <div className="mt-1 text-[20px] font-bold text-[#16202A] tabular-nums">
            {formatEGP(summary?.deferredTotal ?? 0)}
          </div>
          <div className="mt-1 text-[11px] text-[#5A6875]">نقدي مباشر: {formatEGP(summary?.cashTotal ?? 0)}</div>
        </div>

        {showProfit ? (
          <>
            <div className="rounded-[8px] border border-[#DCE2E8] bg-white p-4">
              <div className="text-[12px] font-medium text-[#5A6875]">إيراد الصيانة</div>
              <div className="mt-1 text-[20px] font-bold text-[#16202A] tabular-nums">
                {formatEGP(summary?.profit?.repairRevenue ?? 0)}
              </div>
              <div className="mt-1 text-[11px] text-[#5A6875]">
                أوامر نشطة: {openRepairsCount}
              </div>
            </div>

            <div className="rounded-[8px] border border-[#DCE2E8] bg-white p-4">
              <div className="text-[12px] font-medium text-[#5A6875]">صافي الربح (الموحد)</div>
              <div
                className={`mt-1 text-[20px] font-bold tabular-nums ${
                  Number(summary?.profit?.netProfit ?? 0) >= 0 ? 'text-[#1E6B43]' : 'text-[#A32A2A]'
                }`}
              >
                {formatEGP(summary?.profit?.netProfit ?? 0)}
              </div>
              <div className="mt-1 text-[11px] text-[#5A6875]">
                مصروفات: {formatEGP(summary?.profit?.expensesTotal ?? 0)}
              </div>
            </div>
          </>
        ) : (
          <>
            <div className="rounded-[8px] border border-[#DCE2E8] bg-white p-4">
              <div className="text-[12px] font-medium text-[#5A6875]">أوامر صيانة مفتوحة</div>
              <div className="mt-1 text-[20px] font-bold text-[#16202A] tabular-nums">{openRepairsCount}</div>
              <div className="mt-1 text-[11px] text-[#5A6875]">قيد الفحص أو الصيانة</div>
            </div>
            <div className="rounded-[8px] border border-[#DCE2E8] bg-white p-4">
              <div className="text-[12px] font-medium text-[#5A6875]">تنبيهات نواقص</div>
              <div className="mt-1 text-[20px] font-bold text-[#8A5A06] tabular-nums">{lowCount}</div>
              <div className="mt-1 text-[11px] text-[#5A6875]">أصناف ناقصة أو نافذة</div>
            </div>
          </>
        )}
      </div>

      {/* Main Grid: Branch Chart + Operational Alerts & Quick Actions */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 rounded-[8px] border border-[#DCE2E8] bg-white p-4">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-[14px] font-bold text-[#16202A]">
              {chartData.length > 0 ? 'مقارنة أداء الفروع' : 'أداء الموظفين والمبيعات'}
            </h3>
            <span className="text-[11px] text-[#5A6875]">البيانات من profit_service الموحد</span>
          </div>

          {chartData.length > 0 ? (
            <div className="h-[260px] w-full" dir="ltr">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} margin={{ top: 8, right: 12, left: 0, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#DCE2E8" vertical={false} />
                  <XAxis dataKey="name" tick={{ fontSize: 12, fill: '#16202A' }} />
                  <YAxis tick={{ fontSize: 11, fill: '#5A6875' }} />
                  <Tooltip
                    contentStyle={{
                      borderRadius: 6,
                      borderColor: '#DCE2E8',
                      fontSize: 12,
                      direction: 'rtl',
                    }}
                    formatter={(value: unknown) => formatEGP(Number(value))}
                  />
                  <Bar dataKey="المبيعات" fill="#17548C" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="الصيانة" fill="#4A86BA" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="صافي الربح" fill="#1E6B43" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-[13px]">
                <thead className="border-b border-[#DCE2E8] text-[#5A6875]">
                  <tr>
                    <th className="py-2 text-start font-semibold">الموظف</th>
                    <th className="py-2 text-center font-semibold">عدد الفواتير</th>
                    <th className="py-2 text-end font-semibold">إجمالي المبيعات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#DCE2E8]">
                  {(summary?.employeePerformance || []).length === 0 ? (
                    <tr>
                      <td colSpan={3} className="py-8 text-center text-[#5A6875]">
                        لا توجد مبيعات مسجلة حتى الآن.
                      </td>
                    </tr>
                  ) : (
                    (summary?.employeePerformance || []).map((e) => (
                      <tr key={e.cashierId} className="h-[40px]">
                        <td className="font-semibold text-[#16202A]">
                          <EntityLink type="employee" id={e.cashierId}>{e.cashierName}</EntityLink>
                        </td>
                        <td className="text-center">{e.invoiceCount}</td>
                        <td className="text-end font-bold">{formatEGP(e.salesTotal)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="space-y-4">
          <div className="rounded-[8px] border border-[#DCE2E8] bg-white p-4">
            <h3 className="mb-3 flex items-center gap-1.5 text-[14px] font-bold text-[#16202A]">
              <AlertTriangle className="h-4 w-4 text-[#8A5A06]" />
              تنبيهات التشغيل
            </h3>
            <div className="space-y-2.5 text-[13px]">
              <button
                type="button"
                onClick={() => onNavigate('inventory')}
                className="flex w-full items-center justify-between rounded-[6px] border border-[#DCE2E8] bg-[#FAFBFC] px-3 py-2 hover:bg-[#F4F6F8]"
              >
                <span className="font-medium">أصناف ناقصة أو نافذة</span>
                <StatusBadge status={lowCount > 0 ? 'low' : 'available'} labelOverride={`${lowCount} صنف`} />
              </button>
              <button
                type="button"
                onClick={() => onNavigate('inventory')}
                className="flex w-full items-center justify-between rounded-[6px] border border-[#DCE2E8] bg-[#FAFBFC] px-3 py-2 hover:bg-[#F4F6F8]"
              >
                <span className="font-medium">مخزون راكد (سيريالات)</span>
                <StatusBadge status={deadCount > 0 ? 'dead' : 'available'} labelOverride={`${deadCount} وحدة`} />
              </button>
              <button
                type="button"
                onClick={() => onNavigate('maintenance')}
                className="flex w-full items-center justify-between rounded-[6px] border border-[#DCE2E8] bg-[#FAFBFC] px-3 py-2 hover:bg-[#F4F6F8]"
              >
                <span className="font-medium">أوامر صيانة قيد التنفيذ</span>
                <StatusBadge status={openRepairsCount > 0 ? 'low' : 'available'} labelOverride={`${openRepairsCount} أمر`} />
              </button>
              {can(user, 'installment.view') && (
                <button
                  type="button"
                  onClick={() => onNavigate('installments')}
                  className="flex w-full items-center justify-between rounded-[6px] border border-[#DCE2E8] bg-[#FAFBFC] px-3 py-2 hover:bg-[#F4F6F8]"
                >
                  <span className="font-medium">أقساط مستحقة / متأخرة</span>
                  <StatusBadge status={overdueCount > 0 ? 'out' : 'available'} labelOverride={`${overdueCount} قسط`} />
                </button>
              )}
            </div>
          </div>

          <div className="rounded-[8px] border border-[#DCE2E8] bg-white p-4">
            <h3 className="mb-3 text-[14px] font-bold text-[#16202A]">وصول سريع</h3>
            <div className="grid grid-cols-2 gap-2">
              {[
                { tab: 'pos' as NavTab, label: 'شاشة البيع', icon: ShoppingCart },
                { tab: 'inventory' as NavTab, label: 'المخزون', icon: Package },
                { tab: 'maintenance' as NavTab, label: 'أمر صيانة', icon: Wrench },
                { tab: 'day-close' as NavTab, label: 'إغلاق اليوم', icon: Calculator },
              ].map((qa) => {
                const Icon = qa.icon;
                return (
                  <button
                    key={qa.tab}
                    type="button"
                    onClick={() => onNavigate(qa.tab)}
                    className="flex items-center justify-between rounded-[4px] border border-[#DCE2E8] bg-white px-2.5 py-2 text-[12px] font-semibold text-[#16202A] hover:border-[#17548C] hover:bg-[#E8F0F8] hover:text-[#17548C] transition"
                  >
                    <span className="flex items-center gap-1.5">
                      <Icon className="h-3.5 w-3.5" />
                      {qa.label}
                    </span>
                    <ArrowUpRight className="h-3.5 w-3.5 opacity-60" />
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
