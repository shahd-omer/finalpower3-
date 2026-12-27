import { Router } from 'express';
import { z } from 'zod';
import { eq, and, desc, ilike, or, sql, inArray } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  branches,
  warehouses,
  users,
  roles,
  userBranches,
  employees,
  attendance,
  shifts,
  itemTree,
  products,
  serialUnits,
  stockLevels,
  stockMovements,
  reorderRules,
  customers,
  suppliers,
  purchases,
  purchaseItems,
  goodsReceipts,
  goodsReceiptItems,
  supplierPayments,
  sales,
  saleItems,
  receivables,
  wallets,
  walletTransactions,
  drawers,
  technicians,
  repairOrders,
  expenseCategories,
  deliveryCompanies,
  installmentPlans,
  installmentContracts,
} from '../../db/schema.ts';
import {
  requireAuth,
  requireAdmin,
  requirePermission,
  hasPerm,
  resolveAllowedBranchId,
  type ErpRequest,
} from '../permissions.ts';
import { writeAuditLog, sanitizeDbError, addMoney, subMoney } from '../utils.ts';

export const entityCrudRouter = Router();

function parsePositiveId(raw: string | undefined): number | null {
  const n = Number(raw);
  if (!Number.isInteger(n) || n <= 0) return null;
  return n;
}

// ============================================================
// 1. GLOBAL CROSS-ENTITY SEARCH (Ctrl+K / Header Search)
// ============================================================
entityCrudRouter.get('/global-search', requireAuth, async (req: ErpRequest, res) => {
  try {
    const user = req.authUser!;
    const q = String(req.query.q ?? '').trim();
    if (q.length < 1) {
      res.json({ results: [] });
      return;
    }
    const pattern = `%${q}%`;
    const allowedBranch = resolveAllowedBranchId(user, null);
    const results: Array<{
      entityType: string;
      id: number;
      title: string;
      subtitle: string;
      meta?: string;
    }> = [];

    const [
      custRows,
      supRows,
      prodRows,
      saleRows,
      repRows,
      purRows,
      conRows,
      walRows,
      brRows,
      usrRows,
    ] = await Promise.all([
      db
        .select({ id: customers.id, name: customers.name, phone: customers.phone })
        .from(customers)
        .where(or(ilike(customers.name, pattern), ilike(customers.phone, pattern), ilike(customers.nationalId, pattern)))
        .limit(5),
      db
        .select({ id: suppliers.id, name: suppliers.name, phone: suppliers.phone })
        .from(suppliers)
        .where(or(ilike(suppliers.name, pattern), ilike(suppliers.phone, pattern)))
        .limit(5),
      db
        .select({ id: products.id, nameAr: products.nameAr, sku: products.sku, barcode: products.barcode, salePrice: products.salePrice })
        .from(products)
        .where(or(ilike(products.nameAr, pattern), ilike(products.nameEn, pattern), ilike(products.sku, pattern), ilike(products.barcode, pattern)))
        .limit(6),
      db
        .select({ id: sales.id, invoiceNo: sales.invoiceNo, total: sales.total, branchId: sales.branchId, status: sales.status })
        .from(sales)
        .where(
          allowedBranch
            ? and(eq(sales.branchId, allowedBranch), ilike(sales.invoiceNo, pattern))
            : ilike(sales.invoiceNo, pattern),
        )
        .orderBy(desc(sales.createdAt))
        .limit(5),
      db
        .select({ id: repairOrders.id, orderNo: repairOrders.orderNo, deviceModel: repairOrders.deviceModel, status: repairOrders.status })
        .from(repairOrders)
        .where(
          allowedBranch
            ? and(
                eq(repairOrders.branchId, allowedBranch),
                or(ilike(repairOrders.orderNo, pattern), ilike(repairOrders.deviceModel, pattern), ilike(repairOrders.serialNumber, pattern)),
              )
            : or(ilike(repairOrders.orderNo, pattern), ilike(repairOrders.deviceModel, pattern), ilike(repairOrders.serialNumber, pattern)),
        )
        .orderBy(desc(repairOrders.createdAt))
        .limit(5),
      db
        .select({ id: purchases.id, purchaseNo: purchases.purchaseNo, total: purchases.total, supplierInvoiceRef: purchases.supplierInvoiceRef })
        .from(purchases)
        .where(
          allowedBranch
            ? and(eq(purchases.branchId, allowedBranch), or(ilike(purchases.purchaseNo, pattern), ilike(purchases.supplierInvoiceRef, pattern)))
            : or(ilike(purchases.purchaseNo, pattern), ilike(purchases.supplierInvoiceRef, pattern)),
        )
        .orderBy(desc(purchases.createdAt))
        .limit(5),
      hasPerm(user, 'installment.view')
        ? db
            .select({ id: installmentContracts.id, contractNo: installmentContracts.contractNo, status: installmentContracts.status, totalSalePrice: installmentContracts.totalSalePrice })
            .from(installmentContracts)
            .where(
              allowedBranch
                ? and(eq(installmentContracts.branchId, allowedBranch), ilike(installmentContracts.contractNo, pattern))
                : ilike(installmentContracts.contractNo, pattern),
            )
            .orderBy(desc(installmentContracts.createdAt))
            .limit(5)
        : Promise.resolve([]),
      db
        .select({ id: wallets.id, name: wallets.name, provider: wallets.provider, phoneNumber: wallets.phoneNumber, balance: wallets.balance })
        .from(wallets)
        .where(
          allowedBranch
            ? and(eq(wallets.branchId, allowedBranch), or(ilike(wallets.name, pattern), ilike(wallets.phoneNumber, pattern)))
            : or(ilike(wallets.name, pattern), ilike(wallets.phoneNumber, pattern)),
        )
        .limit(4),
      db
        .select({ id: branches.id, nameAr: branches.nameAr, address: branches.address })
        .from(branches)
        .where(or(ilike(branches.nameAr, pattern), ilike(branches.nameEn, pattern)))
        .limit(4),
      db
        .select({ id: users.id, name: users.name, phone: users.phone })
        .from(users)
        .where(or(ilike(users.name, pattern), ilike(users.phone, pattern)))
        .limit(4),
    ]);

    for (const c of custRows) {
      results.push({ entityType: 'customer', id: c.id, title: c.name, subtitle: c.phone });
    }
    for (const s of supRows) {
      results.push({ entityType: 'supplier', id: s.id, title: s.name, subtitle: s.phone || 'مورد' });
    }
    for (const p of prodRows) {
      results.push({ entityType: 'product', id: p.id, title: p.nameAr, subtitle: p.sku, meta: `${p.salePrice} ج.م` });
    }
    for (const sa of saleRows) {
      results.push({ entityType: 'invoice', id: sa.id, title: sa.invoiceNo, subtitle: sa.status, meta: `${sa.total} ج.م` });
    }
    for (const r of repRows) {
      results.push({ entityType: 'repair', id: r.id, title: r.orderNo, subtitle: r.deviceModel, meta: r.status });
    }
    for (const pu of purRows) {
      results.push({ entityType: 'purchase', id: pu.id, title: pu.purchaseNo, subtitle: pu.supplierInvoiceRef || 'فاتورة شراء', meta: `${pu.total} ج.م` });
    }
    for (const co of conRows) {
      results.push({ entityType: 'contract', id: co.id, title: co.contractNo, subtitle: co.status, meta: `${co.totalSalePrice} ج.م` });
    }
    for (const w of walRows) {
      results.push({ entityType: 'wallet', id: w.id, title: w.name, subtitle: `${w.provider} · ${w.phoneNumber}`, meta: `${w.balance} ج.م` });
    }
    for (const b of brRows) {
      results.push({ entityType: 'branch', id: b.id, title: b.nameAr, subtitle: b.address || 'فرع' });
    }
    for (const u of usrRows) {
      results.push({ entityType: 'employee', id: u.id, title: u.name, subtitle: u.phone });
    }

    res.json({ results });
  } catch (err) {
    console.error('[global-search]', err);
    res.status(500).json({ error: 'تعذر تنفيذ البحث الشامل.' });
  }
});

