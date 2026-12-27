import { Router } from 'express';
import crypto from 'node:crypto';
import { eq, desc, asc, and, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  branches,
  warehouses,
  users,
  roles,
  rolePermissions,
  userBranches,
  userRoles,
  userSessions,
  employees,
  attendance,
  shifts,
  auditLog,
  settings,
  documentSequences,
  devices,
  syncQueue,
  syncConflicts,
  ownerAlerts,
  apiKeys,
  whatsappTemplates,
  backupLogs,
  drawers,
} from '../../db/schema.ts';
import { adminAuth } from '../../lib/firebase-admin.ts';
import {
  ALL_PERMISSION_KEYS,
  SESSION_COOKIE_NAME,
  requireAuth,
  requireAdmin,
  requirePermission,
  type ErpRequest,
} from '../permissions.ts';
import {
  hashPassword,
  verifyPassword,
  generateSessionToken,
  hashToken,
  parseCookies,
  writeAuditLog,
  sanitizeDbError,
} from '../utils.ts';
import {
  ensureBaseCatalogSeeded,
  backfillOpeningMovements,
  linkAdminToAllBranchesAndEmployee,
  isSystemBootstrapped,
} from '../bootstrap.ts';

export const authAndAdminRouter = Router();

const COOKIE_OPTS = {
  httpOnly: true,
  secure: true,
  sameSite: 'none' as const,
  partitioned: true,
  path: '/',
  maxAge: 7 * 24 * 60 * 60 * 1000,
};

async function createSessionForUser(userId: number, activeBranchId: number | null): Promise<string> {
  const token = generateSessionToken();
  const tokenHash = hashToken(token);
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  await db.insert(userSessions).values({
    tokenHash,
    userId,
    activeBranchId,
    expiresAt,
  });
  return token;
}

// 1. Check whether the ERP has been bootstrapped with at least one admin user
authAndAdminRouter.get('/auth/status', async (_req, res) => {
  try {
    const bootstrapped = await isSystemBootstrapped();
    res.json({ bootstrapped });
  } catch (err) {
    console.error('[auth/status]', err);
    res.status(500).json({ error: 'تعذر التحقق من حالة النظام.' });
  }
});

// 2. One-time first-run Owner setup/claim (locks permanently once a user exists)
const setupSchema = z.object({
  name: z.string().min(2).max(120),
  phone: z.string().min(8).max(20),
  password: z.string().min(6).max(128),
});

authAndAdminRouter.post('/auth/setup', async (req, res) => {
  try {
    const parsed = setupSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'يرجى إدخال الاسم ورقم الموبايل وكلمة المرور (6 أحرف على الأقل).' });
      return;
    }

    const bootstrapped = await isSystemBootstrapped();
    if (bootstrapped) {
      res.status(403).json({ error: 'تم إعداد حساب المالك مسبقاً. يرجى تسجيل الدخول.' });
      return;
    }

    await ensureBaseCatalogSeeded();
    const [adminRole] = await db.select().from(roles).where(eq(roles.key, 'admin')).limit(1);
    const passwordHash = await hashPassword(parsed.data.password);

    const [createdUser] = await db
      .insert(users)
      .values({
        name: parsed.data.name.trim(),
        phone: parsed.data.phone.trim(),
        passwordHash,
        roleId: adminRole.id,
        active: true,
      })
      .returning();

    await linkAdminToAllBranchesAndEmployee(createdUser.id, createdUser.name, createdUser.phone);
    await backfillOpeningMovements(createdUser.id);

    const firstBranch = await db.select({ id: branches.id }).from(branches).orderBy(asc(branches.id)).limit(1);
    const token = await createSessionForUser(createdUser.id, firstBranch[0]?.id ?? null);

    await writeAuditLog(db, {
      userId: createdUser.id,
      action: 'system.bootstrap',
      tableName: 'users',
      recordId: createdUser.id,
      after: { phone: createdUser.phone, role: 'admin' },
    });

    res.cookie(SESSION_COOKIE_NAME, token, COOKIE_OPTS);
    res.json({ ok: true, sessionToken: token, userId: createdUser.id });
  } catch (err) {
    try {
      sanitizeDbError(err, 'auth/setup');
    } catch (clean) {
      res.status(400).json({ error: (clean as Error).message });
    }
  }
});

