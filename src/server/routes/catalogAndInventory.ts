import { Router } from 'express';
import { eq, and, desc, asc, sql, inArray, or, ilike } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  itemTree,
  products,
  serialUnits,
  stockLevels,
  stockMovements,
  reorderRules,
  barcodeLabels,
  stockTransfers,
  stockTransferItems,
  stockCounts,
  stockCountItems,
  branches,
  users,
  suppliers,
  customers,
  sales,
  repairOrders,
  settings,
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
  nextDocumentNo,
  writeAuditLog,
  sanitizeDbError,
} from '../utils.ts';

export const catalogAndInventoryRouter = Router();

// ============================================================
// ITEM TREE (3 levels: Group -> Type -> Name; products ONLY at level 3)
// ============================================================
catalogAndInventoryRouter.get('/item-tree', requireAuth, async (_req, res) => {
  const rows = await db
    .select()
    .from(itemTree)
    .where(eq(itemTree.active, true))
    .orderBy(asc(itemTree.level), asc(itemTree.sortOrder), asc(itemTree.nameAr));
  res.json(rows);
});

catalogAndInventoryRouter.post('/item-tree', requireAuth, requireAdmin, async (req: ErpRequest, res) => {
  try {
    const schema = z.object({
      parentId: z.coerce.number().int().positive().nullable().optional(),
      level: z.coerce.number().int().min(1).max(3),
      nameAr: z.string().min(1).max(160),
      nameEn: z.string().min(1).max(160),
      sortOrder: z.coerce.number().int().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'بيانات شجرة البنود غير صالحة.' });
      return;
    }
    if (parsed.data.level === 1 && parsed.data.parentId) {
      res.status(400).json({ error: 'مجموعة الصنف (المستوى 1) لا يمكن أن يكون لها عنصر أب.' });
      return;
    }
    if (parsed.data.level > 1) {
      if (!parsed.data.parentId) {
        res.status(400).json({ error: 'يجب تحديد المستوى الأب.' });
        return;
      }
      const [parent] = await db.select().from(itemTree).where(eq(itemTree.id, parsed.data.parentId)).limit(1);
      if (!parent || parent.level !== parsed.data.level - 1) {
        res.status(400).json({ error: 'التسلسل الهرمي غير صحيح (مجموعة ← نوع ← اسم).' });
        return;
      }
    }
    const [created] = await db
      .insert(itemTree)
      .values({
        parentId: parsed.data.parentId ?? null,
        level: parsed.data.level,
        nameAr: parsed.data.nameAr.trim(),
        nameEn: parsed.data.nameEn.trim(),
        sortOrder: parsed.data.sortOrder ?? 0,
        active: true,
      })
      .returning();
    await writeAuditLog(db, {
      userId: req.authUser!.id,
      action: 'item_tree.create',
      tableName: 'item_tree',
      recordId: created.id,
      after: created,
    });
    res.status(201).json(created);
  } catch (err) {
    try {
      sanitizeDbError(err, 'POST /item-tree');
    } catch (clean) {
      res.status(400).json({ error: (clean as Error).message });
    }
  }
});

