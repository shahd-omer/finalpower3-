import { Router } from 'express';
import ExcelJS from 'exceljs';
import { eq, and, desc, asc, sql, gte, lte } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  installmentPlans,
  installmentContracts,
  installmentContractItems,
  installments,
  installmentSettlements,
  installmentFollowups,
  installmentDocuments,
  receivables,
  receivablePayments,
  sales,
  saleItems,
  salePayments,
  products,
  serialUnits,
  stockLevels,
  stockMovements,
  customers,
  branches,
  users,
  drawers,
  cashMovements,
  wallets,
  walletTransactions,
  shifts,
  apiKeys,
  channelOrders,
  taxSettings,
  taxInvoices,
  deliveryCompanies,
  deliveryOrders,
  deliverySettlements,
  syncQueue,
  devices,
} from '../../db/schema.ts';
import {
  requireAuth,
  requireAdmin,
  requirePermission,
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
  getCairoDateString,
  nextDocumentNo,
  writeAuditLog,
  hashToken,
  safeCsvCell,
} from '../utils.ts';
import { calculateInstallmentContract } from '../installmentMath.ts';
import { calculateAuthoritativeProfit } from '../profitService.ts';

export const installmentsAndIntegrationsRouter = Router();

// ============================================================
// INSTALLMENT MODULE (Section 4 — 7 tables)
// ============================================================
installmentsAndIntegrationsRouter.get('/installments/plans', requireAuth, async (_req, res) => {
  res.json(await db.select().from(installmentPlans).orderBy(asc(installmentPlans.durationMonths)));
});

installmentsAndIntegrationsRouter.post('/installments/plans', requireAuth, requirePermission('installment.plan.manage'), async (req, res) => {
  const schema = z.object({
    nameAr: z.string().min(2).max(80),
    durationMonths: z.coerce.number().int().min(1).max(60),
    annualReturnPct: z.coerce.number().min(0).max(200),
    downPaymentMinPct: z.coerce.number().min(0).max(99).default(0),
    graceDays: z.coerce.number().int().min(0).max(30).default(3),
    lateFeeType: z.enum(['none', 'fixed', 'percent']).default('none'),
    lateFeeValue: z.coerce.number().min(0).nullable().optional(),
    guarantorRequired: z.boolean().default(false),
    earlySettleDiscount: z.boolean().default(true),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'بيانات خطة التقسيط غير صالحة.' });
    return;
  }
  const [created] = await db
    .insert(installmentPlans)
    .values({
      nameAr: parsed.data.nameAr.trim(),
      durationMonths: parsed.data.durationMonths,
      annualReturnPct: parsed.data.annualReturnPct.toFixed(2),
      downPaymentMinPct: parsed.data.downPaymentMinPct.toFixed(2),
      graceDays: parsed.data.graceDays,
      lateFeeType: parsed.data.lateFeeType,
      lateFeeValue: parsed.data.lateFeeValue != null ? parsed.data.lateFeeValue.toFixed(2) : null,
      guarantorRequired: parsed.data.guarantorRequired,
      earlySettleDiscount: parsed.data.earlySettleDiscount,
    })
    .returning();
  res.status(201).json(created);
});

