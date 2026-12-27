import React, { useState, useEffect, useRef } from 'react';
import { Search, X, Loader2 } from 'lucide-react';
import { api } from '@/src/lib/api';
import { useEntityInspector, ENTITY_TYPE_LABELS, type EntityType } from './EntityInspectorContext';

interface SearchResult {
  entityType: EntityType;
  id: number;
  title: string;
  subtitle: string;
  meta?: string;
}

export function GlobalSearchButton({ lang }: { lang: 'ar' | 'en' }) {
  const { openEntity } = useEntityInspector();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen(true);
      } else if (e.key === 'Escape' && open) {
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  useEffect(() => {
    if (open) {
      window.setTimeout(() => inputRef.current?.focus(), 40);
    } else {
      setQuery('');
      setResults([]);
    }
  }, [open]);

  useEffect(() => {
    const q = query.trim();
    if (!open || q.length < 1) {
      setResults([]);
      return;
    }
    const timer = window.setTimeout(async () => {
      setLoading(true);
      try {
        const res = await api.get<{ results: SearchResult[] }>(`/global-search?q=${encodeURIComponent(q)}`);
        setResults(res.results || []);
      } catch {
        setResults([]);
      } finally {
        setLoading(false);
      }
    }, 220);
    return () => window.clearTimeout(timer);
  }, [query, open]);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex h-8 items-center gap-1.5 rounded-[4px] border border-[#DCE2E8] bg-[#FAFBFC] px-2.5 text-[12px] text-[#5A6875] hover:border-[#17548C] hover:text-[#16202A] transition cursor-pointer"
        title="بحث شامل (Ctrl+K)"
      >
        <Search className="h-3.5 w-3.5" />
        <span className="hidden md:inline">{lang === 'ar' ? 'بحث شامل...' : 'Search...'}</span>
        <kbd className="hidden lg:inline rounded bg-white border border-[#DCE2E8] px-1 text-[10px] font-mono">
          Ctrl+K
        </kbd>
      </button>

      {open && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center bg-[#16202A]/40 pt-16 px-3"
          onClick={() => setOpen(false)}
          dir="rtl"
        >
          <div
            className="w-full max-w-xl rounded-[6px] border border-[#DCE2E8] bg-white shadow-xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2 border-b border-[#DCE2E8] px-3 py-2.5">
              <Search className="h-4 w-4 text-[#5A6875] shrink-0" />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="ابحث عن عميل، مورد، صنف، فاتورة، صيانة، شراء، عقد، محفظة، فرع أو موظف..."
                className="flex-1 text-[13px] text-[#16202A] focus:outline-none"
              />
              {loading && <Loader2 className="h-4 w-4 animate-spin text-[#17548C]" />}
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="p-1 text-[#5A6875] hover:text-[#16202A] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="max-h-96 overflow-y-auto divide-y divide-[#DCE2E8]">
              {!query.trim() && (
                <div className="p-6 text-center text-[12px] text-[#5A6875]">
                  اكتب اسماً أو رقماً أو باركود للوصول المباشر لأي سجل في النظام.
                </div>
              )}
              {query.trim() && !loading && results.length === 0 && (
                <div className="p-6 text-center text-[12px] text-[#5A6875]">لا توجد نتائج مطابقة.</div>
              )}
              {results.map((r) => (
                <button
                  key={`${r.entityType}-${r.id}`}
                  type="button"
                  onClick={() => {
                    openEntity(r.entityType, r.id, r.title);
                    setOpen(false);
                  }}
                  className="flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-start hover:bg-[#E8F0F8]/70 transition cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] font-bold text-[#17548C] bg-[#E8F0F8] px-1.5 py-0.5 rounded">
                        {ENTITY_TYPE_LABELS[r.entityType]}
                      </span>
                      <span className="text-[13px] font-semibold text-[#16202A] truncate">{r.title}</span>
                    </div>
                    <div className="text-[11px] text-[#5A6875] truncate mt-0.5">{r.subtitle}</div>
                  </div>
                  {r.meta && <span className="text-[12px] font-semibold tabular-nums text-[#16202A] shrink-0">{r.meta}</span>}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