// ============================================================
// 2. PRODUCT FULL DETAIL
// ============================================================
entityCrudRouter.get('/products/:id/detail', requireAuth, async (req: ErpRequest, res) => {
  try {
    const user = req.authUser!;
    const id = parsePositiveId(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'معرف الصنف غير صحيح.' });
      return;
    }
    const canViewCost = hasPerm(user, 'view_cost');
    const [prod] = await db.select().from(products).where(eq(products.id, id)).limit(1);
    if (!prod) {
      res.status(404).json({ error: 'الصنف غير موجود.' });
      return;
    }

    const [cat] = await db.select().from(itemTree).where(eq(itemTree.id, prod.itemTreeId)).limit(1);
    const branchRows = await db.select().from(branches);
    const stockRows = await db.select().from(stockLevels).where(eq(stockLevels.productId, id));
    const reorderRows = await db.select().from(reorderRules).where(eq(reorderRules.productId, id));

    const allowedBranchIds = user.roleKey === 'admin' ? null : user.branchIds;
    const branchStock = branchRows
      .filter((b) => !allowedBranchIds || allowedBranchIds.includes(b.id))
      .map((b) => {
        const st = stockRows.find((s) => s.branchId === b.id);
        const rr = reorderRows.find((r) => r.branchId === b.id);
        return {
          branchId: b.id,
          branchName: b.nameAr,
          qtyOnHand: st?.qtyOnHand ?? '0.00',
          reorderLevel: rr?.reorderLevel ?? '0.00',
          updatedAt: st?.updatedAt ?? null,
        };
      });

    const serials = await db
      .select({
        id: serialUnits.id,
        serialNumber: serialUnits.serialNumber,
        imei: serialUnits.imei,
        branchId: serialUnits.branchId,
        status: serialUnits.status,
        supplierId: serialUnits.supplierId,
        purchaseId: serialUnits.purchaseId,
        soldInvoiceId: serialUnits.soldInvoiceId,
        customerId: serialUnits.customerId,
        costPrice: serialUnits.costPrice,
        acquiredAt: serialUnits.acquiredAt,
        soldAt: serialUnits.soldAt,
      })
      .from(serialUnits)
      .where(
        allowedBranchIds && allowedBranchIds.length > 0
          ? and(eq(serialUnits.productId, id), inArray(serialUnits.branchId, allowedBranchIds))
          : eq(serialUnits.productId, id),
      )
      .orderBy(desc(serialUnits.id))
      .limit(50);

    const movements = await db
      .select({
        id: stockMovements.id,
        branchId: stockMovements.branchId,
        qty: stockMovements.qty,
        direction: stockMovements.direction,
        reason: stockMovements.reason,
        refType: stockMovements.refType,
        refId: stockMovements.refId,
        createdAt: stockMovements.createdAt,
        branchName: branches.nameAr,
        userName: users.name,
      })
      .from(stockMovements)
      .leftJoin(branches, eq(stockMovements.branchId, branches.id))
      .leftJoin(users, eq(stockMovements.userId, users.id))
      .where(
        allowedBranchIds && allowedBranchIds.length > 0
          ? and(eq(stockMovements.productId, id), inArray(stockMovements.branchId, allowedBranchIds))
          : eq(stockMovements.productId, id),
      )
      .orderBy(desc(stockMovements.createdAt))
      .limit(40);

    const recentSales = await db
      .select({
        saleId: sales.id,
        invoiceNo: sales.invoiceNo,
        qty: saleItems.qty,
        unitPrice: saleItems.unitPrice,
        lineTotal: saleItems.lineTotal,
        branchId: sales.branchId,
        branchName: branches.nameAr,
        customerId: sales.customerId,
        customerName: customers.name,
        createdAt: sales.createdAt,
      })
      .from(saleItems)
      .innerJoin(sales, eq(saleItems.saleId, sales.id))
      .leftJoin(branches, eq(sales.branchId, branches.id))
      .leftJoin(customers, eq(sales.customerId, customers.id))
      .where(
        allowedBranchIds && allowedBranchIds.length > 0
          ? and(eq(saleItems.productId, id), inArray(sales.branchId, allowedBranchIds))
          : eq(saleItems.productId, id),
      )
      .orderBy(desc(sales.createdAt))
      .limit(20);

    const maskedProd = canViewCost ? prod : { ...prod, costPrice: null };
    const maskedSerials = serials.map((s) => ({
      ...s,
      costPrice: canViewCost ? s.costPrice : null,
      branchName: branchRows.find((b) => b.id === s.branchId)?.nameAr ?? '',
    }));

    res.json({
      product: maskedProd,
      category: cat ?? null,
      branchStock,
      serials: maskedSerials,
      movements,
      recentSales,
      canViewCost,
    });
  } catch (err) {
    console.error('[product detail]', err);
    res.status(500).json({ error: 'تعذر تحميل تفاصيل الصنف.' });
  }
});

// ============================================================
// 3. CUSTOMERS & SUPPLIERS PATCH
// ============================================================
const updateCustomerSchema = z.object({
  name: z.string().min(2).max(160).optional(),
  phone: z.string().min(6).max(20).optional(),
  nationalId: z.string().max(20).nullable().optional(),
  address: z.string().max(500).nullable().optional(),
  notes: z.string().max(1000).nullable().optional(),
  creditLimit: z.union([z.string(), z.number()]).optional(),
});

