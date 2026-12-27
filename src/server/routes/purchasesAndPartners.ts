import { Router } from 'express';
import { eq, and, desc, asc, sql, or, ilike } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  suppliers,
  purchases,
  purchaseItems,
  goodsReceipts,
  goodsReceiptItems,
  supplierPayments,
  customerAcquisitions,
  customers,
  sales,
  repairOrders,
  receivables,
  receivablePayments,
  serialUnits,
  stockLevels,
  stockMovements,
  products,
  drawers,
  cashMovements,
  wallets,
  walletTransactions,
  shifts,
  branches,
  users,
  installmentContracts,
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
  addMoney,
  subMoney,
  mulMoneyQty,
  nextDocumentNo,
  writeAuditLog,
  sanitizeDbError,
} from '../utils.ts';

export const purchasesAndPartnersRouter = Router();

// ============================================================
// SUPPLIERS & PAYABLES AGING
// ============================================================
purchasesAndPartnersRouter.get('/suppliers', requireAuth, async (_req, res) => {
  const sups = await db.select().from(suppliers).orderBy(asc(suppliers.id));
  const purchRows = await db
    .select({
      supplierId: purchases.supplierId,
      total: sql<string>`COALESCE(SUM(CASE WHEN ${purchases.paymentType} = 'supplier_account' AND ${purchases.status} = 'completed' THEN ${purchases.total} ELSE 0 END), 0.00)`,
    })
    .from(purchases)
    .groupBy(purchases.supplierId);
  const payRows = await db
    .select({
      supplierId: supplierPayments.supplierId,
      paid: sql<string>`COALESCE(SUM(${supplierPayments.amount}), 0.00)`,
    })
    .from(supplierPayments)
    .groupBy(supplierPayments.supplierId);

  const purchMap = new Map(purchRows.map((p) => [p.supplierId, p.total]));
  const payMap = new Map(payRows.map((p) => [p.supplierId, p.paid]));

  res.json(
    sups.map((s) => {
      const creditPurchases = purchMap.get(s.id) ?? '0.00';
      const totalPaid = payMap.get(s.id) ?? '0.00';
      const balance = subMoney(addMoney(s.openingBalance, creditPurchases), totalPaid);
      return { ...s, creditPurchases, totalPaid, currentBalance: balance };
    }),
  );
});

purchasesAndPartnersRouter.post('/suppliers', requireAuth, requireAdmin, async (req: ErpRequest, res) => {
  const schema = z.object({
    name: z.string().min(2).max(160),
    phone: z.string().optional(),
    address: z.string().optional(),
    openingBalance: z.coerce.number().default(0),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'بيانات المورد غير صالحة.' });
    return;
  }
  const [created] = await db
    .insert(suppliers)
    .values({
      name: parsed.data.name.trim(),
      phone: parsed.data.phone ?? null,
      address: parsed.data.address ?? null,
      openingBalance: parsed.data.openingBalance.toFixed(2),
    })
    .returning();
  res.status(201).json(created);
});

purchasesAndPartnersRouter.get('/suppliers/:id/statement', requireAuth, async (req, res) => {
  const id = Number(req.params.id);
  const [sup] = await db.select().from(suppliers).where(eq(suppliers.id, id)).limit(1);
  if (!sup) {
    res.status(404).json({ error: 'المورد غير موجود.' });
    return;
  }
  const purch = await db
    .select()
    .from(purchases)
    .where(eq(purchases.supplierId, id))
    .orderBy(desc(purchases.createdAt));
  const pays = await db
    .select()
    .from(supplierPayments)
    .where(eq(supplierPayments.supplierId, id))
    .orderBy(desc(supplierPayments.createdAt));

  // Aging buckets 0-30, 31-60, 61-90, 90+
  const buckets = { d0_30: '0.00', d31_60: '0.00', d61_90: '0.00', d90_plus: '0.00' };
  const now = Date.now();
  for (const p of purch) {
    if (p.status !== 'completed' || p.paymentType !== 'supplier_account') continue;
    const rem = subMoney(p.total, p.paidAmount);
    if (toCents(rem) <= 0n) continue;
    const days = Math.floor((now - new Date(p.createdAt).getTime()) / 86400_000);
    if (days <= 30) buckets.d0_30 = addMoney(buckets.d0_30, rem);
    else if (days <= 60) buckets.d31_60 = addMoney(buckets.d31_60, rem);
    else if (days <= 90) buckets.d61_90 = addMoney(buckets.d61_90, rem);
    else buckets.d90_plus = addMoney(buckets.d90_plus, rem);
  }
  res.json({ supplier: sup, purchases: purch, payments: pays, aging: buckets });
});

