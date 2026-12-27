import type { ErpUser } from '@/src/types/erp';

/**
 * Format currency in Western digits (0-9) with thousands separator and 2 decimals.
 */
export function formatEGP(value: string | number | null | undefined, showUnit = true): string {
  const num = Number(value ?? 0);
  if (!Number.isFinite(num)) return showUnit ? '0.00 ج.م' : '0.00';
  const formatted = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(num);
  return showUnit ? `${formatted} ج.م` : formatted;
}

export function formatNumber(value: string | number | null | undefined, decimals = 0): string {
  const num = Number(value ?? 0);
  if (!Number.isFinite(num)) return '0';
  return new Intl.NumberFormat('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(num);
}

/**
 * Parse a decimal string safely to integer piasters (exact math for client previews).
 */
export function toPiasters(value: string | number | null | undefined): number {
  const n = Number(value ?? 0);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100);
}

export function fromPiasters(piasters: number): string {
  return (piasters / 100).toFixed(2);
}

export function formatCairoDate(value: string | Date | null | undefined): string {
  if (!value) return '—';
  const d = typeof value === 'string' ? new Date(value) : value;
  if (Number.isNaN(d.getTime())) return String(value);
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Cairo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
}

export function formatCairoDateTime(value: string | Date | null | undefined): string {
  if (!value) return '—';
  const d = typeof value === 'string' ? new Date(value) : value;
  if (Number.isNaN(d.getTime())) return String(value);
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Cairo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(d);
}

export function todayCairoISO(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Cairo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

export function nextMonthCairoISO(monthsAhead = 1): string {
  const now = new Date();
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + monthsAhead, Math.min(now.getUTCDate(), 28)));
  return d.toISOString().slice(0, 10);
}

export function buildWhatsAppUrl(phone: string | null | undefined, message: string): string {
  const digits = String(phone ?? '').replace(/\D/g, '');
  let normalized = digits;
  if (digits.startsWith('01') && digits.length === 11) {
    normalized = `2${digits}`;
  } else if (digits.startsWith('1') && digits.length === 10) {
    normalized = `20${digits}`;
  }
  const encoded = encodeURIComponent(message);
  return `https://wa.me/${normalized}?text=${encoded}`;
}

export function can(user: ErpUser | null | undefined, key: string): boolean {
  if (!user) return false;
  if (user.roleKey === 'admin') return true;
  return Boolean(user.permissions?.[key]);
}

export const PAYMENT_METHOD_AR: Record<string, string> = {
  cash: 'نقدي',
  wallet: 'محفظة',
  transfer: 'تحويل',
  deferred: 'آجل',
  mixed: 'دفع مقسّم',
  supplier_account: 'آجل (حساب مورد)',
};

export const DRAWER_LABELS_AR: Record<string, string> = {
  cash: 'كاش',
  accessories: 'إكسسوار',
  maintenance: 'صيانة',
  wallets: 'محافظ',
};

export const REPAIR_STATUS_AR: Record<string, string> = {
  received: 'استلام',
  diagnosing: 'فحص',
  waiting_parts: 'انتظار قطعة',
  in_progress: 'صيانة',
  ready: 'جاهز',
  delivered: 'تسليم',
  cancelled: 'ملغي',
};

export const WALLET_TX_TYPE_AR: Record<string, string> = {
  deposit: 'إيداع',
  withdraw: 'سحب',
  transfer_out: 'تحويل صادر',
  transfer_in: 'تحويل وارد',
  fee: 'رسوم',
  adjustment: 'تسوية',
};

export const CONTRACT_STATUS_AR: Record<string, string> = {
  draft: 'مسودة',
  active: 'ساري',
  settled: 'مسدد بالكامل',
  defaulted: 'متعثر',
  cancelled: 'ملغي',
};

export const INSTALLMENT_STATUS_AR: Record<string, string> = {
  due: 'مستحق',
  partial: 'سداد جزئي',
  paid: 'مدفوع',
  overdue: 'متأخر',
  cancelled: 'ملغي',
};