entityCrudRouter.patch('/customers/:id', requireAuth, async (req: ErpRequest, res) => {
  try {
    const id = parsePositiveId(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'معرف العميل غير صحيح.' });
      return;
    }
    const parsed = updateCustomerSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'بيانات العميل غير مكتملة أو غير صالحة.' });
      return;
    }
    const [existing] = await db.select().from(customers).where(eq(customers.id, id)).limit(1);
    if (!existing) {
      res.status(404).json({ error: 'العميل غير موجود.' });
      return;
    }
    const data = parsed.data;
    const patch: Record<string, unknown> = {};
    if (data.name !== undefined) patch.name = data.name.trim();
    if (data.phone !== undefined) patch.phone = data.phone.trim();
    if (data.nationalId !== undefined) patch.nationalId = data.nationalId ? data.nationalId.trim() : null;
    if (data.address !== undefined) patch.address = data.address ? data.address.trim() : null;
    if (data.notes !== undefined) patch.notes = data.notes ? data.notes.trim() : null;
    if (data.creditLimit !== undefined) {
      const lim = Number(data.creditLimit);
      if (!Number.isFinite(lim) || lim < 0) {
        res.status(400).json({ error: 'الحد الائتماني غير صحيح.' });
        return;
      }
      patch.creditLimit = lim.toFixed(2);
    }

    if (Object.keys(patch).length === 0) {
      res.json({ customer: existing });
      return;
    }

    const updated = await db.transaction(async (tx) => {
      const [row] = await tx.update(customers).set(patch).where(eq(customers.id, id)).returning();
      await writeAuditLog(tx, {
        userId: req.authUser!.id,
        action: 'update',
        tableName: 'customers',
        recordId: id,
        before: existing,
        after: row,
      });
      return row;
    });
    res.json({ customer: updated });
  } catch (err) {
    try {
      sanitizeDbError(err, 'patch customer');
    } catch (e: any) {
      res.status(400).json({ error: e.message });
    }
  }
});

const updateSupplierSchema = z.object({
  name: z.string().min(2).max(160).optional(),
  phone: z.string().max(20).nullable().optional(),
  address: z.string().max(500).nullable().optional(),
  active: z.boolean().optional(),
});

entityCrudRouter.patch('/suppliers/:id', requireAuth, requireAdmin, async (req: ErpRequest, res) => {
  try {
    const id = parsePositiveId(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'معرف المورد غير صحيح.' });
      return;
    }
    const parsed = updateSupplierSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'بيانات المورد غير صالحة.' });
      return;
    }
    const [existing] = await db.select().from(suppliers).where(eq(suppliers.id, id)).limit(1);
    if (!existing) {
      res.status(404).json({ error: 'المورد غير موجود.' });
      return;
    }
    const d = parsed.data;
    const patch: Record<string, unknown> = {};
    if (d.name !== undefined) patch.name = d.name.trim();
    if (d.phone !== undefined) patch.phone = d.phone ? d.phone.trim() : null;
    if (d.address !== undefined) patch.address = d.address ? d.address.trim() : null;
    if (d.active !== undefined) patch.active = d.active;

    if (Object.keys(patch).length === 0) {
      res.json({ supplier: existing });
      return;
    }

    const updated = await db.transaction(async (tx) => {
      const [row] = await tx.update(suppliers).set(patch).where(eq(suppliers.id, id)).returning();
      await writeAuditLog(tx, {
        userId: req.authUser!.id,
        action: d.active !== undefined && d.active !== existing.active ? 'toggle_active' : 'update',
        tableName: 'suppliers',
        recordId: id,
        before: existing,
        after: row,
      });
      return row;
    });
    res.json({ supplier: updated });
  } catch (err) {
    try {
      sanitizeDbError(err, 'patch supplier');
    } catch (e: any) {
      res.status(400).json({ error: e.message });
    }
  }
});

// ============================================================
// 4. BRANCH DETAIL & PATCH
// ============================================================
entityCrudRouter.get('/branches/:id/detail', requireAuth, async (req: ErpRequest, res) => {
  try {
    const user = req.authUser!;
    const id = parsePositiveId(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'معرف الفرع غير صحيح.' });
      return;
    }
    if (user.roleKey !== 'admin' && !user.branchIds.includes(id)) {
      res.status(403).json({ error: 'ليست لديك صلاحية عرض هذا الفرع.' });
      return;
    }
    const [branch] = await db.select().from(branches).where(eq(branches.id, id)).limit(1);
    if (!branch) {
      res.status(404).json({ error: 'الفرع غير موجود.' });
      return;
    }

    const [whRows, drRows, walRows, usrLinks, stockAgg, salesAgg, openRepairsAgg] = await Promise.all([
      db.select().from(warehouses).where(eq(warehouses.branchId, id)),
      db.select().from(drawers).where(eq(drawers.branchId, id)),
      db.select().from(wallets).where(eq(wallets.branchId, id)),
      db
        .select({
          userId: users.id,
          name: users.name,
          phone: users.phone,
          active: users.active,
          roleName: roles.name,
        })
        .from(userBranches)
        .innerJoin(users, eq(userBranches.userId, users.id))
        .innerJoin(roles, eq(users.roleId, roles.id))
        .where(eq(userBranches.branchId, id)),
      db
        .select({
          skuCount: sql<number>`count(*)::int`,
          totalQty: sql<string>`coalesce(sum(${stockLevels.qtyOnHand}), 0)::text`,
        })
        .from(stockLevels)
        .where(and(eq(stockLevels.branchId, id), sql`${stockLevels.qtyOnHand} > 0`)),
      db
        .select({
          invoiceCount: sql<number>`count(*)::int`,
          totalSales: sql<string>`coalesce(sum(${sales.total}), 0)::text`,
        })
        .from(sales)
        .where(and(eq(sales.branchId, id), eq(sales.status, 'completed'))),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(repairOrders)
        .where(and(eq(repairOrders.branchId, id), sql`${repairOrders.status} NOT IN ('delivered', 'cancelled')`)),
    ]);

    res.json({
      branch,
      warehouses: whRows,
      drawers: drRows,
      wallets: walRows,
      users: usrLinks,
      summary: {
        skuCount: stockAgg[0]?.skuCount ?? 0,
        totalQty: stockAgg[0]?.totalQty ?? '0.00',
        invoiceCount: salesAgg[0]?.invoiceCount ?? 0,
        totalSales: salesAgg[0]?.totalSales ?? '0.00',
        openRepairs: openRepairsAgg[0]?.count ?? 0,
      },
    });
  } catch (err) {
    console.error('[branch detail]', err);
    res.status(500).json({ error: 'تعذر تحميل تفاصيل الفرع.' });
  }
});

const updateBranchSchema = z.object({
  nameAr: z.string().min(2).max(120).optional(),
  nameEn: z.string().min(2).max(120).optional(),
  address: z.string().max(500).nullable().optional(),
  phone: z.string().max(20).nullable().optional(),
  active: z.boolean().optional(),
});

entityCrudRouter.patch('/branches/:id', requireAuth, requireAdmin, async (req: ErpRequest, res) => {
  try {
    const id = parsePositiveId(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'معرف الفرع غير صحيح.' });
      return;
    }
    const parsed = updateBranchSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'بيانات الفرع غير صالحة.' });
      return;
    }
    const [existing] = await db.select().from(branches).where(eq(branches.id, id)).limit(1);
    if (!existing) {
      res.status(404).json({ error: 'الفرع غير موجود.' });
      return;
    }
    const d = parsed.data;
    const patch: Record<string, unknown> = {};
    if (d.nameAr !== undefined) patch.nameAr = d.nameAr.trim();
    if (d.nameEn !== undefined) patch.nameEn = d.nameEn.trim();
    if (d.address !== undefined) patch.address = d.address ? d.address.trim() : null;
    if (d.phone !== undefined) patch.phone = d.phone ? d.phone.trim() : null;
    if (d.active !== undefined) patch.active = d.active;

    if (Object.keys(patch).length === 0) {
      res.json({ branch: existing });
      return;
    }

    const updated = await db.transaction(async (tx) => {
      const [row] = await tx.update(branches).set(patch).where(eq(branches.id, id)).returning();
      await writeAuditLog(tx, {
        userId: req.authUser!.id,
        action: d.active !== undefined && d.active !== existing.active ? 'toggle_active' : 'update',
        tableName: 'branches',
        recordId: id,
        before: existing,
        after: row,
      });
      return row;
    });
    res.json({ branch: updated });
  } catch (err) {
    try {
      sanitizeDbError(err, 'patch branch');
    } catch (e: any) {
      res.status(400).json({ error: e.message });
    }
  }
});

