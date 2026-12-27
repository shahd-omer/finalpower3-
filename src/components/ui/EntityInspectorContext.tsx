import React, { createContext, useContext, useState, useCallback, useMemo } from 'react';

export type EntityType =
  | 'customer'
  | 'supplier'
  | 'product'
  | 'employee'
  | 'invoice'
  | 'wallet'
  | 'branch'
  | 'repair'
  | 'purchase'
  | 'contract';

export interface EntityTarget {
  type: EntityType;
  id: number;
  label?: string;
  by?: 'employee' | 'auto';
}

export const ENTITY_TYPE_LABELS: Record<EntityType, string> = {
  customer: 'العميل',
  supplier: 'المورد',
  product: 'الصنف',
  employee: 'الموظف',
  invoice: 'الفاتورة',
  wallet: 'المحفظة',
  branch: 'الفرع',
  repair: 'أمر الصيانة',
  purchase: 'فاتورة الشراء',
  contract: 'عقد التقسيط',
};

interface EntityInspectorContextValue {
  stack: EntityTarget[];
  current: EntityTarget | null;
  refreshKey: number;
  openEntity: (type: EntityType, id: number | null | undefined, label?: string, by?: 'employee' | 'auto') => void;
  goBack: () => void;
  close: () => void;
  triggerGlobalRefresh: () => void;
  onDataChanged?: () => void;
}

const EntityInspectorContext = createContext<EntityInspectorContextValue | null>(null);

export function EntityInspectorProvider({
  children,
  onDataChanged,
}: {
  children: React.ReactNode;
  onDataChanged?: () => void;
}) {
  const [stack, setStack] = useState<EntityTarget[]>([]);
  const [refreshKey, setRefreshKey] = useState(0);

  const openEntity = useCallback(
    (type: EntityType, id: number | null | undefined, label?: string, by?: 'employee' | 'auto') => {
      if (!id || !Number.isFinite(Number(id)) || Number(id) <= 0) return;
      const numId = Number(id);
      setStack((prev) => {
        const top = prev[prev.length - 1];
        if (top && top.type === type && top.id === numId) return prev;
        return [...prev.slice(-14), { type, id: numId, label, by }];
      });
    },
    [],
  );

  const goBack = useCallback(() => {
    setStack((prev) => (prev.length > 1 ? prev.slice(0, -1) : []));
  }, []);

  const close = useCallback(() => {
    setStack([]);
  }, []);

  const triggerGlobalRefresh = useCallback(() => {
    setRefreshKey((k) => k + 1);
    onDataChanged?.();
  }, [onDataChanged]);

  const current = stack.length > 0 ? stack[stack.length - 1] : null;

  const value = useMemo<EntityInspectorContextValue>(
    () => ({ stack, current, refreshKey, openEntity, goBack, close, triggerGlobalRefresh, onDataChanged }),
    [stack, current, refreshKey, openEntity, goBack, close, triggerGlobalRefresh, onDataChanged],
  );

  return <EntityInspectorContext.Provider value={value}>{children}</EntityInspectorContext.Provider>;
}

export function useEntityInspector() {
  const ctx = useContext(EntityInspectorContext);
  if (!ctx) {
    throw new Error('useEntityInspector must be used within EntityInspectorProvider');
  }
  return ctx;
}

interface EntityLinkProps {
  type: EntityType;
  id: number | null | undefined;
  children: React.ReactNode;
  className?: string;
  label?: string;
  by?: 'employee' | 'auto';
  title?: string;
}

export function EntityLink({ type, id, children, className = '', label, by, title }: EntityLinkProps) {
  const ctx = useContext(EntityInspectorContext);
  if (!id || !ctx) {
    return <span className={className}>{children}</span>;
  }
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        ctx.openEntity(type, id, label || (typeof children === 'string' ? children : undefined), by);
      }}
      title={title || `عرض تفاصيل ${ENTITY_TYPE_LABELS[type]}`}
      className={`text-[#17548C] hover:text-[#123F69] hover:underline font-medium text-start transition-colors cursor-pointer inline-flex items-center gap-1 ${className}`}
    >
      {children}
    </button>
  );
}
