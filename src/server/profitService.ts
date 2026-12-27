import { eq, and, gte, lte, isNull, sum, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { sales, saleItems, otherIncome, expenses, repairOrders } from '../db/schema.ts';
import { toCents, fromCents } from './utils.ts';

export interface ProfitBreakdown {
  branchId: number | null;
  from: string | null;
  to: string | null;
  salesRevenue: string;
  otherIncomeTotal: string;
  cogs: string;
  expensesPaid: string;
  expensesUnpaid: string;
  expensesTotal: string;
  repairRevenue: string;
  repairPartsCost: string;
  technicianShareTotal: string;
  netProfit: string;
  grossMarginPct: string;
}

/**
 * Single Authoritative Profit Service (R-12.4, R-15.6, R-16.5).
 * Formula: netProfit = (salesRevenue + repairRevenue + otherIncome) - (cogs + repairPartsCost + expenses + technicianShare)
 * All screens (Dashboard, Profit Report, Branch Comparison, Partner Statements, Exports) MUST read from here.
 */
export async function calculateAuthoritativeProfit(params: {
  branchId?: number | null;
  from?: string | null;
  to?: string | null;
}): Promise<ProfitBreakdown> {
  const fromDate = params.from ? new Date(`${params.from}T00:00:00+02:00`) : null;
  const toDate = params.to ? new Date(`${params.to}T23:59:59.999+02:00`) : null;

  const salesConds = [eq(sales.status, 'completed')];
  if (params.branchId) salesConds.push(eq(sales.branchId, params.branchId));
  if (fromDate) salesConds.push(gte(sales.createdAt, fromDate));
  if (toDate) salesConds.push(lte(sales.createdAt, toDate));

  const [salesRow] = await db
    .select({
      subtotal: sql<string>`COALESCE(SUM(${sales.subtotal} - ${sales.discountTotal}), 0.00)`,
    })
    .from(sales)
    .where(and(...salesConds));

  const cogsConds = [eq(sales.status, 'completed')];
  if (params.branchId) cogsConds.push(eq(sales.branchId, params.branchId));
  if (fromDate) cogsConds.push(gte(sales.createdAt, fromDate));
  if (toDate) cogsConds.push(lte(sales.createdAt, toDate));

  const [cogsRow] = await db
    .select({
      cogs: sql<string>`COALESCE(SUM(${saleItems.costAtSale} * ${saleItems.qty}), 0.00)`,
    })
    .from(saleItems)
    .innerJoin(sales, eq(saleItems.saleId, sales.id))
    .where(and(...cogsConds));

  const incomeConds: any[] = [];
  if (params.branchId) incomeConds.push(eq(otherIncome.branchId, params.branchId));
  if (fromDate) incomeConds.push(gte(otherIncome.createdAt, fromDate));
  if (toDate) incomeConds.push(lte(otherIncome.createdAt, toDate));

  const [incomeRow] = await db
    .select({ total: sql<string>`COALESCE(SUM(${otherIncome.amount}), 0.00)` })
    .from(otherIncome)
    .where(incomeConds.length ? and(...incomeConds) : undefined);

  const expConds: any[] = [];
  if (params.branchId) expConds.push(eq(expenses.branchId, params.branchId));
  if (fromDate) expConds.push(gte(expenses.createdAt, fromDate));
  if (toDate) expConds.push(lte(expenses.createdAt, toDate));

  const [expRow] = await db
    .select({
      paid: sql<string>`COALESCE(SUM(CASE WHEN ${expenses.status} = 'paid' THEN ${expenses.amount} ELSE 0 END), 0.00)`,
      unpaid: sql<string>`COALESCE(SUM(CASE WHEN ${expenses.status} = 'unpaid' THEN ${expenses.amount} ELSE 0 END), 0.00)`,
    })
    .from(expenses)
    .where(expConds.length ? and(...expConds) : undefined);

  const repairConds = [eq(repairOrders.status, 'delivered')];
  if (params.branchId) repairConds.push(eq(repairOrders.branchId, params.branchId));
  if (fromDate) repairConds.push(gte(repairOrders.deliveredAt, fromDate));
  if (toDate) repairConds.push(lte(repairOrders.deliveredAt, toDate));

  const [repairRow] = await db
    .select({
      revenue: sql<string>`COALESCE(SUM(${repairOrders.repairPrice}), 0.00)`,
      partsCost: sql<string>`COALESCE(SUM(${repairOrders.partsCost}), 0.00)`,
      techShare: sql<string>`COALESCE(SUM(${repairOrders.technicianShare}), 0.00)`,
    })
    .from(repairOrders)
    .where(and(...repairConds));

  const salesRevCents = toCents(salesRow?.subtotal ?? '0.00');
  const repairRevCents = toCents(repairRow?.revenue ?? '0.00');
  const otherIncCents = toCents(incomeRow?.total ?? '0.00');
  const cogsCents = toCents(cogsRow?.cogs ?? '0.00');
  const repairPartsCents = toCents(repairRow?.partsCost ?? '0.00');
  const expPaidCents = toCents(expRow?.paid ?? '0.00');
  const expUnpaidCents = toCents(expRow?.unpaid ?? '0.00');
  const expTotalCents = expPaidCents + expUnpaidCents;
  const techShareCents = toCents(repairRow?.techShare ?? '0.00');

  const totalRevCents = salesRevCents + repairRevCents + otherIncCents;
  const totalCostCents = cogsCents + repairPartsCents + expTotalCents + techShareCents;
  const netProfitCents = totalRevCents - totalCostCents;
  const grossMarginPct =
    totalRevCents > 0n
      ? `${((Number(netProfitCents) / Number(totalRevCents)) * 100).toFixed(2)}`
      : '0.00';

  return {
    branchId: params.branchId ?? null,
    from: params.from ?? null,
    to: params.to ?? null,
    salesRevenue: fromCents(salesRevCents),
    otherIncomeTotal: fromCents(otherIncCents),
    cogs: fromCents(cogsCents),
    expensesPaid: fromCents(expPaidCents),
    expensesUnpaid: fromCents(expUnpaidCents),
    expensesTotal: fromCents(expTotalCents),
    repairRevenue: fromCents(repairRevCents),
    repairPartsCost: fromCents(repairPartsCents),
    technicianShareTotal: fromCents(techShareCents),
    netProfit: fromCents(netProfitCents),
    grossMarginPct,
  };
}