// ============================================================
// 5. EMPLOYEE / USER DETAIL & PATCH
// (accepts either userId OR employeeId safely via ?by=employee)
// ============================================================
entityCrudRouter.get('/employees/:id/detail', requireAuth, async (req: ErpRequest, res) => {
  try {
    const id = parsePositiveId(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'معرف الموظف غير صحيح.' });
      return;
    }
    const by = req.query.by === 'employee' ? 'employee' : 'auto';
    let empRow = by === 'employee'
      ? (await db.select().from(employees).where(eq(employees.id, id)).limit(1))[0]
      : (await db.select().from(employees).where(eq(employees.userId, id)).limit(1))[0]
        ?? (await db.select().from(employees).where(eq(employees.id, id)).limit(1))[0];

    const userIdToLoad = empRow?.userId ?? id;
    const [usr] = await db
      .select({
        id: users.id,
        name: users.name,
        phone: users.phone,
        email: users.email,
        roleId: users.roleId,
        roleName: roles.name,
        roleKey: roles.key,
        active: users.active,
        createdAt: users.createdAt,
      })
      .from(users)
      .innerJoin(roles, eq(users.roleId, roles.id))
      .where(eq(users.id, userIdToLoad))
      .limit(1);

    if (!usr && !empRow) {
      res.status(404).json({ error: 'الموظف غير موجود.' });
      return;
    }

    if (!empRow && usr) {
      empRow = (await db.select().from(employees).where(eq(employees.userId, usr.id)).limit(1))[0];
    }

    const assignedBranches = usr
      ? await db
          .select({ id: branches.id, nameAr: branches.nameAr })
          .from(userBranches)
          .innerJoin(branches, eq(userBranches.branchId, branches.id))
          .where(eq(userBranches.userId, usr.id))
      : [];

    const recentAttendance = empRow
      ? await db
          .select({
            id: attendance.id,
            branchId: attendance.branchId,
            branchName: branches.nameAr,
            checkInAt: attendance.checkInAt,
            checkOutAt: attendance.checkOutAt,
            source: attendance.source,
          })
          .from(attendance)
          .leftJoin(branches, eq(attendance.branchId, branches.id))
          .where(eq(attendance.employeeId, empRow.id))
          .orderBy(desc(attendance.checkInAt))
          .limit(15)
      : [];

    const recentShifts = empRow
      ? await db
          .select({
            id: shifts.id,
            branchId: shifts.branchId,
            branchName: branches.nameAr,
            openedAt: shifts.openedAt,
            closedAt: shifts.closedAt,
            status: shifts.status,
          })
          .from(shifts)
          .leftJoin(branches, eq(shifts.branchId, branches.id))
          .where(eq(shifts.employeeId, empRow.id))
          .orderBy(desc(shifts.openedAt))
          .limit(15)
      : [];

    const recentSales = usr
      ? await db
          .select({
            id: sales.id,
            invoiceNo: sales.invoiceNo,
            total: sales.total,
            status: sales.status,
            branchId: sales.branchId,
            branchName: branches.nameAr,
            customerId: sales.customerId,
            customerName: customers.name,
            createdAt: sales.createdAt,
          })
          .from(sales)
          .leftJoin(branches, eq(sales.branchId, branches.id))
          .leftJoin(customers, eq(sales.customerId, customers.id))
          .where(eq(sales.cashierId, usr.id))
          .orderBy(desc(sales.createdAt))
          .limit(20)
      : [];

    const salesSummary = usr
      ? (
          await db
            .select({
              count: sql<number>`count(*)::int`,
              total: sql<string>`coalesce(sum(${sales.total}), 0)::text`,
            })
            .from(sales)
            .where(and(eq(sales.cashierId, usr.id), eq(sales.status, 'completed')))
        )[0]
      : { count: 0, total: '0.00' };

    const commissionRow = usr
      ? (
          await db
            .select({
              totalCommission: sql<string>`coalesce(sum(${saleItems.commissionAmount}), 0)::text`,
            })
            .from(saleItems)
            .innerJoin(sales, eq(saleItems.saleId, sales.id))
            .where(and(eq(sales.cashierId, usr.id), eq(sales.status, 'completed')))
        )[0]
      : { totalCommission: '0.00' };

    res.json({
      employee: empRow ?? null,
      user: usr ?? null,
      branches: assignedBranches,
      recentAttendance,
      recentShifts,
      recentSales,
      summary: {
        salesCount: salesSummary?.count ?? 0,
        salesTotal: salesSummary?.total ?? '0.00',
        totalCommission: commissionRow?.totalCommission ?? '0.00',
      },
    });
  } catch (err) {
    console.error('[employee detail]', err);
    res.status(500).json({ error: 'تعذر تحميل ملف الموظف.' });
  }
});

const updateEmployeeSchema = z.object({
  name: z.string().min(2).max(120).optional(),
  phone: z.string().min(6).max(20).optional(),
  active: z.boolean().optional(),
});

entityCrudRouter.patch('/employees/:id', requireAuth, requireAdmin, async (req: ErpRequest, res) => {
  try {
    const id = parsePositiveId(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'معرف الموظف غير صحيح.' });
      return;
    }
    const parsed = updateEmployeeSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'بيانات الموظف غير صالحة.' });
      return;
    }
    let [emp] = await db.select().from(employees).where(eq(employees.userId, id)).limit(1);
    if (!emp) {
      [emp] = await db.select().from(employees).where(eq(employees.id, id)).limit(1);
    }
    const userId = emp?.userId ?? id;
    const [usr] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
    if (!usr && !emp) {
      res.status(404).json({ error: 'الموظف غير موجود.' });
      return;
    }
    const d = parsed.data;
    const patch: Record<string, unknown> = {};
    if (d.name !== undefined) patch.name = d.name.trim();
    if (d.phone !== undefined) patch.phone = d.phone.trim();
    if (d.active !== undefined) patch.active = d.active;

    await db.transaction(async (tx) => {
      if (emp && Object.keys(patch).length > 0) {
        await tx.update(employees).set(patch).where(eq(employees.id, emp.id));
      }
      if (usr && Object.keys(patch).length > 0) {
        await tx.update(users).set(patch).where(eq(users.id, usr.id));
      }
      await writeAuditLog(tx, {
        userId: req.authUser!.id,
        action: d.active !== undefined ? 'toggle_active' : 'update',
        tableName: 'employees',
        recordId: emp?.id ?? usr?.id ?? id,
        before: { employee: emp ?? null, name: usr?.name, phone: usr?.phone, active: usr?.active },
        after: patch,
      });
    });
    res.json({ ok: true });
  } catch (err) {
    try {
      sanitizeDbError(err, 'patch employee');
    } catch (e: any) {
      res.status(400).json({ error: e.message });
    }
  }
});