// 3. Individual Phone Number + Password Login
const loginSchema = z.object({
  phone: z.string().min(6).max(20),
  password: z.string().min(1).max(128),
});

authAndAdminRouter.post('/auth/login', async (req, res) => {
  try {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'أدخل رقم الموبايل وكلمة المرور بشكل صحيح.' });
      return;
    }

    const [user] = await db
      .select()
      .from(users)
      .where(eq(users.phone, parsed.data.phone.trim()))
      .limit(1);

    if (!user || !user.active) {
      res.status(401).json({ error: 'رقم الموبايل أو كلمة المرور غير صحيحة.' });
      return;
    }

    const ok = await verifyPassword(parsed.data.password, user.passwordHash);
    if (!ok) {
      res.status(401).json({ error: 'رقم الموبايل أو كلمة المرور غير صحيحة.' });
      return;
    }

    const branchRows = await db
      .select({ branchId: userBranches.branchId })
      .from(userBranches)
      .where(eq(userBranches.userId, user.id));
    const defaultBranchId = branchRows[0]?.branchId ?? null;
    const token = await createSessionForUser(user.id, defaultBranchId);

    res.cookie(SESSION_COOKIE_NAME, token, COOKIE_OPTS);
    res.json({ ok: true, sessionToken: token });
  } catch (err) {
    console.error('[auth/login]', err);
    res.status(500).json({ error: 'تعذر تسجيل الدخول حالياً.' });
  }
});

// 4. Google Sign-In via Firebase ID Token (links to existing user or claims first admin if unbootstrapped)
authAndAdminRouter.post('/auth/google', async (req, res) => {
  try {
    const { idToken } = req.body as { idToken?: string };
    if (!idToken) {
      res.status(400).json({ error: 'رمز المصادقة مفقود.' });
      return;
    }
    const decoded = await adminAuth.verifyIdToken(idToken);
    const uid = decoded.uid;
    const email = decoded.email ?? null;
    const name = decoded.name || email?.split('@')[0] || 'مستخدم Jacob Store';

    let [user] = await db.select().from(users).where(eq(users.uid, uid)).limit(1);
    if (!user && email) {
      [user] = await db.select().from(users).where(eq(users.email, email)).limit(1);
      if (user) {
        [user] = await db.update(users).set({ uid }).where(eq(users.id, user.id)).returning();
      }
    }

    if (!user) {
      const bootstrapped = await isSystemBootstrapped();
      if (!bootstrapped) {
        await ensureBaseCatalogSeeded();
        const [adminRole] = await db.select().from(roles).where(eq(roles.key, 'admin')).limit(1);
        const randomHash = await hashPassword(crypto.randomBytes(24).toString('hex'));
        const placeholderPhone = `G-${uid.slice(0, 12)}`;
        [user] = await db
          .insert(users)
          .values({
            uid,
            email,
            name,
            phone: placeholderPhone,
            passwordHash: randomHash,
            roleId: adminRole.id,
            active: true,
          })
          .returning();
        await linkAdminToAllBranchesAndEmployee(user.id, user.name, user.phone);
        await backfillOpeningMovements(user.id);
      } else {
        res.status(403).json({
          error: 'هذا الحساب غير مرتبط بموظف في النظام. اطلب من الأدمن إضافتك وربط بريدك الإلكتروني.',
        });
        return;
      }
    }

    if (!user.active) {
      res.status(403).json({ error: 'تم إيقاف هذا الحساب. تواصل مع الإدارة.' });
      return;
    }

    const branchRows = await db
      .select({ branchId: userBranches.branchId })
      .from(userBranches)
      .where(eq(userBranches.userId, user.id));
    const token = await createSessionForUser(user.id, branchRows[0]?.branchId ?? null);

    res.cookie(SESSION_COOKIE_NAME, token, COOKIE_OPTS);
    res.json({ ok: true, sessionToken: token });
  } catch (err) {
    console.error('[auth/google]', err);
    res.status(401).json({ error: 'فشل التحقق من تسجيل الدخول عبر Google.' });
  }
});

