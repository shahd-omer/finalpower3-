import React, { useState } from 'react';
import { Lock, Phone, User, LogIn, ShieldCheck } from 'lucide-react';
import { signInWithPopup } from 'firebase/auth';
import { auth, googleAuthProvider } from '@/src/lib/firebase';
import { api, setSessionToken } from '@/src/lib/api';

export function AuthScreen({
  bootstrapped,
  onAuthenticated,
}: {
  bootstrapped: boolean;
  onAuthenticated: () => Promise<void>;
}) {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      if (!bootstrapped) {
        const res = await api.post<{ ok: boolean; sessionToken?: string }>('/auth/setup', {
          name,
          phone,
          password,
        });
        if (res.sessionToken) setSessionToken(res.sessionToken);
      } else {
        const res = await api.post<{ ok: boolean; sessionToken?: string }>('/auth/login', {
          phone,
          password,
        });
        if (res.sessionToken) setSessionToken(res.sessionToken);
      }
      await onAuthenticated();
    } catch (err) {
      setError((err as Error).message || 'حدث خطأ أثناء المصادقة.');
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setError(null);
    setLoading(true);
    try {
      const cred = await signInWithPopup(auth, googleAuthProvider);
      const idToken = await cred.user.getIdToken();
      const res = await api.post<{ ok: boolean; sessionToken?: string }>('/auth/google', { idToken });
      if (res.sessionToken) setSessionToken(res.sessionToken);
      await onAuthenticated();
    } catch (err) {
      const msg = (err as Error).message || '';
      if (msg.includes('popup-closed')) {
        setError('تم إغلاق نافذة تسجيل الدخول.');
      } else {
        setError(msg || 'تعذر تسجيل الدخول عبر Google.');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen w-full items-center justify-center bg-[#F4F6F8] p-4">
      <div className="w-full max-w-[420px] rounded-[8px] border border-[#DCE2E8] bg-white p-6 shadow-sm">
        <div className="mb-6 flex flex-col items-center text-center">
          <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-[8px] bg-[#17548C] text-[18px] font-bold text-white">
            JS
          </div>
          <h1 className="text-[20px] font-bold text-[#16202A]">Jacob Store ERP</h1>
          <p className="mt-1 text-[13px] text-[#5A6875]">
            {bootstrapped
              ? 'نظام إدارة الفروع ونقاط البيع — الإسكندرية'
              : 'الإعداد الأول للنظام — إنشاء حساب المالك (الأدمن)'}
          </p>
        </div>

        {!bootstrapped && (
          <div className="mb-4 flex items-start gap-2 rounded-[6px] border border-[#C6D8EC] bg-[#E8F0F8] p-3 text-[12px] text-[#17548C]">
            <ShieldCheck className="h-4 w-4 shrink-0 mt-0.5" />
            <span>
              سيتم تجهيز الفروع الثلاثة (Palm Hills، الصفا والمروة، أمام مستشفى النيل)، شجرة البنود، الدروج، والكتالوج الأساسي تلقائياً عند إنشاء حساب المالك.
            </span>
          </div>
        )}

        {error && (
          <div className="mb-4 rounded-[4px] border border-[#F0C9C9] bg-[#FBE9E9] px-3 py-2 text-[13px] font-medium text-[#A32A2A]">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5">
          {!bootstrapped && (
            <div>
              <label className="mb-1 block text-[12px] font-semibold text-[#16202A]">الاسم الكامل للمالك</label>
              <div className="relative">
                <User className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#5A6875]" />
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="مثال: مينا يعقوب"
                  className="h-10 w-full rounded-[4px] border border-[#DCE2E8] bg-white ps-9 pe-3 text-[13px] focus:border-[#17548C] focus:outline-none"
                />
              </div>
            </div>
          )}

          <div>
            <label className="mb-1 block text-[12px] font-semibold text-[#16202A]">رقم الموبايل</label>
            <div className="relative">
              <Phone className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#5A6875]" />
              <input
                type="tel"
                required
                dir="ltr"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="010xxxxxxxx"
                className="h-10 w-full rounded-[4px] border border-[#DCE2E8] bg-white ps-9 pe-3 text-end text-[13px] focus:border-[#17548C] focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-[12px] font-semibold text-[#16202A]">كلمة المرور</label>
            <div className="relative">
              <Lock className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#5A6875]" />
              <input
                type="password"
                required
                minLength={bootstrapped ? 1 : 6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="h-10 w-full rounded-[4px] border border-[#DCE2E8] bg-white ps-9 pe-3 text-[13px] focus:border-[#17548C] focus:outline-none"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="flex h-10 w-full items-center justify-center gap-2 rounded-[4px] bg-[#17548C] text-[13px] font-bold text-white hover:bg-[#123F69] disabled:opacity-60 transition"
          >
            <LogIn className="h-4 w-4" />
            {loading ? 'جاري التحقق...' : bootstrapped ? 'تسجيل الدخول' : 'تفعيل النظام وإنشاء حساب المالك'}
          </button>
        </form>

        <div className="my-4 flex items-center gap-3 text-[11px] text-[#5A6875]">
          <div className="h-px flex-1 bg-[#DCE2E8]" />
          <span>أو</span>
          <div className="h-px flex-1 bg-[#DCE2E8]" />
        </div>

        <button
          type="button"
          disabled={loading}
          onClick={handleGoogleSignIn}
          className="flex h-10 w-full items-center justify-center gap-2 rounded-[4px] border border-[#C3CCD4] bg-white text-[13px] font-semibold text-[#16202A] hover:bg-[#FAFBFC] disabled:opacity-60 transition"
        >
          <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[#E8F0F8] text-[11px] font-bold text-[#17548C]">
            G
          </span>
          {bootstrapped ? 'الدخول بحساب Google المرتبط' : 'إعداد المالك عبر Google'}
        </button>

        <p className="mt-5 text-center text-[11px] text-[#5A6875]">
          Jacob Store · الإسكندرية · جميع الأوقات بتوقيت القاهرة (Africa/Cairo)
        </p>
      </div>
    </div>
  );
}
