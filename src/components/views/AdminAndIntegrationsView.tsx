import React, { useEffect, useState, useCallback } from 'react';
import { Plus, KeyRound, DatabaseBackup, RefreshCw } from 'lucide-react';
import { api } from '@/src/lib/api';
import { formatCairoDateTime, formatEGP } from '@/src/lib/format';
import type { Branch } from '@/src/types/erp';
import { Modal } from '@/src/components/ui/Modal';
import { ToneBadge } from '@/src/components/ui/StatusBadge';
import { EntityLink, useEntityInspector } from '@/src/components/ui/EntityInspectorContext';

type AdminTab = 'users' | 'roles' | 'branches' | 'settings' | 'integrations' | 'audit' | 'alerts';

export function AdminAndIntegrationsView({
  branches,
  onReloadBranches,
  notify,
}: {
  branches: Branch[];
  onReloadBranches: () => Promise<void>;
  notify: (kind: 'success' | 'error' | 'info', text: string) => void;
}) {
  const [tab, setTab] = useState<AdminTab>('users');
  const [users, setUsers] = useState<any[]>([]);
  const [rolesData, setRolesData] = useState<{ permissionKeys: string[]; roles: any[] }>({ permissionKeys: [], roles: [] });
  const [auditRows, setAuditRows] = useState<any[]>([]);
  const [alerts, setAlerts] = useState<any[]>([]);
  const [apiKeys, setApiKeys] = useState<any[]>([]);
  const [createdKeyOnce, setCreatedKeyOnce] = useState<string | null>(null);
  const [taxInfo, setTaxInfo] = useState<any>(null);
  const [delivery, setDelivery] = useState<any>(null);
  const [backups, setBackups] = useState<any[]>([]);
  const [syncStatus, setSyncStatus] = useState<any>(null);

  const [addUserOpen, setAddUserOpen] = useState(false);
  const [userForm, setUserForm] = useState({ name: '', phone: '', email: '', password: '', roleId: '', branchIds: [] as number[] });
  const [addBranchOpen, setAddBranchOpen] = useState(false);
  const [branchForm, setBranchForm] = useState({ nameAr: '', nameEn: '', address: '', phone: '' });
  const [newKeyName, setNewKeyName] = useState('');
  const [settingKey, setSettingKey] = useState('dead_stock_days');
  const [settingVal, setSettingVal] = useState('45');
  const [newCoName, setNewCoName] = useState('');
  const [newCoPhone, setNewCoPhone] = useState('');

  const load = useCallback(async () => {
    try {
      const [uRows, rData, aud, al, keys, tax, dlv, bks, syn] = await Promise.all([
        api.get('/users'),
        api.get('/roles'),
        api.get('/audit-log', { limit: 60 }),
        api.get('/owner-alerts'),
        api.get('/api-keys'),
        api.get('/tax-settings'),
        api.get('/delivery'),
        api.get('/backups'),
        api.get('/sync/status'),
      ]);
      setUsers(uRows);
      setRolesData(rData);
      setAuditRows(aud);
      setAlerts(al);
      setApiKeys(keys);
      setTaxInfo(tax);
      setDelivery(dlv);
      setBackups(bks);
      setSyncStatus(syn);
      if (rData.roles.length > 0 && !userForm.roleId) {
        setUserForm((f) => ({ ...f, roleId: String(rData.roles[1]?.id || rData.roles[0].id), branchIds: branches[0] ? [branches[0].id] : [] }));
      }
    } catch (err) {
      notify('error', (err as Error).message);
    }
  }, [notify, branches, userForm.roleId]);

  const { refreshKey } = useEntityInspector();

  useEffect(() => {
    load();
  }, [load, refreshKey]);

  const handleAddDeliveryCo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCoName.trim()) return;
    try {
      await api.post('/delivery/companies', { name: newCoName.trim(), phone: newCoPhone.trim() || null });
      notify('success', 'تم إضافة شركة التوصيل.');
      setNewCoName('');
      setNewCoPhone('');
      load();
    } catch (err) {
      notify('error', (err as Error).message);
    }
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.post('/users', {
        ...userForm,
        roleId: Number(userForm.roleId),
        branchIds: userForm.branchIds.length ? userForm.branchIds : branches.map((b) => b.id),
      });
      notify('success', 'تم إضافة المستخدم بنجاح.');
      setAddUserOpen(false);
      setUserForm({ name: '', phone: '', email: '', password: '', roleId: String(rolesData.roles[1]?.id || ''), branchIds: branches[0] ? [branches[0].id] : [] });
      load();
    } catch (err) {
      notify('error', (err as Error).message);
    }
  };

  const handleTogglePerm = async (role: any, permKey: string) => {
    const next = { ...role.permissions, [permKey]: !role.permissions[permKey] };
    try {
      await api.put(`/roles/${role.id}/permissions`, { permissions: next });
      notify('success', `تم تحديث صلاحيات ${role.name}`);
      load();
    } catch (err) {
      notify('error', (err as Error).message);
    }
  };

  const handleCreateBranch = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.post('/branches', branchForm);
      notify('success', 'تم إنشاء الفرع والمخزن والدروج الأربعة تلقائياً.');
      setAddBranchOpen(false);
      setBranchForm({ nameAr: '', nameEn: '', address: '', phone: '' });
      await onReloadBranches();
      load();
    } catch (err) {
      notify('error', (err as Error).message);
    }
  };

  const handleCreateApiKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newKeyName.trim()) return;
    try {
      const res = await api.post('/api-keys', { name: newKeyName.trim() });
      setCreatedKeyOnce(res.plainKeyOnce);
      setNewKeyName('');
      load();
    } catch (err) {
      notify('error', (err as Error).message);
    }
  };

  const handleSaveSetting = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      let parsed: unknown = settingVal;
      try {
        parsed = JSON.parse(settingVal);
      } catch {
        parsed = settingVal;
      }
      await api.put('/settings', { key: settingKey, valueJson: parsed });
      notify('success', 'تم حفظ الإعداد.');
    } catch (err) {
      notify('error', (err as Error).message);
    }
  };

  const handleBackupLog = async () => {
    try {
      await api.post('/backups/record', { kind: 'manual_snapshot' });
      notify('info', 'تم تسجيل طلب النسخ الاحتياطي.');
      load();
    } catch (err) {
      notify('error', (err as Error).message);
    }
  };

  return (
    <div className="p-4 max-w-[1400px] mx-auto space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: 'users', label: 'المستخدمون' },
            { id: 'roles', label: 'مصفوفة الصلاحيات' },
            { id: 'branches', label: 'الفروع' },
            { id: 'settings', label: 'الإعدادات' },
            { id: 'integrations', label: 'التكاملات (الموقع/الضريبة/التوصيل)' },
            { id: 'audit', label: 'سجل التدقيق' },
            { id: 'alerts', label: `تنبيهات المالك (${alerts.length})` },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id as AdminTab)}
              className={`h-8 rounded-[4px] px-3 text-[12px] font-bold ${tab === t.id ? 'bg-[#E8F0F8] text-[#17548C]' : 'text-[#5A6875] hover:bg-white'}`}
            >
              {t.label}
            </button>
          ))}
        </div>
        <button type="button" onClick={load} className="inline-flex h-8 items-center gap-1 rounded-[4px] border border-[#DCE2E8] bg-white px-2.5 text-[12px]">
          <RefreshCw className="h-3.5 w-3.5" /> تحديث
        </button>
      </div>

      {tab === 'users' && (
        <div className="space-y-3">
          <div className="flex justify-end">
            <button type="button" onClick={() => setAddUserOpen(true)} className="inline-flex h-8 items-center gap-1 rounded-[4px] bg-[#17548C] px-3 text-[12px] font-bold text-white">
              <Plus className="h-3.5 w-3.5" /> مستخدم جديد
            </button>
          </div>
          <div className="rounded-[8px] border border-[#DCE2E8] bg-white overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead className="border-b border-[#DCE2E8] bg-[#FAFBFC] text-[#5A6875]">
                <tr>
                  <th className="p-2.5 text-start font-semibold">الاسم</th>
                  <th className="p-2.5 text-center font-semibold">الموبايل</th>
                  <th className="p-2.5 text-center font-semibold">الدور</th>
                  <th className="p-2.5 text-center font-semibold">الفروع المصرّح بها</th>
                  <th className="p-2.5 text-center font-semibold">الحالة</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DCE2E8]">
                {users.map((u) => (
                  <tr key={u.id} className="h-[42px]">
                    <td className="px-2.5 font-bold">
                      <EntityLink type="employee" id={u.id}>{u.name}</EntityLink>
                    </td>
                    <td className="px-2.5 text-center font-mono text-[12px]">{u.phone}</td>
                    <td className="px-2.5 text-center"><ToneBadge tone="brand">{u.roleName}</ToneBadge></td>
                    <td className="px-2.5 text-center text-[12px]">{u.branchIds?.length || 0} فرع</td>
                    <td className="px-2.5 text-center"><ToneBadge tone={u.active ? 'success' : 'danger'}>{u.active ? 'نشط' : 'موقوف'}</ToneBadge></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'roles' && (
        <div className="rounded-[8px] border border-[#DCE2E8] bg-white overflow-x-auto">
          <table className="w-full text-[12px]">
            <thead className="border-b border-[#DCE2E8] bg-[#FAFBFC] text-[#5A6875]">
              <tr>
                <th className="p-2 text-start font-semibold">الصلاحية</th>
                {rolesData.roles.map((r) => (
                  <th key={r.id} className="p-2 text-center font-semibold">{r.name}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#DCE2E8]">
              {rolesData.permissionKeys.map((pk) => (
                <tr key={pk} className="h-[36px]">
                  <td className="px-2.5 font-mono text-[11px] font-semibold">{pk}</td>
                  {rolesData.roles.map((r) => (
                    <td key={r.id} className="text-center">
                      <input
                        type="checkbox"
                        disabled={r.key === 'admin'}
                        checked={Boolean(r.permissions?.[pk])}
                        onChange={() => handleTogglePerm(r, pk)}
                      />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'branches' && (
        <div className="space-y-3">
          <div className="flex justify-end">
            <button type="button" onClick={() => setAddBranchOpen(true)} className="inline-flex h-8 items-center gap-1 rounded-[4px] bg-[#17548C] px-3 text-[12px] font-bold text-white">
              <Plus className="h-3.5 w-3.5" /> إضافة فرع جديد
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {branches.map((b) => (
              <div key={b.id} className="rounded-[8px] border border-[#DCE2E8] bg-white p-4 space-y-1">
                <div className="text-[15px] font-bold">
                  <EntityLink type="branch" id={b.id}>{b.nameAr}</EntityLink>
                </div>
                <div className="text-[12px] text-[#5A6875]">{b.nameEn}</div>
                <div className="text-[12px]">{b.address || 'الإسكندرية، مصر'}</div>
                <div className="text-[12px] font-mono">{b.phone || '—'}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'settings' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <form onSubmit={handleSaveSetting} className="rounded-[8px] border border-[#DCE2E8] bg-white p-4 space-y-3 text-[13px]">
            <h3 className="font-bold text-[14px]">تعديل إعدادات النظام</h3>
            <select value={settingKey} onChange={(e) => setSettingKey(e.target.value)} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-2">
              <option value="dead_stock_days">حد أيام المخزون الراكد (dead_stock_days)</option>
              <option value="daily_discount_cap">سقف الخصم اليومي للموظف (daily_discount_cap)</option>
              <option value="vat_percent">نسبة ضريبة القيمة المضافة</option>
            </select>
            <input value={settingVal} onChange={(e) => setSettingVal(e.target.value)} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-3 font-bold" />
            <button type="submit" className="h-9 w-full rounded-[4px] bg-[#17548C] font-bold text-white">حفظ الإعداد</button>
          </form>

          <div className="rounded-[8px] border border-[#DCE2E8] bg-white p-4 space-y-3 text-[13px]">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-[14px]">النسخ الاحتياطي والمزامنة</h3>
              <button type="button" onClick={handleBackupLog} className="inline-flex h-8 items-center gap-1 rounded-[4px] border border-[#DCE2E8] px-2.5 text-[12px] font-semibold">
                <DatabaseBackup className="h-3.5 w-3.5" /> تسجيل نسخة
              </button>
            </div>
            <div className="text-[12px] text-[#5A6875]">
              معلقة بالمزامنة: <strong>{syncStatus?.pendingCount ?? 0}</strong> · تعارضات: <strong>{syncStatus?.conflictCount ?? 0}</strong>
            </div>
            <div className="space-y-1 max-h-32 overflow-y-auto text-[11px]">
              {backups.map((bk) => (
                <div key={bk.id} className="flex justify-between rounded-[4px] border border-[#DCE2E8] px-2.5 py-1">
                  <span>{bk.kind} — {bk.status}</span>
                  <span>{formatCairoDateTime(bk.createdAt)}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {tab === 'integrations' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="rounded-[8px] border border-[#DCE2E8] bg-white p-4 space-y-3">
            <h3 className="flex items-center gap-1.5 text-[14px] font-bold">
              <KeyRound className="h-4 w-4 text-[#17548C]" /> مفاتيح API لموقع jacob-store.org
            </h3>
            <form onSubmit={handleCreateApiKey} className="flex gap-2">
              <input value={newKeyName} onChange={(e) => setNewKeyName(e.target.value)} placeholder="اسم المفتاح (مثال: المتجر الإلكتروني)" className="h-9 flex-1 rounded-[4px] border border-[#DCE2E8] px-3 text-[12px]" />
              <button type="submit" className="h-9 rounded-[4px] bg-[#17548C] px-3 text-[12px] font-bold text-white">إنشاء</button>
            </form>
            {createdKeyOnce && (
              <div className="rounded-[4px] border border-[#C6E3D3] bg-[#E7F3EC] p-2.5 text-[12px] text-[#1E6B43]">
                انسخ المفتاح الآن (لن يظهر مرة أخرى): <code className="block mt-1 font-mono font-bold break-all">{createdKeyOnce}</code>
              </div>
            )}
            <div className="space-y-1 text-[12px]">
              {apiKeys.map((k) => (
                <div key={k.id} className="flex justify-between rounded-[4px] border border-[#DCE2E8] px-3 py-1.5">
                  <span>{k.name} · <code className="font-mono">{k.keyPrefix}...</code></span>
                  <ToneBadge tone={k.active ? 'success' : 'neutral'}>{k.active ? 'نشط' : 'ملغي'}</ToneBadge>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-[8px] border border-[#DCE2E8] bg-white p-4 space-y-3 text-[12px]">
            <h3 className="text-[14px] font-bold">الفاتورة الضريبية (ETA) والتوصيل (COD)</h3>
            <div className="rounded-[4px] border border-[#DCE2E8] bg-[#FAFBFC] p-3">
              <div>الاسم القانوني: <strong>{taxInfo?.settings?.legalName || 'Jacob Store'}</strong></div>
              <div>التسجيل الضريبي: <strong>{taxInfo?.settings?.taxRegistrationNo || '—'}</strong></div>
              <div>نسبة الضريبة: <strong>{Number(taxInfo?.settings?.vatPercent || 14)}%</strong> ({taxInfo?.settings?.vatEnabled ? 'مفعّلة' : 'معطّلة'})</div>
              <div>ربط مصلحة الضرائب الحقيقي: <strong>{taxInfo?.etaConfigured ? 'متصل' : 'وضع تجريبي (Sandbox)'}</strong></div>
            </div>
            <div className="space-y-2">
              <div className="font-bold">شركات التوصيل ({delivery?.companies?.length || 0})</div>
              <form onSubmit={handleAddDeliveryCo} className="flex gap-1.5">
                <input required placeholder="اسم شركة شحن جديدة" value={newCoName} onChange={(e) => setNewCoName(e.target.value)} className="h-8 flex-1 rounded-[4px] border border-[#DCE2E8] px-2 text-[12px]" />
                <input placeholder="هاتف" value={newCoPhone} onChange={(e) => setNewCoPhone(e.target.value)} className="h-8 w-28 rounded-[4px] border border-[#DCE2E8] px-2 text-[12px]" />
                <button type="submit" className="h-8 rounded-[4px] bg-[#17548C] px-2.5 text-[11px] font-bold text-white">إضافة</button>
              </form>
              <div className="flex flex-wrap gap-1.5">
                {(delivery?.companies || []).map((c: any) => (
                  <ToneBadge key={c.id} tone="brand">{c.name}</ToneBadge>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {tab === 'audit' && (
        <div className="rounded-[8px] border border-[#DCE2E8] bg-white overflow-x-auto">
          <table className="w-full text-[12px]">
            <thead className="border-b border-[#DCE2E8] bg-[#FAFBFC] text-[#5A6875]">
              <tr>
                <th className="p-2 text-start font-semibold">العملية</th>
                <th className="p-2 text-center font-semibold">الجدول</th>
                <th className="p-2 text-center font-semibold">المستخدم</th>
                <th className="p-2 text-start font-semibold">السبب</th>
                <th className="p-2 text-center font-semibold">التاريخ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#DCE2E8]">
              {auditRows.map((a) => (
                <tr key={a.id} className="h-[36px]">
                  <td className="px-2.5 font-mono font-semibold text-[#17548C]">{a.action}</td>
                  <td className="px-2.5 text-center font-mono">{a.tableName}</td>
                  <td className="px-2.5 text-center">
                    {a.userId ? <EntityLink type="employee" id={a.userId}>{a.userName || '—'}</EntityLink> : (a.userName || '—')}
                  </td>
                  <td className="px-2.5 text-[#5A6875]">{a.reason || '—'}</td>
                  <td className="px-2.5 text-center text-[#5A6875]">{formatCairoDateTime(a.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'alerts' && (
        <div className="space-y-2">
          {alerts.length === 0 ? (
            <div className="rounded-[8px] border border-[#DCE2E8] bg-white py-10 text-center text-[13px] text-[#5A6875]">لا توجد تنبيهات للمالك.</div>
          ) : (
            alerts.map((al) => (
              <div key={al.id} className="flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-[#DCE2E8] bg-white p-3 text-[13px]">
                <div>
                  <div className="font-bold text-[#16202A]">{al.message}</div>
                  <div className="text-[11px] text-[#5A6875]">{al.branchName || 'عام'} · {al.userName || 'النظام'} · {formatCairoDateTime(al.createdAt)}</div>
                </div>
                {al.amount && <ToneBadge tone="warn">{formatEGP(al.amount)}</ToneBadge>}
              </div>
            ))
          )}
        </div>
      )}

      {/* Add User Modal */}
      <Modal open={addUserOpen} onClose={() => setAddUserOpen(false)} title="إضافة موظف / مستخدم جديد" size="sm">
        <form onSubmit={handleCreateUser} className="space-y-2.5 text-[13px]">
          <input required placeholder="الاسم" value={userForm.name} onChange={(e) => setUserForm({ ...userForm, name: e.target.value })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-3" />
          <input required placeholder="رقم الموبايل" dir="ltr" value={userForm.phone} onChange={(e) => setUserForm({ ...userForm, phone: e.target.value })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-3 text-end" />
          <input placeholder="البريد الإلكتروني (اختياري لربط Google)" value={userForm.email} onChange={(e) => setUserForm({ ...userForm, email: e.target.value })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-3" />
          <input required type="password" minLength={6} placeholder="كلمة المرور (6 أحرف على الأقل)" value={userForm.password} onChange={(e) => setUserForm({ ...userForm, password: e.target.value })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-3" />
          <select required value={userForm.roleId} onChange={(e) => setUserForm({ ...userForm, roleId: e.target.value })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-2">
            {rolesData.roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
          <button type="submit" className="h-9 w-full rounded-[4px] bg-[#17548C] font-bold text-white">حفظ المستخدم</button>
        </form>
      </Modal>

      {/* Add Branch Modal */}
      <Modal open={addBranchOpen} onClose={() => setAddBranchOpen(false)} title="إضافة فرع جديد" size="sm">
        <form onSubmit={handleCreateBranch} className="space-y-2.5 text-[13px]">
          <input required placeholder="اسم الفرع بالعربية" value={branchForm.nameAr} onChange={(e) => setBranchForm({ ...branchForm, nameAr: e.target.value })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-3" />
          <input required placeholder="اسم الفرع بالإنجليزية" value={branchForm.nameEn} onChange={(e) => setBranchForm({ ...branchForm, nameEn: e.target.value })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-3" />
          <input placeholder="العنوان" value={branchForm.address} onChange={(e) => setBranchForm({ ...branchForm, address: e.target.value })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-3" />
          <input placeholder="الهاتف" value={branchForm.phone} onChange={(e) => setBranchForm({ ...branchForm, phone: e.target.value })} className="h-9 w-full rounded-[4px] border border-[#DCE2E8] px-3" />
          <button type="submit" className="h-9 w-full rounded-[4px] bg-[#17548C] font-bold text-white">إنشاء الفرع والدروج</button>
        </form>
      </Modal>
    </div>
  );
}