// 5. Logout
authAndAdminRouter.post('/auth/logout', async (req, res) => {
  try {
    const cookies = parseCookies(req.headers.cookie);
    const cookieToken = cookies[SESSION_COOKIE_NAME];
    if (cookieToken) {
      await db.delete(userSessions).where(eq(userSessions.tokenHash, hashToken(cookieToken)));
    }
    res.clearCookie(SESSION_COOKIE_NAME, { path: '/', sameSite: 'none', secure: true, partitioned: true });
    res.json({ ok: true });
  } catch (err) {
    console.error('[auth/logout]', err);
    res.status(500).json({ error: 'تعذر تسجيل الخروج.' });
  }
});

// 6. Current User Profile + Branches + Open Attendance + Open Shift
authAndAdminRouter.get('/auth/me', requireAuth, async (req: ErpRequest, res) => {
  try {
    const user = req.authUser!;
    const allBranches = await db.select().from(branches).orderBy(asc(branches.id));
    const allowedBranches =
      user.roleKey === 'admin'
        ? allBranches
        : allBranches.filter((b) => user.branchIds.includes(b.id));

    let openAttendance = null;
    let openShift = null;
    if (user.employeeId) {
      const [att] = await db
        .select()
        .from(attendance)
        .where(and(eq(attendance.employeeId, user.employeeId), sql`${attendance.checkOutAt} IS NULL`))
        .orderBy(desc(attendance.checkInAt))
        .limit(1);
      openAttendance = att ?? null;

      const [sh] = await db
        .select()
        .from(shifts)
        .where(and(eq(shifts.employeeId, user.employeeId), eq(shifts.status, 'open')))
        .orderBy(desc(shifts.openedAt))
        .limit(1);
      openShift = sh ?? null;
    }

    res.json({
      user: {
        id: user.id,
        name: user.name,
        phone: user.phone,
        email: user.email,
        roleKey: user.roleKey,
        roleName: user.roleName,
        employeeId: user.employeeId,
        activeBranchId: user.activeBranchId,
        branchIds: user.branchIds,
        permissions: user.permissions,
      },
      branches: allowedBranches,
      openAttendance,
      openShift,
    });
  } catch (err) {
    console.error('[auth/me]', err);
    res.status(500).json({ error: 'تعذر جلب بيانات المستخدم.' });
  }
});

// 7. Switch active branch (server-verified against user_branches)
authAndAdminRouter.post('/auth/switch-branch', requireAuth, async (req: ErpRequest, res) => {
  try {
    const user = req.authUser!;
    const branchId = Number(req.body?.branchId);
    if (!Number.isFinite(branchId) || branchId <= 0) {
      res.status(400).json({ error: 'الفرع غير صالح.' });
      return;
    }
    if (user.roleKey !== 'admin' && !user.branchIds.includes(branchId)) {
      res.status(403).json({ error: 'ليس لديك صلاحية الوصول لهذا الفرع.' });
      return;
    }
    const cookies = parseCookies(req.headers.cookie);
    const cookieToken = cookies[SESSION_COOKIE_NAME];
    const authHeader = req.headers.authorization;
    const rawToken = cookieToken || (authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : null);
    if (rawToken) {
      await db
        .update(userSessions)
        .set({ activeBranchId: branchId })
        .where(eq(userSessions.tokenHash, hashToken(rawToken)));
    }
    res.json({ ok: true, activeBranchId: branchId });
  } catch (err) {
    console.error('[switch-branch]', err);
    res.status(500).json({ error: 'تعذر تبديل الفرع.' });
  }
});

