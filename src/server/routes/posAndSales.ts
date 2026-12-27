import { Router } from 'express';
import { eq, and, desc, asc, sql, gte, or, ilike } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  attendance,
  shifts,
  drawers,
  drawerSessions,
  cashMovements,
  sales,
  saleItems,
  salePayments,
  saleReturns,
  saleReturnItems,
  products,
  serialUnits,
  stockLevels,
  stockMovements,
  customers,
  receivables,
  wallets,
  walletTransactions,
  taxSettings,
  taxInvoices,
  commissionRules,
  itemTree,
  settings,
  ownerAlerts,
  employees,
  users,
  branches,
} from '../../db/schema.ts';
import {
  requireAuth,
  requirePermission,
  requireAdmin,
  hasPerm,
  resolveAllowedBranchId,
  type ErpRequest,
} from '../permissions.ts';
import {
  toCents,
  fromCents,
  addMoney,
  subMoney,
  mulMoneyQty,
  pctOfMoney,
  getCairoDateString,
  nextDocumentNo,
  writeAuditLog,
} from '../utils.ts';

export const posAndSalesRouter = Router();

// Helper to resolve commission percent for a product (Level 3 > Level 2 > Level 1, employee-specific > global)
async function resolveCommissionPercent(tx: any, employeeId: number | null, itemTreeId: number, today: string): Promise<string> {
  const [l3] = await tx.select().from(itemTree).where(eq(itemTree.id, itemTreeId)).limit(1);
  const l2 = l3?.parentId ? (await tx.select().from(itemTree).where(eq(itemTree.id, l3.parentId)).limit(1))[0] : null;
  const l1 = l2?.parentId ? (await tx.select().from(itemTree).where(eq(itemTree.id, l2.parentId)).limit(1))[0] : null;

  const rules = await tx.select().from(commissionRules);
  const valid = rules.filter((r: any) => {
    if (r.effectiveFrom > today) return false;
    if (r.effectiveTo && r.effectiveTo < today) return false;
    if (r.employeeId && r.employeeId !== employeeId) return false;
    return true;
  });

  const targetIds = [
    { id: l3?.id, level: 3 },
    { id: l2?.id, level: 2 },
    { id: l1?.id, level: 1 },
  ].filter((x) => x.id);

  for (const t of targetIds) {
    const specific = valid.find((r: any) => r.itemTreeId === t.id && r.employeeId === employeeId);
    if (specific) return specific.percent;
    const general = valid.find((r: any) => r.itemTreeId === t.id && r.employeeId === null);
    if (general) return general.percent;
  }
  return '0.00';
}

// ============================================================
// ATTENDANCE (Server timestamps ONLY — immutable by employee!)
// ============================================================
posAndSalesRouter.get('/attendance', requireAuth, async (req: ErpRequest, res) => {
  const user = req.authUser!;
  const branchParam = resolveAllowedBranchId(user, req.query.branchId as string | undefined);
  const conds: any[] = [];
  if (branchParam) conds.push(eq(attendance.branchId, branchParam));
  if (user.roleKey !== 'admin' && user.employeeId) conds.push(eq(attendance.employeeId, user.employeeId));

  const rows = await db
    .select({
      id: attendance.id,
      employeeId: attendance.employeeId,
      employeeName: employees.name,
      branchId: attendance.branchId,
      branchName: branches.nameAr,
      checkInAt: attendance.checkInAt,
      checkOutAt: attendance.checkOutAt,
      source: attendance.source,
      correctedNote: attendance.correctedNote,
    })
    .from(attendance)
    .innerJoin(employees, eq(attendance.employeeId, employees.id))
    .innerJoin(branches, eq(attendance.branchId, branches.id))
    .where(conds.length ? and(...conds) : undefined)
    .orderBy(desc(attendance.checkInAt))
    .limit(150);
  res.json(rows);
});

posAndSalesRouter.post('/attendance/check-in', requireAuth, async (req: ErpRequest, res) => {
  const user = req.authUser!;
  if (!user.employeeId) {
    res.status(400).json({ error: 'حسابك غير مرتبط بسجل موظف.' });
    return;
  }
  const branchId = Number(req.body?.branchId || user.activeBranchId);
  if (!branchId || (user.roleKey !== 'admin' && !user.branchIds.includes(branchId))) {
    res.status(403).json({ error: 'الفرع غير مصرح لك.' });
    return;
  }
  const [open] = await db
    .select()
    .from(attendance)
    .where(and(eq(attendance.employeeId, user.employeeId), sql`${attendance.checkOutAt} IS NULL`))
    .limit(1);
  if (open) {
    res.json(open);
    return;
  }
  const [created] = await db
    .insert(attendance)
    .values({
      employeeId: user.employeeId,
      branchId,
      checkInAt: new Date(), // STRICTLY server timestamp
      source: 'app',
      createdBy: user.id,
    })
    .returning();
  res.status(201).json(created);
});

