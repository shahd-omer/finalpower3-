export type Language = 'ar' | 'en';

export type NavTab =
  | 'dashboard'
  | 'pos'
  | 'inventory'
  | 'maintenance'
  | 'day-close'
  | 'purchases'
  | 'customers'
  | 'wallets'
  | 'installments'
  | 'finance'
  | 'admin';

export interface ErpUser {
  id: number;
  name: string;
  phone: string;
  email: string | null;
  roleKey: string;
  roleName: string;
  employeeId: number | null;
  activeBranchId: number | null;
  branchIds: number[];
  permissions: Record<string, boolean>;
}

export interface Branch {
  id: number;
  nameAr: string;
  nameEn: string;
  address: string | null;
  phone: string | null;
  active?: boolean;
}

export interface AttendanceRecord {
  id: number;
  employeeId: number;
  branchId: number;
  checkInAt: string;
  checkOutAt: string | null;
  source?: string;
  employeeName?: string;
  branchName?: string;
  correctedNote?: string | null;
}

export interface ShiftRecord {
  id: number;
  branchId: number;
  employeeId: number;
  attendanceId: number | null;
  openedAt: string;
  closedAt: string | null;
  status: 'open' | 'closed';
  branchName?: string;
  employeeName?: string;
}

export interface ItemTreeNode {
  id: number;
  parentId: number | null;
  level: 1 | 2 | 3;
  nameAr: string;
  nameEn: string;
  sortOrder: number;
  active: boolean;
}

export interface Product {
  id: number;
  sku: string;
  nameAr: string;
  nameEn: string;
  itemTreeId: number;
  groupName: string;
  typeName: string;
  leafName: string;
  groupId: number | null;
  trackingType: 'serialized' | 'quantity';
  salePrice: string;
  minSalePrice: string;
  costPrice?: string;
  barcode: string | null;
  warrantyMonths: number;
  isSparePart: boolean;
  active: boolean;
  totalQty: number;
  byBranch: Record<number, { qty: number; reorderLevel: number }>;
  stockStatus: 'available' | 'low' | 'out' | 'dead';
}

export interface SerialUnit {
  id: number;
  productId: number;
  productName: string;
  salePrice?: string;
  serialNumber: string;
  imei: string | null;
  branchId: number;
  branchName: string;
  status: 'in_stock' | 'sold' | 'returned' | 'in_repair' | 'transferred';
  acquisitionType: string;
  costPrice?: string;
  acquiredAt: string;
  soldAt: string | null;
  soldInvoiceId: number | null;
  supplierId: number | null;
  customerId: number | null;
}

export interface Customer {
  id: number;
  name: string;
  phone: string;
  nationalId: string | null;
  address: string | null;
  notes: string | null;
  creditLimit: string;
  totalRemaining?: string;
}

export interface Supplier {
  id: number;
  name: string;
  phone: string | null;
  address: string | null;
  openingBalance: string;
  creditPurchases?: string;
  totalPaid?: string;
  currentBalance?: string;
}

export interface Wallet {
  id: number;
  branchId: number;
  branchName: string;
  name: string;
  provider: string;
  walletType: string;
  phoneNumber: string | null;
  balance: string;
  maxBalance: string;
  minDeposit: string;
  maxDeposit: string;
  minWithdraw: string;
  maxWithdraw: string;
  dailyLimit: string;
  monthlyLimit: string;
  internalDailyLimit: string;
  externalDailyLimit: string;
  active: boolean;
  usedToday: string;
  usedMonth: string;
  usedInternalToday: string;
  usedExternalToday: string;
  remainingDailyCapacity: string;
  remainingMonthlyCapacity: string;
  remainingBalanceCapacity: string;
}

export interface DrawerStatus {
  id: number;
  type: 'cash' | 'accessories' | 'maintenance' | 'wallets';
  name: string;
  sessionId: number | null;
  isOpen: boolean;
  openingBalance: string;
  totalIn: string;
  totalOut: string;
  expectedBalance: string;
  txCount: number;
}