// 8. Change password
authAndAdminRouter.post('/auth/change-password', requireAuth, async (req: ErpRequest, res) => {
  try {
    const user = req.authUser!;
    const schema = z.object({
      currentPassword: z.string().min(1),
      newPassword: z.string().min(6).max(128),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'كلمة المرور الجديدة يجب أن لا تقل عن 6 أحرف.' });
      return;
    }
    const [row] = await db.select().from(users).where(eq(users.id, user.id)).limit(1);
    const ok = await verifyPassword(parsed.data.currentPassword, row.passwordHash);
    if (!ok) {
      res.status(400).json({ error: 'كلمة المرور الحالية غير صحيحة.' });
      return;
    }
    const newHash = await hashPassword(parsed.data.newPassword);
    await db.update(users).set({ passwordHash: newHash }).where(eq(users.id, user.id));
    await writeAuditLog(db, {
      userId: user.id,
      action: 'password.change',
      tableName: 'users',
      recordId: user.id,
    });
    res.json({ ok: true });
  } catch (err) {
    console.error('[change-password]', err);
    res.status(500).json({ error: 'تعذر تغيير كلمة المرور.' });
  }
});

// ============================================================
// BRANCHES & WAREHOUSES
// ============================================================
authAndAdminRouter.get('/branches', requireAuth, async (req: ErpRequest, res) => {
  const user = req.authUser!;
  const rows = await db.select().from(branches).orderBy(asc(branches.id));
  res.json(user.roleKey === 'admin' ? rows : rows.filter((b) => user.branchIds.includes(b.id)));
});

authAndAdminRouter.post('/branches', requireAuth, requireAdmin, async (req: ErpRequest, res) => {
  try {
    const schema = z.object({
      nameAr: z.string().min(2).max(120),
      nameEn: z.string().min(1).max(120),
      address: z.string().optional(),
      phone: z.string().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'بيانات الفرع غير مكتملة.' });
      return;
    }

    const created = await db.transaction(async (tx) => {
      const [br] = await tx.insert(branches).values(parsed.data).returning();
      await tx.insert(warehouses).values({
        branchId: br.id,
        name: `مخزن ${br.nameAr} الرئيسي`,
        type: 'main',
        active: true,
      });
      await tx.insert(drawers).values([
        { branchId: br.id, type: 'cash', name: `درج الكاش — ${br.nameAr}`, active: true },
        { branchId: br.id, type: 'accessories', name: `درج الإكسسوار — ${br.nameAr}`, active: true },
        { branchId: br.id, type: 'maintenance', name: `درج الصيانة — ${br.nameAr}`, active: true },
        { branchId: br.id, type: 'wallets', name: `درج المحافظ — ${br.nameAr}`, active: true },
      ]);
      await tx.insert(userBranches).values({ userId: req.authUser!.id, branchId: br.id }).onConflictDoNothing();
      await writeAuditLog(tx, {
        userId: req.authUser!.id,
        action: 'branch.create',
        tableName: 'branches',
        recordId: br.id,
        after: br,
      });
      return br;
    });

    res.status(201).json(created);
  } catch (err) {
    try {
      sanitizeDbError(err, 'POST /branches');
    } catch (clean) {
      res.status(400).json({ error: (clean as Error).message });
    }
  }
});

authAndAdminRouter.get('/warehouses', requireAuth, async (req: ErpRequest, res) => {
  const rows = await db
    .select({
      id: warehouses.id,
      branchId: warehouses.branchId,
      branchName: branches.nameAr,
      name: warehouses.name,
      type: warehouses.type,
      active: warehouses.active,
    })
    .from(warehouses)
    .innerJoin(branches, eq(warehouses.branchId, branches.id))
    .orderBy(asc(warehouses.id));
  const user = req.authUser!;
  res.json(user.roleKey === 'admin' ? rows : rows.filter((r) => user.branchIds.includes(r.branchId)));
});

authAndAdminRouter.post('/warehouses', requireAuth, requireAdmin, async (req: ErpRequest, res) => {
  const schema = z.object({
    branchId: z.coerce.number().int().positive(),
    name: z.string().min(2).max(120),
    type: z.string().default('main'),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'بيانات المخزن غير صحيحة (يجب ربط المخزن بفرع).' });
    return;
  }
  const [created] = await db.insert(warehouses).values(parsed.data).returning();
  res.status(201).json(created);
});