// ============================================================
// PRODUCTS & STOCK BY BRANCH
// ============================================================
catalogAndInventoryRouter.get('/products', requireAuth, async (req: ErpRequest, res) => {
  const user = req.authUser!;
  const canViewCost = hasPerm(user, 'view_cost');
  const q = String(req.query.q ?? '').trim();
  const branchParam = resolveAllowedBranchId(user, req.query.branchId as string | undefined);
  const groupId = req.query.groupId ? Number(req.query.groupId) : null;
  const statusFilter = String(req.query.status ?? 'all');

  const allTree = await db.select().from(itemTree);
  const treeMap = new Map(allTree.map((t) => [t.id, t]));

  const prodRows = await db
    .select()
    .from(products)
    .where(q ? or(ilike(products.nameAr, `%${q}%`), ilike(products.nameEn, `%${q}%`), ilike(products.sku, `%${q}%`), ilike(products.barcode, `%${q}%`)) : undefined)
    .orderBy(asc(products.id));

  const levels = await db.select().from(stockLevels);
  const reorders = await db.select().from(reorderRules);
  const serialRows = await db.select().from(serialUnits).where(eq(serialUnits.status, 'in_stock'));
  const allBranches = await db.select().from(branches).orderBy(asc(branches.id));

  // Dead stock days setting
  const [dsSetting] = await db.select().from(settings).where(eq(settings.key, 'dead_stock_days')).limit(1);
  const deadStockDays = Number(dsSetting?.valueJson ?? 45);
  const nowMs = Date.now();

  const levelMap = new Map<string, string>();
  for (const l of levels) levelMap.set(`${l.productId}:${l.branchId}`, l.qtyOnHand);

  const reorderMap = new Map<string, string>();
  for (const r of reorders) reorderMap.set(`${r.productId}:${r.branchId}`, r.reorderLevel);

  const serialCountMap = new Map<string, number>();
  const deadFlagMap = new Map<number, boolean>();
  for (const su of serialRows) {
    serialCountMap.set(`${su.productId}:${su.branchId}`, (serialCountMap.get(`${su.productId}:${su.branchId}`) ?? 0) + 1);
    const days = Math.floor((nowMs - new Date(su.acquiredAt).getTime()) / 86400_000);
    if (days >= deadStockDays) deadFlagMap.set(su.productId, true);
  }

  // Also search by serial/IMEI if q returned few matches
  const matchingSerialProductIds = new Set<number>();
  if (q) {
    const matchedSu = await db
      .select({ productId: serialUnits.productId })
      .from(serialUnits)
      .where(or(ilike(serialUnits.serialNumber, `%${q}%`), ilike(serialUnits.imei, `%${q}%`)));
    matchedSu.forEach((m) => matchingSerialProductIds.add(m.productId));
  }

  let baseList = prodRows;
  if (q && matchingSerialProductIds.size > 0) {
    const extraIds = [...matchingSerialProductIds].filter((id) => !baseList.some((p) => p.id === id));
    if (extraIds.length > 0) {
      const extras = await db.select().from(products).where(inArray(products.id, extraIds));
      baseList = [...baseList, ...extras];
    }
  }

  const visibleBranches =
    user.roleKey === 'admin'
      ? branchParam
        ? allBranches.filter((b) => b.id === branchParam)
        : allBranches
      : allBranches.filter((b) => user.branchIds.includes(b.id) && (!branchParam || b.id === branchParam));

  const enriched = baseList
    .map((p) => {
      const l3 = treeMap.get(p.itemTreeId);
      const l2 = l3?.parentId ? treeMap.get(l3.parentId) : undefined;
      const l1 = l2?.parentId ? treeMap.get(l2.parentId) : undefined;
      if (groupId && l1?.id !== groupId && l2?.id !== groupId && l3?.id !== groupId) {
        return null;
      }

      const byBranch: Record<number, { qty: number; reorderLevel: number }> = {};
      let totalQty = 0;
      let minReorder = 0;
      for (const br of visibleBranches) {
        const key = `${p.id}:${br.id}`;
        const qty =
          p.trackingType === 'serialized'
            ? serialCountMap.get(key) ?? 0
            : Number(levelMap.get(key) ?? 0);
        const rLevel = Number(reorderMap.get(key) ?? 0);
        byBranch[br.id] = { qty, reorderLevel: rLevel };
        totalQty += qty;
        minReorder += rLevel;
      }

      let stockStatus: 'available' | 'low' | 'out' | 'dead' = 'available';
      if (totalQty <= 0) stockStatus = 'out';
      else if (deadFlagMap.get(p.id)) stockStatus = 'dead';
      else if (minReorder > 0 && totalQty <= minReorder) stockStatus = 'low';

      if (statusFilter !== 'all' && statusFilter !== 'spare') {
        if (statusFilter !== stockStatus) return null;
      }
      if (statusFilter === 'spare' && !p.isSparePart) return null;

      return {
        id: p.id,
        sku: p.sku,
        nameAr: p.nameAr,
        nameEn: p.nameEn,
        itemTreeId: p.itemTreeId,
        groupName: l1?.nameAr ?? '',
        typeName: l2?.nameAr ?? '',
        leafName: l3?.nameAr ?? '',
        groupId: l1?.id ?? null,
        trackingType: p.trackingType,
        salePrice: p.salePrice,
        minSalePrice: p.minSalePrice,
        barcode: p.barcode,
        warrantyMonths: p.warrantyMonths,
        isSparePart: p.isSparePart,
        active: p.active,
        // STRICT SERVER-SIDE COST MASKING (R-4.13 / PDF p.86)
        ...(canViewCost ? { costPrice: p.costPrice } : {}),
        totalQty,
        byBranch,
        stockStatus,
      };
    })
    .filter(Boolean);

  res.json({ products: enriched, branches: visibleBranches, canViewCost, deadStockDays });
});

