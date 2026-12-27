import { Router } from 'express';
import { eq, and, desc, asc, sql, gte, lte } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  repairOrders,
  repairStatusHistory,
  repairParts,
  technicians,
  technicianPayouts,
  products,
  stockLevels,
  stockMovements,
  customers,
  branches,
  users,
  wallets,
  walletTransactions,
  drawers,
  drawerSessions,
  cashMovements,
  dayCloses,
  shifts,
  expenseCategories,
  expenses,
  otherIncome,
  commissionRules,
  employeeCommissionPayouts,
  employees,
  partners,
  partnerShares,
  partnerSettlements,
  sales,
  receivablePayments,
  ownerAlerts,
  itemTree,
} from '../../db/schema.ts';
import {
  requireAuth,
  requireAdmin,
  requirePermission,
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
import { calculateAuthoritativeProfit } from '../profitService.ts';

export const maintenanceAndFinanceRouter = Router();

// ============================================================
// TECHNICIANS & MAINTENANCE ORDERS (Module 7)
// ============================================================
maintenanceAndFinanceRouter.get('/technicians', requireAuth, async (_req, res) => {
  const techs = await db.select().from(technicians).orderBy(asc(technicians.id));
  const orders = await db
    .select({
      technicianId: repairOrders.technicianId,
      totalProfit: sql<string>`COALESCE(SUM(${repairOrders.profit}), 0.00)`,
      totalShare: sql<string>`COALESCE(SUM(${repairOrders.technicianShare}), 0.00)`,
      orderCount: sql<number>`COUNT(*)`,
    })
    .from(repairOrders)
    .where(eq(repairOrders.status, 'delivered'))
    .groupBy(repairOrders.technicianId);
  const payouts = await db
    .select({
      technicianId: technicianPayouts.technicianId,
      paid: sql<string>`COALESCE(SUM(${technicianPayouts.amount}), 0.00)`,
    })
    .from(technicianPayouts)
    .groupBy(technicianPayouts.technicianId);

  const oMap = new Map(orders.map((o) => [o.technicianId, o]));
  const pMap = new Map(payouts.map((p) => [p.technicianId, p.paid]));

  res.json(
    techs.map((t) => {
      const o = oMap.get(t.id);
      const earned = o?.totalShare ?? '0.00';
      const paid = pMap.get(t.id) ?? '0.00';
      return {
        ...t,
        orderCount: Number(o?.orderCount ?? 0),
        totalProfit: o?.totalProfit ?? '0.00',
        earnedShare: earned,
        paidAmount: paid,
        remainingShare: subMoney(earned, paid),
      };
    }),
  );
});

maintenanceAndFinanceRouter.post('/technicians', requireAuth, requireAdmin, async (req, res) => {
  const schema = z.object({
    name: z.string().min(2).max(120),
    phone: z.string().min(8).max(20),
    profitSharePercent: z.coerce.number().min(0).max(100).default(40),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'بيانات الفني غير صالحة.' });
    return;
  }
  const [created] = await db
    .insert(technicians)
    .values({
      name: parsed.data.name.trim(),
      phone: parsed.data.phone.trim(),
      profitSharePercent: parsed.data.profitSharePercent.toFixed(2),
    })
    .returning();
  res.status(201).json(created);
});