// ============================================================
// 6. WALLETS DETAIL, CREATE, PATCH (never mutates balance directly)
// ============================================================
entityCrudRouter.get('/wallets/:id/detail', requireAuth, async (req: ErpRequest, res) => {
  try {
    const user = req.authUser!;
    const id = parsePositiveId(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'معرف المحفظة غير صحيح.' });
      return;
    }
    const [wallet] = await db
      .select({
        id: wallets.id,
        branchId: wallets.branchId,
        branchName: branches.nameAr,
        name: wallets.name,
        provider: wallets.provider,
        walletType: wallets.walletType,
        phoneNumber: wallets.phoneNumber,
        responsibleEmployeeId: wallets.responsibleEmployeeId,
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
      .leftJoin(branches, eq(wallets.branchId, branches.id))
      .where(eq(wallets.id, id))
      .limit(1);

    if (!wallet) {
      res.status(404).json({ error: 'المحفظة غير موجودة.' });
      return;
    }
    if (user.roleKey !== 'admin' && !user.branchIds.includes(wallet.branchId)) {
      res.status(403).json({ error: 'ليست لديك صلاحية عرض هذه المحفظة.' });
      return;
    }

    const responsible = wallet.responsibleEmployeeId
      ? (await db.select({ id: employees.id, name: employees.name, userId: employees.userId }).from(employees).where(eq(employees.id, wallet.responsibleEmployeeId)).limit(1))[0] ?? null
      : null;

    const txRows = await db
      .select({
        id: walletTransactions.id,
        type: walletTransactions.type,
        amount: walletTransactions.amount,
        feeAmount: walletTransactions.feeAmount,
        counterpartyName: walletTransactions.counterpartyName,
        counterpartyPhone: walletTransactions.counterpartyPhone,
        refNo: walletTransactions.refNo,
        isExternal: walletTransactions.isExternal,
        userId: walletTransactions.userId,
        userName: users.name,
        createdAt: walletTransactions.createdAt,
      })
      .from(walletTransactions)
      .leftJoin(users, eq(walletTransactions.userId, users.id))
      .where(eq(walletTransactions.walletId, id))
      .orderBy(desc(walletTransactions.createdAt))
      .limit(50);

    res.json({ wallet, responsible, transactions: txRows });
  } catch (err) {
    console.error('[wallet detail]', err);
    res.status(500).json({ error: 'تعذر تحميل تفاصيل المحفظة.' });
  }
});

const createWalletSchema = z.object({
  branchId: z.coerce.number().int().positive(),
  name: z.string().min(2).max(80),
  provider: z.string().min(2).max(60),
  walletType: z.string().min(2).max(40).default('mobile_wallet'),
  phoneNumber: z.string().min(4).max(20),
  responsibleEmployeeId: z.coerce.number().int().positive().nullable().optional(),
  maxBalance: z.coerce.number().min(0).default(200000),
  minDeposit: z.coerce.number().min(0).default(10),
  maxDeposit: z.coerce.number().min(0).default(60000),
  minWithdraw: z.coerce.number().min(0).default(10),
  maxWithdraw: z.coerce.number().min(0).default(60000),
  dailyLimit: z.coerce.number().min(0).default(60000),
  monthlyLimit: z.coerce.number().min(0).default(200000),
  internalDailyLimit: z.coerce.number().min(0).default(60000),
  externalDailyLimit: z.coerce.number().min(0).default(60000),
});

entityCrudRouter.post('/wallets', requireAuth, requireAdmin, async (req: ErpRequest, res) => {
  try {
    const parsed = createWalletSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'بيانات المحفظة غير مكتملة.' });
      return;
    }
    const d = parsed.data;
    const created = await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(wallets)
        .values({
          branchId: d.branchId,
          name: d.name.trim(),
          provider: d.provider.trim(),
          walletType: d.walletType.trim(),
          phoneNumber: d.phoneNumber.trim(),
          responsibleEmployeeId: d.responsibleEmployeeId ?? null,
          balance: '0.00', // Always start at zero; adjust via transaction ledger
          maxBalance: d.maxBalance.toFixed(2),
          minDeposit: d.minDeposit.toFixed(2),
          maxDeposit: d.maxDeposit.toFixed(2),
          minWithdraw: d.minWithdraw.toFixed(2),
          maxWithdraw: d.maxWithdraw.toFixed(2),
          dailyLimit: d.dailyLimit.toFixed(2),
          monthlyLimit: d.monthlyLimit.toFixed(2),
          internalDailyLimit: d.internalDailyLimit.toFixed(2),
          externalDailyLimit: d.externalDailyLimit.toFixed(2),
          active: true,
        })
        .returning();
      await writeAuditLog(tx, {
        userId: req.authUser!.id,
        action: 'create',
        tableName: 'wallets',
        recordId: row.id,
        after: row,
      });
      return row;
    });
    res.status(201).json({ wallet: created });
  } catch (err) {
    try {
      sanitizeDbError(err, 'create wallet');
    } catch (e: any) {
      res.status(400).json({ error: e.message });
    }
  }
});

const updateWalletSchema = z.object({
  name: z.string().min(2).max(80).optional(),
  provider: z.string().min(2).max(60).optional(),
  walletType: z.string().min(2).max(40).optional(),
  phoneNumber: z.string().min(4).max(20).optional(),
  responsibleEmployeeId: z.coerce.number().int().positive().nullable().optional(),
  maxBalance: z.coerce.number().min(0).optional(),
  minDeposit: z.coerce.number().min(0).optional(),
  maxDeposit: z.coerce.number().min(0).optional(),
  minWithdraw: z.coerce.number().min(0).optional(),
  maxWithdraw: z.coerce.number().min(0).optional(),
  dailyLimit: z.coerce.number().min(0).optional(),
  monthlyLimit: z.coerce.number().min(0).optional(),
  internalDailyLimit: z.coerce.number().min(0).optional(),
  externalDailyLimit: z.coerce.number().min(0).optional(),
  active: z.boolean().optional(),
});