// ============================================================
// USERS, ROLES & PERMISSIONS MATRIX
// ============================================================
authAndAdminRouter.get('/users', requireAuth, requirePermission('manage_users'), async (_req, res) => {
  const userRows = await db
    .select({
      id: users.id,
      name: users.name,
      phone: users.phone,
      email: users.email,
      roleId: users.roleId,
      roleKey: roles.key,
      roleName: roles.name,
      active: users.active,
      createdAt: users.createdAt,
    })
    .from(users)
    .innerJoin(roles, eq(users.roleId, roles.id))
    .orderBy(asc(users.id));

  const links = await db.select().from(userBranches);
  const byUser = new Map<number, number[]>();
  for (const l of links) {
    const arr = byUser.get(l.userId) ?? [];
    arr.push(l.branchId);
    byUser.set(l.userId, arr);
  }
  res.json(userRows.map((u) => ({ ...u, branchIds: byUser.get(u.id) ?? [] })));
});

authAndAdminRouter.post('/users', requireAuth, requirePermission('manage_users'), async (req: ErpRequest, res) => {
  try {
    const schema = z.object({
      name: z.string().min(2).max(120),
      phone: z.string().min(8).max(20),
      email: z.string().email().optional().or(z.literal('')),
      password: z.string().min(6).max(128),
      roleId: z.coerce.number().int().positive(),
      branchIds: z.array(z.coerce.number().int().positive()).min(1),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'تأكد من الاسم ورقم الموبايل وكلمة المرور والدور وربط فرع واحد على الأقل.' });
      return;
    }

    const hash = await hashPassword(parsed.data.password);
    const created = await db.transaction(async (tx) => {
      const [u] = await tx
        .insert(users)
        .values({
          name: parsed.data.name.trim(),
          phone: parsed.data.phone.trim(),
          email: parsed.data.email || null,
          passwordHash: hash,
          roleId: parsed.data.roleId,
          active: true,
        })
        .returning({
          id: users.id,
          name: users.name,
          phone: users.phone,
          email: users.email,
          roleId: users.roleId,
          active: users.active,
        });

      for (const branchId of parsed.data.branchIds) {
        await tx.insert(userBranches).values({ userId: u.id, branchId }).onConflictDoNothing();
      }
      await tx.insert(employees).values({
        userId: u.id,
        name: u.name,
        phone: u.phone,
        active: true,
      });
      await writeAuditLog(tx, {
        userId: req.authUser!.id,
        action: 'user.create',
        tableName: 'users',
        recordId: u.id,
        after: { ...u, branchIds: parsed.data.branchIds },
      });
      return u;
    });
    res.status(201).json(created);
  } catch (err) {
    try {
      sanitizeDbError(err, 'POST /users');
    } catch (clean) {
      res.status(400).json({ error: (clean as Error).message });
    }
  }
});

authAndAdminRouter.patch('/users/:id', requireAuth, requirePermission('manage_users'), async (req: ErpRequest, res) => {
  try {
    const id = Number(req.params.id);
    const schema = z.object({
      name: z.string().min(2).max(120).optional(),
      roleId: z.coerce.number().int().positive().optional(),
      active: z.boolean().optional(),
      branchIds: z.array(z.coerce.number().int().positive()).optional(),
      resetPassword: z.string().min(6).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'بيانات التعديل غير صالحة.' });
      return;
    }

    const updated = await db.transaction(async (tx) => {
      const [before] = await tx.select({
        id: users.id,
        name: users.name,
        roleId: users.roleId,
        active: users.active,
      }).from(users).where(eq(users.id, id)).limit(1);
      if (!before) return null;

      const patch: Record<string, unknown> = {};
      if (parsed.data.name) patch.name = parsed.data.name.trim();
      if (parsed.data.roleId) patch.roleId = parsed.data.roleId;
      if (parsed.data.active !== undefined) patch.active = parsed.data.active;
      if (parsed.data.resetPassword) patch.passwordHash = await hashPassword(parsed.data.resetPassword);

      const [after] = Object.keys(patch).length
        ? await tx.update(users).set(patch).where(eq(users.id, id)).returning({
            id: users.id,
            name: users.name,
            roleId: users.roleId,
            active: users.active,
          })
        : [before];

      if (parsed.data.branchIds) {
        await tx.delete(userBranches).where(eq(userBranches.userId, id));
        for (const bid of parsed.data.branchIds) {
          await tx.insert(userBranches).values({ userId: id, branchId: bid });
        }
      }

      await writeAuditLog(tx, {
        userId: req.authUser!.id,
        action: 'user.update',
        tableName: 'users',
        recordId: id,
        before,
        after,
      });
      return after;
    });

    if (!updated) {
      res.status(404).json({ error: 'المستخدم غير موجود.' });
      return;
    }
    res.json(updated);
  } catch (err) {
    console.error('[PATCH /users/:id]', err);
    res.status(500).json({ error: 'تعذر تحديث بيانات المستخدم.' });
  }
});