maintenanceAndFinanceRouter.post('/technicians/:id/payout', requireAuth, requirePermission('move_money'), async (req: ErpRequest, res) => {
  try {
    const technicianId = Number(req.params.id);
    const schema = z.object({
      amount: z.coerce.number().positive(),
      method: z.enum(['cash', 'wallet', 'transfer']).default('cash'),
      branchId: z.coerce.number().int().positive(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'بيانات صرف مستحقات الفني غير صالحة.' });
      return;
    }
    const amtStr = parsed.data.amount.toFixed(2);
    const out = await db.transaction(async (tx) => {
      const [maintDrawer] = await tx
        .select()
        .from(drawers)
        .where(and(eq(drawers.branchId, parsed.data.branchId), eq(drawers.type, 'maintenance')))
        .limit(1);
      const [pay] = await tx
        .insert(technicianPayouts)
        .values({
          technicianId,
          amount: amtStr,
          method: parsed.data.method,
          drawerId: parsed.data.method === 'cash' ? maintDrawer?.id ?? null : null,
          userId: req.authUser!.id,
        })
        .returning();
      if (parsed.data.method === 'cash' && maintDrawer) {
        await tx.insert(cashMovements).values({
          drawerId: maintDrawer.id,
          branchId: parsed.data.branchId,
          direction: 'out',
          amount: amtStr,
          refType: 'technician_payout',
          refId: pay.id,
          userId: req.authUser!.id,
          note: `صرف نصيب فني`,
        });
      }
      return pay;
    });
    res.status(201).json(out);
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

maintenanceAndFinanceRouter.get('/repairs', requireAuth, async (req: ErpRequest, res) => {
  const user = req.authUser!;
  const branchParam = resolveAllowedBranchId(user, req.query.branchId as string | undefined);
  const status = req.query.status ? String(req.query.status) : null;
  const conds: any[] = [];
  if (branchParam) conds.push(eq(repairOrders.branchId, branchParam));
  if (status && status !== 'all') conds.push(eq(repairOrders.status, status as any));

  const rows = await db
    .select({
      id: repairOrders.id,
      orderNo: repairOrders.orderNo,
      branchId: repairOrders.branchId,
      branchName: branches.nameAr,
      customerId: repairOrders.customerId,
      customerName: customers.name,
      customerPhone: customers.phone,
      deviceType: repairOrders.deviceType,
      deviceModel: repairOrders.deviceModel,
      serialNumber: repairOrders.serialNumber,
      imei: repairOrders.imei,
      reportedFault: repairOrders.reportedFault,
      accessoriesReceived: repairOrders.accessoriesReceived,
      intakeCondition: repairOrders.intakeCondition,
      intakeChecksJson: repairOrders.intakeChecksJson,
      status: repairOrders.status,
      technicianId: repairOrders.technicianId,
      technicianName: technicians.name,
      repairPrice: repairOrders.repairPrice,
      technicianCost: repairOrders.technicianCost,
      partsCost: repairOrders.partsCost,
      profit: repairOrders.profit,
      technicianShare: repairOrders.technicianShare,
      shopShare: repairOrders.shopShare,
      warrantyMonths: repairOrders.warrantyMonths,
      isWarrantyReturn: repairOrders.isWarrantyReturn,
      paidAmount: repairOrders.paidAmount,
      paymentMethod: repairOrders.paymentMethod,
      techNotes: repairOrders.techNotes,
      promisedAt: repairOrders.promisedAt,
      deliveredAt: repairOrders.deliveredAt,
      createdAt: repairOrders.createdAt,
    })
    .from(repairOrders)
    .innerJoin(branches, eq(repairOrders.branchId, branches.id))
    .innerJoin(customers, eq(repairOrders.customerId, customers.id))
    .leftJoin(technicians, eq(repairOrders.technicianId, technicians.id))
    .where(conds.length ? and(...conds) : undefined)
    .orderBy(desc(repairOrders.createdAt))
    .limit(150);
  res.json(rows);
});

maintenanceAndFinanceRouter.get('/repairs/:id', requireAuth, async (req, res) => {
  const id = Number(req.params.id);
  const [order] = await db
    .select({
      id: repairOrders.id,
      orderNo: repairOrders.orderNo,
      branchId: repairOrders.branchId,
      branchName: branches.nameAr,
      customerId: repairOrders.customerId,
      customerName: customers.name,
      customerPhone: customers.phone,
      deviceType: repairOrders.deviceType,
      deviceModel: repairOrders.deviceModel,
      serialNumber: repairOrders.serialNumber,
      imei: repairOrders.imei,
      reportedFault: repairOrders.reportedFault,
      accessoriesReceived: repairOrders.accessoriesReceived,
      intakeCondition: repairOrders.intakeCondition,
      intakeChecksJson: repairOrders.intakeChecksJson,
      status: repairOrders.status,
      technicianId: repairOrders.technicianId,
      technicianName: technicians.name,
      repairPrice: repairOrders.repairPrice,
      technicianCost: repairOrders.technicianCost,
      partsCost: repairOrders.partsCost,
      profit: repairOrders.profit,
      technicianShare: repairOrders.technicianShare,
      shopShare: repairOrders.shopShare,
      warrantyMonths: repairOrders.warrantyMonths,
      isWarrantyReturn: repairOrders.isWarrantyReturn,
      paidAmount: repairOrders.paidAmount,
      techNotes: repairOrders.techNotes,
      promisedAt: repairOrders.promisedAt,
      deliveredAt: repairOrders.deliveredAt,
      createdAt: repairOrders.createdAt,
    })
    .from(repairOrders)
    .innerJoin(branches, eq(repairOrders.branchId, branches.id))
    .innerJoin(customers, eq(repairOrders.customerId, customers.id))
    .leftJoin(technicians, eq(repairOrders.technicianId, technicians.id))
    .where(eq(repairOrders.id, id))
    .limit(1);

  if (!order) {
    res.status(404).json({ error: 'أمر الصيانة غير موجود.' });
    return;
  }
  const parts = await db
    .select({
      id: repairParts.id,
      productId: repairParts.productId,
      productName: products.nameAr,
      qty: repairParts.qty,
      unitCost: repairParts.unitCost,
    })
    .from(repairParts)
    .innerJoin(products, eq(repairParts.productId, products.id))
    .where(eq(repairParts.orderId, id));
  const history = await db
    .select({
      id: repairStatusHistory.id,
      status: repairStatusHistory.status,
      userName: users.name,
      note: repairStatusHistory.note,
      createdAt: repairStatusHistory.createdAt,
    })
    .from(repairStatusHistory)
    .innerJoin(users, eq(repairStatusHistory.userId, users.id))
    .where(eq(repairStatusHistory.orderId, id))
    .orderBy(asc(repairStatusHistory.createdAt));

  res.json({ order, parts, history });
});

async function recalcRepairProfit(tx: any, orderId: number) {
  const [order] = await tx.select().from(repairOrders).where(eq(repairOrders.id, orderId)).limit(1);
  if (!order) return;
  const parts = await tx.select().from(repairParts).where(eq(repairParts.orderId, orderId));
  let partsCost = '0.00';
  for (const pt of parts) partsCost = addMoney(partsCost, mulMoneyQty(pt.unitCost, pt.qty));

  const profit = subMoney(subMoney(order.repairPrice, partsCost), order.technicianCost);
  let techShare = '0.00';
  if (order.technicianId && toCents(profit) > 0n) {
    const [tech] = await tx.select().from(technicians).where(eq(technicians.id, order.technicianId)).limit(1);
    if (tech) techShare = pctOfMoney(profit, tech.profitSharePercent);
  }
  const shopShare = subMoney(profit, techShare);

  await tx
    .update(repairOrders)
    .set({ partsCost, profit, technicianShare: techShare, shopShare })
    .where(eq(repairOrders.id, orderId));
}

maintenanceAndFinanceRouter.post('/repairs', requireAuth, async (req: ErpRequest, res) => {
  try {
    const schema = z.object({
      branchId: z.coerce.number().int().positive(),
      customerId: z.coerce.number().int().positive(),
      deviceType: z.string().min(1).max(60).default('موبايل'),
      deviceModel: z.string().min(2).max(120),
      serialNumber: z.string().optional(),
      imei: z.string().optional(),
      reportedFault: z.string().min(2),
      accessoriesReceived: z.string().optional(),
      intakeCondition: z.string().optional(),
      intakeChecksJson: z.record(z.string(), z.boolean()).optional(),
      technicianId: z.coerce.number().int().positive().nullable().optional(),
      repairPrice: z.coerce.number().min(0).default(0),
      warrantyMonths: z.coerce.number().int().min(0).default(0),
      promisedAt: z.string().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'بيانات أمر الصيانة غير مكتملة.' });
      return;
    }

    const user = req.authUser!;
    const created = await db.transaction(async (tx) => {
      const orderNo = await nextDocumentNo(tx, parsed.data.branchId, 'repair_order', 'R');
      const [order] = await tx
        .insert(repairOrders)
        .values({
          orderNo,
          branchId: parsed.data.branchId,
          customerId: parsed.data.customerId,
          deviceType: parsed.data.deviceType,
          deviceModel: parsed.data.deviceModel,
          serialNumber: parsed.data.serialNumber ?? null,
          imei: parsed.data.imei ?? null,
          reportedFault: parsed.data.reportedFault,
          accessoriesReceived: parsed.data.accessoriesReceived ?? null,
          intakeCondition: parsed.data.intakeCondition ?? null,
          intakeChecksJson: parsed.data.intakeChecksJson ?? {
            powersOn: true,
            cameraOk: true,
            chargingOk: true,
            screenCracked: false,
            framePeeled: false,
            waterSealOk: false,
          },
          receivedBy: user.id,
          status: 'received',
          technicianId: parsed.data.technicianId ?? null,
          repairPrice: parsed.data.repairPrice.toFixed(2),
          warrantyMonths: parsed.data.warrantyMonths,
          promisedAt: parsed.data.promisedAt || null,
        })
        .returning();

      await tx.insert(repairStatusHistory).values({
        orderId: order.id,
        status: 'received',
        userId: user.id,
        note: 'استلام الجهاز',
      });
      await recalcRepairProfit(tx, order.id);
      return order;
    });
    res.status(201).json(created);
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

maintenanceAndFinanceRouter.patch('/repairs/:id', requireAuth, async (req: ErpRequest, res) => {
  try {
    const id = Number(req.params.id);
    const schema = z.object({
      status: z.enum(['received', 'diagnosing', 'waiting_parts', 'in_progress', 'ready', 'delivered', 'cancelled']).optional(),
      technicianId: z.coerce.number().int().positive().nullable().optional(),
      repairPrice: z.coerce.number().min(0).optional(),
      technicianCost: z.coerce.number().min(0).optional(),
      warrantyMonths: z.coerce.number().int().min(0).optional(),
      techNotes: z.string().optional(),
      intakeChecksJson: z.record(z.string(), z.boolean()).optional(),
      statusNote: z.string().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'بيانات تحديث أمر الصيانة غير صالحة.' });
      return;
    }

    const updated = await db.transaction(async (tx) => {
      const [before] = await tx.select().from(repairOrders).where(eq(repairOrders.id, id)).limit(1);
      if (!before) throw new Error('أمر الصيانة غير موجود.');

      const patch: Record<string, unknown> = {};
      if (parsed.data.status) patch.status = parsed.data.status;
      if (parsed.data.technicianId !== undefined) patch.technicianId = parsed.data.technicianId;
      if (parsed.data.repairPrice !== undefined) patch.repairPrice = parsed.data.repairPrice.toFixed(2);
      if (parsed.data.technicianCost !== undefined) patch.technicianCost = parsed.data.technicianCost.toFixed(2);
      if (parsed.data.warrantyMonths !== undefined) patch.warrantyMonths = parsed.data.warrantyMonths;
      if (parsed.data.techNotes !== undefined) patch.techNotes = parsed.data.techNotes;
      if (parsed.data.intakeChecksJson) patch.intakeChecksJson = parsed.data.intakeChecksJson;

      if (Object.keys(patch).length > 0) {
        await tx.update(repairOrders).set(patch).where(eq(repairOrders.id, id));
      }
      if (parsed.data.status && parsed.data.status !== before.status) {
        await tx.insert(repairStatusHistory).values({
          orderId: id,
          status: parsed.data.status,
          userId: req.authUser!.id,
          note: parsed.data.statusNote || null,
        });
      }
      await recalcRepairProfit(tx, id);
      const [after] = await tx.select().from(repairOrders).where(eq(repairOrders.id, id)).limit(1);
      return after;
    });
    res.json(updated);
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

maintenanceAndFinanceRouter.post('/repairs/:id/parts', requireAuth, async (req: ErpRequest, res) => {
  try {
    const orderId = Number(req.params.id);
    const schema = z.object({
      productId: z.coerce.number().int().positive(),
      qty: z.coerce.number().positive(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'بيانات قطعة الغيار غير صالحة.' });
      return;
    }

    const out = await db.transaction(async (tx) => {
      const [order] = await tx.select().from(repairOrders).where(eq(repairOrders.id, orderId)).limit(1);
      if (!order) throw new Error('أمر الصيانة غير موجود.');
      const [prod] = await tx.select().from(products).where(eq(products.id, parsed.data.productId)).limit(1);
      if (!prod) throw new Error('قطعة الغيار غير موجودة.');
      const qtyStr = parsed.data.qty.toFixed(2);
      const [lvl] = await tx
        .select()
        .from(stockLevels)
        .where(and(eq(stockLevels.productId, prod.id), eq(stockLevels.branchId, order.branchId)))
        .limit(1);
      if (!lvl || toCents(lvl.qtyOnHand) < toCents(qtyStr)) {
        throw new Error(`الرصيد المتاح لقطعة الغيار ${prod.nameAr} غير كافٍ.`);
      }
      await tx
        .update(stockLevels)
        .set({ qtyOnHand: subMoney(lvl.qtyOnHand, qtyStr), updatedAt: new Date() })
        .where(and(eq(stockLevels.productId, prod.id), eq(stockLevels.branchId, order.branchId)));

      const [part] = await tx
        .insert(repairParts)
        .values({ orderId, productId: prod.id, qty: qtyStr, unitCost: prod.costPrice })
        .returning();

      await tx.insert(stockMovements).values({
        productId: prod.id,
        branchId: order.branchId,
        qty: qtyStr,
        direction: 'out',
        reason: 'repair',
        refType: 'repair_order',
        refId: orderId,
        userId: req.authUser!.id,
        note: `استخدام قطعة غيار في أمر ${order.orderNo}`,
      });
      await recalcRepairProfit(tx, orderId);
      return part;
    });

    res.status(201).json(out);
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

maintenanceAndFinanceRouter.post('/repairs/:id/deliver', requireAuth, async (req: ErpRequest, res) => {
  try {
    const orderId = Number(req.params.id);
    const schema = z.object({
      paidAmount: z.coerce.number().min(0),
      paymentMethod: z.enum(['cash', 'wallet', 'transfer', 'deferred']).default('cash'),
      walletId: z.coerce.number().int().positive().nullable().optional(),
      warrantyMonths: z.coerce.number().int().min(0).default(1),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'بيانات التسليم والتحصيل غير صالحة.' });
      return;
    }

    const user = req.authUser!;
    const out = await db.transaction(async (tx) => {
      const [order] = await tx.select().from(repairOrders).where(eq(repairOrders.id, orderId)).limit(1);
      if (!order || order.status === 'delivered') {
        throw new Error('الأمر غير موجود أو تم تسليمه مسبقاً.');
      }
      const amtStr = parsed.data.paidAmount.toFixed(2);
      const [maintDrawer] = await tx
        .select()
        .from(drawers)
        .where(and(eq(drawers.branchId, order.branchId), eq(drawers.type, 'maintenance')))
        .limit(1);
      const [openShift] = user.employeeId
        ? await tx
            .select()
            .from(shifts)
            .where(and(eq(shifts.employeeId, user.employeeId), eq(shifts.status, 'open')))
            .limit(1)
        : [];

      const [updated] = await tx
        .update(repairOrders)
        .set({
          status: 'delivered',
          paidAmount: amtStr,
          paymentMethod: parsed.data.paymentMethod,
          warrantyMonths: parsed.data.warrantyMonths,
          deliveredAt: new Date(),
        })
        .where(eq(repairOrders.id, orderId))
        .returning();

      await tx.insert(repairStatusHistory).values({
        orderId,
        status: 'delivered',
        userId: user.id,
        note: `تم التسليم وتحصيل ${amtStr} ج.م`,
      });

      // R-7.11: Maintenance collection enters maintenance drawer!
      if (parsed.data.paymentMethod === 'cash' && maintDrawer && toCents(amtStr) > 0n) {
        await tx.insert(cashMovements).values({
          drawerId: maintDrawer.id,
          branchId: order.branchId,
          direction: 'in',
          amount: amtStr,
          refType: 'repair_order',
          refId: orderId,
          userId: user.id,
          shiftId: openShift?.id ?? null,
          note: `تحصيل أمر صيانة ${order.orderNo}`,
        });
      } else if ((parsed.data.paymentMethod === 'wallet' || parsed.data.paymentMethod === 'transfer') && parsed.data.walletId && toCents(amtStr) > 0n) {
        const [w] = await tx.select().from(wallets).where(eq(wallets.id, parsed.data.walletId)).limit(1);
        if (w) {
          await tx.update(wallets).set({ balance: addMoney(w.balance, amtStr) }).where(eq(wallets.id, w.id));
          await tx.insert(walletTransactions).values({
            walletId: w.id,
            branchId: order.branchId,
            type: 'deposit',
            amount: amtStr,
            feeAmount: '0.00',
            refNo: order.orderNo,
            userId: user.id,
            shiftId: openShift?.id ?? null,
          });
        }
      }

      await recalcRepairProfit(tx, orderId);
      return updated;
    });
    res.json(out);
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

// ============================================================
// WALLETS & DIGITAL TRANSFERS (Module 8 — INDEPENDENT from Cash drawer!)
// ============================================================
maintenanceAndFinanceRouter.get('/wallets', requireAuth, async (req: ErpRequest, res) => {
  const branchParam = resolveAllowedBranchId(req.authUser!, req.query.branchId as string | undefined);
  const rows = await db
    .select({
      id: wallets.id,
      branchId: wallets.branchId,
      branchName: branches.nameAr,
      name: wallets.name,
      provider: wallets.provider,
      walletType: wallets.walletType,
      phoneNumber: wallets.phoneNumber,
      balance: wallets.balance,
      maxBalance: wallets.maxBalance,
      minDeposit: wallets.minDeposit,
      maxDeposit: wallets.maxDeposit,
      minWithdraw: wallets.minWithdraw,
      maxWithdraw: wallets.maxWithdraw,
      dailyLimit: wallets.dailyLimit,
      monthlyLimit: wallets.monthlyLimit,
      internalDailyLimit: wallets.internalDailyLimit,
      externalDailyLimit: wallets.externalDailyLimit,
      active: wallets.active,
    })
    .from(wallets)
    .innerJoin(branches, eq(wallets.branchId, branches.id))
    .where(branchParam ? eq(wallets.branchId, branchParam) : undefined)
    .orderBy(asc(wallets.id));

  const today = getCairoDateString();
  const startOfDay = new Date(`${today}T00:00:00+02:00`);
  const startOfMonth = new Date(`${today.slice(0, 7)}-01T00:00:00+02:00`);

  const daySums = await db
    .select({
      walletId: walletTransactions.walletId,
      usedToday: sql<string>`COALESCE(SUM(${walletTransactions.amount}), 0.00)`,
      usedInternal: sql<string>`COALESCE(SUM(CASE WHEN NOT ${walletTransactions.isExternal} THEN ${walletTransactions.amount} ELSE 0 END), 0.00)`,
      usedExternal: sql<string>`COALESCE(SUM(CASE WHEN ${walletTransactions.isExternal} THEN ${walletTransactions.amount} ELSE 0 END), 0.00)`,
    })
    .from(walletTransactions)
    .where(gte(walletTransactions.createdAt, startOfDay))
    .groupBy(walletTransactions.walletId);

  const monthSums = await db
    .select({
      walletId: walletTransactions.walletId,
      usedMonth: sql<string>`COALESCE(SUM(${walletTransactions.amount}), 0.00)`,
    })
    .from(walletTransactions)
    .where(gte(walletTransactions.createdAt, startOfMonth))
    .groupBy(walletTransactions.walletId);

  const dMap = new Map(daySums.map((d) => [d.walletId, d]));
  const mMap = new Map(monthSums.map((m) => [m.walletId, m.usedMonth]));

  res.json(
    rows.map((w) => {
      const d = dMap.get(w.id);
      const usedToday = d?.usedToday ?? '0.00';
      const usedMonth = mMap.get(w.id) ?? '0.00';
      return {
        ...w,
        usedToday,
        usedMonth,
        usedInternalToday: d?.usedInternal ?? '0.00',
        usedExternalToday: d?.usedExternal ?? '0.00',
        remainingDailyCapacity: subMoney(w.dailyLimit, usedToday),
        remainingMonthlyCapacity: subMoney(w.monthlyLimit, usedMonth),
        remainingBalanceCapacity: subMoney(w.maxBalance, w.balance),
      };
    }),
  );
});

maintenanceAndFinanceRouter.get('/wallet-transactions', requireAuth, async (req: ErpRequest, res) => {
  const walletId = req.query.walletId ? Number(req.query.walletId) : null;
  const branchParam = resolveAllowedBranchId(req.authUser!, req.query.branchId as string | undefined);
  const conds: any[] = [];
  if (walletId) conds.push(eq(walletTransactions.walletId, walletId));
  if (branchParam) conds.push(eq(walletTransactions.branchId, branchParam));

  const rows = await db
    .select({
      id: walletTransactions.id,
      walletId: walletTransactions.walletId,
      walletName: wallets.name,
      provider: wallets.provider,
      branchName: branches.nameAr,
      type: walletTransactions.type,
      amount: walletTransactions.amount,
      feeAmount: walletTransactions.feeAmount,
      counterpartyPhone: walletTransactions.counterpartyPhone,
      counterpartyName: walletTransactions.counterpartyName,
      refNo: walletTransactions.refNo,
      isExternal: walletTransactions.isExternal,
      overrideReason: walletTransactions.overrideReason,
      userName: users.name,
      createdAt: walletTransactions.createdAt,
    })
    .from(walletTransactions)
    .innerJoin(wallets, eq(walletTransactions.walletId, wallets.id))
    .innerJoin(branches, eq(walletTransactions.branchId, branches.id))
    .innerJoin(users, eq(walletTransactions.userId, users.id))
    .where(conds.length ? and(...conds) : undefined)
    .orderBy(desc(walletTransactions.createdAt))
    .limit(150);
  res.json(rows);
});

maintenanceAndFinanceRouter.post('/wallet-transactions', requireAuth, requirePermission('move_money'), async (req: ErpRequest, res) => {
  try {
    const schema = z.object({
      walletId: z.coerce.number().int().positive(),
      type: z.enum(['deposit', 'withdraw', 'transfer_out', 'transfer_in', 'adjustment']),
      amount: z.coerce.number().positive(),
      feeAmount: z.coerce.number().min(0).default(0),
      counterpartyPhone: z.string().optional(),
      counterpartyName: z.string().optional(),
      refNo: z.string().optional(),
      isExternal: z.boolean().default(false),
      overrideReason: z.string().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'بيانات حركة المحفظة غير صالحة.' });
      return;
    }

    const user = req.authUser!;
    const out = await db.transaction(async (tx) => {
      const [w] = await tx.select().from(wallets).where(eq(wallets.id, parsed.data.walletId)).limit(1);
      if (!w || !w.active) throw new Error('المحفظة غير موجودة أو غير نشطة.');

      const amtStr = parsed.data.amount.toFixed(2);
      const feeStr = parsed.data.feeAmount.toFixed(2);
      const isOut = parsed.data.type === 'withdraw' || parsed.data.type === 'transfer_out';

      // Limit checks (can be overridden by admin with written reason!)
      const hasOverride = user.roleKey === 'admin' && Boolean(parsed.data.overrideReason?.trim());
      if (!hasOverride) {
        if (parsed.data.type === 'deposit' && (toCents(amtStr) < toCents(w.minDeposit) || toCents(amtStr) > toCents(w.maxDeposit))) {
          throw new Error(`قيمة الإيداع خارج الحدود المسموحة (${w.minDeposit} – ${w.maxDeposit} ج.م).`);
        }
        if (isOut && (toCents(amtStr) < toCents(w.minWithdraw) || toCents(amtStr) > toCents(w.maxWithdraw))) {
          throw new Error(`قيمة السحب/التحويل خارج الحدود المسموحة (${w.minWithdraw} – ${w.maxWithdraw} ج.م).`);
        }
        if (!isOut && parsed.data.type === 'deposit' && toCents(addMoney(w.balance, amtStr)) > toCents(w.maxBalance)) {
          throw new Error(`رصيد المحفظة سيتجاوز الحد الأقصى (${w.maxBalance} ج.م).`);
        }
      }

      if (isOut && toCents(w.balance) < toCents(amtStr)) {
        throw new Error(`رصيد المحفظة (${w.balance} ج.م) غير كافٍ.`);
      }

      const [walletDrawer] = await tx
        .select()
        .from(drawers)
        .where(and(eq(drawers.branchId, w.branchId), eq(drawers.type, 'wallets')))
        .limit(1);
      const [openShift] = user.employeeId
        ? await tx
            .select()
            .from(shifts)
            .where(and(eq(shifts.employeeId, user.employeeId), eq(shifts.status, 'open')))
            .limit(1)
        : [];

      const newBalance = isOut ? subMoney(w.balance, amtStr) : addMoney(w.balance, amtStr);
      await tx.update(wallets).set({ balance: newBalance }).where(eq(wallets.id, w.id));

      const [wt] = await tx
        .insert(walletTransactions)
        .values({
          walletId: w.id,
          branchId: w.branchId,
          type: parsed.data.type,
          amount: amtStr,
          feeAmount: feeStr,
          counterpartyPhone: parsed.data.counterpartyPhone ?? null,
          counterpartyName: parsed.data.counterpartyName ?? null,
          refNo: parsed.data.refNo ?? null,
          isExternal: parsed.data.isExternal,
          overrideReason: parsed.data.overrideReason ?? null,
          userId: user.id,
          shiftId: openShift?.id ?? null,
          drawerId: walletDrawer?.id ?? null,
        })
        .returning();

      // R-8.5: Fee recorded as separate ledger line!
      if (toCents(feeStr) > 0n) {
        await tx.insert(walletTransactions).values({
          walletId: w.id,
          branchId: w.branchId,
          type: 'fee',
          amount: '0.00',
          feeAmount: feeStr,
          refNo: `FEE-${wt.id}`,
          userId: user.id,
          shiftId: openShift?.id ?? null,
          drawerId: walletDrawer?.id ?? null,
        });
      }

      // R-8.7 & C-8.1 / C-8.2: Wallet drawer cash effect ONLY on wallets drawer!
      if (walletDrawer) {
        if (parsed.data.type === 'deposit') {
          await tx.insert(cashMovements).values({
            drawerId: walletDrawer.id,
            branchId: w.branchId,
            direction: 'in',
            amount: addMoney(amtStr, feeStr),
            refType: 'wallet_deposit',
            refId: wt.id,
            userId: user.id,
            shiftId: openShift?.id ?? null,
            note: `إيداع محفظة ${w.name} (+ رسوم ${feeStr})`,
          });
        } else if (parsed.data.type === 'withdraw') {
          const netCashOut = subMoney(amtStr, feeStr);
          if (toCents(netCashOut) > 0n) {
            await tx.insert(cashMovements).values({
              drawerId: walletDrawer.id,
              branchId: w.branchId,
              direction: 'out',
              amount: netCashOut,
              refType: 'wallet_withdraw',
              refId: wt.id,
              userId: user.id,
              shiftId: openShift?.id ?? null,
              note: `سحب محفظة ${w.name} (خصم رسوم ${feeStr})`,
            });
          }
        }
      }

      await writeAuditLog(tx, {
        userId: user.id,
        action: `wallet.${parsed.data.type}`,
        tableName: 'wallet_transactions',
        recordId: wt.id,
        after: { ...wt, newBalance },
        reason: parsed.data.overrideReason ?? null,
      });
      return wt;
    });

    res.status(201).json(out);
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

// ============================================================
// DRAWERS (4 per branch) & DAY CLOSE (Module 9)
// ============================================================
maintenanceAndFinanceRouter.get('/drawers/status', requireAuth, async (req: ErpRequest, res) => {
  const user = req.authUser!;
  const branchId = resolveAllowedBranchId(user, req.query.branchId as string | undefined) || user.activeBranchId;
  if (!branchId) {
    res.json({ drawers: [], date: getCairoDateString() });
    return;
  }

  const branchDrawers = await db
    .select()
    .from(drawers)
    .where(eq(drawers.branchId, branchId))
    .orderBy(asc(drawers.id));

  const today = getCairoDateString();
  const startOfDay = new Date(`${today}T00:00:00+02:00`);
  const endOfDay = new Date(`${today}T23:59:59.999+02:00`);

  const typeOrder: Record<string, number> = { cash: 1, accessories: 2, maintenance: 3, wallets: 4 };
  branchDrawers.sort((a, b) => (typeOrder[a.type] ?? 9) - (typeOrder[b.type] ?? 9));

  const out = [];
  for (const d of branchDrawers) {
    const [activeSession] = await db
      .select()
      .from(drawerSessions)
      .where(and(eq(drawerSessions.drawerId, d.id), sql`${drawerSessions.closedAt} IS NULL`))
      .orderBy(desc(drawerSessions.openedAt))
      .limit(1);

    const movConds = [eq(cashMovements.drawerId, d.id)];
    if (activeSession) movConds.push(gte(cashMovements.createdAt, activeSession.openedAt));
    else {
      movConds.push(gte(cashMovements.createdAt, startOfDay));
      movConds.push(lte(cashMovements.createdAt, endOfDay));
    }

    const [movAgg] = await db
      .select({
        totalIn: sql<string>`COALESCE(SUM(CASE WHEN ${cashMovements.direction} = 'in' THEN ${cashMovements.amount} ELSE 0 END), 0.00)`,
        totalOut: sql<string>`COALESCE(SUM(CASE WHEN ${cashMovements.direction} = 'out' THEN ${cashMovements.amount} ELSE 0 END), 0.00)`,
        txCount: sql<number>`COUNT(*)`,
      })
      .from(cashMovements)
      .where(and(...movConds));

    const opening = activeSession?.openingBalance ?? '0.00';
    const totalIn = movAgg?.totalIn ?? '0.00';
    const totalOut = movAgg?.totalOut ?? '0.00';
    const expected = subMoney(addMoney(opening, totalIn), totalOut);

    out.push({
      id: d.id,
      type: d.type,
      name: d.name,
      sessionId: activeSession?.id ?? null,
      isOpen: Boolean(activeSession),
      openingBalance: opening,
      totalIn,
      totalOut,
      expectedBalance: expected,
      txCount: Number(movAgg?.txCount ?? 0),
    });
  }

  const [todayClose] = await db
    .select()
    .from(dayCloses)
    .where(and(eq(dayCloses.branchId, branchId), eq(dayCloses.businessDate, today)))
    .limit(1);

  res.json({ branchId, date: today, drawers: out, dayClose: todayClose ?? null });
});

maintenanceAndFinanceRouter.post('/drawers/:id/open', requireAuth, async (req: ErpRequest, res) => {
  try {
    const drawerId = Number(req.params.id);
    const openingBalance = Number(req.body?.openingBalance ?? 0);
    const user = req.authUser!;

    const [openShift] = user.employeeId
      ? await db
          .select()
          .from(shifts)
          .where(and(eq(shifts.employeeId, user.employeeId), eq(shifts.status, 'open')))
          .limit(1)
      : [];
    if (!openShift) {
      res.status(400).json({ error: 'يجب فتح وردية أولاً قبل فتح الدرج.' });
      return;
    }

    const [already] = await db
      .select()
      .from(drawerSessions)
      .where(and(eq(drawerSessions.drawerId, drawerId), sql`${drawerSessions.closedAt} IS NULL`))
      .limit(1);
    if (already) {
      res.status(400).json({ error: 'هذا الدرج مفتوح بالفعل.' });
      return;
    }

    const [sess] = await db
      .insert(drawerSessions)
      .values({
        drawerId,
        shiftId: openShift.id,
        openingBalance: openingBalance.toFixed(2),
        openedBy: user.id,
      })
      .returning();
    res.status(201).json(sess);
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

maintenanceAndFinanceRouter.post('/drawers/sessions/:sessionId/close', requireAuth, requirePermission('close_drawer'), async (req: ErpRequest, res) => {
  try {
    const sessionId = Number(req.params.sessionId);
    const schema = z.object({
      countedBalance: z.coerce.number().min(0),
      differenceReason: z.string().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'يجب إدخال الرصيد المعدود لإقفال الدرج.' });
      return;
    }

    const user = req.authUser!;
    const out = await db.transaction(async (tx) => {
      const [sess] = await tx.select().from(drawerSessions).where(eq(drawerSessions.id, sessionId)).limit(1);
      if (!sess || sess.closedAt) throw new Error('جلسة الدرج غير موجودة أو مغلقة مسبقاً.');

      const [movAgg] = await tx
        .select({
          totalIn: sql<string>`COALESCE(SUM(CASE WHEN ${cashMovements.direction} = 'in' THEN ${cashMovements.amount} ELSE 0 END), 0.00)`,
          totalOut: sql<string>`COALESCE(SUM(CASE WHEN ${cashMovements.direction} = 'out' THEN ${cashMovements.amount} ELSE 0 END), 0.00)`,
        })
        .from(cashMovements)
        .where(and(eq(cashMovements.drawerId, sess.drawerId), gte(cashMovements.createdAt, sess.openedAt)));

      const expected = subMoney(addMoney(sess.openingBalance, movAgg?.totalIn ?? '0.00'), movAgg?.totalOut ?? '0.00');
      const counted = parsed.data.countedBalance.toFixed(2);
      const diff = subMoney(counted, expected);

      if (toCents(diff) !== 0n && !parsed.data.differenceReason?.trim()) {
        throw new Error(`يوجد فرق قدره ${diff} ج.م. لا يُعتمد الإقفال بدون كتابة سبب الفرق في الملاحظات.`);
      }

      const [closed] = await tx
        .update(drawerSessions)
        .set({
          expectedBalance: expected,
          countedBalance: counted,
          difference: diff,
          differenceReason: parsed.data.differenceReason?.trim() || null,
          closedBy: user.id,
          closedAt: new Date(),
        })
        .where(eq(drawerSessions.id, sessionId))
        .returning();

      await writeAuditLog(tx, {
        userId: user.id,
        action: 'drawer.close',
        tableName: 'drawer_sessions',
        recordId: sessionId,
        after: closed,
        reason: parsed.data.differenceReason ?? null,
      });
      return closed;
    });
    res.json(out);
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

maintenanceAndFinanceRouter.post('/day-close', requireAuth, requirePermission('close_drawer'), async (req: ErpRequest, res) => {
  try {
    const schema = z.object({
      branchId: z.coerce.number().int().positive(),
      counts: z.array(
        z.object({
          drawerId: z.coerce.number().int().positive(),
          countedBalance: z.coerce.number().min(0),
        }),
      ),
      notes: z.string().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'بيانات إقفال اليوم غير مكتملة.' });
      return;
    }

    const today = getCairoDateString();
    const startOfDay = new Date(`${today}T00:00:00+02:00`);
    const user = req.authUser!;

    const out = await db.transaction(async (tx) => {
      const branchDrawers = await tx.select().from(drawers).where(eq(drawers.branchId, parsed.data.branchId));
      const countMap = new Map(parsed.data.counts.map((c) => [c.drawerId, c.countedBalance.toFixed(2)]));

      let totalExpected = '0.00';
      let totalCounted = '0.00';
      const drawerSummaries = [];

      for (const d of branchDrawers) {
        const [movAgg] = await tx
          .select({
            totalIn: sql<string>`COALESCE(SUM(CASE WHEN ${cashMovements.direction} = 'in' THEN ${cashMovements.amount} ELSE 0 END), 0.00)`,
            totalOut: sql<string>`COALESCE(SUM(CASE WHEN ${cashMovements.direction} = 'out' THEN ${cashMovements.amount} ELSE 0 END), 0.00)`,
          })
          .from(cashMovements)
          .where(and(eq(cashMovements.drawerId, d.id), gte(cashMovements.createdAt, startOfDay)));

        const [lastSess] = await tx
          .select()
          .from(drawerSessions)
          .where(and(eq(drawerSessions.drawerId, d.id), gte(drawerSessions.openedAt, startOfDay)))
          .orderBy(desc(drawerSessions.openedAt))
          .limit(1);

        const opening = lastSess?.openingBalance ?? '0.00';
        const expected = subMoney(addMoney(opening, movAgg?.totalIn ?? '0.00'), movAgg?.totalOut ?? '0.00');
        const counted = countMap.get(d.id) ?? expected;
        const diff = subMoney(counted, expected);

        totalExpected = addMoney(totalExpected, expected);
        totalCounted = addMoney(totalCounted, counted);
        drawerSummaries.push({
          drawerId: d.id,
          type: d.type,
          name: d.name,
          opening,
          totalIn: movAgg?.totalIn ?? '0.00',
          totalOut: movAgg?.totalOut ?? '0.00',
          expected,
          counted,
          diff,
        });
      }

      const totalDiff = subMoney(totalCounted, totalExpected);
      if (toCents(totalDiff) !== 0n && !parsed.data.notes?.trim()) {
        throw new Error(`لا يُعتمد إغلاق بفرق (${totalDiff} ج.م) قبل كتابة سبب الفرق في الملاحظات.`);
      }

      const [salesAgg] = await tx
        .select({ total: sql<string>`COALESCE(SUM(${sales.total}), 0.00)` })
        .from(sales)
        .where(and(eq(sales.branchId, parsed.data.branchId), eq(sales.status, 'completed'), gte(sales.createdAt, startOfDay)));

      const summaryJson = {
        date: today,
        drawers: drawerSummaries,
        totalExpected,
        totalCounted,
        totalDiff,
        salesTotal: salesAgg?.total ?? '0.00',
      };

      const [dc] = await tx
        .insert(dayCloses)
        .values({
          branchId: parsed.data.branchId,
          businessDate: today,
          summaryJson,
          notes: parsed.data.notes ?? null,
          closedBy: user.id,
        })
        .onConflictDoUpdate({
          target: [dayCloses.branchId, dayCloses.businessDate],
          set: { summaryJson, notes: parsed.data.notes ?? null, closedBy: user.id },
        })
        .returning();

      await tx.insert(ownerAlerts).values({
        branchId: parsed.data.branchId,
        userId: user.id,
        alertType: 'day_close_summary',
        refType: 'day_close',
        refId: dc.id,
        amount: totalCounted,
        channel: 'whatsapp',
        message: `إقفال يوم ${today}: مبيعات ${summaryJson.salesTotal} ج.م | إجمالي فعلي ${totalCounted} ج.م | فرق ${totalDiff} ج.م`,
      });

      return dc;
    });

    res.status(201).json(out);
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

// ============================================================
// EXPENSES & OTHER INCOME (Module 15)
// ============================================================
maintenanceAndFinanceRouter.get('/expense-categories', requireAuth, async (_req, res) => {
  res.json(await db.select().from(expenseCategories).orderBy(asc(expenseCategories.type), asc(expenseCategories.id)));
});

maintenanceAndFinanceRouter.get('/expenses', requireAuth, async (req: ErpRequest, res) => {
  const branchParam = resolveAllowedBranchId(req.authUser!, req.query.branchId as string | undefined);
  const rows = await db
    .select({
      id: expenses.id,
      branchId: expenses.branchId,
      branchName: branches.nameAr,
      categoryName: expenseCategories.name,
      amount: expenses.amount,
      drawerId: expenses.drawerId,
      status: expenses.status,
      paidAt: expenses.paidAt,
      notes: expenses.notes,
      userName: users.name,
      createdAt: expenses.createdAt,
    })
    .from(expenses)
    .innerJoin(branches, eq(expenses.branchId, branches.id))
    .innerJoin(expenseCategories, eq(expenses.categoryId, expenseCategories.id))
    .innerJoin(users, eq(expenses.userId, users.id))
    .where(branchParam ? eq(expenses.branchId, branchParam) : undefined)
    .orderBy(desc(expenses.createdAt))
    .limit(150);
  res.json(rows);
});

maintenanceAndFinanceRouter.post('/expenses', requireAuth, requirePermission('move_money'), async (req: ErpRequest, res) => {
  try {
    const schema = z.object({
      branchId: z.coerce.number().int().positive(),
      categoryId: z.coerce.number().int().positive(),
      amount: z.coerce.number().positive(),
      status: z.enum(['paid', 'unpaid']).default('paid'),
      notes: z.string().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'بيانات المصروف غير صالحة.' });
      return;
    }

    const user = req.authUser!;
    const out = await db.transaction(async (tx) => {
      const amtStr = parsed.data.amount.toFixed(2);
      const [cashDrawer] = await tx
        .select()
        .from(drawers)
        .where(and(eq(drawers.branchId, parsed.data.branchId), eq(drawers.type, 'cash')))
        .limit(1);

      const [exp] = await tx
        .insert(expenses)
        .values({
          branchId: parsed.data.branchId,
          categoryId: parsed.data.categoryId,
          amount: amtStr,
          drawerId: parsed.data.status === 'paid' ? cashDrawer?.id ?? null : null,
          status: parsed.data.status,
          paidAt: parsed.data.status === 'paid' ? new Date() : null,
          notes: parsed.data.notes ?? null,
          userId: user.id,
        })
        .returning();

      if (parsed.data.status === 'paid' && cashDrawer) {
        await tx.insert(cashMovements).values({
          drawerId: cashDrawer.id,
          branchId: parsed.data.branchId,
          direction: 'out',
          amount: amtStr,
          refType: 'expense',
          refId: exp.id,
          userId: user.id,
          note: parsed.data.notes || 'مصروف',
        });
      }
      return exp;
    });
    res.status(201).json(out);
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

maintenanceAndFinanceRouter.post('/expenses/:id/pay', requireAuth, requirePermission('move_money'), async (req: ErpRequest, res) => {
  const id = Number(req.params.id);
  const out = await db.transaction(async (tx) => {
    const [exp] = await tx.select().from(expenses).where(eq(expenses.id, id)).limit(1);
    if (!exp || exp.status === 'paid') throw new Error('المصروف مسدد مسبقاً.');
    const [cashDrawer] = await tx
      .select()
      .from(drawers)
      .where(and(eq(drawers.branchId, exp.branchId), eq(drawers.type, 'cash')))
      .limit(1);
    const [updated] = await tx
      .update(expenses)
      .set({ status: 'paid', paidAt: new Date(), drawerId: cashDrawer?.id ?? null })
      .where(eq(expenses.id, id))
      .returning();
    if (cashDrawer) {
      await tx.insert(cashMovements).values({
        drawerId: cashDrawer.id,
        branchId: exp.branchId,
        direction: 'out',
        amount: exp.amount,
        refType: 'expense',
        refId: exp.id,
        userId: req.authUser!.id,
        note: `سداد مصروف مستحق`,
      });
    }
    return updated;
  });
  res.json(out);
});

maintenanceAndFinanceRouter.get('/other-income', requireAuth, async (req: ErpRequest, res) => {
  const branchParam = resolveAllowedBranchId(req.authUser!, req.query.branchId as string | undefined);
  const rows = await db
    .select({
      id: otherIncome.id,
      branchName: branches.nameAr,
      categoryName: expenseCategories.name,
      amount: otherIncome.amount,
      notes: otherIncome.notes,
      userName: users.name,
      createdAt: otherIncome.createdAt,
    })
    .from(otherIncome)
    .innerJoin(branches, eq(otherIncome.branchId, branches.id))
    .innerJoin(expenseCategories, eq(otherIncome.categoryId, expenseCategories.id))
    .innerJoin(users, eq(otherIncome.userId, users.id))
    .where(branchParam ? eq(otherIncome.branchId, branchParam) : undefined)
    .orderBy(desc(otherIncome.createdAt));
  res.json(rows);
});

maintenanceAndFinanceRouter.post('/other-income', requireAuth, requirePermission('move_money'), async (req: ErpRequest, res) => {
  const schema = z.object({
    branchId: z.coerce.number().int().positive(),
    categoryId: z.coerce.number().int().positive(),
    amount: z.coerce.number().positive(),
    notes: z.string().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'بيانات الإيراد غير صالحة.' });
    return;
  }
  const out = await db.transaction(async (tx) => {
    const amtStr = parsed.data.amount.toFixed(2);
    const [cashDrawer] = await tx
      .select()
      .from(drawers)
      .where(and(eq(drawers.branchId, parsed.data.branchId), eq(drawers.type, 'cash')))
      .limit(1);
    const [inc] = await tx
      .insert(otherIncome)
      .values({
        branchId: parsed.data.branchId,
        categoryId: parsed.data.categoryId,
        amount: amtStr,
        drawerId: cashDrawer.id,
        notes: parsed.data.notes ?? null,
        userId: req.authUser!.id,
      })
      .returning();
    await tx.insert(cashMovements).values({
      drawerId: cashDrawer.id,
      branchId: parsed.data.branchId,
      direction: 'in',
      amount: amtStr,
      refType: 'other_income',
      refId: inc.id,
      userId: req.authUser!.id,
      note: parsed.data.notes || 'إيراد آخر',
    });
    return inc;
  });
  res.status(201).json(out);
});

// ============================================================
// COMMISSIONS & PARTNERS (Modules 13 & 16 — uses authoritative profit_service!)
// ============================================================
maintenanceAndFinanceRouter.get('/commission-rules', requireAuth, async (_req, res) => {
  const rows = await db
    .select({
      id: commissionRules.id,
      employeeId: commissionRules.employeeId,
      employeeName: employees.name,
      itemTreeId: commissionRules.itemTreeId,
      nodeName: itemTree.nameAr,
      level: commissionRules.level,
      percent: commissionRules.percent,
      effectiveFrom: commissionRules.effectiveFrom,
      effectiveTo: commissionRules.effectiveTo,
    })
    .from(commissionRules)
    .innerJoin(itemTree, eq(commissionRules.itemTreeId, itemTree.id))
    .leftJoin(employees, eq(commissionRules.employeeId, employees.id))
    .orderBy(desc(commissionRules.level), asc(commissionRules.id));
  res.json(rows);
});

maintenanceAndFinanceRouter.post('/commission-rules', requireAuth, requireAdmin, async (req, res) => {
  const schema = z.object({
    employeeId: z.coerce.number().int().positive().nullable().optional(),
    itemTreeId: z.coerce.number().int().positive(),
    percent: z.coerce.number().min(0).max(100),
    effectiveFrom: z.string(),
    effectiveTo: z.string().nullable().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'بيانات قاعدة العمولة غير صالحة.' });
    return;
  }
  const [node] = await db.select().from(itemTree).where(eq(itemTree.id, parsed.data.itemTreeId)).limit(1);
  if (!node) {
    res.status(404).json({ error: 'العقدة غير موجودة في شجرة البنود.' });
    return;
  }
  const [created] = await db
    .insert(commissionRules)
    .values({
      employeeId: parsed.data.employeeId ?? null,
      itemTreeId: node.id,
      level: node.level,
      percent: parsed.data.percent.toFixed(2),
      effectiveFrom: parsed.data.effectiveFrom,
      effectiveTo: parsed.data.effectiveTo || null,
    })
    .returning();
  res.status(201).json(created);
});

maintenanceAndFinanceRouter.get('/partners', requireAuth, requireAdmin, async (req, res) => {
  const from = req.query.from ? String(req.query.from) : null;
  const to = req.query.to ? String(req.query.to) : null;
  const allPartners = await db.select().from(partners).orderBy(asc(partners.id));
  const shares = await db.select().from(partnerShares);
  const settlements = await db.select().from(partnerSettlements);

  const results = [];
  for (const p of allPartners) {
    const pShares = shares.filter((s) => s.partnerId === p.id);
    const pSettle = settlements.filter((s) => s.partnerId === p.id);
    const paid = pSettle.reduce((acc, s) => addMoney(acc, s.amount), '0.00');

    let shareEarned = '0.00';
    for (const s of pShares) {
      const profit = await calculateAuthoritativeProfit({ branchId: s.branchId, from, to });
      shareEarned = addMoney(shareEarned, pctOfMoney(profit.netProfit, s.percent));
    }
    results.push({
      ...p,
      shares: pShares,
      settlements: pSettle,
      earnedAmount: shareEarned,
      paidAmount: paid,
      remainingAmount: subMoney(shareEarned, paid),
    });
  }
  res.json(results);
});

maintenanceAndFinanceRouter.post('/partners', requireAuth, requireAdmin, async (req, res) => {
  const schema = z.object({
    name: z.string().min(2),
    phone: z.string().optional(),
    percent: z.coerce.number().min(0).max(100),
    branchId: z.coerce.number().int().positive().nullable().optional(),
    effectiveFrom: z.string().default(getCairoDateString()),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'بيانات الشريك غير صالحة.' });
    return;
  }
  const [p] = await db.insert(partners).values({ name: parsed.data.name, phone: parsed.data.phone ?? null }).returning();
  await db.insert(partnerShares).values({
    partnerId: p.id,
    branchId: parsed.data.branchId ?? null,
    percent: parsed.data.percent.toFixed(2),
    effectiveFrom: parsed.data.effectiveFrom,
  });
  res.status(201).json(p);
});

void fromCents;
void employeeCommissionPayouts;
void receivablePayments;