entityCrudRouter.patch('/wallets/:id', requireAuth, requireAdmin, async (req: ErpRequest, res) => {
  try {
    const id = parsePositiveId(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'معرف المحفظة غير صحيح.' });
      return;
    }
    const parsed = updateWalletSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'بيانات المحفظة غير صالحة.' });
      return;
    }
    const [existing] = await db.select().from(wallets).where(eq(wallets.id, id)).limit(1);
    if (!existing) {
      res.status(404).json({ error: 'المحفظة غير موجودة.' });
      return;
    }
    const d = parsed.data;
    const patch: Record<string, unknown> = {};
    if (d.name !== undefined) patch.name = d.name.trim();
    if (d.provider !== undefined) patch.provider = d.provider.trim();
    if (d.walletType !== undefined) patch.walletType = d.walletType.trim();
    if (d.phoneNumber !== undefined) patch.phoneNumber = d.phoneNumber.trim();
    if (d.responsibleEmployeeId !== undefined) patch.responsibleEmployeeId = d.responsibleEmployeeId;
    if (d.maxBalance !== undefined) patch.maxBalance = d.maxBalance.toFixed(2);
    if (d.minDeposit !== undefined) patch.minDeposit = d.minDeposit.toFixed(2);
    if (d.maxDeposit !== undefined) patch.maxDeposit = d.maxDeposit.toFixed(2);
    if (d.minWithdraw !== undefined) patch.minWithdraw = d.minWithdraw.toFixed(2);
    if (d.maxWithdraw !== undefined) patch.maxWithdraw = d.maxWithdraw.toFixed(2);
    if (d.dailyLimit !== undefined) patch.dailyLimit = d.dailyLimit.toFixed(2);
    if (d.monthlyLimit !== undefined) patch.monthlyLimit = d.monthlyLimit.toFixed(2);
    if (d.internalDailyLimit !== undefined) patch.internalDailyLimit = d.internalDailyLimit.toFixed(2);
    if (d.externalDailyLimit !== undefined) patch.externalDailyLimit = d.externalDailyLimit.toFixed(2);
    if (d.active !== undefined) patch.active = d.active;

    if (Object.keys(patch).length === 0) {
      res.json({ wallet: existing });
      return;
    }

    const updated = await db.transaction(async (tx) => {
      const [row] = await tx.update(wallets).set(patch).where(eq(wallets.id, id)).returning();
      await writeAuditLog(tx, {
        userId: req.authUser!.id,
        action: d.active !== undefined && d.active !== existing.active ? 'toggle_active' : 'update',
        tableName: 'wallets',
        recordId: id,
        before: existing,
        after: row,
      });
      return row;
    });
    res.json({ wallet: updated });
  } catch (err) {
    try {
      sanitizeDbError(err, 'patch wallet');
    } catch (e: any) {
      res.status(400).json({ error: e.message });
    }
  }
});

// ============================================================
// 7. PURCHASE FULL DETAIL (with items, receipts, payments)
// ============================================================
entityCrudRouter.get('/purchases/:id/detail', requireAuth, async (req: ErpRequest, res) => {
  try {
    const user = req.authUser!;
    const id = parsePositiveId(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'معرف فاتورة الشراء غير صحيح.' });
      return;
    }
    const [po] = await db
      .select({
        id: purchases.id,
        purchaseNo: purchases.purchaseNo,
        supplierId: purchases.supplierId,
        supplierName: suppliers.name,
        branchId: purchases.branchId,
        branchName: branches.nameAr,
        supplierInvoiceRef: purchases.supplierInvoiceRef,
        paymentType: purchases.paymentType,
        receiveStatus: purchases.receiveStatus,
        total: purchases.total,
        paidAmount: purchases.paidAmount,
        status: purchases.status,
        userId: purchases.userId,
        userName: users.name,
        notes: purchases.notes,
        createdAt: purchases.createdAt,
      })
      .from(purchases)
      .leftJoin(suppliers, eq(purchases.supplierId, suppliers.id))
      .leftJoin(branches, eq(purchases.branchId, branches.id))
      .leftJoin(users, eq(purchases.userId, users.id))
      .where(eq(purchases.id, id))
      .limit(1);

    if (!po) {
      res.status(404).json({ error: 'فاتورة الشراء غير موجودة.' });
      return;
    }
    if (user.roleKey !== 'admin' && !user.branchIds.includes(po.branchId)) {
      res.status(403).json({ error: 'ليست لديك صلاحية عرض هذه الفاتورة.' });
      return;
    }

    const canViewCost = hasPerm(user, 'view_cost');
    const items = await db
      .select({
        id: purchaseItems.id,
        productId: purchaseItems.productId,
        productName: products.nameAr,
        sku: products.sku,
        serialUnitId: purchaseItems.serialUnitId,
        serialNumber: serialUnits.serialNumber,
        qty: purchaseItems.qty,
        receivedQty: purchaseItems.receivedQty,
        unitCost: purchaseItems.unitCost,
      })
      .from(purchaseItems)
      .leftJoin(products, eq(purchaseItems.productId, products.id))
      .leftJoin(serialUnits, eq(purchaseItems.serialUnitId, serialUnits.id))
      .where(eq(purchaseItems.purchaseId, id));

    const receiptRows = await db
      .select({
        id: goodsReceipts.id,
        receiptNo: goodsReceipts.receiptNo,
        notes: goodsReceipts.notes,
        receivedByName: users.name,
        receivedById: goodsReceipts.receivedBy,
        createdAt: goodsReceipts.createdAt,
      })
      .from(goodsReceipts)
      .leftJoin(users, eq(goodsReceipts.receivedBy, users.id))
      .where(eq(goodsReceipts.purchaseId, id))
      .orderBy(desc(goodsReceipts.createdAt));

    const receiptIds = receiptRows.map((r) => r.id);
    const receiptItems = receiptIds.length
      ? await db
          .select({
            goodsReceiptId: goodsReceiptItems.goodsReceiptId,
            productId: goodsReceiptItems.productId,
            productName: products.nameAr,
            qtyReceived: goodsReceiptItems.qtyReceived,
          })
          .from(goodsReceiptItems)
          .leftJoin(products, eq(goodsReceiptItems.productId, products.id))
          .where(inArray(goodsReceiptItems.goodsReceiptId, receiptIds))
      : [];

    const payments = await db
      .select({
        id: supplierPayments.id,
        amount: supplierPayments.amount,
        method: supplierPayments.method,
        note: supplierPayments.note,
        userId: supplierPayments.userId,
        userName: users.name,
        createdAt: supplierPayments.createdAt,
      })
      .from(supplierPayments)
      .leftJoin(users, eq(supplierPayments.userId, users.id))
      .where(eq(supplierPayments.purchaseId, id))
      .orderBy(desc(supplierPayments.createdAt));

    const remaining = subMoney(po.total, po.paidAmount);
    res.json({
      purchase: canViewCost ? { ...po, remainingAmount: remaining } : { ...po, total: null, paidAmount: null, remainingAmount: null },
      items: items.map((i) => ({ ...i, unitCost: canViewCost ? i.unitCost : null })),
      receipts: receiptRows.map((r) => ({
        ...r,
        items: receiptItems.filter((ri) => ri.goodsReceiptId === r.id),
      })),
      payments: canViewCost ? payments : [],
      canViewCost,
    });
  } catch (err) {
    console.error('[purchase detail]', err);
    res.status(500).json({ error: 'تعذر تحميل تفاصيل المشتريات.' });
  }
});

// ============================================================
// 8. INSTALLMENT CONTRACT NON-LEDGER PATCH & PLAN PATCH
// ============================================================
const updateContractSchema = z.object({
  guarantorName: z.string().max(160).nullable().optional(),
  guarantorPhone: z.string().max(20).nullable().optional(),
  guarantorNationalId: z.string().max(20).nullable().optional(),
  cancelReason: z.string().max(500).nullable().optional(),
});