catalogAndInventoryRouter.post('/products', requireAuth, requireAdmin, async (req: ErpRequest, res) => {
  try {
    const schema = z.object({
      sku: z.string().min(2).max(40),
      nameAr: z.string().min(2).max(200),
      nameEn: z.string().min(1).max(200),
      itemTreeId: z.coerce.number().int().positive(),
      trackingType: z.enum(['serialized', 'quantity']),
      costPrice: z.coerce.number().min(0),
      salePrice: z.coerce.number().min(0),
      minSalePrice: z.coerce.number().min(0),
      barcode: z.string().optional(),
      warrantyMonths: z.coerce.number().int().min(0).default(0),
      isSparePart: z.boolean().default(false),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'بيانات الصنف غير مكتملة أو غير صالحة.' });
      return;
    }

    // R-2.2: Product MUST sit on level 3 of item_tree!
    const [node] = await db.select().from(itemTree).where(eq(itemTree.id, parsed.data.itemTreeId)).limit(1);
    if (!node || node.level !== 3) {
      res.status(400).json({ error: 'ممنوع إضافة صنف إلا على المستوى الثالث من شجرة البنود (اسم الصنف).' });
      return;
    }

    const created = await db.transaction(async (tx) => {
      const [p] = await tx
        .insert(products)
        .values({
          sku: parsed.data.sku.trim(),
          nameAr: parsed.data.nameAr.trim(),
          nameEn: parsed.data.nameEn.trim(),
          itemTreeId: parsed.data.itemTreeId,
          trackingType: parsed.data.trackingType,
          costPrice: parsed.data.costPrice.toFixed(2),
          salePrice: parsed.data.salePrice.toFixed(2),
          minSalePrice: parsed.data.minSalePrice.toFixed(2),
          barcode: parsed.data.barcode?.trim() || `JCB-${parsed.data.sku.trim()}`,
          warrantyMonths: parsed.data.warrantyMonths,
          isSparePart: parsed.data.isSparePart,
        })
        .returning();

      await tx
        .insert(barcodeLabels)
        .values({
          productId: p.id,
          code: p.barcode!,
          labelSize: '40x25mm',
          printedBy: req.authUser!.id,
        })
        .onConflictDoNothing();

      await writeAuditLog(tx, {
        userId: req.authUser!.id,
        action: 'product.create',
        tableName: 'products',
        recordId: p.id,
        after: p,
      });
      return p;
    });

    res.status(201).json(created);
  } catch (err) {
    try {
      sanitizeDbError(err, 'POST /products');
    } catch (clean) {
      res.status(400).json({ error: (clean as Error).message });
    }
  }
});

catalogAndInventoryRouter.patch('/products/:id', requireAuth, requireAdmin, async (req: ErpRequest, res) => {
  const id = Number(req.params.id);
  const schema = z.object({
    nameAr: z.string().min(2).max(200).optional(),
    nameEn: z.string().min(1).max(200).optional(),
    costPrice: z.coerce.number().min(0).optional(),
    salePrice: z.coerce.number().min(0).optional(),
    minSalePrice: z.coerce.number().min(0).optional(),
    warrantyMonths: z.coerce.number().int().min(0).optional(),
    isSparePart: z.boolean().optional(),
    active: z.boolean().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'بيانات التعديل غير صالحة.' });
    return;
  }
  const [before] = await db.select().from(products).where(eq(products.id, id)).limit(1);
  if (!before) {
    res.status(404).json({ error: 'الصنف غير موجود.' });
    return;
  }
  const patch: Record<string, unknown> = {};
  if (parsed.data.nameAr) patch.nameAr = parsed.data.nameAr.trim();
  if (parsed.data.nameEn) patch.nameEn = parsed.data.nameEn.trim();
  if (parsed.data.costPrice !== undefined) patch.costPrice = parsed.data.costPrice.toFixed(2);
  if (parsed.data.salePrice !== undefined) patch.salePrice = parsed.data.salePrice.toFixed(2);
  if (parsed.data.minSalePrice !== undefined) patch.minSalePrice = parsed.data.minSalePrice.toFixed(2);
  if (parsed.data.warrantyMonths !== undefined) patch.warrantyMonths = parsed.data.warrantyMonths;
  if (parsed.data.isSparePart !== undefined) patch.isSparePart = parsed.data.isSparePart;
  if (parsed.data.active !== undefined) patch.active = parsed.data.active;

  const [after] = await db.update(products).set(patch).where(eq(products.id, id)).returning();
  await writeAuditLog(db, {
    userId: req.authUser!.id,
    action: 'product.update',
    tableName: 'products',
    recordId: id,
    before,
    after,
  });
  res.json(after);
});

catalogAndInventoryRouter.put('/reorder-rules', requireAuth, requireAdmin, async (req: ErpRequest, res) => {
  const schema = z.object({
    productId: z.coerce.number().int().positive(),
    branchId: z.coerce.number().int().positive(),
    reorderLevel: z.coerce.number().min(0),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'بيانات حد إعادة الطلب غير صالحة.' });
    return;
  }
  await db
    .insert(reorderRules)
    .values({
      productId: parsed.data.productId,
      branchId: parsed.data.branchId,
      reorderLevel: parsed.data.reorderLevel.toFixed(2),
    })
    .onConflictDoUpdate({
      target: [reorderRules.productId, reorderRules.branchId],
      set: { reorderLevel: parsed.data.reorderLevel.toFixed(2) },
    });
  res.json({ ok: true });
});

