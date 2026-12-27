import React from 'react';

export type StockBadgeStatus = 'available' | 'low' | 'out' | 'dead';

const STOCK_STYLE_MAP: Record<StockBadgeStatus, { text: string; bg: string; border: string; dot: string; label: string }> = {
  available: {
    text: '#1E6B43',
    bg: '#E7F3EC',
    border: '#C6E3D3',
    dot: '#1E6B43',
    label: 'متوفر',
  },
  low: {
    text: '#8A5A06',
    bg: '#FBF1DE',
    border: '#EFD9AC',
    dot: '#8A5A06',
    label: 'ناقص',
  },
  out: {
    text: '#A32A2A',
    bg: '#FBE9E9',
    border: '#F0C9C9',
    dot: '#A32A2A',
    label: 'خلص',
  },
  dead: {
    text: '#4F5B66',
    bg: '#EDF0F3',
    border: '#D8DEE4',
    dot: '#4F5B66',
    label: 'راكد',
  },
};

export function StatusBadge({ status, labelOverride }: { status: StockBadgeStatus; labelOverride?: string }) {
  const s = STOCK_STYLE_MAP[status];
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-[6px] border px-2 py-0.5 text-[12px] font-semibold leading-5 whitespace-nowrap"
      style={{ color: s.text, backgroundColor: s.bg, borderColor: s.border }}
    >
      <span className="h-1.5 w-1.5 rounded-full shrink-0" style={{ backgroundColor: s.dot }} />
      {labelOverride ?? s.label}
    </span>
  );
}

export function DrawerDiffBadge({ diff }: { diff: number }) {
  if (Math.abs(diff) < 0.005) {
    return <StatusBadge status="available" labelOverride="مطابق" />;
  }
  if (diff > 0) {
    return <StatusBadge status="low" labelOverride="زيادة" />;
  }
  return <StatusBadge status="out" labelOverride="فرق" />;
}

export function ToneBadge({
  tone,
  children,
}: {
  tone: 'neutral' | 'brand' | 'success' | 'warn' | 'danger';
  children: React.ReactNode;
}) {
  const styles: Record<string, string> = {
    neutral: 'bg-[#EDF0F3] text-[#4F5B66] border-[#D8DEE4]',
    brand: 'bg-[#E8F0F8] text-[#17548C] border-[#C6D8EC]',
    success: 'bg-[#E7F3EC] text-[#1E6B43] border-[#C6E3D3]',
    warn: 'bg-[#FBF1DE] text-[#8A5A06] border-[#EFD9AC]',
    danger: 'bg-[#FBE9E9] text-[#A32A2A] border-[#F0C9C9]',
  };
  return (
    <span className={`inline-flex items-center gap-1 rounded-[6px] border px-2 py-0.5 text-[12px] font-semibold whitespace-nowrap ${styles[tone]}`}>
      {children}
    </span>
  );
}