export interface RepairOrder {
  id: number;
  orderNo: string;
  branchId: number;
  branchName: string;
  customerId: number;
  customerName: string;
  customerPhone: string;
  deviceType: string;
  deviceModel: string;
  serialNumber: string | null;
  imei: string | null;
  reportedFault: string;
  accessoriesReceived: string | null;
  intakeCondition: string | null;
  intakeChecksJson: Record<string, boolean> | null;
  status: 'received' | 'diagnosing' | 'waiting_parts' | 'in_progress' | 'ready' | 'delivered' | 'cancelled';
  technicianId: number | null;
  technicianName: string | null;
  repairPrice: string;
  technicianCost: string;
  partsCost: string;
  profit: string;
  technicianShare: string;
  shopShare: string;
  warrantyMonths: number;
  isWarrantyReturn: boolean;
  paidAmount: string;
  paymentMethod?: string | null;
  techNotes: string | null;
  promisedAt: string | null;
  deliveredAt: string | null;
  createdAt: string;
}

export interface InstallmentPlan {
  id: number;
  nameAr: string;
  durationMonths: number;
  annualReturnPct: string;
  downPaymentMinPct: string;
  graceDays: number;
  lateFeeType: 'none' | 'fixed' | 'percent';
  lateFeeValue: string | null;
  guarantorRequired: boolean;
  earlySettleDiscount: boolean;
}

export interface InstallmentContract {
  id: number;
  contractNo: string;
  branchId: number;
  branchName: string;
  branchAddress?: string | null;
  customerId: number;
  customerName: string;
  customerPhone: string;
  customerNationalId?: string | null;
  customerAddress?: string | null;
  contractDate: string;
  cashPrice: string;
  downPayment: string;
  financedAmount: string;
  annualReturnPct: string;
  totalReturnAmount: string;
  totalSalePrice: string;
  totalInstallmentAmount: string;
  totalCustomerPayment: string;
  durationMonths: number;
  installmentCount: number;
  installmentAmount: string;
  firstDueDate: string;
  graceDays: number;
  lateFeeType: string;
  status: string;
  version: number;
  guarantorName?: string | null;
  guarantorPhone?: string | null;
  guarantorNationalId?: string | null;
  receivableId: number;
  createdAt: string;
}

export interface SaleSummary {
  id: number;
  invoiceNo: string;
  branchId: number;
  branchName: string;
  shiftId: number;
  cashierName: string;
  customerId: number | null;
  customerName: string | null;
  customerPhone: string | null;
  paymentType: string;
  subtotal: string;
  discountTotal: string;
  vatAmount: string;
  total: string;
  paidAmount: string;
  remainingAmount: string;
  status: string;
  source: string;
  createdAt: string;
}

export interface SaleDetailResponse {
  sale: SaleSummary & { branchAddress?: string | null; branchPhone?: string | null };
  items: Array<{
    id: number;
    productId: number;
    productName: string;
    sku: string;
    serialUnitId: number | null;
    serialNumber: string | null;
    imei: string | null;
    qty: string;
    unitPrice: string;
    discount: string;
    lineTotal: string;
    warrantyMonths: number;
    costAtSale?: string;
    commissionPercent?: string;
    commissionAmount?: string;
  }>;
  payments: Array<{
    id: number;
    method: string;
    amount: string;
    refNo: string | null;
  }>;
  taxInvoice: { id: number; status: string; etaUuid?: string | null } | null;
  taxSettings: { legalName: string; taxRegistrationNo: string; vatPercent: string; vatEnabled: boolean } | null;
  returns: Array<{ id: number; returnNo: string; amountDifference: string; reason: string; createdAt: string }>;
}

export interface ProfitBreakdown {
  salesRevenue: string;
  repairRevenue?: string;
  otherIncomeTotal?: string;
  cogs?: string;
  repairPartsCost?: string;
  expensesTotal?: string;
  technicianShareTotal?: string;
  netProfit?: string;
}