purchasesAndPartnersRouter.post('/supplier-payments', requireAuth, requirePermission('move_money'), async (req: ErpRequest, res) => {
  try {
    const schema = z.object({
      supplierId: z.coerce.number().int().positive(),
      purchaseId: z.coerce.number().int().positive().nullable().optional(),
      branchId: z.coerce.number().int().positive(),
      amount: z.coerce.number().positive(),
      method: z.enum(['cash', 'wallet', 'transfer']),
      walletId: z.coerce.number().int().positive().nullable().optional(),
      note: z.string().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'بيانات سداد المورد غير صالحة.' });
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

      const [pay] = await tx
        .insert(supplierPayments)
        .values({
          supplierId: parsed.data.supplierId,
          purchaseId: parsed.data.purchaseId ?? null,
          amount: amtStr,
          method: parsed.data.method,
          drawerId: parsed.data.method === 'cash' ? cashDrawer?.id ?? null : null,
          walletId: parsed.data.walletId ?? null,
          userId: user.id,
          note: parsed.data.note ?? null,
        })
        .returning();

      if (parsed.data.purchaseId) {
        const [p] = await tx.select().from(purchases).where(eq(purchases.id, parsed.data.purchaseId)).limit(1);
        if (p) {
          await tx
            .update(purchases)
            .set({ paidAmount: addMoney(p.paidAmount, amtStr) })
            .where(eq(purchases.id, p.id));
        }
      }

      if (parsed.data.method === 'cash' && cashDrawer) {
        await tx.insert(cashMovements).values({
          drawerId: cashDrawer.id,
          branchId: parsed.data.branchId,
          direction: 'out',
          amount: amtStr,
          refType: 'supplier_payment',
          refId: pay.id,
          userId: user.id,
          note: `سداد مورد`,
        });
      } else if (parsed.data.walletId) {
        const [w] = await tx.select().from(wallets).where(eq(wallets.id, parsed.data.walletId)).limit(1);
        if (!w || toCents(w.balance) < toCents(amtStr)) {
          throw new Error('رصيد المحفظة غير كافٍ لسداد المورد.');
        }
        await tx.update(wallets).set({ balance: subMoney(w.balance, amtStr) }).where(eq(wallets.id, w.id));
        await tx.insert(walletTransactions).values({
          walletId: w.id,
          branchId: parsed.data.branchId,
          type: 'transfer_out',
          amount: amtStr,
          feeAmount: '0.00',
          refNo: `SUP-${pay.id}`,
          userId: user.id,
        });
      }

      await writeAuditLog(tx, {
        userId: user.id,
        action: 'supplier_payment.create',
        tableName: 'supplier_payments',
        recordId: pay.id,
        after: pay,
      });
      return pay;
    });
    res.status(201).json(out);
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

// ============================================================
// PURCHASES & PARTIAL/FULL GOODS RECEIPTS
// ============================================================
purchasesAndPartnersRouter.get('/purchases', requireAuth, async (req: ErpRequest, res) => {
  const branchParam = resolveAllowedBranchId(req.authUser!, req.query.branchId as string | undefined);
  const rows = await db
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
      userName: users.name,
      createdAt: purchases.createdAt,
    })
    .from(purchases)
    .innerJoin(suppliers, eq(purchases.supplierId, suppliers.id))
    .innerJoin(branches, eq(purchases.branchId, branches.id))
    .innerJoin(users, eq(purchases.userId, users.id))
    .where(branchParam ? eq(purchases.branchId, branchParam) : undefined)
    .orderBy(desc(purchases.createdAt))
    .limit(120);
  res.json(rows);
});

