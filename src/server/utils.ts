import crypto from 'node:crypto';
import { eq, and, sql } from 'drizzle-orm';
import { auditLog, documentSequences } from '../db/schema.ts';

// Exact integer-piaster (cents) arithmetic to avoid floating-point errors on NUMERIC(12,2)
export function toCents(val: string | number | null | undefined): bigint {
  if (val === null || val === undefined || val === '') return 0n;
  const s = String(val).trim();
  const neg = s.startsWith('-');
  const clean = neg ? s.slice(1) : s;
  const [intPart = '0', decPart = ''] = clean.split('.');
  const frac = (decPart + '00').slice(0, 2);
  const cents = BigInt(intPart.replace(/\D/g, '') || '0') * 100n + BigInt(frac.replace(/\D/g, '') || '0');
  return neg ? -cents : cents;
}

export function fromCents(cents: bigint): string {
  const neg = cents < 0n;
  const abs = neg ? -cents : cents;
  const intPart = abs / 100n;
  const decPart = String(abs % 100n).padStart(2, '0');
  return `${neg ? '-' : ''}${intPart}.${decPart}`;
}

export function roundMoney(val: string | number): string {
  const n = typeof val === 'string' ? Number(val) : val;
  if (!Number.isFinite(n)) return '0.00';
  return fromCents(BigInt(Math.round(n * 100)));
}

export function addMoney(a: string | number, b: string | number): string {
  return fromCents(toCents(a) + toCents(b));
}

export function subMoney(a: string | number, b: string | number): string {
  return fromCents(toCents(a) - toCents(b));
}

export function mulMoneyQty(unitPrice: string | number, qty: string | number): string {
  const p = toCents(unitPrice);
  const q = toCents(qty);
  const res = (p * q + (p * q >= 0n ? 50n : -50n)) / 100n;
  return fromCents(res);
}

export function pctOfMoney(amount: string | number, percent: string | number): string {
  const a = toCents(amount);
  const p = toCents(percent); // percent in basis points * 100
  const num = a * p;
  const res = (num + (num >= 0n ? 5000n : -5000n)) / 10000n;
  return fromCents(res);
}

export function getCairoDateString(date: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Cairo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

export function hashPassword(password: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const salt = crypto.randomBytes(16).toString('hex');
    crypto.scrypt(password, salt, 64, (err, derived) => {
      if (err) reject(err);
      else resolve(`${salt}:${derived.toString('hex')}`);
    });
  });
}

export function verifyPassword(password: string, stored: string): Promise<boolean> {
  return new Promise((resolve) => {
    const [salt, keyHex] = stored.split(':');
    if (!salt || !keyHex) return resolve(false);
    crypto.scrypt(password, salt, 64, (err, derived) => {
      if (err) return resolve(false);
      const keyBuf = Buffer.from(keyHex, 'hex');
      if (keyBuf.length !== derived.length) return resolve(false);
      resolve(crypto.timingSafeEqual(keyBuf, derived));
    });
  });
}

export function generateSessionToken(): string {
  return crypto.randomBytes(32).toString('base64url');
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) out[key] = decodeURIComponent(val);
  }
  return out;
}

export function safeCsvCell(value: unknown): string {
  const str = String(value ?? '');
  const neutralized = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${neutralized.replace(/"/g, '""')}"`;
}

// Atomic document numbering per branch & docType (R-0.10)
export async function nextDocumentNo(
  tx: any,
  branchId: number,
  docType: string,
  defaultPrefix: string,
): Promise<string> {
  const year = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Africa/Cairo',
    year: 'numeric',
  }).format(new Date());

  await tx
    .insert(documentSequences)
    .values({
      branchId,
      docType,
      prefix: `${defaultPrefix}-B${branchId}`,
      nextNo: 1,
    })
    .onConflictDoNothing();

  const updated = await tx
    .update(documentSequences)
    .set({ nextNo: sql`${documentSequences.nextNo} + 1` })
    .where(and(eq(documentSequences.branchId, branchId), eq(documentSequences.docType, docType)))
    .returning();

  const row = updated[0];
  const issuedNo = row.nextNo - 1;
  return `${row.prefix}-${year}-${String(issuedNo).padStart(4, '0')}`;
}

export async function writeAuditLog(
  txOrDb: any,
  params: {
    userId: number | null;
    action: string;
    tableName: string;
    recordId?: number | null;
    before?: unknown;
    after?: unknown;
    reason?: string | null;
  },
): Promise<void> {
  await txOrDb.insert(auditLog).values({
    userId: params.userId,
    action: params.action,
    tableName: params.tableName,
    recordId: params.recordId ?? null,
    beforeJson: params.before ?? null,
    afterJson: params.after ?? null,
    reason: params.reason ?? null,
  });
}

export function sanitizeDbError(err: unknown, context: string): never {
  console.error(`[DB Error] ${context}:`, err);
  const pgErr = err as { code?: string; message?: string; constraint?: string };
  if (pgErr?.code === '23505') {
    throw new Error('يوجد سجل مسجل مسبقاً بنفس القيمة الفريدة.', { cause: err });
  }
  if (pgErr?.code === '23503') {
    throw new Error('لا يمكن تنفيذ العملية لوجود سجلات مرتبطة بها.', { cause: err });
  }
  if (pgErr?.code === '23514') {
    throw new Error('القيم المدخلة تخالف قيود سلامة البيانات.', { cause: err });
  }
  throw new Error('حدث خطأ في قاعدة البيانات. يرجى المحاولة مرة أخرى.', { cause: err });
}
