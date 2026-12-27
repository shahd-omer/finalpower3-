import type { Request, Response, NextFunction } from 'express';
import { eq, and, gt } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  users,
  roles,
  rolePermissions,
  userBranches,
  userRoles,
  userSessions,
  employees,
} from '../db/schema.ts';
import { adminAuth } from '../lib/firebase-admin.ts';
import { parseCookies, hashToken } from './utils.ts';

export const SESSION_COOKIE_NAME = 'jacob_erp_session';

export const ALL_PERMISSION_KEYS = [
  'view_cost',
  'view_profit',
  'give_discount',
  'override_min_price',
  'delete_invoice',
  'move_money',
  'close_drawer',
  'adjust_stock',
  'view_reports',
  'export_reports',
  'manage_users',
  'manage_settings',
  'manage_attendance',
  'installment.contract.create',
  'installment.contract.approve',
  'installment.contract.edit_terms',
  'installment.collect',
  'installment.payment.reverse',
  'installment.settle',
  'installment.cancel',
  'installment.plan.manage',
  'installment.notify',
  'installment.view',
] as const;

export interface AuthenticatedUser {
  id: number;
  name: string;
  phone: string;
  email: string | null;
  roleId: number;
  roleKey: string;
  roleName: string;
  employeeId: number | null;
  branchIds: number[];
  activeBranchId: number | null;
  permissions: Record<string, boolean>;
}

export interface ErpRequest extends Request {
  authUser?: AuthenticatedUser;
}

async function buildAuthUser(userId: number, activeBranchId: number | null): Promise<AuthenticatedUser | null> {
  const [userRow] = await db
    .select({
      id: users.id,
      name: users.name,
      phone: users.phone,
      email: users.email,
      roleId: users.roleId,
      active: users.active,
      roleKey: roles.key,
      roleName: roles.name,
    })
    .from(users)
    .innerJoin(roles, eq(users.roleId, roles.id))
    .where(eq(users.id, userId))
    .limit(1);

  if (!userRow || !userRow.active) return null;

  const branchRows = await db
    .select({ branchId: userBranches.branchId })
    .from(userBranches)
    .where(eq(userBranches.userId, userId));
  const branchIds = branchRows.map((b) => b.branchId);

  const effectiveBranchId =
    activeBranchId && (userRow.roleKey === 'admin' || branchIds.includes(activeBranchId))
      ? activeBranchId
      : branchIds[0] ?? null;

  // Check branch-specific role override in user_roles (PDF p.76 note 9)
  let effectiveRoleId = userRow.roleId;
  let effectiveRoleKey = userRow.roleKey;
  let effectiveRoleName = userRow.roleName;
  if (effectiveBranchId) {
    const [branchRole] = await db
      .select({
        roleId: roles.id,
        roleKey: roles.key,
        roleName: roles.name,
      })
      .from(userRoles)
      .innerJoin(roles, eq(userRoles.roleId, roles.id))
      .where(and(eq(userRoles.userId, userId), eq(userRoles.branchId, effectiveBranchId)))
      .limit(1);
    if (branchRole) {
      effectiveRoleId = branchRole.roleId;
      effectiveRoleKey = branchRole.roleKey;
      effectiveRoleName = branchRole.roleName;
    }
  }

  const permRows = await db
    .select({ key: rolePermissions.permissionKey, allowed: rolePermissions.allowed })
    .from(rolePermissions)
    .where(eq(rolePermissions.roleId, effectiveRoleId));

  const permissions: Record<string, boolean> = {};
  for (const k of ALL_PERMISSION_KEYS) {
    permissions[k] = effectiveRoleKey === 'admin';
  }
  for (const p of permRows) {
    permissions[p.key] = p.allowed;
  }

  const [empRow] = await db
    .select({ id: employees.id })
    .from(employees)
    .where(eq(employees.userId, userId))
    .limit(1);

  return {
    id: userRow.id,
    name: userRow.name,
    phone: userRow.phone,
    email: userRow.email,
    roleId: effectiveRoleId,
    roleKey: effectiveRoleKey,
    roleName: effectiveRoleName,
    employeeId: empRow?.id ?? null,
    branchIds,
    activeBranchId: effectiveBranchId,
    permissions,
  };
}