authAndAdminRouter.get('/roles', requireAuth, requirePermission('manage_users'), async (_req, res) => {
  const allRoles = await db.select().from(roles).orderBy(asc(roles.id));
  const perms = await db.select().from(rolePermissions);
  const byRole = new Map<number, Record<string, boolean>>();
  for (const r of allRoles) {
    const map: Record<string, boolean> = {};
    for (const k of ALL_PERMISSION_KEYS) map[k] = r.key === 'admin';
    byRole.set(r.id, map);
  }
  for (const p of perms) {
    const m = byRole.get(p.roleId);
    if (m) m[p.permissionKey] = p.allowed;
  }
  res.json({
    permissionKeys: ALL_PERMISSION_KEYS,
    roles: allRoles.map((r) => ({ ...r, permissions: byRole.get(r.id) ?? {} })),
  });
});

authAndAdminRouter.post('/roles', requireAuth, requireAdmin, async (req: ErpRequest, res) => {
  const schema = z.object({ name: z.string().min(2).max(80), key: z.string().min(2).max(30) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'أدخل اسم الدور ومعرفه.' });
    return;
  }
  const [role] = await db.insert(roles).values(parsed.data).returning();
  await writeAuditLog(db, {
    userId: req.authUser!.id,
    action: 'role.create',
    tableName: 'roles',
    recordId: role.id,
    after: role,
  });
  res.status(201).json(role);
});

authAndAdminRouter.put('/roles/:id/permissions', requireAuth, requireAdmin, async (req: ErpRequest, res) => {
  const roleId = Number(req.params.id);
  const { permissions } = req.body as { permissions?: Record<string, boolean> };
  if (!permissions || typeof permissions !== 'object') {
    res.status(400).json({ error: 'مصفوفة الصلاحيات غير صالحة.' });
    return;
  }
  await db.transaction(async (tx) => {
    const before = await tx.select().from(rolePermissions).where(eq(rolePermissions.roleId, roleId));
    for (const [permissionKey, allowed] of Object.entries(permissions)) {
      await tx
        .insert(rolePermissions)
        .values({ roleId, permissionKey, allowed: Boolean(allowed) })
        .onConflictDoUpdate({
          target: [rolePermissions.roleId, rolePermissions.permissionKey],
          set: { allowed: Boolean(allowed) },
        });
    }
    await writeAuditLog(tx, {
      userId: req.authUser!.id,
      action: 'permissions.update',
      tableName: 'role_permissions',
      recordId: roleId,
      before,
      after: permissions,
    });
  });
  res.json({ ok: true });
});

// ============================================================
// AUDIT LOG, SETTINGS, ALERTS, API KEYS, TEMPLATES, BACKUPS, SYNC
// ============================================================
authAndAdminRouter.get('/audit-log', requireAuth, requireAdmin, async (req, res) => {
  const limit = Math.min(Number(req.query.limit) || 100, 300);
  const rows = await db
    .select({
      id: auditLog.id,
      userId: auditLog.userId,
      userName: users.name,
      action: auditLog.action,
      tableName: auditLog.tableName,
      recordId: auditLog.recordId,
      beforeJson: auditLog.beforeJson,
      afterJson: auditLog.afterJson,
      reason: auditLog.reason,
      createdAt: auditLog.createdAt,
    })
    .from(auditLog)
    .leftJoin(users, eq(auditLog.userId, users.id))
    .orderBy(desc(auditLog.createdAt))
    .limit(limit);
  res.json(rows);
});