purchasesAndPartnersRouter.post('/purchases', requireAuth, requireAdmin, async (req: ErpRequest, res) => {
  try {
    const schema = z.object({
      supplierId: z.coerce.number().int().positive(),
      branchId: z.coerce.number().int().positive(),
      supplierInvoiceRef: z.string().optional(),
      paymentType: z.enum(['cash', 'supplier_account']),
      receiveNow: z.boolean().default(true),
      notes: z.string().optional(),
      items: z
        .array(
          z.object({
            productId: z.coerce.number().int().positive(),
            qty: z.coerce.number().positive(),
            unitCost: z.coerce.number().min(0),
            serials: z.array(z.object({ serialNumber: z.string().min(2), imei: z.string().optional() })).optional(),
          }),
        )
        .min(1),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'بيانات فاتورة الشراء غير صالحة.' });
      return;
    }

    const user = req.authUser!;
    const out = await db.transaction(async (tx) => {
      const purchaseNo = await nextDocumentNo(tx, parsed.data.branchId, 'purchase', 'PO');
      let total = '0.00';
      for (const item of parsed.data.items) {
        total = addMoney(total, mulMoneyQty(item.unitCost, item.qty));
      }

      const [po] = await tx
        .insert(purchases)
        .values({
          purchaseNo,
          supplierId: parsed.data.supplierId,
          branchId: parsed.data.branchId,
          supplierInvoiceRef: parsed.data.supplierInvoiceRef ?? null,
          paymentType: parsed.data.paymentType,
          receiveStatus: parsed.data.receiveNow ? 'completed' : 'pending',
          total,
          paidAmount: parsed.data.paymentType === 'cash' ? total : '0.00',
          status: 'completed',
          userId: user.id,
          notes: parsed.data.notes ?? null,
        })
        .returning();

      let grn = null;
      if (parsed.data.receiveNow) {
        const receiptNo = await nextDocumentNo(tx, parsed.data.branchId, 'goods_receipt', 'GRN');
        [grn] = await tx
          .insert(goodsReceipts)
          .values({
            receiptNo,
            purchaseId: po.id,
            branchId: parsed.data.branchId,
            receivedBy: user.id,
            notes: `استلام كامل لفاتورة ${purchaseNo}`,
          })
          .returning();
      }

      for (const item of parsed.data.items) {
        const [prod] = await tx.select().from(products).where(eq(products.id, item.productId)).limit(1);
        if (!prod) throw new Error('الصنف غير موجود.');
        const costStr = item.unitCost.toFixed(2);
        const qtyStr = item.qty.toFixed(2);

        if (prod.trackingType === 'serialized') {
          const serialList = item.serials ?? [];
          if (parsed.data.receiveNow && serialList.length !== Math.trunc(item.qty)) {
            throw new Error(`يجب إدخال ${item.qty} سيريال للصنف ${prod.nameAr}.`);
          }
          for (const s of serialList) {
            const [su] = await tx
              .insert(serialUnits)
              .values({
                productId: prod.id,
                serialNumber: s.serialNumber.trim(),
                imei: s.imei?.trim() || null,
                branchId: parsed.data.branchId,
                status: 'in_stock',
                supplierId: parsed.data.supplierId,
                purchaseId: po.id,
                acquisitionType: 'supplier',
                costPrice: costStr,
              })
              .returning();
            const [pi] = await tx
              .insert(purchaseItems)
              .values({
                purchaseId: po.id,
                productId: prod.id,
                serialUnitId: su.id,
                qty: '1.00',
                receivedQty: parsed.data.receiveNow ? '1.00' : '0.00',
                unitCost: costStr,
              })
              .returning();
            if (grn) {
              await tx.insert(goodsReceiptItems).values({
                goodsReceiptId: grn.id,
                purchaseItemId: pi.id,
                productId: prod.id,
                serialUnitId: su.id,
                qtyReceived: '1.00',
              });
              await tx.insert(stockMovements).values({
                productId: prod.id,
                branchId: parsed.data.branchId,
                serialUnitId: su.id,
                qty: '1.00',
                direction: 'in',
                reason: 'purchase',
                refType: 'purchase',
                refId: po.id,
                userId: user.id,
                note: `شراء ${purchaseNo}`,
              });
            }
          }
        } else {
          const [pi] = await tx
            .insert(purchaseItems)
            .values({
              purchaseId: po.id,
              productId: prod.id,
              qty: qtyStr,
              receivedQty: parsed.data.receiveNow ? qtyStr : '0.00',
              unitCost: costStr,
            })
            .returning();

          if (grn) {
            const [lvl] = await tx
              .select()
              .from(stockLevels)
              .where(and(eq(stockLevels.productId, prod.id), eq(stockLevels.branchId, parsed.data.branchId)))
              .limit(1);
            if (lvl) {
              await tx
                .update(stockLevels)
                .set({ qtyOnHand: addMoney(lvl.qtyOnHand, qtyStr), updatedAt: new Date() })
                .where(and(eq(stockLevels.productId, prod.id), eq(stockLevels.branchId, parsed.data.branchId)));
            } else {
              await tx.insert(stockLevels).values({
                productId: prod.id,
                branchId: parsed.data.branchId,
                qtyOnHand: qtyStr,
              });
            }
            await tx.insert(goodsReceiptItems).values({
              goodsReceiptId: grn.id,
              purchaseItemId: pi.id,
              productId: prod.id,
              qtyReceived: qtyStr,
            });
            await tx.insert(stockMovements).values({
              productId: prod.id,
              branchId: parsed.data.branchId,
              qty: qtyStr,
              direction: 'in',
              reason: 'purchase',
              refType: 'purchase',
              refId: po.id,
              userId: user.id,
              note: `شراء ${purchaseNo}`,
            });
          }
        }
      }

      if (parsed.data.paymentType === 'cash') {
        const [cashDrawer] = await tx
          .select()
          .from(drawers)
          .where(and(eq(drawers.branchId, parsed.data.branchId), eq(drawers.type, 'cash')))
          .limit(1);
        await tx.insert(supplierPayments).values({
          supplierId: parsed.data.supplierId,
          purchaseId: po.id,
          amount: total,
          method: 'cash',
          drawerId: cashDrawer?.id ?? null,
          userId: user.id,
          note: `دفع كاش فاتورة شراء ${purchaseNo}`,
        });
        if (cashDrawer) {
          await tx.insert(cashMovements).values({
            drawerId: cashDrawer.id,
            branchId: parsed.data.branchId,
            direction: 'out',
            amount: total,
            refType: 'purchase',
            refId: po.id,
            userId: user.id,
            note: `فاتورة شراء ${purchaseNo}`,
          });
        }
      }

      await writeAuditLog(tx, {
        userId: user.id,
        action: 'purchase.create',
        tableName: 'purchases',
        recordId: po.id,
        after: po,
      });
      return po;
    });

    res.status(201).json(out);
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

// ============================================================
// USED DEVICE ACQUISITION FROM CUSTOMER (R-5.5)
// ============================================================
purchasesAndPartnersRouter.post('/customer-acquisitions', requireAuth, requireAdmin, async (req: ErpRequest, res) => {
  try {
    const schema = z.object({
      customerId: z.coerce.number().int().positive(),
      productId: z.coerce.number().int().positive(),
      branchId: z.coerce.number().int().positive(),
      serialNumber: z.string().min(2),
      imei: z.string().optional(),
      cost: z.coerce.number().positive(),
      paymentMethod: z.enum(['cash', 'wallet', 'transfer']).default('cash'),
      walletId: z.coerce.number().int().positive().nullable().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'بيانات شراء الجهاز المستعمل غير مكتملة.' });
      return;
    }

    const user = req.authUser!;
    const out = await db.transaction(async (tx) => {
      const costStr = parsed.data.cost.toFixed(2);
      const [su] = await tx
        .insert(serialUnits)
        .values({
          productId: parsed.data.productId,
          serialNumber: parsed.data.serialNumber.trim(),
          imei: parsed.data.imei?.trim() || null,
          branchId: parsed.data.branchId,
          status: 'in_stock',
          acquisitionType: 'customer',
          acquiredFromCustomerId: parsed.data.customerId,
          costPrice: costStr,
        })
        .returning();

      const [acq] = await tx
        .insert(customerAcquisitions)
        .values({
          customerId: parsed.data.customerId,
          productId: parsed.data.productId,
          serialUnitId: su.id,
          cost: costStr,
          paidAmount: costStr,
          paymentMethod: parsed.data.paymentMethod,
          branchId: parsed.data.branchId,
          userId: user.id,
        })
        .returning();

      await tx.insert(stockMovements).values({
        productId: parsed.data.productId,
        branchId: parsed.data.branchId,
        serialUnitId: su.id,
        qty: '1.00',
        direction: 'in',
        reason: 'purchase',
        refType: 'customer_acquisition',
        refId: acq.id,
        userId: user.id,
        note: `شراء مستعمل من عميل`,
      });

      if (parsed.data.paymentMethod === 'cash') {
        const [cashDrawer] = await tx
          .select()
          .from(drawers)
          .where(and(eq(drawers.branchId, parsed.data.branchId), eq(drawers.type, 'cash')))
          .limit(1);
        if (cashDrawer) {
          await tx.insert(cashMovements).values({
            drawerId: cashDrawer.id,
            branchId: parsed.data.branchId,
            direction: 'out',
            amount: costStr,
            refType: 'customer_acquisition',
            refId: acq.id,
            userId: user.id,
            note: `شراء جهاز مستعمل من عميل`,
          });
        }
      }

      await writeAuditLog(tx, {
        userId: user.id,
        action: 'customer_acquisition.create',
        tableName: 'customer_acquisitions',
        recordId: acq.id,
        after: acq,
      });
      return { acquisition: acq, serialUnit: su };
    });

    res.status(201).json(out);
  } catch (err) {
    try {
      sanitizeDbError(err, 'POST /customer-acquisitions');
    } catch (clean) {
      res.status(400).json({ error: (clean as Error).message });
    }
  }
});

// ============================================================
// CUSTOMERS & FULL PROFILE (Module 11)
// ============================================================
purchasesAndPartnersRouter.get('/customers', requireAuth, async (req, res) => {
  const q = String(req.query.q ?? '').trim();
  const rows = await db
    .select()
    .from(customers)
    .where(q ? or(ilike(customers.name, `%${q}%`), ilike(customers.phone, `%${q}%`)) : undefined)
    .orderBy(asc(customers.id))
    .limit(200);

  const recRows = await db
    .select({
      customerId: receivables.customerId,
      remaining: sql<string>`COALESCE(SUM(CASE WHEN ${receivables.status} <> 'paid' THEN ${receivables.remainingAmount} ELSE 0 END), 0.00)`,
    })
    .from(receivables)
    .groupBy(receivables.customerId);
  const recMap = new Map(recRows.map((r) => [r.customerId, r.remaining]));

  res.json(rows.map((c) => ({ ...c, totalRemaining: recMap.get(c.id) ?? '0.00' })));
});

purchasesAndPartnersRouter.post('/customers', requireAuth, async (req: ErpRequest, res) => {
  try {
    const schema = z.object({
      name: z.string().min(2).max(160),
      phone: z.string().min(8).max(20),
      nationalId: z.string().optional(),
      address: z.string().optional(),
      notes: z.string().optional(),
      creditLimit: z.coerce.number().min(0).default(0),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'بيانات العميل غير مكتملة (الاسم ورقم الموبايل مطلوبان).' });
      return;
    }
    const [created] = await db
      .insert(customers)
      .values({
        name: parsed.data.name.trim(),
        phone: parsed.data.phone.trim(),
        nationalId: parsed.data.nationalId ?? null,
        address: parsed.data.address ?? null,
        notes: parsed.data.notes ?? null,
        creditLimit: parsed.data.creditLimit.toFixed(2),
      })
      .returning();
    res.status(201).json(created);
  } catch (err) {
    try {
      sanitizeDbError(err, 'POST /customers');
    } catch (clean) {
      res.status(400).json({ error: (clean as Error).message });
    }
  }
});