// ============================================================
// SERIAL UNITS, LOOKUP, DEAD STOCK, REORDER ALERTS & MOVEMENTS
// ============================================================
catalogAndInventoryRouter.get('/serial-units', requireAuth, async (req: ErpRequest, res) => {
  const user = req.authUser!;
  const canViewCost = hasPerm(user, 'view_cost');
  const branchParam = resolveAllowedBranchId(user, req.query.branchId as string | undefined);
  const statusParam = req.query.status ? String(req.query.status) : null;
  const productId = req.query.productId ? Number(req.query.productId) : null;
  const q = String(req.query.q ?? '').trim();

  const conds: any[] = [];
  if (branchParam) conds.push(eq(serialUnits.branchId, branchParam));
  if (statusParam && statusParam !== 'all') conds.push(eq(serialUnits.status, statusParam as any));
  if (productId) conds.push(eq(serialUnits.productId, productId));
  if (q) conds.push(or(ilike(serialUnits.serialNumber, `%${q}%`), ilike(serialUnits.imei, `%${q}%`)));

  const rows = await db
    .select({
      id: serialUnits.id,
      productId: serialUnits.productId,
      productName: products.nameAr,
      salePrice: products.salePrice,
      serialNumber: serialUnits.serialNumber,
      imei: serialUnits.imei,
      branchId: serialUnits.branchId,
      branchName: branches.nameAr,
      status: serialUnits.status,
      acquisitionType: serialUnits.acquisitionType,
      costPrice: serialUnits.costPrice,
      acquiredAt: serialUnits.acquiredAt,
      soldAt: serialUnits.soldAt,
      soldInvoiceId: serialUnits.soldInvoiceId,
      supplierId: serialUnits.supplierId,
      customerId: serialUnits.customerId,
    })
    .from(serialUnits)
    .innerJoin(products, eq(serialUnits.productId, products.id))
    .innerJoin(branches, eq(serialUnits.branchId, branches.id))
    .where(conds.length ? and(...conds) : undefined)
    .orderBy(desc(serialUnits.id));

  res.json(
    rows.map((r) => {
      if (canViewCost) return r;
      const { costPrice: _hidden, ...rest } = r;
      return rest;
    }),
  );
});

// R-2.9: Full history lookup by serial or IMEI
catalogAndInventoryRouter.get('/serial-lookup', requireAuth, async (req: ErpRequest, res) => {
  const code = String(req.query.code ?? '').trim();
  if (!code) {
    res.status(400).json({ error: 'أدخل السيريال أو رقم الـ IMEI للبحث.' });
    return;
  }
  const canViewCost = hasPerm(req.authUser!, 'view_cost');
  const [unit] = await db
    .select()
    .from(serialUnits)
    .where(or(eq(serialUnits.serialNumber, code), eq(serialUnits.imei, code)))
    .limit(1);

  if (!unit) {
    res.status(404).json({ error: 'لم يتم العثور على وحدة بهذا السيريال أو IMEI.' });
    return;
  }
  const [product] = await db.select().from(products).where(eq(products.id, unit.productId)).limit(1);
  const [branch] = await db.select().from(branches).where(eq(branches.id, unit.branchId)).limit(1);
  const supplier = unit.supplierId
    ? (await db.select().from(suppliers).where(eq(suppliers.id, unit.supplierId)).limit(1))[0]
    : null;
  const customer = unit.customerId
    ? (await db.select().from(customers).where(eq(customers.id, unit.customerId)).limit(1))[0]
    : null;
  const sale = unit.soldInvoiceId
    ? (await db.select().from(sales).where(eq(sales.id, unit.soldInvoiceId)).limit(1))[0]
    : null;
  const repairs = await db
    .select()
    .from(repairOrders)
    .where(or(eq(repairOrders.serialNumber, unit.serialNumber), unit.imei ? eq(repairOrders.imei, unit.imei) : sql`false`))
    .orderBy(desc(repairOrders.createdAt));
  const movements = await db
    .select()
    .from(stockMovements)
    .where(eq(stockMovements.serialUnitId, unit.id))
    .orderBy(desc(stockMovements.createdAt));

  res.json({
    unit: canViewCost ? unit : { ...unit, costPrice: undefined },
    product: canViewCost ? product : { ...product, costPrice: undefined },
    branch,
    supplier,
    customer,
    sale,
    repairs,
    movements,
  });
});

catalogAndInventoryRouter.get('/stock-movements', requireAuth, async (req: ErpRequest, res) => {
  const branchParam = resolveAllowedBranchId(req.authUser!, req.query.branchId as string | undefined);
  const reason = req.query.reason ? String(req.query.reason) : null;
  const conds: any[] = [];
  if (branchParam) conds.push(eq(stockMovements.branchId, branchParam));
  if (reason && reason !== 'all') conds.push(eq(stockMovements.reason, reason as any));

  const rows = await db
    .select({
      id: stockMovements.id,
      productId: stockMovements.productId,
      productName: products.nameAr,
      branchId: stockMovements.branchId,
      branchName: branches.nameAr,
      serialUnitId: stockMovements.serialUnitId,
      qty: stockMovements.qty,
      direction: stockMovements.direction,
      reason: stockMovements.reason,
      refType: stockMovements.refType,
      refId: stockMovements.refId,
      userName: users.name,
      note: stockMovements.note,
      createdAt: stockMovements.createdAt,
    })
    .from(stockMovements)
    .innerJoin(products, eq(stockMovements.productId, products.id))
    .innerJoin(branches, eq(stockMovements.branchId, branches.id))
    .innerJoin(users, eq(stockMovements.userId, users.id))
    .where(conds.length ? and(...conds) : undefined)
    .orderBy(desc(stockMovements.createdAt))
    .limit(200);
  res.json(rows);
});