authAndAdminRouter.get('/settings', requireAuth, async (_req, res) => {
  const rows = await db.select().from(settings).orderBy(asc(settings.key));
  const map: Record<string, unknown> = {};
  for (const r of rows) {
    if (r.branchId === null) map[r.key] = r.valueJson;
  }
  res.json({ list: rows, map });
});

authAndAdminRouter.put('/settings', requireAuth, requirePermission('manage_settings'), async (req: ErpRequest, res) => {
  const { key, valueJson, branchId } = req.body as {
    key: string;
    valueJson: unknown;
    branchId?: number | null;
  };
  if (!key) {
    res.status(400).json({ error: 'مفتاح الإعداد مطلوب.' });
    return;
  }
  const existing = await db
    .select()
    .from(settings)
    .where(and(eq(settings.key, key), branchId ? eq(settings.branchId, branchId) : sql`${settings.branchId} IS NULL`))
    .limit(1);

  if (existing.length > 0) {
    await db
      .update(settings)
      .set({ valueJson, updatedBy: req.authUser!.id, updatedAt: new Date() })
      .where(eq(settings.id, existing[0].id));
    await writeAuditLog(db, {
      userId: req.authUser!.id,
      action: 'settings.update',
      tableName: 'settings',
      recordId: existing[0].id,
      before: existing[0].valueJson,
      after: valueJson,
    });
  } else {
    const [inserted] = await db
      .insert(settings)
      .values({ key, valueJson, branchId: branchId ?? null, updatedBy: req.authUser!.id })
      .returning();
    await writeAuditLog(db, {
      userId: req.authUser!.id,
      action: 'settings.create',
      tableName: 'settings',
      recordId: inserted.id,
      after: valueJson,
    });
  }
  res.json({ ok: true });
});

authAndAdminRouter.get('/owner-alerts', requireAuth, requireAdmin, async (_req, res) => {
  const rows = await db
    .select({
      id: ownerAlerts.id,
      branchId: ownerAlerts.branchId,
      branchName: branches.nameAr,
      userName: users.name,
      alertType: ownerAlerts.alertType,
      refType: ownerAlerts.refType,
      refId: ownerAlerts.refId,
      amount: ownerAlerts.amount,
      channel: ownerAlerts.channel,
      message: ownerAlerts.message,
      sentAt: ownerAlerts.sentAt,
      createdAt: ownerAlerts.createdAt,
    })
    .from(ownerAlerts)
    .leftJoin(branches, eq(ownerAlerts.branchId, branches.id))
    .leftJoin(users, eq(ownerAlerts.userId, users.id))
    .orderBy(desc(ownerAlerts.createdAt))
    .limit(100);
  res.json(rows);
});

authAndAdminRouter.get('/api-keys', requireAuth, requireAdmin, async (_req, res) => {
  const rows = await db
    .select({
      id: apiKeys.id,
      name: apiKeys.name,
      keyPrefix: apiKeys.keyPrefix,
      scope: apiKeys.scope,
      active: apiKeys.active,
      lastUsedAt: apiKeys.lastUsedAt,
      createdAt: apiKeys.createdAt,
    })
    .from(apiKeys)
    .orderBy(desc(apiKeys.createdAt));
  res.json(rows);
});

authAndAdminRouter.post('/api-keys', requireAuth, requireAdmin, async (req: ErpRequest, res) => {
  const name = String(req.body?.name ?? '').trim();
  if (!name) {
    res.status(400).json({ error: 'اسم المفتاح مطلوب.' });
    return;
  }
  const rawKey = `jcb_${crypto.randomBytes(20).toString('hex')}`;
  const keyHash = hashToken(rawKey);
  const [created] = await db
    .insert(apiKeys)
    .values({ name, keyHash, keyPrefix: rawKey.slice(0, 12), scope: 'read_availability', active: true })
    .returning();
  await writeAuditLog(db, {
    userId: req.authUser!.id,
    action: 'api_key.create',
    tableName: 'api_keys',
    recordId: created.id,
    after: { name, keyPrefix: created.keyPrefix },
  });
  res.status(201).json({ ...created, plainKeyOnce: rawKey });
});