purchasesAndPartnersRouter.get('/customers/:id/profile', requireAuth, async (req, res) => {
  const id = Number(req.params.id);
  const [customer] = await db.select().from(customers).where(eq(customers.id, id)).limit(1);
  if (!customer) {
    res.status(404).json({ error: 'العميل غير موجود.' });
    return;
  }
  const customerSales = await db.select().from(sales).where(eq(sales.customerId, id)).orderBy(desc(sales.createdAt));
  const customerRepairs = await db.select().from(repairOrders).where(eq(repairOrders.customerId, id)).orderBy(desc(repairOrders.createdAt));
  const customerReceivables = await db.select().from(receivables).where(eq(receivables.customerId, id)).orderBy(desc(receivables.createdAt));
  const customerPayments = await db.select().from(receivablePayments).where(eq(receivablePayments.customerId, id)).orderBy(desc(receivablePayments.createdAt));
  const boughtDevices = await db.select().from(serialUnits).where(eq(serialUnits.customerId, id));
  const soldToStore = await db.select().from(customerAcquisitions).where(eq(customerAcquisitions.customerId, id));
  const contracts = await db.select().from(installmentContracts).where(eq(installmentContracts.customerId, id)).orderBy(desc(installmentContracts.createdAt));

  res.json({
    customer,
    sales: customerSales,
    repairs: customerRepairs,
    receivables: customerReceivables,
    payments: customerPayments,
    boughtDevices,
    soldToStore,
    installmentContracts: contracts,
  });
});