entityCrudRouter.patch(
  '/installments/contracts/:id',
  requireAuth,
  requirePermission('installment.contract.edit_terms'),
  async (req: ErpRequest, res) => {
    try {
      const id = parsePositiveId(req.params.id);
      if (!id) {
        res.status(400).json({ error: 'معرف العقد غير صحيح.' });
        return;
      }
      const parsed = updateContractSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'بيانات العقد غير صالحة.' });
        return;
      }
      const [existing] = await db.select().from(installmentContracts).where(eq(installmentContracts.id, id)).limit(1);
      if (!existing) {
        res.status(404).json({ error: 'العقد غير موجود.' });
        return;
      }
      const d = parsed.data;
      const patch: Record<string, unknown> = {};
      if (d.guarantorName !== undefined) patch.guarantorName = d.guarantorName ? d.guarantorName.trim() : null;
      if (d.guarantorPhone !== undefined) patch.guarantorPhone = d.guarantorPhone ? d.guarantorPhone.trim() : null;
      if (d.guarantorNationalId !== undefined) patch.guarantorNationalId = d.guarantorNationalId ? d.guarantorNationalId.trim() : null;
      if (d.cancelReason !== undefined) patch.cancelReason = d.cancelReason ? d.cancelReason.trim() : null;

      const updated = await db.transaction(async (tx) => {
        const [row] = await tx.update(installmentContracts).set(patch).where(eq(installmentContracts.id, id)).returning();
        await writeAuditLog(tx, {
          userId: req.authUser!.id,
          action: 'update',
          tableName: 'installment_contracts',
          recordId: id,
          before: existing,
          after: row,
        });
        return row;
      });
      res.json({ contract: updated });
    } catch (err) {
      try {
        sanitizeDbError(err, 'patch contract');
      } catch (e: any) {
        res.status(400).json({ error: e.message });
      }
    }
  },
);

const updatePlanSchema = z.object({
  nameAr: z.string().min(2).max(80).optional(),
  durationMonths: z.coerce.number().int().min(1).max(60).optional(),
  annualReturnPct: z.coerce.number().min(0).max(200).optional(),
  downPaymentMinPct: z.coerce.number().min(0).max(99).optional(),
  maxAmount: z.coerce.number().min(0).nullable().optional(),
  graceDays: z.coerce.number().int().min(0).max(60).optional(),
  lateFeeType: z.enum(['none', 'fixed', 'percent']).optional(),
  lateFeeValue: z.coerce.number().min(0).nullable().optional(),
  guarantorRequired: z.boolean().optional(),
  earlySettleDiscount: z.boolean().optional(),
  active: z.boolean().optional(),
});

entityCrudRouter.patch(
  '/installments/plans/:id',
  requireAuth,
  requirePermission('installment.plan.manage'),
  async (req: ErpRequest, res) => {
    try {
      const id = parsePositiveId(req.params.id);
      if (!id) {
        res.status(400).json({ error: 'معرف الخطة غير صحيح.' });
        return;
      }
      const parsed = updatePlanSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'بيانات الخطة غير صالحة.' });
        return;
      }
      const [existing] = await db.select().from(installmentPlans).where(eq(installmentPlans.id, id)).limit(1);
      if (!existing) {
        res.status(404).json({ error: 'الخطة غير موجودة.' });
        return;
      }
      const d = parsed.data;
      const patch: Record<string, unknown> = {};
      if (d.nameAr !== undefined) patch.nameAr = d.nameAr.trim();
      if (d.durationMonths !== undefined) patch.durationMonths = d.durationMonths;
      if (d.annualReturnPct !== undefined) patch.annualReturnPct = d.annualReturnPct.toFixed(2);
      if (d.downPaymentMinPct !== undefined) patch.downPaymentMinPct = d.downPaymentMinPct.toFixed(2);
      if (d.maxAmount !== undefined) patch.maxAmount = d.maxAmount === null ? null : d.maxAmount.toFixed(2);
      if (d.graceDays !== undefined) patch.graceDays = d.graceDays;
      if (d.lateFeeType !== undefined) patch.lateFeeType = d.lateFeeType;
      if (d.lateFeeValue !== undefined) patch.lateFeeValue = d.lateFeeValue === null ? null : d.lateFeeValue.toFixed(2);
      if (d.guarantorRequired !== undefined) patch.guarantorRequired = d.guarantorRequired;
      if (d.earlySettleDiscount !== undefined) patch.earlySettleDiscount = d.earlySettleDiscount;
      if (d.active !== undefined) patch.active = d.active;

      const updated = await db.transaction(async (tx) => {
        const [row] = await tx.update(installmentPlans).set(patch).where(eq(installmentPlans.id, id)).returning();
        await writeAuditLog(tx, {
          userId: req.authUser!.id,
          action: d.active !== undefined && d.active !== existing.active ? 'toggle_active' : 'update',
          tableName: 'installment_plans',
          recordId: id,
          before: existing,
          after: row,
        });
        return row;
      });
      res.json({ plan: updated });
    } catch (err) {
      try {
        sanitizeDbError(err, 'patch plan');
      } catch (e: any) {
        res.status(400).json({ error: e.message });
      }
    }
  },
);

// ============================================================
// 9. SUPPORTING ENTITY CRUD: technicians, item_tree, expense_categories, delivery_companies
// ============================================================
const updateTechSchema = z.object({
  name: z.string().min(2).max(120).optional(),
  phone: z.string().min(6).max(20).optional(),
  profitSharePercent: z.coerce.number().min(0).max(100).optional(),
  active: z.boolean().optional(),
});

entityCrudRouter.patch('/technicians/:id', requireAuth, requireAdmin, async (req: ErpRequest, res) => {
  try {
    const id = parsePositiveId(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'معرف الفني غير صحيح.' });
      return;
    }
    const parsed = updateTechSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'بيانات الفني غير صالحة.' });
      return;
    }
    const [existing] = await db.select().from(technicians).where(eq(technicians.id, id)).limit(1);
    if (!existing) {
      res.status(404).json({ error: 'الفني غير موجود.' });
      return;
    }
    const d = parsed.data;
    const patch: Record<string, unknown> = {};
    if (d.name !== undefined) patch.name = d.name.trim();
    if (d.phone !== undefined) patch.phone = d.phone.trim();
    if (d.profitSharePercent !== undefined) patch.profitSharePercent = d.profitSharePercent.toFixed(2);
    if (d.active !== undefined) patch.active = d.active;

    const updated = await db.transaction(async (tx) => {
      const [row] = await tx.update(technicians).set(patch).where(eq(technicians.id, id)).returning();
      await writeAuditLog(tx, {
        userId: req.authUser!.id,
        action: d.active !== undefined && d.active !== existing.active ? 'toggle_active' : 'update',
        tableName: 'technicians',
        recordId: id,
        before: existing,
        after: row,
      });
      return row;
    });
    res.json({ technician: updated });
  } catch (err) {
    try {
      sanitizeDbError(err, 'patch technician');
    } catch (e: any) {
      res.status(400).json({ error: e.message });
    }
  }
});

const updateItemTreeSchema = z.object({
  nameAr: z.string().min(1).max(160).optional(),
  nameEn: z.string().min(1).max(160).optional(),
  sortOrder: z.coerce.number().int().min(0).optional(),
  active: z.boolean().optional(),
});