catalogAndInventoryRouter.get('/dead-stock', requireAuth, async (req: ErpRequest, res) => {
  const canViewCost = hasPerm(req.authUser!, 'view_cost');
  const branchParam = resolveAllowedBranchId(req.authUser!, req.query.branchId as string | undefined);
  const [dsSetting] = await db.select().from(settings).where(eq(settings.key, 'dead_stock_days')).limit(1);
  const thresholdDays = Number(req.query.days ?? dsSetting?.valueJson ?? 45);

  const conds: any[] = [eq(serialUnits.status, 'in_stock')];
  if (branchParam) conds.push(eq(serialUnits.branchId, branchParam));

  const rows = await db
    .select({
      id: serialUnits.id,
      productId: serialUnits.productId,
      productName: products.nameAr,
      serialNumber: serialUnits.serialNumber,
      imei: serialUnits.imei,
      branchId: serialUnits.branchId,
      branchName: branches.nameAr,
      acquiredAt: serialUnits.acquiredAt,
      costPrice: serialUnits.costPrice,
    })
    .from(serialUnits)
    .innerJoin(products, eq(serialUnits.productId, products.id))
    .innerJoin(branches, eq(serialUnits.branchId, branches.id))
    .where(and(...conds));

  const now = Date.now();
  const dead = rows
    .map((r) => {
      const daysIdle = Math.floor((now - new Date(r.acquiredAt).getTime()) / 86400_000);
      return {
        ...r,
        daysIdle,
        ...(canViewCost ? { costPrice: r.costPrice } : { costPrice: undefined }),
      };
    })
    .filter((r) => r.daysIdle >= thresholdDays)
    .sort((a, b) => b.daysIdle - a.daysIdle);

  res.json({ thresholdDays, items: dead });
});

catalogAndInventoryRouter.get('/stock-reconciliation', requireAuth, requireAdmin, async (_req, res) => {
  const levels = await db.select().from(stockLevels);
  const movSums = await db
    .select({
      productId: stockMovements.productId,
      branchId: stockMovements.branchId,
      netQty: sql<string>`COALESCE(SUM(CASE WHEN ${stockMovements.direction} = 'in' THEN ${stockMovements.qty} ELSE -${stockMovements.qty} END), 0.00)`,
    })
    .from(stockMovements)
    .where(sql`${stockMovements.serialUnitId} IS NULL`)
    .groupBy(stockMovements.productId, stockMovements.branchId);

  const movMap = new Map<string, string>();
  for (const m of movSums) movMap.set(`${m.productId}:${m.branchId}`, m.netQty);

  const discrepancies = [];
  for (const l of levels) {
    const key = `${l.productId}:${l.branchId}`;
    const ledgerQty = movMap.get(key) ?? '0.00';
    if (toCents(l.qtyOnHand) !== toCents(ledgerQty)) {
      discrepancies.push({
        productId: l.productId,
        branchId: l.branchId,
        stockLevelQty: l.qtyOnHand,
        ledgerQty,
        difference: subMoney(l.qtyOnHand, ledgerQty),
      });
    }
  }
  res.json({ checkedCount: levels.length, discrepancyCount: discrepancies.length, discrepancies });
});

// ============================================================
// INTER-BRANCH TRANSFERS (ATOMIC: out source + in dest)
// ============================================================
catalogAndInventoryRouter.get('/transfers', requireAuth, async (req: ErpRequest, res) => {
  const rows = await db
    .select()
    .from(stockTransfers)
    .orderBy(desc(stockTransfers.createdAt))
    .limit(100);
  const allBranches = await db.select().from(branches);
  const bMap = new Map(allBranches.map((b) => [b.id, b.nameAr]));
  const items = await db.select().from(stockTransferItems);
  const prodRows = await db.select({ id: products.id, nameAr: products.nameAr }).from(products);
  const pMap = new Map(prodRows.map((p) => [p.id, p.nameAr]));

  res.json(
    rows.map((t) => ({
      ...t,
      fromBranchName: bMap.get(t.fromBranchId) ?? '',
      toBranchName: bMap.get(t.toBranchId) ?? '',
      items: items
        .filter((i) => i.transferId === t.id)
        .map((i) => ({ ...i, productName: pMap.get(i.productId) ?? '' })),
    })),
  );
});