// ============================================================
// DEFERRED SALES & RECEIVABLES (Module 6)
// ============================================================
purchasesAndPartnersRouter.get('/receivables', requireAuth, async (req: ErpRequest, res) => {
  const branchParam = resolveAllowedBranchId(req.authUser!, req.query.branchId as string | undefined);
  const rows = await db
    .select({
      id: receivables.id,
      customerId: receivables.customerId,
      customerName: customers.name,
      customerPhone: customers.phone,
      creditLimit: customers.creditLimit,
      saleId: receivables.saleId,
      invoiceNo: sales.invoiceNo,
      branchId: receivables.branchId,
      branchName: branches.nameAr,
      originalAmount: receivables.originalAmount,
      paidAmount: receivables.paidAmount,
      remainingAmount: receivables.remainingAmount,
      status: receivables.status,
      dueDate: receivables.dueDate,
      createdAt: receivables.createdAt,
    })
    .from(receivables)
    .innerJoin(customers, eq(receivables.customerId, customers.id))
    .innerJoin(sales, eq(receivables.saleId, sales.id))
    .innerJoin(branches, eq(receivables.branchId, branches.id))
    .where(branchParam ? eq(receivables.branchId, branchParam) : undefined)
    .orderBy(asc(receivables.createdAt));

  const now = Date.now();
  const aging = { d0_30: '0.00', d31_60: '0.00', d61_90: '0.00', d90_plus: '0.00' };
  const enriched = rows.map((r) => {
    const days = Math.max(0, Math.floor((now - new Date(r.createdAt).getTime()) / 86400_000));
    if (r.status !== 'paid') {
      if (days <= 30) aging.d0_30 = addMoney(aging.d0_30, r.remainingAmount);
      else if (days <= 60) aging.d31_60 = addMoney(aging.d31_60, r.remainingAmount);
      else if (days <= 90) aging.d61_90 = addMoney(aging.d61_90, r.remainingAmount);
      else aging.d90_plus = addMoney(aging.d90_plus, r.remainingAmount);
    }
    return { ...r, daysOpen: days };
  });

  res.json({ receivables: enriched, aging });
});