// Pure calculator preview endpoint
installmentsAndIntegrationsRouter.post('/installments/calculate', requireAuth, (req, res) => {
  try {
    const schema = z.object({
      cashPrice: z.coerce.number().positive(),
      downPayment: z.coerce.number().min(0),
      annualReturnPct: z.coerce.number().min(0),
      durationMonths: z.coerce.number().int().min(1).max(60),
      firstDueDate: z.string(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'يرجى إدخال بيانات الحساب بشكل صحيح.' });
      return;
    }
    const calc = calculateInstallmentContract(parsed.data);
    // Explicitly distinguish downPayment, financedAmount, totalInstallmentAmount (totalSalePrice), and totalCustomerPayment
    const totalCustomerPayment = addMoney(calc.downPayment, calc.totalSalePrice);
    res.json({
      ...calc,
      totalInstallmentAmount: calc.totalSalePrice,
      totalCustomerPayment,
    });
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

installmentsAndIntegrationsRouter.get('/installments/contracts', requireAuth, requirePermission('installment.view'), async (req: ErpRequest, res) => {
  const branchParam = resolveAllowedBranchId(req.authUser!, req.query.branchId as string | undefined);
  const rows = await db
    .select({
      id: installmentContracts.id,
      contractNo: installmentContracts.contractNo,
      branchId: installmentContracts.branchId,
      branchName: branches.nameAr,
      customerId: installmentContracts.customerId,
      customerName: customers.name,
      customerPhone: customers.phone,
      customerNationalId: customers.nationalId,
      contractDate: installmentContracts.contractDate,
      cashPrice: installmentContracts.cashPrice,
      downPayment: installmentContracts.downPayment,
      financedAmount: installmentContracts.financedAmount,
      annualReturnPct: installmentContracts.annualReturnPct,
      totalReturnAmount: installmentContracts.totalReturnAmount,
      totalSalePrice: installmentContracts.totalSalePrice,
      durationMonths: installmentContracts.durationMonths,
      installmentCount: installmentContracts.installmentCount,
      installmentAmount: installmentContracts.installmentAmount,
      firstDueDate: installmentContracts.firstDueDate,
      graceDays: installmentContracts.graceDays,
      lateFeeType: installmentContracts.lateFeeType,
      status: installmentContracts.status,
      version: installmentContracts.version,
      guarantorName: installmentContracts.guarantorName,
      guarantorPhone: installmentContracts.guarantorPhone,
      receivableId: installmentContracts.receivableId,
      createdAt: installmentContracts.createdAt,
    })
    .from(installmentContracts)
    .innerJoin(branches, eq(installmentContracts.branchId, branches.id))
    .innerJoin(customers, eq(installmentContracts.customerId, customers.id))
    .where(branchParam ? eq(installmentContracts.branchId, branchParam) : undefined)
    .orderBy(desc(installmentContracts.createdAt));

  res.json(
    rows.map((r) => ({
      ...r,
      totalInstallmentAmount: r.totalSalePrice,
      totalCustomerPayment: addMoney(r.downPayment, r.totalSalePrice),
    })),
  );
});

installmentsAndIntegrationsRouter.get('/installments/contracts/:id', requireAuth, requirePermission('installment.view'), async (req, res) => {
  const id = Number(req.params.id);
  const [contract] = await db
    .select({
      id: installmentContracts.id,
      contractNo: installmentContracts.contractNo,
      branchId: installmentContracts.branchId,
      branchName: branches.nameAr,
      branchAddress: branches.address,
      customerId: installmentContracts.customerId,
      customerName: customers.name,
      customerPhone: customers.phone,
      customerNationalId: customers.nationalId,
      customerAddress: customers.address,
      saleId: installmentContracts.saleId,
      receivableId: installmentContracts.receivableId,
      contractDate: installmentContracts.contractDate,
      cashPrice: installmentContracts.cashPrice,
      downPayment: installmentContracts.downPayment,
      financedAmount: installmentContracts.financedAmount,
      annualReturnPct: installmentContracts.annualReturnPct,
      totalReturnAmount: installmentContracts.totalReturnAmount,
      totalSalePrice: installmentContracts.totalSalePrice,
      durationMonths: installmentContracts.durationMonths,
      installmentCount: installmentContracts.installmentCount,
      installmentAmount: installmentContracts.installmentAmount,
      firstDueDate: installmentContracts.firstDueDate,
      graceDays: installmentContracts.graceDays,
      lateFeeType: installmentContracts.lateFeeType,
      lateFeeValue: installmentContracts.lateFeeValue,
      financedBy: installmentContracts.financedBy,
      guarantorName: installmentContracts.guarantorName,
      guarantorPhone: installmentContracts.guarantorPhone,
      guarantorNationalId: installmentContracts.guarantorNationalId,
      status: installmentContracts.status,
      version: installmentContracts.version,
      createdAt: installmentContracts.createdAt,
    })
    .from(installmentContracts)
    .innerJoin(branches, eq(installmentContracts.branchId, branches.id))
    .innerJoin(customers, eq(installmentContracts.customerId, customers.id))
    .where(eq(installmentContracts.id, id))
    .limit(1);

  if (!contract) {
    res.status(404).json({ error: 'عقد التقسيط غير موجود.' });
    return;
  }

  const items = await db
    .select({
      id: installmentContractItems.id,
      description: installmentContractItems.description,
      cashPrice: installmentContractItems.cashPrice,
      warrantyMonths: installmentContractItems.warrantyMonths,
      serialNumber: serialUnits.serialNumber,
      imei: serialUnits.imei,
    })
    .from(installmentContractItems)
    .leftJoin(serialUnits, eq(installmentContractItems.serialUnitId, serialUnits.id))
    .where(eq(installmentContractItems.contractId, id));

  const schedule = await db
    .select()
    .from(installments)
    .where(and(eq(installments.contractId, id), eq(installments.version, contract.version)))
    .orderBy(asc(installments.seq));

  const followups = await db
    .select()
    .from(installmentFollowups)
    .where(eq(installmentFollowups.contractId, id))
    .orderBy(desc(installmentFollowups.at));

  const settlements = await db
    .select()
    .from(installmentSettlements)
    .where(eq(installmentSettlements.contractId, id))
    .orderBy(desc(installmentSettlements.createdAt));

  const docs = await db
    .select()
    .from(installmentDocuments)
    .where(eq(installmentDocuments.contractId, id));

  const receipts = await db
    .select()
    .from(receivablePayments)
    .where(eq(receivablePayments.receivableId, contract.receivableId))
    .orderBy(desc(receivablePayments.createdAt));

  res.json({
    contract: {
      ...contract,
      totalInstallmentAmount: contract.totalSalePrice,
      totalCustomerPayment: addMoney(contract.downPayment, contract.totalSalePrice),
    },
    items,
    schedule,
    followups,
    settlements,
    documents: docs,
    receipts,
  });
});

installmentsAndIntegrationsRouter.post('/installments/contracts', requireAuth, requirePermission('installment.contract.create'), async (req: ErpRequest, res) => {
  try {
    const schema = z.object({
      branchId: z.coerce.number().int().positive(),
      customerId: z.coerce.number().int().positive(),
      planId: z.coerce.number().int().positive(),
      productId: z.coerce.number().int().positive(),
      serialUnitId: z.coerce.number().int().positive().nullable().optional(),
      cashPrice: z.coerce.number().positive(),
      downPayment: z.coerce.number().min(0),
      annualReturnPct: z.coerce.number().min(0).optional(),
      durationMonths: z.coerce.number().int().min(1).max(60).optional(),
      firstDueDate: z.string(),
      guarantorName: z.string().optional(),
      guarantorPhone: z.string().optional(),
      guarantorNationalId: z.string().optional(),
      activateNow: z.boolean().default(true),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'بيانات عقد التقسيط غير مكتملة.' });
      return;
    }

    const user = req.authUser!;
    const d = parsed.data;
    const out = await db.transaction(async (tx) => {
      const [plan] = await tx.select().from(installmentPlans).where(eq(installmentPlans.id, d.planId)).limit(1);
      if (!plan) throw new Error('خطة التقسيط غير موجودة.');
      if (plan.guarantorRequired && (!d.guarantorName?.trim() || !d.guarantorPhone?.trim())) {
        throw new Error('هذه الخطة تتطلب إدخال بيانات الضامن (الاسم ورقم الموبايل).');
      }

      const [openShift] = user.employeeId
        ? await tx
            .select()
            .from(shifts)
            .where(and(eq(shifts.employeeId, user.employeeId), eq(shifts.status, 'open')))
            .limit(1)
        : [];
      if (!openShift) throw new Error('يجب فتح وردية قبل إنشاء عقد تقسيط وتحصيل المقدم.');

      const [prod] = await tx.select().from(products).where(eq(products.id, d.productId)).limit(1);
      if (!prod) throw new Error('الصنف غير موجود.');

      const calc = calculateInstallmentContract({
        cashPrice: d.cashPrice,
        downPayment: d.downPayment,
        annualReturnPct: d.annualReturnPct ?? Number(plan.annualReturnPct),
        durationMonths: d.durationMonths ?? plan.durationMonths,
        firstDueDate: d.firstDueDate,
      });

      const totalCustomerPayment = addMoney(calc.downPayment, calc.totalSalePrice);
      const invoiceNo = await nextDocumentNo(tx, d.branchId, 'sale', 'INV');
      const contractNo = await nextDocumentNo(tx, d.branchId, 'installment_contract', 'IN');

      // 1. Create underlying deferred sale
      const [sale] = await tx
        .insert(sales)
        .values({
          invoiceNo,
          branchId: d.branchId,
          shiftId: openShift.id,
          cashierId: user.id,
          customerId: d.customerId,
          paymentType: toCents(calc.downPayment) > 0n ? 'mixed' : 'deferred',
          subtotal: totalCustomerPayment,
          discountTotal: '0.00',
          vatAmount: '0.00',
          total: totalCustomerPayment,
          paidAmount: calc.downPayment,
          remainingAmount: calc.totalSalePrice,
          status: 'completed',
          source: 'store',
        })
        .returning();

      let costAtSale = prod.costPrice;
      if (prod.trackingType === 'serialized') {
        if (!d.serialUnitId) throw new Error('يجب اختيار وحدة مسلسلة لعقد التقسيط.');
        const [su] = await tx.select().from(serialUnits).where(eq(serialUnits.id, d.serialUnitId)).limit(1);
        if (!su || su.status !== 'in_stock') throw new Error('الوحدة المسلسلة غير متاحة.');
        costAtSale = su.costPrice;
        await tx
          .update(serialUnits)
          .set({ status: 'sold', soldAt: new Date(), soldInvoiceId: sale.id, customerId: d.customerId })
          .where(eq(serialUnits.id, su.id));
      } else {
        const [lvl] = await tx.select().from(stockLevels).where(and(eq(stockLevels.productId, prod.id), eq(stockLevels.branchId, d.branchId))).limit(1);
        if (!lvl || toCents(lvl.qtyOnHand) < 100n) throw new Error('الرصيد غير كافٍ.');
        await tx.update(stockLevels).set({ qtyOnHand: subMoney(lvl.qtyOnHand, '1.00') }).where(and(eq(stockLevels.productId, prod.id), eq(stockLevels.branchId, d.branchId)));
      }

      const [sItem] = await tx
        .insert(saleItems)
        .values({
          saleId: sale.id,
          productId: prod.id,
          serialUnitId: d.serialUnitId ?? null,
          qty: '1.00',
          unitPrice: totalCustomerPayment,
          discount: '0.00',
          lineTotal: totalCustomerPayment,
          warrantyMonths: prod.warrantyMonths,
          costAtSale,
        })
        .returning();

      await tx.insert(stockMovements).values({
        productId: prod.id,
        branchId: d.branchId,
        serialUnitId: d.serialUnitId ?? null,
        qty: '1.00',
        direction: 'out',
        reason: 'sale',
        refType: 'installment_contract',
        refId: sale.id,
        userId: user.id,
        note: `عقد تقسيط ${contractNo}`,
      });

      const [cashDrawer] = await tx.select().from(drawers).where(and(eq(drawers.branchId, d.branchId), eq(drawers.type, 'cash'))).limit(1);
      if (toCents(calc.downPayment) > 0n) {
        await tx.insert(salePayments).values({
          saleId: sale.id,
          method: 'cash',
          amount: calc.downPayment,
          drawerId: cashDrawer?.id ?? null,
        });
        if (cashDrawer) {
          await tx.insert(cashMovements).values({
            drawerId: cashDrawer.id,
            branchId: d.branchId,
            direction: 'in',
            amount: calc.downPayment,
            refType: 'installment_downpayment',
            refId: sale.id,
            userId: user.id,
            shiftId: openShift.id,
            note: `مقدم عقد تقسيط ${contractNo}`,
          });
        }
      }
      await tx.insert(salePayments).values({ saleId: sale.id, method: 'deferred', amount: calc.totalSalePrice });

      // 2. Create receivable row
      const lastDue = calc.schedule[calc.schedule.length - 1]?.dueDate ?? d.firstDueDate;
      const [rec] = await tx
        .insert(receivables)
        .values({
          customerId: d.customerId,
          saleId: sale.id,
          branchId: d.branchId,
          originalAmount: calc.totalSalePrice,
          paidAmount: '0.00',
          remainingAmount: calc.totalSalePrice,
          status: 'unpaid',
          dueDate: lastDue,
        })
        .returning();

      // 3. Create installment_contract
      const dueDay = Math.min(28, Math.max(1, Number(d.firstDueDate.split('-')[2] ?? 1)));
      const [contract] = await tx
        .insert(installmentContracts)
        .values({
          contractNo,
          branchId: d.branchId,
          customerId: d.customerId,
          saleId: sale.id,
          receivableId: rec.id,
          planId: plan.id,
          contractDate: getCairoDateString(),
          cashPrice: calc.cashPrice,
          downPayment: calc.downPayment,
          financedAmount: calc.financedAmount,
          annualReturnPct: calc.annualReturnPct,
          totalReturnAmount: calc.totalReturnAmount,
          totalSalePrice: calc.totalSalePrice,
          durationMonths: calc.durationMonths,
          installmentCount: calc.installmentCount,
          installmentAmount: calc.installmentAmount,
          firstDueDate: d.firstDueDate,
          dueDay,
          graceDays: plan.graceDays,
          lateFeeType: plan.lateFeeType,
          lateFeeValue: plan.lateFeeValue,
          guarantorName: d.guarantorName ?? null,
          guarantorPhone: d.guarantorPhone ?? null,
          guarantorNationalId: d.guarantorNationalId ?? null,
          status: d.activateNow ? 'active' : 'draft',
          version: 1,
          signedAt: d.activateNow ? new Date() : null,
          approvedBy: d.activateNow && user.roleKey === 'admin' ? user.id : null,
          createdBy: user.id,
        })
        .returning();

      await tx.insert(installmentContractItems).values({
        contractId: contract.id,
        saleItemId: sItem.id,
        productId: prod.id,
        serialUnitId: d.serialUnitId ?? null,
        description: prod.nameAr,
        cashPrice: calc.cashPrice,
        warrantyMonths: prod.warrantyMonths,
      });

      // 4. Create exact schedule rows
      await tx.insert(installments).values(
        calc.schedule.map((s) => ({
          contractId: contract.id,
          version: 1,
          seq: s.seq,
          dueDate: s.dueDate,
          amount: s.amount,
          paidAmount: '0.00',
          lateFeeAmount: '0.00',
          status: 'due' as const,
        })),
      );

      await writeAuditLog(tx, {
        userId: user.id,
        action: 'installment.contract.create',
        tableName: 'installment_contracts',
        recordId: contract.id,
        after: contract,
      });
      return contract;
    });

    res.status(201).json(out);
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

installmentsAndIntegrationsRouter.post('/installments/:installmentId/collect', requireAuth, requirePermission('installment.collect'), async (req: ErpRequest, res) => {
  try {
    const instId = Number(req.params.installmentId);
    const schema = z.object({
      amount: z.coerce.number().positive(),
      lateFeeAmount: z.coerce.number().min(0).default(0),
      method: z.enum(['cash', 'wallet', 'transfer']).default('cash'),
      walletId: z.coerce.number().int().positive().nullable().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'بيانات تحصيل القسط غير صالحة.' });
      return;
    }

    const user = req.authUser!;
    const out = await db.transaction(async (tx) => {
      const [inst] = await tx.select().from(installments).where(eq(installments.id, instId)).limit(1);
      if (!inst || inst.status === 'paid' || inst.status === 'cancelled') {
        throw new Error('القسط غير موجود أو مسدد مسبقاً.');
      }
      const [contract] = await tx.select().from(installmentContracts).where(eq(installmentContracts.id, inst.contractId)).limit(1);
      const [openShift] = user.employeeId
        ? await tx.select().from(shifts).where(and(eq(shifts.employeeId, user.employeeId), eq(shifts.status, 'open'))).limit(1)
        : [];
      if (!openShift) throw new Error('يجب فتح وردية قبل تحصيل أي قسط.');

      const amtStr = parsed.data.amount.toFixed(2);
      const feeStr = parsed.data.lateFeeAmount.toFixed(2);
      const remOnInst = subMoney(inst.amount, inst.paidAmount);
      if (toCents(amtStr) > toCents(remOnInst)) {
        throw new Error(`المبلغ أكبر من المتبقي على هذا القسط (${remOnInst} ج.م).`);
      }

      const [cashDrawer] = await tx
        .select()
        .from(drawers)
        .where(and(eq(drawers.branchId, openShift.branchId), eq(drawers.type, 'cash')))
        .limit(1);

      const receiptNo = await nextDocumentNo(tx, openShift.branchId, 'installment_receipt', 'IR');
      const [pay] = await tx
        .insert(receivablePayments)
        .values({
          receivableId: contract.receivableId,
          customerId: contract.customerId,
          amount: amtStr,
          method: parsed.data.method,
          drawerId: parsed.data.method === 'cash' ? cashDrawer?.id ?? null : null,
          walletId: parsed.data.walletId ?? null,
          shiftId: openShift.id,
          userId: user.id,
          installmentId: inst.id,
          receiptNo,
          lateFeeAmount: feeStr,
        })
        .returning();

      const newInstPaid = addMoney(inst.paidAmount, amtStr);
      const newInstStatus = toCents(newInstPaid) >= toCents(inst.amount) ? 'paid' : 'partial';
      await tx
        .update(installments)
        .set({
          paidAmount: newInstPaid,
          lateFeeAmount: addMoney(inst.lateFeeAmount, feeStr),
          status: newInstStatus,
          paidAt: newInstStatus === 'paid' ? new Date() : null,
        })
        .where(eq(installments.id, inst.id));

      const [rec] = await tx.select().from(receivables).where(eq(receivables.id, contract.receivableId)).limit(1);
      const recPaid = addMoney(rec.paidAmount, amtStr);
      const recRem = subMoney(rec.originalAmount, recPaid);
      await tx
        .update(receivables)
        .set({ paidAmount: recPaid, remainingAmount: recRem, status: toCents(recRem) <= 0n ? 'paid' : 'partial' })
        .where(eq(receivables.id, rec.id));

      if (toCents(recRem) <= 0n) {
        await tx.update(installmentContracts).set({ status: 'settled' }).where(eq(installmentContracts.id, contract.id));
      }

      if (parsed.data.method === 'cash' && cashDrawer) {
        await tx.insert(cashMovements).values({
          drawerId: cashDrawer.id,
          branchId: openShift.branchId,
          direction: 'in',
          amount: addMoney(amtStr, feeStr),
          refType: 'installment_payment',
          refId: pay.id,
          userId: user.id,
          shiftId: openShift.id,
          note: `تحصيل قسط #${inst.seq} عقد ${contract.contractNo} إيصال ${receiptNo}`,
        });
      }

      await writeAuditLog(tx, {
        userId: user.id,
        action: 'installment.collect',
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

installmentsAndIntegrationsRouter.post('/installments/contracts/:id/followups', requireAuth, async (req: ErpRequest, res) => {
  const contractId = Number(req.params.id);
  const schema = z.object({
    type: z.enum(['call', 'whatsapp', 'sms', 'visit', 'notice', 'legal', 'note']),
    result: z.string().min(2),
    promiseDate: z.string().nullable().optional(),
    nextActionDate: z.string().nullable().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'بيانات المتابعة غير مكتملة.' });
    return;
  }
  const [created] = await db
    .insert(installmentFollowups)
    .values({
      contractId,
      type: parsed.data.type,
      auto: false,
      byUserId: req.authUser!.id,
      result: parsed.data.result,
      promiseDate: parsed.data.promiseDate || null,
      nextActionDate: parsed.data.nextActionDate || null,
    })
    .returning();
  res.status(201).json(created);
});

installmentsAndIntegrationsRouter.get('/installments/overdue', requireAuth, requirePermission('installment.view'), async (req: ErpRequest, res) => {
  const today = getCairoDateString();
  const branchParam = resolveAllowedBranchId(req.authUser!, req.query.branchId as string | undefined);
  const rows = await db
    .select({
      installmentId: installments.id,
      contractId: installmentContracts.id,
      contractNo: installmentContracts.contractNo,
      branchName: branches.nameAr,
      customerName: customers.name,
      customerPhone: customers.phone,
      seq: installments.seq,
      dueDate: installments.dueDate,
      amount: installments.amount,
      paidAmount: installments.paidAmount,
      graceDays: installmentContracts.graceDays,
      status: installments.status,
    })
    .from(installments)
    .innerJoin(installmentContracts, eq(installments.contractId, installmentContracts.id))
    .innerJoin(branches, eq(installmentContracts.branchId, branches.id))
    .innerJoin(customers, eq(installmentContracts.customerId, customers.id))
    .where(
      and(
        sql`${installments.status} IN ('due', 'partial', 'overdue')`,
        lte(installments.dueDate, today),
        branchParam ? eq(installmentContracts.branchId, branchParam) : undefined,
      ),
    )
    .orderBy(asc(installments.dueDate));

  const nowMs = new Date(`${today}T00:00:00Z`).getTime();
  const buckets = { d1_15: '0.00', d16_30: '0.00', d31_60: '0.00', d60_plus: '0.00' };
  const out = rows.map((r) => {
    const dueMs = new Date(`${r.dueDate}T00:00:00Z`).getTime();
    const daysLate = Math.max(0, Math.floor((nowMs - dueMs) / 86400_000));
    const rem = subMoney(r.amount, r.paidAmount);
    if (daysLate > 0 && daysLate <= 15) buckets.d1_15 = addMoney(buckets.d1_15, rem);
    else if (daysLate <= 30) buckets.d16_30 = addMoney(buckets.d16_30, rem);
    else if (daysLate <= 60) buckets.d31_60 = addMoney(buckets.d31_60, rem);
    else if (daysLate > 60) buckets.d60_plus = addMoney(buckets.d60_plus, rem);
    return { ...r, daysLate, remaining: rem };
  });
  res.json({ items: out, buckets });
});

// ============================================================
// REPORTS HUB & EXPORTS (uses single authoritative profit_service!)
// ============================================================
installmentsAndIntegrationsRouter.get('/reports/summary', requireAuth, async (req: ErpRequest, res) => {
  const user = req.authUser!;
  const canViewProfit = hasPerm(user, 'view_profit') || user.roleKey === 'admin';
  const branchParam = resolveAllowedBranchId(user, req.query.branchId as string | undefined);
  const from = req.query.from ? String(req.query.from) : null;
  const to = req.query.to ? String(req.query.to) : null;

  const profit = await calculateAuthoritativeProfit({ branchId: branchParam, from, to });

  const allBranches = await db.select().from(branches).orderBy(asc(branches.id));
  const branchComparison = [];
  if (user.roleKey === 'admin') {
    for (const br of allBranches) {
      const bp = await calculateAuthoritativeProfit({ branchId: br.id, from, to });
      branchComparison.push({ ...bp, branchId: br.id, branchName: br.nameAr });
    }
  }

  const [invAgg] = await db
    .select({
      count: sql<number>`COUNT(*)`,
      cashTotal: sql<string>`COALESCE(SUM(CASE WHEN ${sales.paymentType} = 'cash' THEN ${sales.total} ELSE 0 END), 0.00)`,
      deferredTotal: sql<string>`COALESCE(SUM(${sales.remainingAmount}), 0.00)`,
    })
    .from(sales)
    .where(
      and(
        eq(sales.status, 'completed'),
        branchParam ? eq(sales.branchId, branchParam) : undefined,
        from ? gte(sales.createdAt, new Date(`${from}T00:00:00+02:00`)) : undefined,
        to ? lte(sales.createdAt, new Date(`${to}T23:59:59.999+02:00`)) : undefined,
      ),
    );

  // Employee performance report
  const empPerf = await db
    .select({
      cashierId: sales.cashierId,
      cashierName: users.name,
      invoiceCount: sql<number>`COUNT(*)`,
      salesTotal: sql<string>`COALESCE(SUM(${sales.total}), 0.00)`,
    })
    .from(sales)
    .innerJoin(users, eq(sales.cashierId, users.id))
    .where(and(eq(sales.status, 'completed'), branchParam ? eq(sales.branchId, branchParam) : undefined))
    .groupBy(sales.cashierId, users.name);

  res.json({
    invoiceCount: Number(invAgg?.count ?? 0),
    cashTotal: invAgg?.cashTotal ?? '0.00',
    deferredTotal: invAgg?.deferredTotal ?? '0.00',
    profit: canViewProfit ? profit : { salesRevenue: profit.salesRevenue },
    branchComparison: canViewProfit ? branchComparison : [],
    employeePerformance: empPerf,
  });
});

// Real Excel (.xlsx) & CSV exports matching on-screen totals & enforcing RBAC
installmentsAndIntegrationsRouter.get('/exports/:type', requireAuth, async (req: ErpRequest, res) => {
  const user = req.authUser!;
  if (!hasPerm(user, 'export_reports') && user.roleKey !== 'admin') {
    res.status(403).json({ error: 'ليست لديك صلاحية تصدير التقارير.' });
    return;
  }
  const type = String(req.params.type);
  const format = String(req.query.format ?? 'csv');
  const canViewCost = hasPerm(user, 'view_cost');
  const branchParam = resolveAllowedBranchId(user, req.query.branchId as string | undefined);

  let headers: string[] = [];
  let rows: Array<Array<string | number>> = [];
  let fileName = `jacob-store-${type}-${getCairoDateString()}`;

  if (type === 'inventory') {
    const prods = await db.select().from(products).orderBy(asc(products.id));
    headers = ['الكود', 'اسم الصنف', 'التتبع', 'سعر البيع', ...(canViewCost ? ['سعر التكلفة'] : []), 'الباركود'];
    rows = prods.map((p) => [p.sku, p.nameAr, p.trackingType, p.salePrice, ...(canViewCost ? [p.costPrice] : []), p.barcode ?? '']);
  } else if (type === 'sales' || type === 'accountant') {
    const sRows = await db
      .select({
        invoiceNo: sales.invoiceNo,
        branchName: branches.nameAr,
        paymentType: sales.paymentType,
        subtotal: sales.subtotal,
        discountTotal: sales.discountTotal,
        vatAmount: sales.vatAmount,
        total: sales.total,
        paidAmount: sales.paidAmount,
        remainingAmount: sales.remainingAmount,
        status: sales.status,
        createdAt: sales.createdAt,
      })
      .from(sales)
      .innerJoin(branches, eq(sales.branchId, branches.id))
      .where(branchParam ? eq(sales.branchId, branchParam) : undefined)
      .orderBy(desc(sales.createdAt));
    headers = ['رقم الفاتورة', 'الفرع', 'طريقة الدفع', 'الإجمالي قبل الخصم', 'الخصم', 'الضريبة', 'الإجمالي', 'المدفوع', 'المتبقي', 'الحالة', 'التاريخ'];
    rows = sRows.map((s) => [s.invoiceNo, s.branchName, s.paymentType, s.subtotal, s.discountTotal, s.vatAmount, s.total, s.paidAmount, s.remainingAmount, s.status, new Date(s.createdAt).toLocaleString('en-GB', { timeZone: 'Africa/Cairo' })]);
  } else {
    const profit = await calculateAuthoritativeProfit({ branchId: branchParam });
    headers = ['البند', 'المبلغ (ج.م)'];
    rows = [
      ['إيراد المبيعات', profit.salesRevenue],
      ['إيراد الصيانة', profit.repairRevenue],
      ['إيرادات أخرى', profit.otherIncomeTotal],
      ['تكلفة البضاعة المباعة', profit.cogs],
      ['تكلفة قطع الغيار', profit.repairPartsCost],
      ['إجمالي المصروفات', profit.expensesTotal],
      ['نصيب الفنيين', profit.technicianShareTotal],
      ['صافي الربح', profit.netProfit],
    ];
  }

  if (format === 'xlsx') {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet(type);
    ws.views = [{ rightToLeft: true }];
    ws.addRow(headers);
    for (const r of rows) ws.addRow(r);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}.xlsx"`);
    await wb.xlsx.write(res);
    res.end();
    return;
  }

  const csvLines = [headers.map(safeCsvCell).join(','), ...rows.map((r) => r.map(safeCsvCell).join(','))];
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${fileName}.csv"`);
  res.send('\uFEFF' + csvLines.join('\n'));
});

// ============================================================
// PUBLIC READ-ONLY WEBSITE API (jacob-store.org — R-17.2)
// ============================================================
installmentsAndIntegrationsRouter.get('/public/availability', async (req, res) => {
  try {
    const key = String(req.headers['x-api-key'] ?? req.query.apiKey ?? '');
    if (!key) {
      res.status(401).json({ error: 'API key required' });
      return;
    }
    const keyHash = hashToken(key);
    const [apiKey] = await db
      .select()
      .from(apiKeys)
      .where(and(eq(apiKeys.keyHash, keyHash), eq(apiKeys.active, true)))
      .limit(1);
    if (!apiKey) {
      res.status(403).json({ error: 'Invalid or inactive API key' });
      return;
    }
    await db.update(apiKeys).set({ lastUsedAt: new Date() }).where(eq(apiKeys.id, apiKey.id));

    const productId = req.query.product_id ? Number(req.query.product_id) : null;
    const allProds = productId
      ? await db.select().from(products).where(eq(products.id, productId))
      : await db.select().from(products).where(eq(products.active, true));

    const levels = await db.select().from(stockLevels);
    const suRows = await db.select().from(serialUnits).where(eq(serialUnits.status, 'in_stock'));
    const allBranches = await db.select({ id: branches.id, nameAr: branches.nameAr }).from(branches);

    const data = allProds.map((p) => {
      const availability = allBranches.map((br) => {
        const qty =
          p.trackingType === 'serialized'
            ? suRows.filter((s) => s.productId === p.id && s.branchId === br.id).length
            : Number(levels.find((l) => l.productId === p.id && l.branchId === br.id)?.qtyOnHand ?? 0);
        return { branchId: br.id, branchName: br.nameAr, qty, available: qty > 0 };
      });
      const totalAvailable = availability.reduce((a, b) => a + b.qty, 0);
      return {
        productId: p.id,
        sku: p.sku,
        nameAr: p.nameAr,
        salePrice: p.salePrice,
        available: totalAvailable > 0,
        totalQty: totalAvailable,
        branches: availability,
      };
    });

    res.json({ source: 'jacob-store-erp', items: data });
  } catch (err) {
    console.error('[GET /api/public/availability]', err);
    res.status(500).json({ error: 'Server error' });
  }
});

// ============================================================
// WEBSITE ORDERS, DELIVERY / COD, ETA TAX & OFFLINE SYNC
// ============================================================
installmentsAndIntegrationsRouter.get('/channel-orders', requireAuth, async (_req, res) => {
  res.json(await db.select().from(channelOrders).orderBy(desc(channelOrders.createdAt)));
});

installmentsAndIntegrationsRouter.get('/tax-settings', requireAuth, async (_req, res) => {
  const rows = await db.select().from(taxSettings).orderBy(asc(taxSettings.id));
  const invoices = await db.select().from(taxInvoices).orderBy(desc(taxInvoices.id)).limit(50);
  res.json({ settings: rows[0] ?? null, invoices, etaConfigured: Boolean(process.env.ETA_CLIENT_ID && process.env.ETA_CLIENT_SECRET) });
});

installmentsAndIntegrationsRouter.put('/tax-settings', requireAuth, requireAdmin, async (req: ErpRequest, res) => {
  const schema = z.object({
    legalName: z.string().min(2),
    taxRegistrationNo: z.string().min(3),
    etaRegistrationNo: z.string().optional(),
    vatPercent: z.coerce.number().min(0).max(100),
    vatEnabled: z.boolean(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'بيانات الضريبة غير صالحة.' });
    return;
  }
  const existing = await db.select().from(taxSettings).limit(1);
  if (existing.length > 0) {
    const [updated] = await db
      .update(taxSettings)
      .set({
        legalName: parsed.data.legalName,
        taxRegistrationNo: parsed.data.taxRegistrationNo,
        etaRegistrationNo: parsed.data.etaRegistrationNo ?? null,
        vatPercent: parsed.data.vatPercent.toFixed(2),
        vatEnabled: parsed.data.vatEnabled,
        updatedBy: req.authUser!.id,
        updatedAt: new Date(),
      })
      .where(eq(taxSettings.id, existing[0].id))
      .returning();
    await writeAuditLog(db, { userId: req.authUser!.id, action: 'tax_settings.update', tableName: 'tax_settings', recordId: existing[0].id, before: existing[0], after: updated });
    res.json(updated);
  } else {
    const [created] = await db
      .insert(taxSettings)
      .values({ ...parsed.data, vatPercent: parsed.data.vatPercent.toFixed(2), updatedBy: req.authUser!.id })
      .returning();
    res.json(created);
  }
});

installmentsAndIntegrationsRouter.get('/delivery', requireAuth, async (_req, res) => {
  const companies = await db.select().from(deliveryCompanies).orderBy(asc(deliveryCompanies.id));
  const orders = await db
    .select({
      id: deliveryOrders.id,
      deliveryNo: deliveryOrders.deliveryNo,
      saleId: deliveryOrders.saleId,
      invoiceNo: sales.invoiceNo,
      branchName: branches.nameAr,
      customerName: customers.name,
      customerPhone: customers.phone,
      companyName: deliveryCompanies.name,
      address: deliveryOrders.address,
      codAmount: deliveryOrders.codAmount,
      trackingNo: deliveryOrders.trackingNo,
      status: deliveryOrders.status,
      createdAt: deliveryOrders.createdAt,
    })
    .from(deliveryOrders)
    .innerJoin(sales, eq(deliveryOrders.saleId, sales.id))
    .innerJoin(branches, eq(deliveryOrders.branchId, branches.id))
    .innerJoin(customers, eq(deliveryOrders.customerId, customers.id))
    .innerJoin(deliveryCompanies, eq(deliveryOrders.companyId, deliveryCompanies.id))
    .orderBy(desc(deliveryOrders.createdAt));
  const settlements = await db.select().from(deliverySettlements).orderBy(desc(deliverySettlements.createdAt));
  res.json({ companies, orders, settlements });
});

installmentsAndIntegrationsRouter.post('/delivery/orders', requireAuth, async (req: ErpRequest, res) => {
  const schema = z.object({
    saleId: z.coerce.number().int().positive(),
    companyId: z.coerce.number().int().positive(),
    address: z.string().min(4),
    codAmount: z.coerce.number().min(0),
    trackingNo: z.string().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'بيانات طلب التوصيل غير مكتملة.' });
    return;
  }
  const [sale] = await db.select().from(sales).where(eq(sales.id, parsed.data.saleId)).limit(1);
  if (!sale || !sale.customerId) {
    res.status(400).json({ error: 'يجب ربط الفاتورة بعميل مسجل لإنشاء طلب توصيل.' });
    return;
  }
  const deliveryNo = await nextDocumentNo(db, sale.branchId, 'delivery_order', 'DLV');
  const [order] = await db
    .insert(deliveryOrders)
    .values({
      deliveryNo,
      saleId: sale.id,
      branchId: sale.branchId,
      customerId: sale.customerId,
      companyId: parsed.data.companyId,
      address: parsed.data.address,
      codAmount: parsed.data.codAmount.toFixed(2),
      trackingNo: parsed.data.trackingNo ?? null,
      status: 'created',
    })
    .returning();
  res.status(201).json(order);
});

installmentsAndIntegrationsRouter.post('/sync/push', requireAuth, async (req: ErpRequest, res) => {
  const { items, deviceName } = req.body as { items?: Array<{ entity: string; payload: unknown }>; deviceName?: string };
  if (!Array.isArray(items) || items.length === 0) {
    res.json({ synced: 0 });
    return;
  }
  const branchId = req.authUser!.activeBranchId || req.authUser!.branchIds[0];
  let [dev] = await db.select().from(devices).where(eq(devices.branchId, branchId)).limit(1);
  if (!dev) {
    [dev] = await db
      .insert(devices)
      .values({ branchId, name: deviceName || 'POS Device', lastSeenAt: new Date(), lastSyncAt: new Date() })
      .returning();
  }
  for (const item of items) {
    await db.insert(syncQueue).values({
      deviceId: dev.id,
      entity: item.entity,
      payloadJson: item.payload ?? {},
      status: 'synced',
      syncedAt: new Date(),
    });
  }
  await db.update(devices).set({ lastSeenAt: new Date(), lastSyncAt: new Date() }).where(eq(devices.id, dev.id));
  res.json({ synced: items.length });
});

void fromCents;
void mulMoneyQty;