entityCrudRouter.patch('/item-tree/:id', requireAuth, requireAdmin, async (req: ErpRequest, res) => {
  try {
    const id = parsePositiveId(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'معرف التصنيف غير صحيح.' });
      return;
    }
    const parsed = updateItemTreeSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'بيانات التصنيف غير صالحة.' });
      return;
    }
    const [existing] = await db.select().from(itemTree).where(eq(itemTree.id, id)).limit(1);
    if (!existing) {
      res.status(404).json({ error: 'التصنيف غير موجود.' });
      return;
    }
    const d = parsed.data;
    const patch: Record<string, unknown> = {};
    if (d.nameAr !== undefined) patch.nameAr = d.nameAr.trim();
    if (d.nameEn !== undefined) patch.nameEn = d.nameEn.trim();
    if (d.sortOrder !== undefined) patch.sortOrder = d.sortOrder;
    if (d.active !== undefined) patch.active = d.active;

    const updated = await db.transaction(async (tx) => {
      const [row] = await tx.update(itemTree).set(patch).where(eq(itemTree.id, id)).returning();
      await writeAuditLog(tx, {
        userId: req.authUser!.id,
        action: d.active !== undefined && d.active !== existing.active ? 'toggle_active' : 'update',
        tableName: 'item_tree',
        recordId: id,
        before: existing,
        after: row,
      });
      return row;
    });
    res.json({ node: updated });
  } catch (err) {
    try {
      sanitizeDbError(err, 'patch item_tree');
    } catch (e: any) {
      res.status(400).json({ error: e.message });
    }
  }
});

const createExpCatSchema = z.object({
  name: z.string().min(2).max(80),
  type: z.enum(['expense', 'income']).default('expense'),
});

entityCrudRouter.post('/expense-categories', requireAuth, requireAdmin, async (req: ErpRequest, res) => {
  try {
    const parsed = createExpCatSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'بيانات البند غير صالحة.' });
      return;
    }
    const created = await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(expenseCategories)
        .values({ name: parsed.data.name.trim(), type: parsed.data.type, active: true })
        .returning();
      await writeAuditLog(tx, {
        userId: req.authUser!.id,
        action: 'create',
        tableName: 'expense_categories',
        recordId: row.id,
        after: row,
      });
      return row;
    });
    res.status(201).json({ category: created });
  } catch (err) {
    try {
      sanitizeDbError(err, 'create expense category');
    } catch (e: any) {
      res.status(400).json({ error: e.message });
    }
  }
});

const updateExpCatSchema = z.object({
  name: z.string().min(2).max(80).optional(),
  type: z.enum(['expense', 'income']).optional(),
  active: z.boolean().optional(),
});

entityCrudRouter.patch('/expense-categories/:id', requireAuth, requireAdmin, async (req: ErpRequest, res) => {
  try {
    const id = parsePositiveId(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'معرف البند غير صحيح.' });
      return;
    }
    const parsed = updateExpCatSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'بيانات البند غير صالحة.' });
      return;
    }
    const [existing] = await db.select().from(expenseCategories).where(eq(expenseCategories.id, id)).limit(1);
    if (!existing) {
      res.status(404).json({ error: 'البند غير موجود.' });
      return;
    }
    const d = parsed.data;
    const patch: Record<string, unknown> = {};
    if (d.name !== undefined) patch.name = d.name.trim();
    if (d.type !== undefined) patch.type = d.type;
    if (d.active !== undefined) patch.active = d.active;

    const updated = await db.transaction(async (tx) => {
      const [row] = await tx.update(expenseCategories).set(patch).where(eq(expenseCategories.id, id)).returning();
      await writeAuditLog(tx, {
        userId: req.authUser!.id,
        action: d.active !== undefined && d.active !== existing.active ? 'toggle_active' : 'update',
        tableName: 'expense_categories',
        recordId: id,
        before: existing,
        after: row,
      });
      return row;
    });
    res.json({ category: updated });
  } catch (err) {
    try {
      sanitizeDbError(err, 'patch expense category');
    } catch (e: any) {
      res.status(400).json({ error: e.message });
    }
  }
});

const createDeliveryCoSchema = z.object({
  name: z.string().min(2).max(120),
  phone: z.string().max(20).nullable().optional(),
  feePercent: z.coerce.number().min(0).max(100).default(0),
  feeFixed: z.coerce.number().min(0).default(0),
});

entityCrudRouter.post('/delivery/companies', requireAuth, requireAdmin, async (req: ErpRequest, res) => {
  try {
    const parsed = createDeliveryCoSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'بيانات شركة الشحن غير صالحة.' });
      return;
    }
    const d = parsed.data;
    const created = await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(deliveryCompanies)
        .values({
          name: d.name.trim(),
          phone: d.phone ? d.phone.trim() : null,
          feePercent: d.feePercent.toFixed(2),
          feeFixed: d.feeFixed.toFixed(2),
          active: true,
        })
        .returning();
      await writeAuditLog(tx, {
        userId: req.authUser!.id,
        action: 'create',
        tableName: 'delivery_companies',
        recordId: row.id,
        after: row,
      });
      return row;
    });
    res.status(201).json({ company: created });
  } catch (err) {
    try {
      sanitizeDbError(err, 'create delivery company');
    } catch (e: any) {
      res.status(400).json({ error: e.message });
    }
  }
});

const updateDeliveryCoSchema = z.object({
  name: z.string().min(2).max(120).optional(),
  phone: z.string().max(20).nullable().optional(),
  feePercent: z.coerce.number().min(0).max(100).optional(),
  feeFixed: z.coerce.number().min(0).optional(),
  active: z.boolean().optional(),
});

entityCrudRouter.patch('/delivery/companies/:id', requireAuth, requireAdmin, async (req: ErpRequest, res) => {
  try {
    const id = parsePositiveId(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'معرف الشركة غير صحيح.' });
      return;
    }
    const parsed = updateDeliveryCoSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'بيانات شركة الشحن غير صالحة.' });
      return;
    }
    const [existing] = await db.select().from(deliveryCompanies).where(eq(deliveryCompanies.id, id)).limit(1);
    if (!existing) {
      res.status(404).json({ error: 'شركة الشحن غير موجودة.' });
      return;
    }
    const d = parsed.data;
    const patch: Record<string, unknown> = {};
    if (d.name !== undefined) patch.name = d.name.trim();
    if (d.phone !== undefined) patch.phone = d.phone ? d.phone.trim() : null;
    if (d.feePercent !== undefined) patch.feePercent = d.feePercent.toFixed(2);
    if (d.feeFixed !== undefined) patch.feeFixed = d.feeFixed.toFixed(2);
    if (d.active !== undefined) patch.active = d.active;

    const updated = await db.transaction(async (tx) => {
      const [row] = await tx.update(deliveryCompanies).set(patch).where(eq(deliveryCompanies.id, id)).returning();
      await writeAuditLog(tx, {
        userId: req.authUser!.id,
        action: d.active !== undefined && d.active !== existing.active ? 'toggle_active' : 'update',
        tableName: 'delivery_companies',
        recordId: id,
        before: existing,
        after: row,
      });
      return row;
    });
    res.json({ company: updated });
  } catch (err) {
    try {
      sanitizeDbError(err, 'patch delivery company');
    } catch (e: any) {
      res.status(400).json({ error: e.message });
    }
  }
});

// Keep imports tidy
void addMoney;
void receivables;