purchasesAndPartnersRouter.post('/receivables/:id/collect', requireAuth, async (req: ErpRequest, res) => {
  try {
    const id = Number(req.params.id);
    const schema = z.object({
      amount: z.coerce.number().positive(),
      method: z.enum(['cash', 'wallet', 'transfer']),
      walletId: z.coerce.number().int().positive().nullable().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'بيانات التحصيل غير صالحة.' });
      return;
    }

    const user = req.authUser!;
    const out = await db.transaction(async (tx) => {
      const [rec] = await tx.select().from(receivables).where(eq(receivables.id, id)).limit(1);
      if (!rec || rec.status === 'paid') {
        throw new Error('المستحق غير موجود أو مسدد بالكامل.');
      }
      const amtStr = parsed.data.amount.toFixed(2);
      if (toCents(amtStr) > toCents(rec.remainingAmount)) {
        throw new Error(`المبلغ أكبر من المتبقي (${rec.remainingAmount} ج.م).`);
      }

      const [openShift] = user.employeeId
        ? await tx
            .select()
            .from(shifts)
            .where(and(eq(shifts.employeeId, user.employeeId), eq(shifts.status, 'open')))
            .limit(1)
        : [];
      if (!openShift) {
        throw new Error('يجب فتح وردية قبل تحصيل أي مبلغ أجل.');
      }

      const [cashDrawer] = await tx
        .select()
        .from(drawers)
        .where(and(eq(drawers.branchId, openShift.branchId), eq(drawers.type, 'cash')))
        .limit(1);

      const receiptNo = await nextDocumentNo(tx, openShift.branchId, 'installment_receipt', 'RC');
      const [pay] = await tx
        .insert(receivablePayments)
        .values({
          receivableId: rec.id,
          customerId: rec.customerId,
          amount: amtStr,
          method: parsed.data.method,
          drawerId: parsed.data.method === 'cash' ? cashDrawer?.id ?? null : null,
          walletId: parsed.data.walletId ?? null,
          shiftId: openShift.id,
          userId: user.id,
          receiptNo,
        })
        .returning();

      const newPaid = addMoney(rec.paidAmount, amtStr);
      const newRem = subMoney(rec.originalAmount, newPaid);
      const newStatus = toCents(newRem) <= 0n ? 'paid' : 'partial';

      await tx
        .update(receivables)
        .set({ paidAmount: newPaid, remainingAmount: newRem, status: newStatus })
        .where(eq(receivables.id, rec.id));
      await tx
        .update(sales)
        .set({ paidAmount: addMoney(newPaid, '0.00'), remainingAmount: newRem })
        .where(eq(sales.id, rec.saleId));

      if (parsed.data.method === 'cash' && cashDrawer) {
        await tx.insert(cashMovements).values({
          drawerId: cashDrawer.id,
          branchId: openShift.branchId,
          direction: 'in',
          amount: amtStr,
          refType: 'receivable_payment',
          refId: pay.id,
          userId: user.id,
          shiftId: openShift.id,
          note: `تحصيل أجل إيصال ${receiptNo}`,
        });
      } else if (parsed.data.walletId) {
        const [w] = await tx.select().from(wallets).where(eq(wallets.id, parsed.data.walletId)).limit(1);
        if (w) {
          await tx.update(wallets).set({ balance: addMoney(w.balance, amtStr) }).where(eq(wallets.id, w.id));
          await tx.insert(walletTransactions).values({
            walletId: w.id,
            branchId: openShift.branchId,
            type: 'deposit',
            amount: amtStr,
            feeAmount: '0.00',
            refNo: receiptNo,
            userId: user.id,
            shiftId: openShift.id,
          });
        }
      }

      await writeAuditLog(tx, {
        userId: user.id,
        action: 'receivable.collect',
        tableName: 'receivable_payments',
        recordId: pay.id,
        after: pay,
      });
      return pay;
    });

    res.status(201).json(out);
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});