posAndSalesRouter.post('/attendance/check-out', requireAuth, async (req: ErpRequest, res) => {
  const user = req.authUser!;
  if (!user.employeeId) {
    res.status(400).json({ error: 'حسابك غير مرتبط بسجل موظف.' });
    return;
  }
  // R-13.3: Cannot check out while a shift is still open
  const [openShift] = await db
    .select()
    .from(shifts)
    .where(and(eq(shifts.employeeId, user.employeeId), eq(shifts.status, 'open')))
    .limit(1);
  if (openShift) {
    res.status(400).json({ error: 'يجب إقفال الوردية وجميع الدروج المفتوحة قبل تسجيل الانصراف.' });
    return;
  }
  const [open] = await db
    .select()
    .from(attendance)
    .where(and(eq(attendance.employeeId, user.employeeId), sql`${attendance.checkOutAt} IS NULL`))
    .limit(1);
  if (!open) {
    res.status(400).json({ error: 'لا يوجد تسجيل حضور مفتوح.' });
    return;
  }
  const [updated] = await db
    .update(attendance)
    .set({ checkOutAt: new Date() }) // STRICTLY server timestamp
    .where(eq(attendance.id, open.id))
    .returning();
  res.json(updated);
});

// ============================================================
// SHIFTS (Requires open attendance in the same branch! R-13.2)
// ============================================================
posAndSalesRouter.get('/shifts', requireAuth, async (req: ErpRequest, res) => {
  const branchParam = resolveAllowedBranchId(req.authUser!, req.query.branchId as string | undefined);
  const rows = await db
    .select({
      id: shifts.id,
      branchId: shifts.branchId,
      branchName: branches.nameAr,
      employeeId: shifts.employeeId,
      employeeName: employees.name,
      attendanceId: shifts.attendanceId,
      openedAt: shifts.openedAt,
      closedAt: shifts.closedAt,
      status: shifts.status,
    })
    .from(shifts)
    .innerJoin(branches, eq(shifts.branchId, branches.id))
    .innerJoin(employees, eq(shifts.employeeId, employees.id))
    .where(branchParam ? eq(shifts.branchId, branchParam) : undefined)
    .orderBy(desc(shifts.openedAt))
    .limit(100);
  res.json(rows);
});