export async function requireAuth(req: ErpRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    // 1. Check custom HTTP-only session cookie or Bearer session token
    const cookies = parseCookies(req.headers.cookie);
    const cookieToken = cookies[SESSION_COOKIE_NAME];
    const authHeader = req.headers.authorization;
    const bearerToken = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;

    if (cookieToken) {
      const tokenHash = hashToken(cookieToken);
      const [sess] = await db
        .select()
        .from(userSessions)
        .where(and(eq(userSessions.tokenHash, tokenHash), gt(userSessions.expiresAt, new Date())))
        .limit(1);
      if (sess) {
        const user = await buildAuthUser(sess.userId, sess.activeBranchId);
        if (user) {
          req.authUser = user;
          return next();
        }
      }
    }

    // 2. Fallback: Firebase ID token (Google Sign-In)
    if (bearerToken) {
      // Check if bearer token is a Firebase ID token or session token
      const tokenHash = hashToken(bearerToken);
      const [sess] = await db
        .select()
        .from(userSessions)
        .where(and(eq(userSessions.tokenHash, tokenHash), gt(userSessions.expiresAt, new Date())))
        .limit(1);
      if (sess) {
        const user = await buildAuthUser(sess.userId, sess.activeBranchId);
        if (user) {
          req.authUser = user;
          return next();
        }
      }

      try {
        const decoded = await adminAuth.verifyIdToken(bearerToken);
        const [u] = await db
          .select({ id: users.id })
          .from(users)
          .where(eq(users.uid, decoded.uid))
          .limit(1);
        if (u) {
          const user = await buildAuthUser(u.id, null);
          if (user) {
            req.authUser = user;
            return next();
          }
        }
      } catch {
        // invalid bearer token
      }
    }

    res.status(401).json({ error: 'يرجى تسجيل الدخول للمتابعة.' });
  } catch (err) {
    console.error('[Auth Middleware Error]:', err);
    res.status(500).json({ error: 'تعذر التحقق من جلسة المستخدم.' });
  }
}

export function requirePermission(permKey: string) {
  return (req: ErpRequest, res: Response, next: NextFunction): void => {
    const user = req.authUser;
    if (!user) {
      res.status(401).json({ error: 'يرجى تسجيل الدخول للمتابعة.' });
      return;
    }
    if (user.roleKey === 'admin' || user.permissions[permKey]) {
      return next();
    }
    res.status(403).json({ error: `ليست لديك صلاحية تنفيذ هذا الإجراء (${permKey}).` });
  };
}

export function requireAdmin(req: ErpRequest, res: Response, next: NextFunction): void {
  const user = req.authUser;
  if (!user) {
    res.status(401).json({ error: 'يرجى تسجيل الدخول للمتابعة.' });
    return;
  }
  if (user.roleKey !== 'admin') {
    res.status(403).json({ error: 'هذا الإجراء مخصص للأدمن فقط.' });
    return;
  }
  next();
}

export function hasPerm(user: AuthenticatedUser, permKey: string): boolean {
  return user.roleKey === 'admin' || Boolean(user.permissions[permKey]);
}

/**
 * Enforces branch isolation on the server (R-1.2, R-1.3, R-1.4).
 * Non-admin users can ONLY access branches linked to them in user_branches.
 */
export function resolveAllowedBranchId(
  user: AuthenticatedUser,
  requestedBranchId?: number | string | null,
): number | null {
  const parsed = requestedBranchId ? Number(requestedBranchId) : null;
  if (user.roleKey === 'admin') {
    if (parsed && Number.isFinite(parsed) && parsed > 0) return parsed;
    return null; // null means all branches allowed for admin reports
  }
  if (parsed && user.branchIds.includes(parsed)) return parsed;
  if (user.activeBranchId && user.branchIds.includes(user.activeBranchId)) return user.activeBranchId;
  return user.branchIds[0] ?? -1; // -1 guarantees zero unauthorized rows
}

export function csrfOriginCheck(req: Request, res: Response, next: NextFunction): void {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (req.path.startsWith('/api/public/')) return next();
  const origin = req.headers.origin;
  const xRequestedWith = req.headers['x-requested-with'];
  if (xRequestedWith) return next();
  if (!origin) return next();
  try {
    const originHost = new URL(origin).host;
    const forwardedHost = (req.headers['x-forwarded-host'] as string | undefined)?.split(',')[0]?.trim();
    const host = forwardedHost || req.headers.host;
    if (host && originHost === host) return next();
    // Allow AI Studio preview origins
    if (originHost.endsWith('.run.app') || originHost.includes('localhost')) return next();
    res.status(403).json({ error: 'طلب غير مصرح به.' });
  } catch {
    res.status(403).json({ error: 'طلب غير مصرح به.' });
  }
}