catalogAndInventoryRouter.post('/transfers', requireAuth, async (req: ErpRequest, res) => {
  try {
    const schema = z.object({
      fromBranchId: z.coerce.number().int().positive(),
      toBranchId: z.coerce.number().int().positive(),
      notes: z.string().optional(),
      items: z
        .array(
          z.object({
            productId: z.coerce.number().int().positive(),
            qty: z.coerce.number().positive(),
            serialUnitId: z.coerce.number().int().positive().nullable().optional(),
          }),
        )
        .min(1),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success || parsed.data.fromBranchId === parsed.data.toBranchId) {
      res.status(400).json({ error: 'بيانات التحويل غير صحيحة. يجب اختيار فرعين مختلفين وصنف واحد على الأقل.' });
      return;
    }

    const user = req.authUser!;
    if (user.roleKey !== 'admin' && !user.branchIds.includes(parsed.data.fromBranchId)) {
      res.status(403).json({ error: 'لا يمكنك التحويل من فرع غير مصرح لك به.' });
      return;
    }

    const result = await db.transaction(async (tx) => {
      const transferNo = await nextDocumentNo(tx, parsed.data.fromBranchId, 'stock_transfer', 'TR');
      const [tr] = await tx
        .insert(stockTransfers)
        .values({
          transferNo,
          fromBranchId: parsed.data.fromBranchId,
          toBranchId: parsed.data.toBranchId,
          status: 'completed',
          createdBy: user.id,
          receivedBy: user.id,
          completedAt: new Date(),
          notes: parsed.data.notes ?? null,
        })
        .returning();

      for (const item of parsed.data.items) {
        const [prod] = await tx.select().from(products).where(eq(products.id, item.productId)).limit(1);
        if (!prod) throw new Error('الصنف غير موجود.');

        if (prod.trackingType === 'serialized') {
          if (!item.serialUnitId) throw new Error(`يجب تحديد السيريال للصنف ${prod.nameAr}.`);
          const [su] = await tx.select().from(serialUnits).where(eq(serialUnits.id, item.serialUnitId)).limit(1);
          if (!su || su.branchId !== parsed.data.fromBranchId || su.status !== 'in_stock') {
            throw new Error('الوحدة المسلسلة غير متاحة في الفرع المصدر.');
          }
          await tx.update(serialUnits).set({ branchId: parsed.data.toBranchId }).where(eq(serialUnits.id, su.id));
          await tx.insert(stockTransferItems).values({
            transferId: tr.id,
            productId: prod.id,
            serialUnitId: su.id,
            qty: '1.00',
          });
          await tx.insert(stockMovements).values([
            {
              productId: prod.id,
              branchId: parsed.data.fromBranchId,
              serialUnitId: su.id,
              qty: '1.00',
              direction: 'out',
              reason: 'transfer',
              refType: 'stock_transfer',
              refId: tr.id,
              userId: user.id,
              note: `تحويل ${transferNo}`,
            },
            {
              productId: prod.id,
              branchId: parsed.data.toBranchId,
              serialUnitId: su.id,
              qty: '1.00',
              direction: 'in',
              reason: 'transfer',
              refType: 'stock_transfer',
              refId: tr.id,
              userId: user.id,
              note: `استلام تحويل ${transferNo}`,
            },
          ]);
        } else {
          const qtyStr = item.qty.toFixed(2);
          const [srcLvl] = await tx
            .select()
            .from(stockLevels)
            .where(and(eq(stockLevels.productId, prod.id), eq(stockLevels.branchId, parsed.data.fromBranchId)))
            .limit(1);
          const currentQty = srcLvl?.qtyOnHand ?? '0.00';
          if (toCents(currentQty) < toCents(qtyStr)) {
            throw new Error(`الرصيد المتاح للصنف ${prod.nameAr} هو ${currentQty} فقط.`);
          }
          await tx
            .update(stockLevels)
            .set({ qtyOnHand: subMoney(currentQty, qtyStr), updatedAt: new Date() })
            .where(and(eq(stockLevels.productId, prod.id), eq(stockLevels.branchId, parsed.data.fromBranchId)));

          const [dstLvl] = await tx
            .select()
            .from(stockLevels)
            .where(and(eq(stockLevels.productId, prod.id), eq(stockLevels.branchId, parsed.data.toBranchId)))
            .limit(1);
          if (dstLvl) {
            await tx
              .update(stockLevels)
              .set({ qtyOnHand: addMoney(dstLvl.qtyOnHand, qtyStr), updatedAt: new Date() })
              .where(and(eq(stockLevels.productId, prod.id), eq(stockLevels.branchId, parsed.data.toBranchId)));
          } else {
            await tx.insert(stockLevels).values({
              productId: prod.id,
              branchId: parsed.data.toBranchId,
              qtyOnHand: qtyStr,
            });
          }

          await tx.insert(stockTransferItems).values({
            transferId: tr.id,
            productId: prod.id,
            qty: qtyStr,
          });
          await tx.insert(stockMovements).values([
            {
              productId: prod.id,
              branchId: parsed.data.fromBranchId,
              qty: qtyStr,
              direction: 'out',
              reason: 'transfer',
              refType: 'stock_transfer',
              refId: tr.id,
              userId: user.id,
              note: `تحويل ${transferNo}`,
            },
            {
              productId: prod.id,
              branchId: parsed.data.toBranchId,
              qty: qtyStr,
              direction: 'in',
              reason: 'transfer',
              refType: 'stock_transfer',
              refId: tr.id,
              userId: user.id,
              note: `استلام تحويل ${transferNo}`,
            },
          ]);
        }
      }

      await writeAuditLog(tx, {
        userId: user.id,
        action: 'transfer.complete',
        tableName: 'stock_transfers',
        recordId: tr.id,
        after: tr,
      });
      return tr;
    });

    res.status(201).json(result);
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

catalogAndInventoryRouter.post('/transfers/:id/cancel', requireAuth, requireAdmin, async (req: ErpRequest, res) => {
  try {
    const id = Number(req.params.id);
    const user = req.authUser!;
    const out = await db.transaction(async (tx) => {
      const [tr] = await tx.select().from(stockTransfers).where(eq(stockTransfers.id, id)).limit(1);
      if (!tr || tr.status !== 'completed') {
        throw new Error('لا يمكن إلغاء هذا التحويل.');
      }
      const items = await tx.select().from(stockTransferItems).where(eq(stockTransferItems.transferId, id));
      for (const item of items) {
        if (item.serialUnitId) {
          await tx.update(serialUnits).set({ branchId: tr.fromBranchId }).where(eq(serialUnits.id, item.serialUnitId));
          await tx.insert(stockMovements).values([
            { productId: item.productId, branchId: tr.toBranchId, serialUnitId: item.serialUnitId, qty: '1.00', direction: 'out', reason: 'transfer', refType: 'transfer_cancel', refId: id, userId: user.id },
            { productId: item.productId, branchId: tr.fromBranchId, serialUnitId: item.serialUnitId, qty: '1.00', direction: 'in', reason: 'transfer', refType: 'transfer_cancel', refId: id, userId: user.id },
          ]);
        } else {
          const [dst] = await tx.select().from(stockLevels).where(and(eq(stockLevels.productId, item.productId), eq(stockLevels.branchId, tr.toBranchId))).limit(1);
          if (!dst || toCents(dst.qtyOnHand) < toCents(item.qty)) {
            throw new Error('الرصيد غير كافٍ في الفرع المستلم لعكس التحويل.');
          }
          await tx.update(stockLevels).set({ qtyOnHand: subMoney(dst.qtyOnHand, item.qty) }).where(and(eq(stockLevels.productId, item.productId), eq(stockLevels.branchId, tr.toBranchId)));
          const [src] = await tx.select().from(stockLevels).where(and(eq(stockLevels.productId, item.productId), eq(stockLevels.branchId, tr.fromBranchId))).limit(1);
          await tx.update(stockLevels).set({ qtyOnHand: addMoney(src?.qtyOnHand ?? '0.00', item.qty) }).where(and(eq(stockLevels.productId, item.productId), eq(stockLevels.branchId, tr.fromBranchId)));
          await tx.insert(stockMovements).values([
            { productId: item.productId, branchId: tr.toBranchId, qty: item.qty, direction: 'out', reason: 'transfer', refType: 'transfer_cancel', refId: id, userId: user.id },
            { productId: item.productId, branchId: tr.fromBranchId, qty: item.qty, direction: 'in', reason: 'transfer', refType: 'transfer_cancel', refId: id, userId: user.id },
          ]);
        }
      }
      const [updated] = await tx.update(stockTransfers).set({ status: 'cancelled' }).where(eq(stockTransfers.id, id)).returning();
      await writeAuditLog(tx, { userId: user.id, action: 'transfer.cancel', tableName: 'stock_transfers', recordId: id, before: tr, after: updated });
      return updated;
    });
    res.json(out);
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

// ============================================================
// STOCK COUNTS (Draft -> Approve with atomic count adjustment)
// ============================================================
catalogAndInventoryRouter.get('/stock-counts', requireAuth, async (req: ErpRequest, res) => {
  const branchParam = resolveAllowedBranchId(req.authUser!, req.query.branchId as string | undefined);
  const rows = await db
    .select({
      id: stockCounts.id,
      countNo: stockCounts.countNo,
      branchId: stockCounts.branchId,
      branchName: branches.nameAr,
      status: stockCounts.status,
      countedByName: users.name,
      createdAt: stockCounts.createdAt,
      approvedAt: stockCounts.approvedAt,
    })
    .from(stockCounts)
    .innerJoin(branches, eq(stockCounts.branchId, branches.id))
    .innerJoin(users, eq(stockCounts.countedBy, users.id))
    .where(branchParam ? eq(stockCounts.branchId, branchParam) : undefined)
    .orderBy(desc(stockCounts.createdAt));

  const items = await db
    .select({
      id: stockCountItems.id,
      countId: stockCountItems.countId,
      productId: stockCountItems.productId,
      productName: products.nameAr,
      recordedQty: stockCountItems.recordedQty,
      countedQty: stockCountItems.countedQty,
      difference: stockCountItems.difference,
      costValue: stockCountItems.costValue,
    })
    .from(stockCountItems)
    .innerJoin(products, eq(stockCountItems.productId, products.id));

  const canViewCost = hasPerm(req.authUser!, 'view_cost');
  res.json(
    rows.map((sc) => ({
      ...sc,
      items: items
        .filter((i) => i.countId === sc.id)
        .map((i) => (canViewCost ? i : { ...i, costValue: undefined })),
    })),
  );
});

catalogAndInventoryRouter.post('/stock-counts', requireAuth, async (req: ErpRequest, res) => {
  try {
    const schema = z.object({
      branchId: z.coerce.number().int().positive(),
      items: z
        .array(
          z.object({
            productId: z.coerce.number().int().positive(),
            countedQty: z.coerce.number().min(0),
          }),
        )
        .min(1),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'بيانات الجرد غير صالحة.' });
      return;
    }

    const user = req.authUser!;
    if (user.roleKey !== 'admin' && !user.branchIds.includes(parsed.data.branchId)) {
      res.status(403).json({ error: 'غير مصرح لك بجرد هذا الفرع.' });
      return;
    }

    const created = await db.transaction(async (tx) => {
      const countNo = await nextDocumentNo(tx, parsed.data.branchId, 'stock_count', 'SC');
      const [sc] = await tx
        .insert(stockCounts)
        .values({
          countNo,
          branchId: parsed.data.branchId,
          status: 'draft',
          countedBy: user.id,
        })
        .returning();

      for (const item of parsed.data.items) {
        const [prod] = await tx.select().from(products).where(eq(products.id, item.productId)).limit(1);
        if (!prod) continue;
        const [lvl] = await tx
          .select()
          .from(stockLevels)
          .where(and(eq(stockLevels.productId, item.productId), eq(stockLevels.branchId, parsed.data.branchId)))
          .limit(1);
        const recordedQty = lvl?.qtyOnHand ?? '0.00';
        const countedQty = item.countedQty.toFixed(2);
        const difference = subMoney(countedQty, recordedQty);
        const costValue = mulMoneyQty(prod.costPrice, difference);

        await tx.insert(stockCountItems).values({
          countId: sc.id,
          productId: item.productId,
          recordedQty,
          countedQty,
          difference,
          costValue,
        });
      }
      return sc;
    });

    res.status(201).json(created);
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

catalogAndInventoryRouter.post('/stock-counts/:id/approve', requireAuth, requirePermission('adjust_stock'), async (req: ErpRequest, res) => {
  try {
    const id = Number(req.params.id);
    const user = req.authUser!;
    const out = await db.transaction(async (tx) => {
      const [sc] = await tx.select().from(stockCounts).where(eq(stockCounts.id, id)).limit(1);
      if (!sc || sc.status === 'approved') {
        throw new Error('جلسة الجرد غير موجودة أو معتمدة مسبقاً.');
      }
      const items = await tx.select().from(stockCountItems).where(eq(stockCountItems.countId, id));
      for (const item of items) {
        const diffCents = toCents(item.difference);
        if (diffCents === 0n) continue;
        const absDiff = fromCents(diffCents < 0n ? -diffCents : diffCents);
        const direction = diffCents > 0n ? 'in' : 'out';

        const [lvl] = await tx
          .select()
          .from(stockLevels)
          .where(and(eq(stockLevels.productId, item.productId), eq(stockLevels.branchId, sc.branchId)))
          .limit(1);
        if (lvl) {
          await tx
            .update(stockLevels)
            .set({ qtyOnHand: item.countedQty, updatedAt: new Date() })
            .where(and(eq(stockLevels.productId, item.productId), eq(stockLevels.branchId, sc.branchId)));
        } else {
          await tx.insert(stockLevels).values({
            productId: item.productId,
            branchId: sc.branchId,
            qtyOnHand: item.countedQty,
          });
        }

        await tx.insert(stockMovements).values({
          productId: item.productId,
          branchId: sc.branchId,
          qty: absDiff,
          direction,
          reason: 'count',
          refType: 'stock_count',
          refId: sc.id,
          userId: user.id,
          note: `تسوية جرد ${sc.countNo}`,
        });
      }
      const [approved] = await tx
        .update(stockCounts)
        .set({ status: 'approved', approvedBy: user.id, approvedAt: new Date() })
        .where(eq(stockCounts.id, id))
        .returning();
      await writeAuditLog(tx, {
        userId: user.id,
        action: 'stock_count.approve',
        tableName: 'stock_counts',
        recordId: id,
        before: sc,
        after: approved,
      });
      return approved;
    });
    res.json(out);
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});