posAndSalesRouter.post('/shifts/open', requireAuth, async (req: ErpRequest, res) => {
  try {
    const user = req.authUser!;
    if (!user.employeeId) {
      res.status(400).json({ error: 'حسابك غير مرتبط بسجل موظف.' });
      return;
    }
    const branchId = Number(req.body?.branchId || user.activeBranchId);
    const openingBalance = Number(req.body?.openingBalance ?? 0);
    if (!branchId || (user.roleKey !== 'admin' && !user.branchIds.includes(branchId))) {
      res.status(403).json({ error: 'الفرع غير مصرح لك.' });
      return;
    }

    const out = await db.transaction(async (tx) => {
      // R-13.2: Must have active attendance in same branch
      const [att] = await tx
        .select()
        .from(attendance)
        .where(
          and(
            eq(attendance.employeeId, user.employeeId!),
            eq(attendance.branchId, branchId),
            sql`${attendance.checkOutAt} IS NULL`,
          ),
        )
        .limit(1);
      if (!att) {
        throw new Error('لا يمكن فتح وردية بدون تسجيل حضور مفتوح في نفس الفرع أولاً.');
      }

      const [existingOpen] = await tx
        .select()
        .from(shifts)
        .where(and(eq(shifts.employeeId, user.employeeId!), eq(shifts.status, 'open')))
        .limit(1);
      if (existingOpen) {
        return existingOpen;
      }

      const [shift] = await tx
        .insert(shifts)
        .values({
          branchId,
          employeeId: user.employeeId!,
          attendanceId: att.id,
          status: 'open',
        })
        .returning();

      // Auto-open the branch cash drawer session with opening balance
      const [cashDrawer] = await tx
        .select()
        .from(drawers)
        .where(and(eq(drawers.branchId, branchId), eq(drawers.type, 'cash')))
        .limit(1);
      if (cashDrawer) {
        await tx.insert(drawerSessions).values({
          drawerId: cashDrawer.id,
          shiftId: shift.id,
          openingBalance: openingBalance.toFixed(2),
          openedBy: user.id,
        });
      }

      await writeAuditLog(tx, {
        userId: user.id,
        action: 'shift.open',
        tableName: 'shifts',
        recordId: shift.id,
        after: { shift, openingBalance },
      });
      return shift;
    });

    res.status(201).json(out);
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

posAndSalesRouter.post('/shifts/:id/close', requireAuth, requirePermission('close_drawer'), async (req: ErpRequest, res) => {
  try {
    const id = Number(req.params.id);
    const user = req.authUser!;
    const out = await db.transaction(async (tx) => {
      const [sh] = await tx.select().from(shifts).where(eq(shifts.id, id)).limit(1);
      if (!sh || sh.status !== 'open') {
        throw new Error('الوردية غير موجودة أو مغلقة مسبقاً.');
      }
      const openDrawers = await tx
        .select()
        .from(drawerSessions)
        .where(and(eq(drawerSessions.shiftId, id), sql`${drawerSessions.closedAt} IS NULL`));
      if (openDrawers.length > 0) {
        throw new Error(`يجب عد وإقفال جميع الدروج المفتوحة (${openDrawers.length}) قبل إقفال الوردية.`);
      }
      const [closed] = await tx
        .update(shifts)
        .set({ status: 'closed', closedAt: new Date() })
        .where(eq(shifts.id, id))
        .returning();
      await writeAuditLog(tx, { userId: user.id, action: 'shift.close', tableName: 'shifts', recordId: id, before: sh, after: closed });
      return closed;
    });
    res.json(out);
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

// ============================================================
// POS MARGIN & COST PREVIEW (Strictly gated by view_cost)
// ============================================================
posAndSalesRouter.get('/pos/item-margin/:productId', requireAuth, requirePermission('view_cost'), async (req, res) => {
  const productId = Number(req.params.productId);
  const serialUnitId = req.query.serialUnitId ? Number(req.query.serialUnitId) : null;
  const price = String(req.query.price ?? '0');

  const [prod] = await db.select().from(products).where(eq(products.id, productId)).limit(1);
  if (!prod) {
    res.status(404).json({ error: 'الصنف غير موجود.' });
    return;
  }
  let cost = prod.costPrice;
  if (serialUnitId) {
    const [su] = await db.select().from(serialUnits).where(eq(serialUnits.id, serialUnitId)).limit(1);
    if (su) cost = su.costPrice;
  }
  const effectivePrice = toCents(price) > 0n ? price : prod.salePrice;
  const margin = subMoney(effectivePrice, cost);
  const marginPct = toCents(effectivePrice) > 0n
    ? `${((Number(toCents(margin)) / Number(toCents(effectivePrice))) * 100).toFixed(2)}`
    : '0.00';

  res.json({ costPrice: cost, salePrice: effectivePrice, margin, marginPct });
});

// ============================================================
// SALES (Atomic 19-step workflow)
// ============================================================
posAndSalesRouter.get('/sales', requireAuth, async (req: ErpRequest, res) => {
  const user = req.authUser!;
  const branchParam = resolveAllowedBranchId(user, req.query.branchId as string | undefined);
  const q = String(req.query.q ?? '').trim();

  const conds: any[] = [];
  if (branchParam) conds.push(eq(sales.branchId, branchParam));
  if (q) conds.push(or(ilike(sales.invoiceNo, `%${q}%`), ilike(customers.phone, `%${q}%`), ilike(customers.name, `%${q}%`)));

  const rows = await db
    .select({
      id: sales.id,
      invoiceNo: sales.invoiceNo,
      branchId: sales.branchId,
      branchName: branches.nameAr,
      shiftId: sales.shiftId,
      cashierName: users.name,
      customerId: sales.customerId,
      customerName: customers.name,
      customerPhone: customers.phone,
      paymentType: sales.paymentType,
      subtotal: sales.subtotal,
      discountTotal: sales.discountTotal,
      vatAmount: sales.vatAmount,
      total: sales.total,
      paidAmount: sales.paidAmount,
      remainingAmount: sales.remainingAmount,
      status: sales.status,
      source: sales.source,
      createdAt: sales.createdAt,
    })
    .from(sales)
    .innerJoin(branches, eq(sales.branchId, branches.id))
    .innerJoin(users, eq(sales.cashierId, users.id))
    .leftJoin(customers, eq(sales.customerId, customers.id))
    .where(conds.length ? and(...conds) : undefined)
    .orderBy(desc(sales.createdAt))
    .limit(150);

  res.json(rows);
});

posAndSalesRouter.get('/sales/:id', requireAuth, async (req: ErpRequest, res) => {
  const id = Number(req.params.id);
  const user = req.authUser!;
  const canViewCost = hasPerm(user, 'view_cost');

  const [sale] = await db
    .select({
      id: sales.id,
      invoiceNo: sales.invoiceNo,
      branchId: sales.branchId,
      branchName: branches.nameAr,
      branchAddress: branches.address,
      branchPhone: branches.phone,
      shiftId: sales.shiftId,
      cashierId: sales.cashierId,
      cashierName: users.name,
      customerId: sales.customerId,
      customerName: customers.name,
      customerPhone: customers.phone,
      paymentType: sales.paymentType,
      subtotal: sales.subtotal,
      discountTotal: sales.discountTotal,
      vatAmount: sales.vatAmount,
      total: sales.total,
      paidAmount: sales.paidAmount,
      remainingAmount: sales.remainingAmount,
      status: sales.status,
      source: sales.source,
      createdAt: sales.createdAt,
    })
    .from(sales)
    .innerJoin(branches, eq(sales.branchId, branches.id))
    .innerJoin(users, eq(sales.cashierId, users.id))
    .leftJoin(customers, eq(sales.customerId, customers.id))
    .where(eq(sales.id, id))
    .limit(1);

  if (!sale) {
    res.status(404).json({ error: 'الفاتورة غير موجودة.' });
    return;
  }
  if (user.roleKey !== 'admin' && !user.branchIds.includes(sale.branchId)) {
    res.status(403).json({ error: 'غير مصرح لك بعرض فواتير هذا الفرع.' });
    return;
  }

  const items = await db
    .select({
      id: saleItems.id,
      productId: saleItems.productId,
      productName: products.nameAr,
      sku: products.sku,
      serialUnitId: saleItems.serialUnitId,
      serialNumber: serialUnits.serialNumber,
      imei: serialUnits.imei,
      qty: saleItems.qty,
      unitPrice: saleItems.unitPrice,
      discount: saleItems.discount,
      lineTotal: saleItems.lineTotal,
      warrantyMonths: saleItems.warrantyMonths,
      costAtSale: saleItems.costAtSale,
      commissionPercent: saleItems.commissionPercent,
      commissionAmount: saleItems.commissionAmount,
    })
    .from(saleItems)
    .innerJoin(products, eq(saleItems.productId, products.id))
    .leftJoin(serialUnits, eq(saleItems.serialUnitId, serialUnits.id))
    .where(eq(saleItems.saleId, id));

  const payments = await db.select().from(salePayments).where(eq(salePayments.saleId, id));
  const [taxInv] = await db.select().from(taxInvoices).where(eq(taxInvoices.saleId, id)).limit(1);
  const [taxCfg] = await db.select().from(taxSettings).limit(1);
  const returns = await db.select().from(saleReturns).where(eq(saleReturns.saleId, id));

  res.json({
    sale,
    items: items.map((i) => (canViewCost ? i : { ...i, costAtSale: undefined })),
    payments,
    taxInvoice: taxInv ?? null,
    taxSettings: taxCfg ?? null,
    returns,
  });
});

const createSaleSchema = z.object({
  branchId: z.coerce.number().int().positive(),
  customerId: z.coerce.number().int().positive().nullable().optional(),
  invoiceDiscount: z.coerce.number().min(0).default(0),
  overrideMinPriceReason: z.string().optional(),
  source: z.enum(['store', 'website']).default('store'),
  items: z
    .array(
      z.object({
        productId: z.coerce.number().int().positive(),
        qty: z.coerce.number().positive(),
        unitPrice: z.coerce.number().min(0),
        discount: z.coerce.number().min(0).default(0),
        serialUnitId: z.coerce.number().int().positive().nullable().optional(),
        warrantyMonths: z.coerce.number().int().min(0).optional(),
      }),
    )
    .min(1),
  payments: z
    .array(
      z.object({
        method: z.enum(['cash', 'wallet', 'transfer', 'deferred']),
        amount: z.coerce.number().positive(),
        walletId: z.coerce.number().int().positive().nullable().optional(),
        refNo: z.string().optional(),
      }),
    )
    .min(1),
});

posAndSalesRouter.post('/sales', requireAuth, async (req: ErpRequest, res) => {
  try {
    const parsed = createSaleSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'بيانات الفاتورة غير مكتملة أو غير صالحة.' });
      return;
    }
    const data = parsed.data;
    const user = req.authUser!;

    if (user.roleKey !== 'admin' && !user.branchIds.includes(data.branchId)) {
      res.status(403).json({ error: 'لا يمكنك البيع من فرع غير مصرح لك.' });
      return;
    }

    const today = getCairoDateString();

    const created = await db.transaction(async (tx) => {
      // 1. Check active open shift for this employee in this branch (R-4.1)
      let [openShift] = user.employeeId
        ? await tx
            .select()
            .from(shifts)
            .where(and(eq(shifts.employeeId, user.employeeId), eq(shifts.branchId, data.branchId), eq(shifts.status, 'open')))
            .limit(1)
        : [];
      if (!openShift) {
        throw new Error('لا يمكن إتمام البيع بدون وردية مفتوحة وحضور مسجل في نفس الفرع.');
      }

      // 2. Get settings: daily_discount_cap, drawer_routing, tax_settings
      const allSettings = await tx.select().from(settings);
      const sMap = new Map(allSettings.filter((s) => s.branchId === null).map((s) => [s.key, s.valueJson]));
      const dailyDiscountCap = Number(sMap.get('daily_discount_cap') ?? 500);
      const drawerRouting = (sMap.get('drawer_routing') ?? {}) as Record<string, string>;

      const [taxCfg] = await tx
        .select()
        .from(taxSettings)
        .where(or(eq(taxSettings.branchId, data.branchId), sql`${taxSettings.branchId} IS NULL`))
        .orderBy(desc(taxSettings.branchId))
        .limit(1);

      // 3. Process line items, verify stock, serial availability, min sale price, compute subtotal & discounts
      let subtotal = '0.00';
      let lineDiscountTotal = '0.00';
      let hasPhoneItem = false;
      const preparedItems: Array<{
        productId: number;
        serialUnitId: number | null;
        qty: string;
        unitPrice: string;
        discount: string;
        lineTotal: string;
        warrantyMonths: number;
        costAtSale: string;
        commissionPercent: string;
        commissionAmount: string;
        trackingType: 'serialized' | 'quantity';
        nameAr: string;
      }> = [];

      for (const item of data.items) {
        const [prod] = await tx.select().from(products).where(eq(products.id, item.productId)).limit(1);
        if (!prod || !prod.active) throw new Error('أحد الأصناف غير موجود أو غير نشط.');
        if (prod.trackingType === 'serialized') hasPhoneItem = true;

        const qtyStr = prod.trackingType === 'serialized' ? '1.00' : item.qty.toFixed(2);
        const unitPriceStr = item.unitPrice.toFixed(2);
        const discountStr = item.discount.toFixed(2);
        const gross = mulMoneyQty(unitPriceStr, qtyStr);
        const net = subMoney(gross, discountStr);
        if (toCents(net) < 0n) throw new Error(`الخصم على ${prod.nameAr} أكبر من قيمة السطر.`);

        // R-4.14: Min sale price check (server-side!)
        const minTotal = mulMoneyQty(prod.minSalePrice, qtyStr);
        if (toCents(net) < toCents(minTotal)) {
          if (!hasPerm(user, 'override_min_price')) {
            throw new Error(`ممنوع البيع أقل من الحد الأدنى (${prod.minSalePrice} ج.م) للصنف ${prod.nameAr}. يلزم موافقة المالك.`);
          }
          await writeAuditLog(tx, {
            userId: user.id,
            action: 'sale.min_price_override',
            tableName: 'products',
            recordId: prod.id,
            before: { minSalePrice: prod.minSalePrice },
            after: { soldNet: net, qty: qtyStr },
            reason: data.overrideMinPriceReason || 'موافقة المالك',
          });
        }

        let costAtSale = prod.costPrice;
        let serialUnitId: number | null = null;
        if (prod.trackingType === 'serialized') {
          if (!item.serialUnitId) {
            throw new Error(`يجب تحديد السيريال/IMEI للصنف المسلسل ${prod.nameAr}.`);
          }
          const [su] = await tx.select().from(serialUnits).where(eq(serialUnits.id, item.serialUnitId)).limit(1);
          if (!su || su.productId !== prod.id || su.branchId !== data.branchId) {
            throw new Error(`الوحدة المسلسلة غير موجودة في هذا الفرع.`);
          }
          if (su.status !== 'in_stock') {
            throw new Error(`الوحدة ${su.serialNumber} غير متاحة للبيع (حالتها الحالية: ${su.status}).`);
          }
          serialUnitId = su.id;
          costAtSale = su.costPrice;
        } else {
          const [lvl] = await tx
            .select()
            .from(stockLevels)
            .where(and(eq(stockLevels.productId, prod.id), eq(stockLevels.branchId, data.branchId)))
            .limit(1);
          const avail = lvl?.qtyOnHand ?? '0.00';
          if (toCents(avail) < toCents(qtyStr)) {
            throw new Error(`الرصيد المتاح للصنف ${prod.nameAr} هو ${avail} فقط.`);
          }
        }

        const commPct = await resolveCommissionPercent(tx, user.employeeId, prod.itemTreeId, today);
        const commAmt = pctOfMoney(net, commPct);

        subtotal = addMoney(subtotal, gross);
        lineDiscountTotal = addMoney(lineDiscountTotal, discountStr);
        preparedItems.push({
          productId: prod.id,
          serialUnitId,
          qty: qtyStr,
          unitPrice: unitPriceStr,
          discount: discountStr,
          lineTotal: net,
          warrantyMonths: item.warrantyMonths ?? prod.warrantyMonths,
          costAtSale,
          commissionPercent: commPct,
          commissionAmount: commAmt,
          trackingType: prod.trackingType,
          nameAr: prod.nameAr,
        });
      }

      const discountTotal = addMoney(lineDiscountTotal, data.invoiceDiscount.toFixed(2));
      if (toCents(discountTotal) > 0n && !hasPerm(user, 'give_discount') && user.roleKey !== 'admin') {
        throw new Error('ليست لديك صلاحية تطبيق خصم.');
      }

      // Daily discount cap check (R-12.8)
      if (toCents(discountTotal) > 0n && user.roleKey !== 'admin') {
        const startOfDay = new Date(`${today}T00:00:00+02:00`);
        const [usedRow] = await tx
          .select({ used: sql<string>`COALESCE(SUM(${sales.discountTotal}), 0.00)` })
          .from(sales)
          .where(and(eq(sales.cashierId, user.id), eq(sales.status, 'completed'), gte(sales.createdAt, startOfDay)));
        const projected = addMoney(usedRow?.used ?? '0.00', discountTotal);
        if (toCents(projected) > toCents(dailyDiscountCap)) {
          await tx.insert(ownerAlerts).values({
            branchId: data.branchId,
            userId: user.id,
            alertType: 'discount_cap_exceeded',
            amount: discountTotal,
            channel: 'whatsapp',
            message: `محاولة تجاوز حد الخصم اليومي (${dailyDiscountCap} ج.م) من الموظف ${user.name}.`,
          });
          throw new Error(`تجاوزت حد الخصم اليومي المسموح (${dailyDiscountCap} ج.م). يلزم موافقة المالك.`);
        }
      }

      // VAT calculation (PDF p.124: tax is separate line)
      const netBeforeTax = subMoney(subtotal, discountTotal);
      const vatAmount = taxCfg?.vatEnabled ? pctOfMoney(netBeforeTax, taxCfg.vatPercent) : '0.00';
      const total = addMoney(netBeforeTax, vatAmount);

      // 4. Validate payments sum === total exactly
      let sumPayments = '0.00';
      let paidImmediate = '0.00';
      let deferredAmount = '0.00';
      const methodsSet = new Set<string>();
      for (const p of data.payments) {
        const amtStr = p.amount.toFixed(2);
        sumPayments = addMoney(sumPayments, amtStr);
        methodsSet.add(p.method);
        if (p.method === 'deferred') deferredAmount = addMoney(deferredAmount, amtStr);
        else paidImmediate = addMoney(paidImmediate, amtStr);
      }

      if (toCents(sumPayments) !== toCents(total)) {
        throw new Error(`مجموع طرق الدفع (${sumPayments}) لا يساوي إجمالي الفاتورة (${total}).`);
      }

      // Deferred sale requires registered customer + credit limit check (R-6.6, R-6.8)
      if (toCents(deferredAmount) > 0n) {
        if (!data.customerId) {
          throw new Error('ممنوع البيع الأجل لعميل بدون ملف ورقم موبايل مسجل.');
        }
        const [cust] = await tx.select().from(customers).where(eq(customers.id, data.customerId)).limit(1);
        if (!cust) throw new Error('العميل غير موجود.');
        const [recRow] = await tx
          .select({ rem: sql<string>`COALESCE(SUM(${receivables.remainingAmount}), 0.00)` })
          .from(receivables)
          .where(and(eq(receivables.customerId, cust.id), sql`${receivables.status} <> 'paid'`));
        const currentRem = recRow?.rem ?? '0.00';
        const afterRem = addMoney(currentRem, deferredAmount);
        if (toCents(cust.creditLimit) > 0n && toCents(afterRem) > toCents(cust.creditLimit)) {
          throw new Error(
            `العملية تتجاوز حد الائتمان للعميل (${cust.creditLimit} ج.م). الرصيد الحالي: ${currentRem} ج.م، وبعد البيع: ${afterRem} ج.م.`,
          );
        }
      }

      const paymentType =
        methodsSet.size > 1 ? 'mixed' : (([...methodsSet][0] as 'cash' | 'wallet' | 'transfer' | 'deferred') ?? 'cash');

      // 5. Issue unique invoice_no per branch & create sale header
      const invoiceNo = await nextDocumentNo(tx, data.branchId, 'sale', 'INV');
      const [sale] = await tx
        .insert(sales)
        .values({
          invoiceNo,
          branchId: data.branchId,
          shiftId: openShift.id,
          cashierId: user.id,
          customerId: data.customerId ?? null,
          paymentType,
          subtotal,
          discountTotal,
          vatAmount,
          total,
          paidAmount: paidImmediate,
          remainingAmount: deferredAmount,
          status: 'completed',
          source: data.source,
        })
        .returning();

      // 6. Insert sale_items + deduct stock_levels / mark serial_units sold + stock_movements
      for (const item of preparedItems) {
        await tx.insert(saleItems).values({
          saleId: sale.id,
          productId: item.productId,
          serialUnitId: item.serialUnitId,
          qty: item.qty,
          unitPrice: item.unitPrice,
          discount: item.discount,
          lineTotal: item.lineTotal,
          warrantyMonths: item.warrantyMonths,
          costAtSale: item.costAtSale,
          commissionPercent: item.commissionPercent,
          commissionAmount: item.commissionAmount,
        });

        if (item.trackingType === 'serialized' && item.serialUnitId) {
          await tx
            .update(serialUnits)
            .set({
              status: 'sold',
              soldAt: new Date(),
              soldInvoiceId: sale.id,
              customerId: data.customerId ?? null,
            })
            .where(eq(serialUnits.id, item.serialUnitId));
        } else {
          const [lvl] = await tx
            .select()
            .from(stockLevels)
            .where(and(eq(stockLevels.productId, item.productId), eq(stockLevels.branchId, data.branchId)))
            .limit(1);
          await tx
            .update(stockLevels)
            .set({ qtyOnHand: subMoney(lvl.qtyOnHand, item.qty), updatedAt: new Date() })
            .where(and(eq(stockLevels.productId, item.productId), eq(stockLevels.branchId, data.branchId)));
        }

        await tx.insert(stockMovements).values({
          productId: item.productId,
          branchId: data.branchId,
          serialUnitId: item.serialUnitId,
          qty: item.qty,
          direction: 'out',
          reason: 'sale',
          refType: 'sale',
          refId: sale.id,
          userId: user.id,
          note: `فاتورة ${invoiceNo}`,
        });
      }

      // 7. Record each payment independently & route to its real financial destination (R-4.3, R-9.6)
      const branchDrawers = await tx.select().from(drawers).where(eq(drawers.branchId, data.branchId));
      const cashDrawerType = hasPhoneItem
        ? ((drawerRouting.phone_sale as any) || 'cash')
        : ((drawerRouting.accessory_sale as any) || 'accessories');
      const targetCashDrawer =
        branchDrawers.find((d) => d.type === cashDrawerType) ??
        branchDrawers.find((d) => d.type === 'cash');
      const walletDrawer = branchDrawers.find((d) => d.type === 'wallets');

      for (const p of data.payments) {
        const amtStr = p.amount.toFixed(2);
        if (p.method === 'cash') {
          await tx.insert(salePayments).values({
            saleId: sale.id,
            method: 'cash',
            amount: amtStr,
            drawerId: targetCashDrawer?.id ?? null,
          });
          if (targetCashDrawer) {
            await tx.insert(cashMovements).values({
              drawerId: targetCashDrawer.id,
              branchId: data.branchId,
              direction: 'in',
              amount: amtStr,
              refType: 'sale',
              refId: sale.id,
              userId: user.id,
              shiftId: openShift.id,
              note: `بيع فاتورة ${invoiceNo}`,
            });
          }
        } else if (p.method === 'wallet' || p.method === 'transfer') {
          if (!p.walletId) throw new Error('يجب اختيار المحفظة أو حساب التحويل.');
          const [w] = await tx.select().from(wallets).where(eq(wallets.id, p.walletId)).limit(1);
          if (!w || !w.active) throw new Error('المحفظة المختارة غير متاحة.');
          await tx.update(wallets).set({ balance: addMoney(w.balance, amtStr) }).where(eq(wallets.id, w.id));
          await tx.insert(walletTransactions).values({
            walletId: w.id,
            branchId: data.branchId,
            type: 'deposit',
            amount: amtStr,
            feeAmount: '0.00',
            refNo: p.refNo || invoiceNo,
            userId: user.id,
            shiftId: openShift.id,
            drawerId: walletDrawer?.id ?? null,
          });
          await tx.insert(salePayments).values({
            saleId: sale.id,
            method: p.method,
            amount: amtStr,
            walletId: w.id,
            drawerId: walletDrawer?.id ?? null,
            refNo: p.refNo ?? null,
          });
        } else if (p.method === 'deferred') {
          await tx.insert(salePayments).values({
            saleId: sale.id,
            method: 'deferred',
            amount: amtStr,
          });
        }
      }

      // 8. Create receivable if deferred > 0 (does NOT enter cash drawer!)
      if (toCents(deferredAmount) > 0n && data.customerId) {
        const dueDate = new Date(Date.now() + 30 * 86400_000).toISOString().slice(0, 10);
        await tx.insert(receivables).values({
          customerId: data.customerId,
          saleId: sale.id,
          branchId: data.branchId,
          originalAmount: deferredAmount,
          paidAmount: '0.00',
          remainingAmount: deferredAmount,
          status: 'unpaid',
          dueDate,
        });
      }

      // 9. Tax invoice tracking row
      await tx.insert(taxInvoices).values({
        saleId: sale.id,
        status: 'pending',
      });

      await writeAuditLog(tx, {
        userId: user.id,
        action: 'sale.create',
        tableName: 'sales',
        recordId: sale.id,
        after: { invoiceNo, total, paymentType, discountTotal },
      });

      return sale;
    });

    res.status(201).json(created);
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

// ============================================================
// SALE RETURNS (Never deletes original invoice!)
// ============================================================
posAndSalesRouter.post('/sales/:id/return', requireAuth, async (req: ErpRequest, res) => {
  try {
    const saleId = Number(req.params.id);
    const schema = z.object({
      reason: z.string().min(2),
      underWarranty: z.boolean().default(false),
      refundMethod: z.enum(['cash', 'wallet', 'transfer', 'deferred']),
      items: z
        .array(
          z.object({
            productId: z.coerce.number().int().positive(),
            serialUnitId: z.coerce.number().int().positive().nullable().optional(),
            qty: z.coerce.number().positive(),
            unitPrice: z.coerce.number().min(0),
            defective: z.boolean().default(false),
          }),
        )
        .min(1),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'بيانات المرتجع غير مكتملة.' });
      return;
    }

    const user = req.authUser!;
    const out = await db.transaction(async (tx) => {
      const [sale] = await tx.select().from(sales).where(eq(sales.id, saleId)).limit(1);
      if (!sale || sale.status !== 'completed') {
        throw new Error('الفاتورة غير موجودة أو ملغاة.');
      }
      const origItems = await tx.select().from(saleItems).where(eq(saleItems.saleId, saleId));

      let totalRefund = '0.00';
      for (const ri of parsed.data.items) {
        const orig = origItems.find((o) => o.productId === ri.productId);
        if (!orig) throw new Error('أحد الأصناف غير موجود في الفاتورة الأصلية.');
        if (parsed.data.underWarranty && orig.warrantyMonths <= 0) {
          throw new Error('لا يمكن قبول مرتجع تحت الضمان لصنف غير مشمول بمدة ضمان.');
        }
        totalRefund = addMoney(totalRefund, mulMoneyQty(ri.unitPrice, ri.qty));
      }

      const [cashDrawer] = await tx
        .select()
        .from(drawers)
        .where(and(eq(drawers.branchId, sale.branchId), eq(drawers.type, 'cash')))
        .limit(1);
      const returnNo = await nextDocumentNo(tx, sale.branchId, 'sale_return', 'RET');
      const [ret] = await tx
        .insert(saleReturns)
        .values({
          returnNo,
          saleId,
          branchId: sale.branchId,
          reason: parsed.data.reason,
          underWarranty: parsed.data.underWarranty,
          amountDifference: totalRefund,
          refundMethod: parsed.data.refundMethod,
          drawerId: cashDrawer?.id ?? null,
          userId: user.id,
        })
        .returning();

      for (const ri of parsed.data.items) {
        await tx.insert(saleReturnItems).values({
          returnId: ret.id,
          productId: ri.productId,
          serialUnitId: ri.serialUnitId ?? null,
          qty: ri.qty.toFixed(2),
          unitPrice: ri.unitPrice.toFixed(2),
          defective: ri.defective,
        });
        if (ri.serialUnitId) {
          await tx
            .update(serialUnits)
            .set({ status: ri.defective ? 'returned' : 'in_stock', soldAt: null, soldInvoiceId: null })
            .where(eq(serialUnits.id, ri.serialUnitId));
        } else {
          const [lvl] = await tx
            .select()
            .from(stockLevels)
            .where(and(eq(stockLevels.productId, ri.productId), eq(stockLevels.branchId, sale.branchId)))
            .limit(1);
          await tx
            .update(stockLevels)
            .set({ qtyOnHand: addMoney(lvl?.qtyOnHand ?? '0.00', ri.qty.toFixed(2)), updatedAt: new Date() })
            .where(and(eq(stockLevels.productId, ri.productId), eq(stockLevels.branchId, sale.branchId)));
        }
        await tx.insert(stockMovements).values({
          productId: ri.productId,
          branchId: sale.branchId,
          serialUnitId: ri.serialUnitId ?? null,
          qty: ri.qty.toFixed(2),
          direction: 'in',
          reason: 'return',
          refType: 'sale_return',
          refId: ret.id,
          userId: user.id,
          note: `مرتجع ${returnNo}`,
        });
      }

      if (parsed.data.refundMethod === 'cash' && cashDrawer && toCents(totalRefund) > 0n) {
        await tx.insert(cashMovements).values({
          drawerId: cashDrawer.id,
          branchId: sale.branchId,
          direction: 'out',
          amount: totalRefund,
          refType: 'sale_return',
          refId: ret.id,
          userId: user.id,
          shiftId: sale.shiftId,
          note: `رد قيمة مرتجع ${returnNo}`,
        });
      }

      await writeAuditLog(tx, {
        userId: user.id,
        action: 'sale.return',
        tableName: 'sale_returns',
        recordId: ret.id,
        after: ret,
        reason: parsed.data.reason,
      });
      return ret;
    });

    res.status(201).json(out);
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

// ============================================================
// SALE CANCEL (Atomic reversal — NEVER deletes row! R-4.11)
// ============================================================
posAndSalesRouter.post('/sales/:id/cancel', requireAuth, requirePermission('delete_invoice'), async (req: ErpRequest, res) => {
  try {
    const id = Number(req.params.id);
    const reason = String(req.body?.reason ?? '').trim();
    if (!reason) {
      res.status(400).json({ error: 'يجب كتابة سبب إلغاء الفاتورة.' });
      return;
    }
    const user = req.authUser!;

    const out = await db.transaction(async (tx) => {
      const [sale] = await tx.select().from(sales).where(eq(sales.id, id)).limit(1);
      if (!sale || sale.status === 'cancelled') {
        throw new Error('الفاتورة غير موجودة أو ملغاة بالفعل.');
      }
      const existingReturns = await tx.select().from(saleReturns).where(eq(saleReturns.saleId, id));
      if (existingReturns.length > 0) {
        throw new Error('لا يمكن إلغاء فاتورة عليها مرتجعات. يجب إلغاء المرتجع أولاً.');
      }

      const items = await tx.select().from(saleItems).where(eq(saleItems.saleId, id));
      for (const item of items) {
        if (item.serialUnitId) {
          await tx
            .update(serialUnits)
            .set({ status: 'in_stock', soldAt: null, soldInvoiceId: null, customerId: null })
            .where(eq(serialUnits.id, item.serialUnitId));
        } else {
          const [lvl] = await tx
            .select()
            .from(stockLevels)
            .where(and(eq(stockLevels.productId, item.productId), eq(stockLevels.branchId, sale.branchId)))
            .limit(1);
          await tx
            .update(stockLevels)
            .set({ qtyOnHand: addMoney(lvl?.qtyOnHand ?? '0.00', item.qty), updatedAt: new Date() })
            .where(and(eq(stockLevels.productId, item.productId), eq(stockLevels.branchId, sale.branchId)));
        }
        await tx.insert(stockMovements).values({
          productId: item.productId,
          branchId: sale.branchId,
          serialUnitId: item.serialUnitId,
          qty: item.qty,
          direction: 'in',
          reason: 'return',
          refType: 'sale_cancel',
          refId: id,
          userId: user.id,
          note: `عكس إلغاء فاتورة ${sale.invoiceNo}`,
        });
      }

      // Reverse cash/wallet movements on current open shift (or original shift if no open shift)
      const [currentOpenShift] = user.employeeId
        ? await tx
            .select()
            .from(shifts)
            .where(and(eq(shifts.employeeId, user.employeeId), eq(shifts.branchId, sale.branchId), eq(shifts.status, 'open')))
            .limit(1)
        : [];
      const effectiveShiftId = currentOpenShift?.id ?? sale.shiftId;

      const payments = await tx.select().from(salePayments).where(eq(salePayments.saleId, id));
      for (const p of payments) {
        if (p.method === 'cash' && p.drawerId) {
          await tx.insert(cashMovements).values({
            drawerId: p.drawerId,
            branchId: sale.branchId,
            direction: 'out',
            amount: p.amount,
            refType: 'sale_cancel',
            refId: id,
            userId: user.id,
            shiftId: effectiveShiftId,
            note: `إلغاء فاتورة ${sale.invoiceNo}`,
          });
        } else if ((p.method === 'wallet' || p.method === 'transfer') && p.walletId) {
          const [w] = await tx.select().from(wallets).where(eq(wallets.id, p.walletId)).limit(1);
          if (w) {
            await tx.update(wallets).set({ balance: subMoney(w.balance, p.amount) }).where(eq(wallets.id, w.id));
            await tx.insert(walletTransactions).values({
              walletId: w.id,
              branchId: sale.branchId,
              type: 'adjustment',
              amount: p.amount,
              feeAmount: '0.00',
              refNo: sale.invoiceNo,
              overrideReason: `إلغاء فاتورة ${sale.invoiceNo}: ${reason}`,
              userId: user.id,
              shiftId: effectiveShiftId,
            });
          }
        }
      }

      const [updated] = await tx.update(sales).set({ status: 'cancelled' }).where(eq(sales.id, id)).returning();
      await tx.insert(ownerAlerts).values({
        branchId: sale.branchId,
        userId: user.id,
        alertType: 'invoice_cancelled',
        refType: 'sale',
        refId: id,
        amount: sale.total,
        channel: 'whatsapp',
        message: `تم إلغاء الفاتورة ${sale.invoiceNo} بقيمة ${sale.total} ج.م بواسطة ${user.name}. السبب: ${reason}`,
      });
      await writeAuditLog(tx, {
        userId: user.id,
        action: 'sale.cancel',
        tableName: 'sales',
        recordId: id,
        before: sale,
        after: updated,
        reason,
      });
      return updated;
    });

    res.json(out);
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

// Unused import safety
void requireAdmin;