authAndAdminRouter.delete('/api-keys/:id', requireAuth, requireAdmin, async (req: ErpRequest, res) => {
  const id = Number(req.params.id);
  await db.update(apiKeys).set({ active: false }).where(eq(apiKeys.id, id));
  res.json({ ok: true });
});

authAndAdminRouter.get('/whatsapp-templates', requireAuth, async (_req, res) => {
  const rows = await db.select().from(whatsappTemplates).orderBy(asc(whatsappTemplates.id));
  res.json(rows);
});

authAndAdminRouter.put('/whatsapp-templates/:id', requireAuth, requirePermission('manage_settings'), async (req, res) => {
  const id = Number(req.params.id);
  const schema = z.object({ titleAr: z.string().min(2), bodyAr: z.string().min(4), active: z.boolean().optional() });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'بيانات القالب غير مكتملة.' });
    return;
  }
  const [updated] = await db
    .update(whatsappTemplates)
    .set({ ...parsed.data, updatedAt: new Date() })
    .where(eq(whatsappTemplates.id, id))
    .returning();
  res.json(updated);
});

authAndAdminRouter.get('/backups', requireAuth, requireAdmin, async (_req, res) => {
  const rows = await db.select().from(backupLogs).orderBy(desc(backupLogs.createdAt)).limit(50);
  res.json(rows);
});

authAndAdminRouter.post('/backups/record', requireAuth, requireAdmin, async (req: ErpRequest, res) => {
  const [row] = await db
    .insert(backupLogs)
    .values({
      kind: req.body?.kind || 'manual_snapshot',
      sizeBytes: Number(req.body?.sizeBytes) || 0,
      status: 'sandbox_logged',
      location: process.env.BACKUP_BUCKET_URL ? 'cloud_bucket' : 'not_configured_local_note',
      notes: process.env.BACKUP_BUCKET_URL
        ? 'تم تسجيل طلب النسخ الاحتياطي.'
        : 'يتطلب إعداد متغير البيئة BACKUP_BUCKET_URL لربط التخزين السحابي الفعلي.',
    })
    .returning();
  res.status(201).json(row);
});

authAndAdminRouter.get('/devices', requireAuth, async (req: ErpRequest, res) => {
  const rows = await db
    .select({
      id: devices.id,
      branchId: devices.branchId,
      branchName: branches.nameAr,
      name: devices.name,
      lastSeenAt: devices.lastSeenAt,
      lastSyncAt: devices.lastSyncAt,
      active: devices.active,
    })
    .from(devices)
    .innerJoin(branches, eq(devices.branchId, branches.id))
    .orderBy(asc(devices.id));
  res.json(req.authUser!.roleKey === 'admin' ? rows : rows.filter((d) => req.authUser!.branchIds.includes(d.branchId)));
});

authAndAdminRouter.get('/sync/status', requireAuth, async (_req, res) => {
  const pending = await db.select().from(syncQueue).where(eq(syncQueue.status, 'pending'));
  const conflicts = await db.select().from(syncConflicts).where(sql`${syncConflicts.resolvedAt} IS NULL`);
  res.json({ pendingCount: pending.length, conflictCount: conflicts.length, conflicts, pending });
});

authAndAdminRouter.post('/sync/conflicts/:id/resolve', requireAuth, requireAdmin, async (req: ErpRequest, res) => {
  const id = Number(req.params.id);
  const resolution = req.body?.resolution === 'local' ? 'local' : 'remote';
  const [updated] = await db
    .update(syncConflicts)
    .set({ resolvedBy: req.authUser!.id, resolvedAt: new Date(), resolution })
    .where(eq(syncConflicts.id, id))
    .returning();
  res.json(updated);
});

authAndAdminRouter.get('/document-sequences', requireAuth, requireAdmin, async (_req, res) => {
  const rows = await db
    .select({
      id: documentSequences.id,
      branchId: documentSequences.branchId,
      branchName: branches.nameAr,
      docType: documentSequences.docType,
      prefix: documentSequences.prefix,
      nextNo: documentSequences.nextNo,
    })
    .from(documentSequences)
    .innerJoin(branches, eq(documentSequences.branchId, branches.id))
    .orderBy(asc(documentSequences.branchId), asc(documentSequences.docType));
  res.json(rows);
});
