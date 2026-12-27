import React, { useEffect } from 'react';
import { X, CheckCircle2, AlertCircle, Info } from 'lucide-react';

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  children,
  size = 'md',
  footer,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  footer?: React.ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const maxW = {
    sm: 'max-w-md',
    md: 'max-w-xl',
    lg: 'max-w-3xl',
    xl: 'max-w-5xl',
  }[size];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#16202A]/45 p-3 sm:p-4 no-print">
      <div
        className={`w-full ${maxW} max-h-[92vh] flex flex-col rounded-[8px] border border-[#DCE2E8] bg-white shadow-lg overflow-hidden`}
        role="dialog"
        aria-modal="true"
      >
        <div className="flex items-start justify-between gap-3 border-b border-[#DCE2E8] bg-[#FAFBFC] px-4 py-3">
          <div className="min-w-0">
            <h3 className="text-[15px] font-bold text-[#16202A] truncate">{title}</h3>
            {subtitle && <p className="text-[12px] text-[#5A6875] mt-0.5">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[4px] border border-transparent text-[#5A6875] hover:border-[#DCE2E8] hover:bg-white hover:text-[#16202A] transition"
            aria-label="إغلاق"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-4">{children}</div>
        {footer && (
          <div className="flex items-center justify-end gap-2 border-t border-[#DCE2E8] bg-[#FAFBFC] px-4 py-2.5">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}

export interface ToastMessage {
  id: number;
  kind: 'success' | 'error' | 'info';
  text: string;
}

export function ToastStack({ toasts, onDismiss }: { toasts: ToastMessage[]; onDismiss: (id: number) => void }) {
  if (toasts.length === 0) return null;
  return (
    <div className="fixed bottom-4 start-4 z-[60] flex flex-col gap-2 max-w-sm no-print">
      {toasts.map((t) => {
        const cls =
          t.kind === 'success'
            ? 'border-[#C6E3D3] bg-[#E7F3EC] text-[#1E6B43]'
            : t.kind === 'error'
              ? 'border-[#F0C9C9] bg-[#FBE9E9] text-[#A32A2A]'
              : 'border-[#C6D8EC] bg-[#E8F0F8] text-[#17548C]';
        const Icon = t.kind === 'success' ? CheckCircle2 : t.kind === 'error' ? AlertCircle : Info;
        return (
          <div
            key={t.id}
            className={`flex items-start gap-2 rounded-[6px] border px-3 py-2.5 text-[13px] font-medium shadow-sm ${cls}`}
          >
            <Icon className="h-4 w-4 shrink-0 mt-0.5" />
            <span className="flex-1 leading-snug">{t.text}</span>
            <button type="button" onClick={() => onDismiss(t.id)} className="opacity-70 hover:opacity-100">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
