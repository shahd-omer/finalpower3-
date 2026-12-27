import { sql } from 'drizzle-orm';
import {
  bigserial,
  bigint,
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';

// ============================================================
// ENUMS (PostgreSQL native enums matching PDF v1.1)
// ============================================================
export const trackingTypeEnum = pgEnum('tracking_type', ['serialized', 'quantity']);
export const serialStatusEnum = pgEnum('serial_status', [
  'in_stock',
  'sold',
  'in_repair',
  'returned',
  'damaged',
  'out_for_delivery',
]);
export const acquisitionTypeEnum = pgEnum('acquisition_type', ['supplier', 'customer']);
export const movementDirectionEnum = pgEnum('movement_direction', ['in', 'out']);
export const movementReasonEnum = pgEnum('movement_reason', [
  'purchase',
  'sale',
  'transfer',
  'count',
  'return',
  'adjustment',
  'repair',
  'delivery',
  'opening',
]);
export const transferStatusEnum = pgEnum('transfer_status', ['draft', 'completed', 'cancelled']);
export const stockCountStatusEnum = pgEnum('stock_count_status', ['draft', 'approved']);
export const purchasePaymentTypeEnum = pgEnum('purchase_payment_type', ['cash', 'supplier_account']);
export const docStatusEnum = pgEnum('doc_status', ['completed', 'cancelled']);
export const salePaymentTypeEnum = pgEnum('sale_payment_type', [
  'cash',
  'wallet',
  'transfer',
  'deferred',
  'mixed',
]);
export const paymentMethodEnum = pgEnum('payment_method', ['cash', 'wallet', 'transfer', 'deferred']);
export const cashWalletMethodEnum = pgEnum('cash_wallet_method', ['cash', 'wallet', 'transfer']);
export const saleSourceEnum = pgEnum('sale_source', ['store', 'website']);
export const receivableStatusEnum = pgEnum('receivable_status', ['unpaid', 'partial', 'paid']);
export const repairStatusEnum = pgEnum('repair_status', [
  'received',
  'diagnosing',
  'waiting_parts',
  'in_progress',
  'ready',
  'delivered',
  'cancelled',
]);
export const walletTxTypeEnum = pgEnum('wallet_tx_type', [
  'deposit',
  'withdraw',
  'transfer_out',
  'transfer_in',
  'fee',
  'adjustment',
]);
export const drawerTypeEnum = pgEnum('drawer_type', [
  'cash',
  'accessories',
  'maintenance',
  'wallets',
]);
export const attendanceSourceEnum = pgEnum('attendance_source', ['app', 'manual']);
export const shiftStatusEnum = pgEnum('shift_status', ['open', 'closed']);
export const expenseCatTypeEnum = pgEnum('expense_cat_type', ['expense', 'income']);
export const expenseStatusEnum = pgEnum('expense_status', ['paid', 'unpaid']);
export const syncStatusEnum = pgEnum('sync_status', ['pending', 'synced', 'conflict']);
export const taxInvoiceStatusEnum = pgEnum('tax_invoice_status', ['pending', 'submitted', 'failed']);
export const deliveryOrderStatusEnum = pgEnum('delivery_order_status', [
  'created',
  'in_transit',
  'delivered',
  'returned',
  'rejected',
]);
export const lateFeeTypeEnum = pgEnum('late_fee_type', ['none', 'fixed', 'percent']);
export const financedByEnum = pgEnum('financed_by', ['store', 'third_party']);
export const contractStatusEnum = pgEnum('contract_status', [
  'draft',
  'signed',
  'active',
  'overdue',
  'settled',
  'defaulted',
  'cancelled',
  'returned',
]);
export const installmentStatusEnum = pgEnum('installment_status', [
  'pending',
  'due',
  'partial',
  'paid',
  'overdue',
  'waived',
  'cancelled',
]);
export const settlementTypeEnum = pgEnum('settlement_type', [
  'early',
  'cancel',
  'return',
  'reschedule',
]);
export const followupTypeEnum = pgEnum('followup_type', [
  'call',
  'whatsapp',
  'sms',
  'visit',
  'notice',
  'legal',
  'note',
]);
export const contractDocKindEnum = pgEnum('contract_doc_kind', [
  'national_id',
  'signed_contract',
  'receipt',
  'other',
]);

// ============================================================
// A. FOUNDATION: Branches, Users, RBAC, Audit, Sync (15 tables)
// ============================================================

// 1. branches
export const branches = pgTable('branches', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  nameAr: varchar('name_ar', { length: 120 }).notNull(),
  nameEn: varchar('name_en', { length: 120 }).notNull(),
  address: text('address'),
  phone: varchar('phone', { length: 20 }),
  active: boolean('active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

// 2. warehouses
export const warehouses = pgTable('warehouses', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  branchId: bigint('branch_id', { mode: 'number' })
    .notNull()
    .references(() => branches.id, { onDelete: 'restrict' }),
  name: varchar('name', { length: 120 }).notNull(),
  type: varchar('type', { length: 30 }).notNull().default('main'),
  active: boolean('active').notNull().default(true),
});

// 3. roles
export const roles = pgTable('roles', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  name: varchar('name', { length: 80 }).notNull(),
  key: varchar('key', { length: 30 }).notNull().unique(),
  active: boolean('active').notNull().default(true),
});

// 4. users
export const users = pgTable('users', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  uid: text('uid').unique(),
  email: text('email'),
  name: varchar('name', { length: 120 }).notNull(),
  phone: varchar('phone', { length: 20 }).notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  roleId: bigint('role_id', { mode: 'number' })
    .notNull()
    .references(() => roles.id, { onDelete: 'restrict' }),
  active: boolean('active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

// 5. user_branches
export const userBranches = pgTable(
  'user_branches',
  {
    userId: bigint('user_id', { mode: 'number' })
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    branchId: bigint('branch_id', { mode: 'number' })
      .notNull()
      .references(() => branches.id, { onDelete: 'restrict' }),
  },
  (t) => [primaryKey({ columns: [t.userId, t.branchId] })],
);

// 6. role_permissions
export const rolePermissions = pgTable(
  'role_permissions',
  {
    roleId: bigint('role_id', { mode: 'number' })
      .notNull()
      .references(() => roles.id, { onDelete: 'cascade' }),
    permissionKey: varchar('permission_key', { length: 60 }).notNull(),
    allowed: boolean('allowed').notNull().default(false),
  },
  (t) => [primaryKey({ columns: [t.roleId, t.permissionKey] })],
);

// 7. user_roles
export const userRoles = pgTable(
  'user_roles',
  {
    userId: bigint('user_id', { mode: 'number' })
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    roleId: bigint('role_id', { mode: 'number' })
      .notNull()
      .references(() => roles.id, { onDelete: 'cascade' }),
    branchId: bigint('branch_id', { mode: 'number' })
      .notNull()
      .references(() => branches.id, { onDelete: 'restrict' }),
  },
  (t) => [primaryKey({ columns: [t.userId, t.roleId, t.branchId] })],
);

// 8. audit_log
export const auditLog = pgTable(
  'audit_log',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    userId: bigint('user_id', { mode: 'number' }).references(() => users.id, { onDelete: 'set null' }),
    action: varchar('action', { length: 60 }).notNull(),
    tableName: varchar('table_name', { length: 60 }).notNull(),
    recordId: bigint('record_id', { mode: 'number' }),
    beforeJson: jsonb('before_json'),
    afterJson: jsonb('after_json'),
    reason: text('reason'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('audit_log_table_record_idx').on(t.tableName, t.recordId)],
);

// 9. settings
export const settings = pgTable(
  'settings',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    branchId: bigint('branch_id', { mode: 'number' }).references(() => branches.id, { onDelete: 'cascade' }),
    key: varchar('key', { length: 80 }).notNull(),
    valueJson: jsonb('value_json').notNull(),
    updatedBy: bigint('updated_by', { mode: 'number' }).references(() => users.id, { onDelete: 'set null' }),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('settings_branch_key_uq').on(sql`COALESCE(${t.branchId}, 0)`, t.key)],
);

// 10. document_sequences
export const documentSequences = pgTable(
  'document_sequences',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    branchId: bigint('branch_id', { mode: 'number' })
      .notNull()
      .references(() => branches.id, { onDelete: 'restrict' }),
    docType: varchar('doc_type', { length: 30 }).notNull(),
    prefix: varchar('prefix', { length: 16 }).notNull(),
    nextNo: bigint('next_no', { mode: 'number' }).notNull().default(1),
  },
  (t) => [uniqueIndex('doc_seq_branch_type_uq').on(t.branchId, t.docType)],
);

// 11. devices
export const devices = pgTable('devices', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  branchId: bigint('branch_id', { mode: 'number' })
    .notNull()
    .references(() => branches.id, { onDelete: 'restrict' }),
  name: varchar('name', { length: 80 }).notNull(),
  lastSeenAt: timestamp('last_seen_at', { withTimezone: true }),
  lastSyncAt: timestamp('last_sync_at', { withTimezone: true }),
  active: boolean('active').notNull().default(true),
});

// 12. sync_queue
export const syncQueue = pgTable('sync_queue', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  deviceId: bigint('device_id', { mode: 'number' })
    .notNull()
    .references(() => devices.id, { onDelete: 'cascade' }),
  entity: varchar('entity', { length: 40 }).notNull(),
  recordId: bigint('record_id', { mode: 'number' }),
  payloadJson: jsonb('payload_json').notNull(),
  status: syncStatusEnum('status').notNull().default('pending'),
  attempts: smallint('attempts').notNull().default(0),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  syncedAt: timestamp('synced_at', { withTimezone: true }),
});

// 13. sync_conflicts
export const syncConflicts = pgTable('sync_conflicts', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  entity: varchar('entity', { length: 40 }).notNull(),
  recordId: bigint('record_id', { mode: 'number' }),
  localJson: jsonb('local_json').notNull(),
  remoteJson: jsonb('remote_json').notNull(),
  resolvedBy: bigint('resolved_by', { mode: 'number' }).references(() => users.id, { onDelete: 'set null' }),
  resolvedAt: timestamp('resolved_at', { withTimezone: true }),
  resolution: varchar('resolution', { length: 20 }),
});

// 14. owner_alerts
export const ownerAlerts = pgTable('owner_alerts', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  branchId: bigint('branch_id', { mode: 'number' }).references(() => branches.id, { onDelete: 'set null' }),
  userId: bigint('user_id', { mode: 'number' }).references(() => users.id, { onDelete: 'set null' }),
  alertType: varchar('alert_type', { length: 40 }).notNull(),
  refType: varchar('ref_type', { length: 30 }),
  refId: bigint('ref_id', { mode: 'number' }),
  amount: numeric('amount', { precision: 12, scale: 2 }),
  channel: varchar('channel', { length: 20 }).notNull().default('whatsapp'),
  message: text('message'),
  sentAt: timestamp('sent_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

// 15. api_keys
export const apiKeys = pgTable('api_keys', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  name: varchar('name', { length: 80 }).notNull(),
  keyHash: text('key_hash').notNull().unique(),
  keyPrefix: varchar('key_prefix', { length: 16 }).notNull(),
  scope: varchar('scope', { length: 40 }).notNull().default('read_availability'),
  active: boolean('active').notNull().default(true),
  lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

// Extra Operational Tables (75..79)
export const userSessions = pgTable('user_sessions', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  tokenHash: text('token_hash').notNull().unique(),
  userId: bigint('user_id', { mode: 'number' })
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  activeBranchId: bigint('active_branch_id', { mode: 'number' }).references(() => branches.id, { onDelete: 'set null' }),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const whatsappTemplates = pgTable('whatsapp_templates', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  key: varchar('key', { length: 40 }).notNull().unique(),
  titleAr: varchar('title_ar', { length: 120 }).notNull(),
  bodyAr: text('body_ar').notNull(),
  active: boolean('active').notNull().default(true),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const backupLogs = pgTable('backup_logs', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  kind: varchar('kind', { length: 30 }).notNull().default('daily_full'),
  sizeBytes: bigint('size_bytes', { mode: 'number' }).notNull().default(0),
  status: varchar('status', { length: 20 }).notNull(),
  location: text('location'),
  restoreTestedAt: timestamp('restore_tested_at', { withTimezone: true }),
  restoreTestResult: varchar('restore_test_result', { length: 40 }),
  notes: text('notes'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

// ============================================================
// B. CATALOG, ITEM TREE, SERIAL UNITS & STOCK (7 tables)
// ============================================================

// 16. item_tree
export const itemTree = pgTable(
  'item_tree',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    parentId: bigint('parent_id', { mode: 'number' }).references((): AnyPgColumn => itemTree.id, {
      onDelete: 'restrict',
    }),
    level: smallint('level').notNull(),
    nameAr: varchar('name_ar', { length: 160 }).notNull(),
    nameEn: varchar('name_en', { length: 160 }).notNull(),
    sortOrder: integer('sort_order').notNull().default(0),
    active: boolean('active').notNull().default(true),
  },
  (t) => [check('item_tree_level_chk', sql`${t.level} IN (1, 2, 3)`)],
);

// 17. products
export const products = pgTable('products', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  sku: varchar('sku', { length: 40 }).notNull().unique(),
  nameAr: varchar('name_ar', { length: 200 }).notNull(),
  nameEn: varchar('name_en', { length: 200 }).notNull(),
  itemTreeId: bigint('item_tree_id', { mode: 'number' })
    .notNull()
    .references(() => itemTree.id, { onDelete: 'restrict' }),
  trackingType: trackingTypeEnum('tracking_type').notNull(),
  costPrice: numeric('cost_price', { precision: 12, scale: 2 }).notNull().default('0.00'),
  salePrice: numeric('sale_price', { precision: 12, scale: 2 }).notNull().default('0.00'),
  minSalePrice: numeric('min_sale_price', { precision: 12, scale: 2 }).notNull().default('0.00'),
  barcode: varchar('barcode', { length: 60 }).unique(),
  warrantyMonths: smallint('warranty_months').notNull().default(0),
  isSparePart: boolean('is_spare_part').notNull().default(false),
  active: boolean('active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

// 50. customers (declared early for FK references from serial_units & sales)
export const customers = pgTable('customers', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  phone: varchar('phone', { length: 20 }).notNull().unique(),
  name: varchar('name', { length: 160 }).notNull(),
  nationalId: varchar('national_id', { length: 20 }),
  address: text('address'),
  notes: text('notes'),
  creditLimit: numeric('credit_limit', { precision: 12, scale: 2 }).notNull().default('0.00'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

// 27. suppliers (declared early for FK references from serial_units)
export const suppliers = pgTable('suppliers', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  name: varchar('name', { length: 160 }).notNull(),
  phone: varchar('phone', { length: 20 }),
  address: text('address'),
  openingBalance: numeric('opening_balance', { precision: 12, scale: 2 }).notNull().default('0.00'),
  active: boolean('active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

// 51. employees
export const employees = pgTable('employees', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  userId: bigint('user_id', { mode: 'number' })
    .notNull()
    .unique()
    .references(() => users.id, { onDelete: 'restrict' }),
  name: varchar('name', { length: 120 }).notNull(),
  phone: varchar('phone', { length: 20 }).notNull(),
  active: boolean('active').notNull().default(true),
});

// 52. attendance
export const attendance = pgTable('attendance', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  employeeId: bigint('employee_id', { mode: 'number' })
    .notNull()
    .references(() => employees.id, { onDelete: 'restrict' }),
  branchId: bigint('branch_id', { mode: 'number' })
    .notNull()
    .references(() => branches.id, { onDelete: 'restrict' }),
  checkInAt: timestamp('check_in_at', { withTimezone: true }).notNull().defaultNow(),
  checkOutAt: timestamp('check_out_at', { withTimezone: true }),
  source: attendanceSourceEnum('source').notNull().default('app'),
  createdBy: bigint('created_by', { mode: 'number' }).references(() => users.id, { onDelete: 'set null' }),
  correctedNote: text('corrected_note'),
});

// 53. shifts
export const shifts = pgTable('shifts', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  branchId: bigint('branch_id', { mode: 'number' })
    .notNull()
    .references(() => branches.id, { onDelete: 'restrict' }),
  employeeId: bigint('employee_id', { mode: 'number' })
    .notNull()
    .references(() => employees.id, { onDelete: 'restrict' }),
  attendanceId: bigint('attendance_id', { mode: 'number' })
    .notNull()
    .references(() => attendance.id, { onDelete: 'restrict' }),
  openedAt: timestamp('opened_at', { withTimezone: true }).notNull().defaultNow(),
  closedAt: timestamp('closed_at', { withTimezone: true }),
  status: shiftStatusEnum('status').notNull().default('open'),
});

// 28. purchases
export const purchases = pgTable('purchases', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  purchaseNo: varchar('purchase_no', { length: 30 }).notNull().unique(),
  supplierId: bigint('supplier_id', { mode: 'number' })
    .notNull()
    .references(() => suppliers.id, { onDelete: 'restrict' }),
  branchId: bigint('branch_id', { mode: 'number' })
    .notNull()
    .references(() => branches.id, { onDelete: 'restrict' }),
  supplierInvoiceRef: varchar('supplier_invoice_ref', { length: 60 }),
  paymentType: purchasePaymentTypeEnum('payment_type').notNull(),
  receiveStatus: varchar('receive_status', { length: 24 }).notNull().default('completed'),
  total: numeric('total', { precision: 12, scale: 2 }).notNull().default('0.00'),
  paidAmount: numeric('paid_amount', { precision: 12, scale: 2 }).notNull().default('0.00'),
  status: docStatusEnum('status').notNull().default('completed'),
  userId: bigint('user_id', { mode: 'number' })
    .notNull()
    .references(() => users.id, { onDelete: 'restrict' }),
  notes: text('notes'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

// 32. sales
export const sales = pgTable(
  'sales',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    invoiceNo: varchar('invoice_no', { length: 30 }).notNull(),
    branchId: bigint('branch_id', { mode: 'number' })
      .notNull()
      .references(() => branches.id, { onDelete: 'restrict' }),
    shiftId: bigint('shift_id', { mode: 'number' })
      .notNull()
      .references(() => shifts.id, { onDelete: 'restrict' }),
    cashierId: bigint('cashier_id', { mode: 'number' })
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    customerId: bigint('customer_id', { mode: 'number' }).references(() => customers.id, {
      onDelete: 'restrict',
    }),
    paymentType: salePaymentTypeEnum('payment_type').notNull(),
    subtotal: numeric('subtotal', { precision: 12, scale: 2 }).notNull().default('0.00'),
    discountTotal: numeric('discount_total', { precision: 12, scale: 2 }).notNull().default('0.00'),
    vatAmount: numeric('vat_amount', { precision: 12, scale: 2 }).notNull().default('0.00'),
    total: numeric('total', { precision: 12, scale: 2 }).notNull().default('0.00'),
    paidAmount: numeric('paid_amount', { precision: 12, scale: 2 }).notNull().default('0.00'),
    remainingAmount: numeric('remaining_amount', { precision: 12, scale: 2 }).notNull().default('0.00'),
    status: docStatusEnum('status').notNull().default('completed'),
    source: saleSourceEnum('source').notNull().default('store'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('sales_branch_invoice_uq').on(t.branchId, t.invoiceNo)],
);

// 18. serial_units
export const serialUnits = pgTable(
  'serial_units',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    productId: bigint('product_id', { mode: 'number' })
      .notNull()
      .references(() => products.id, { onDelete: 'restrict' }),
    serialNumber: varchar('serial_number', { length: 60 }).notNull().unique(),
    imei: varchar('imei', { length: 20 }).unique(),
    branchId: bigint('branch_id', { mode: 'number' })
      .notNull()
      .references(() => branches.id, { onDelete: 'restrict' }),
    status: serialStatusEnum('status').notNull().default('in_stock'),
    supplierId: bigint('supplier_id', { mode: 'number' }).references(() => suppliers.id, {
      onDelete: 'set null',
    }),
    purchaseId: bigint('purchase_id', { mode: 'number' }).references(() => purchases.id, {
      onDelete: 'set null',
    }),
    acquisitionType: acquisitionTypeEnum('acquisition_type').notNull().default('supplier'),
    acquiredFromCustomerId: bigint('acquired_from_customer_id', { mode: 'number' }).references(
      () => customers.id,
      { onDelete: 'set null' },
    ),
    costPrice: numeric('cost_price', { precision: 12, scale: 2 }).notNull().default('0.00'),
    acquiredAt: date('acquired_at').notNull().defaultNow(),
    soldAt: timestamp('sold_at', { withTimezone: true }),
    soldInvoiceId: bigint('sold_invoice_id', { mode: 'number' }).references(() => sales.id, {
      onDelete: 'set null',
    }),
    customerId: bigint('customer_id', { mode: 'number' }).references(() => customers.id, {
      onDelete: 'set null',
    }),
  },
  (t) => [index('serial_units_branch_status_idx').on(t.branchId, t.status)],
);

// 19. stock_levels
export const stockLevels = pgTable(
  'stock_levels',
  {
    productId: bigint('product_id', { mode: 'number' })
      .notNull()
      .references(() => products.id, { onDelete: 'restrict' }),
    branchId: bigint('branch_id', { mode: 'number' })
      .notNull()
      .references(() => branches.id, { onDelete: 'restrict' }),
    qtyOnHand: numeric('qty_on_hand', { precision: 12, scale: 2 }).notNull().default('0.00'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.productId, t.branchId] }),
    check('stock_levels_non_negative_chk', sql`${t.qtyOnHand} >= 0`),
  ],
);

// 20. stock_movements
export const stockMovements = pgTable(
  'stock_movements',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    productId: bigint('product_id', { mode: 'number' })
      .notNull()
      .references(() => products.id, { onDelete: 'restrict' }),
    branchId: bigint('branch_id', { mode: 'number' })
      .notNull()
      .references(() => branches.id, { onDelete: 'restrict' }),
    serialUnitId: bigint('serial_unit_id', { mode: 'number' }).references(() => serialUnits.id, {
      onDelete: 'set null',
    }),
    qty: numeric('qty', { precision: 12, scale: 2 }).notNull(),
    direction: movementDirectionEnum('direction').notNull(),
    reason: movementReasonEnum('reason').notNull(),
    refType: varchar('ref_type', { length: 30 }).notNull(),
    refId: bigint('ref_id', { mode: 'number' }).notNull(),
    userId: bigint('user_id', { mode: 'number' })
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    note: text('note'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('stock_movements_ref_idx').on(t.refType, t.refId),
    index('stock_movements_prod_branch_idx').on(t.productId, t.branchId),
  ],
);

// 21. reorder_rules
export const reorderRules = pgTable(
  'reorder_rules',
  {
    productId: bigint('product_id', { mode: 'number' })
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    branchId: bigint('branch_id', { mode: 'number' })
      .notNull()
      .references(() => branches.id, { onDelete: 'cascade' }),
    reorderLevel: numeric('reorder_level', { precision: 12, scale: 2 }).notNull().default('0.00'),
  },
  (t) => [primaryKey({ columns: [t.productId, t.branchId] })],
);

// 22. barcode_labels
export const barcodeLabels = pgTable('barcode_labels', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  productId: bigint('product_id', { mode: 'number' }).references(() => products.id, {
    onDelete: 'cascade',
  }),
  serialUnitId: bigint('serial_unit_id', { mode: 'number' }).references(() => serialUnits.id, {
    onDelete: 'cascade',
  }),
  code: varchar('code', { length: 60 }).notNull().unique(),
  labelSize: varchar('label_size', { length: 20 }).notNull().default('40x25mm'),
  printedAt: timestamp('printed_at', { withTimezone: true }),
  printedBy: bigint('printed_by', { mode: 'number' }).references(() => users.id, {
    onDelete: 'set null',
  }),
});

// ============================================================
// C. INTER-BRANCH TRANSFERS (2 tables)
// ============================================================

// 23. stock_transfers
export const stockTransfers = pgTable('stock_transfers', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  transferNo: varchar('transfer_no', { length: 30 }).notNull().unique(),
  fromBranchId: bigint('from_branch_id', { mode: 'number' })
    .notNull()
    .references(() => branches.id, { onDelete: 'restrict' }),
  toBranchId: bigint('to_branch_id', { mode: 'number' })
    .notNull()
    .references(() => branches.id, { onDelete: 'restrict' }),
  status: transferStatusEnum('status').notNull().default('draft'),
  createdBy: bigint('created_by', { mode: 'number' })
    .notNull()
    .references(() => users.id, { onDelete: 'restrict' }),
  receivedBy: bigint('received_by', { mode: 'number' }).references(() => users.id, {
    onDelete: 'set null',
  }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  completedAt: timestamp('completed_at', { withTimezone: true }),
  notes: text('notes'),
});

// 24. stock_transfer_items
export const stockTransferItems = pgTable('stock_transfer_items', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  transferId: bigint('transfer_id', { mode: 'number' })
    .notNull()
    .references(() => stockTransfers.id, { onDelete: 'cascade' }),
  productId: bigint('product_id', { mode: 'number' })
    .notNull()
    .references(() => products.id, { onDelete: 'restrict' }),
  serialUnitId: bigint('serial_unit_id', { mode: 'number' }).references(() => serialUnits.id, {
    onDelete: 'set null',
  }),
  qty: numeric('qty', { precision: 12, scale: 2 }).notNull(),
});

// ============================================================
// D. STOCK COUNTS (2 tables)
// ============================================================

// 25. stock_counts
export const stockCounts = pgTable('stock_counts', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  countNo: varchar('count_no', { length: 30 }).notNull().unique(),
  branchId: bigint('branch_id', { mode: 'number' })
    .notNull()
    .references(() => branches.id, { onDelete: 'restrict' }),
  status: stockCountStatusEnum('status').notNull().default('draft'),
  countedBy: bigint('counted_by', { mode: 'number' })
    .notNull()
    .references(() => users.id, { onDelete: 'restrict' }),
  approvedBy: bigint('approved_by', { mode: 'number' }).references(() => users.id, {
    onDelete: 'set null',
  }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  approvedAt: timestamp('approved_at', { withTimezone: true }),
});

// 26. stock_count_items
export const stockCountItems = pgTable('stock_count_items', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  countId: bigint('count_id', { mode: 'number' })
    .notNull()
    .references(() => stockCounts.id, { onDelete: 'cascade' }),
  productId: bigint('product_id', { mode: 'number' })
    .notNull()
    .references(() => products.id, { onDelete: 'restrict' }),
  serialUnitId: bigint('serial_unit_id', { mode: 'number' }).references(() => serialUnits.id, {
    onDelete: 'set null',
  }),
  recordedQty: numeric('recorded_qty', { precision: 12, scale: 2 }).notNull(),
  countedQty: numeric('counted_qty', { precision: 12, scale: 2 }).notNull(),
  difference: numeric('difference', { precision: 12, scale: 2 }).notNull(),
  costValue: numeric('cost_value', { precision: 12, scale: 2 }).notNull().default('0.00'),
});

// ============================================================
// I & J. WALLETS & DRAWERS (declared before payments/expenses)
// ============================================================

// 44. wallets
export const wallets = pgTable('wallets', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  branchId: bigint('branch_id', { mode: 'number' })
    .notNull()
    .references(() => branches.id, { onDelete: 'restrict' }),
  name: varchar('name', { length: 80 }).notNull(),
  provider: varchar('provider', { length: 60 }).notNull(),
  walletType: varchar('wallet_type', { length: 40 }).notNull().default('mobile_wallet'),
  phoneNumber: varchar('phone_number', { length: 20 }).notNull(),
  responsibleEmployeeId: bigint('responsible_employee_id', { mode: 'number' }).references(
    () => employees.id,
    { onDelete: 'set null' },
  ),
  balance: numeric('balance', { precision: 12, scale: 2 }).notNull().default('0.00'),
  maxBalance: numeric('max_balance', { precision: 12, scale: 2 }).notNull().default('200000.00'),
  minDeposit: numeric('min_deposit', { precision: 12, scale: 2 }).notNull().default('10.00'),
  maxDeposit: numeric('max_deposit', { precision: 12, scale: 2 }).notNull().default('60000.00'),
  minWithdraw: numeric('min_withdraw', { precision: 12, scale: 2 }).notNull().default('10.00'),
  maxWithdraw: numeric('max_withdraw', { precision: 12, scale: 2 }).notNull().default('60000.00'),
  dailyLimit: numeric('daily_limit', { precision: 12, scale: 2 }).notNull().default('60000.00'),
  monthlyLimit: numeric('monthly_limit', { precision: 12, scale: 2 }).notNull().default('200000.00'),
  internalDailyLimit: numeric('internal_daily_limit', { precision: 12, scale: 2 }).notNull().default('60000.00'),
  externalDailyLimit: numeric('external_daily_limit', { precision: 12, scale: 2 }).notNull().default('60000.00'),
  active: boolean('active').notNull().default(true),
});

// 46. drawers
export const drawers = pgTable(
  'drawers',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    branchId: bigint('branch_id', { mode: 'number' })
      .notNull()
      .references(() => branches.id, { onDelete: 'restrict' }),
    type: drawerTypeEnum('type').notNull(),
    name: varchar('name', { length: 80 }).notNull(),
    active: boolean('active').notNull().default(true),
  },
  (t) => [uniqueIndex('drawers_branch_type_uq').on(t.branchId, t.type)],
);

// 45. wallet_transactions
export const walletTransactions = pgTable('wallet_transactions', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  walletId: bigint('wallet_id', { mode: 'number' })
    .notNull()
    .references(() => wallets.id, { onDelete: 'restrict' }),
  branchId: bigint('branch_id', { mode: 'number' })
    .notNull()
    .references(() => branches.id, { onDelete: 'restrict' }),
  type: walletTxTypeEnum('type').notNull(),
  amount: numeric('amount', { precision: 12, scale: 2 }).notNull(),
  feeAmount: numeric('fee_amount', { precision: 12, scale: 2 }).notNull().default('0.00'),
  counterpartyPhone: varchar('counterparty_phone', { length: 20 }),
  counterpartyName: varchar('counterparty_name', { length: 120 }),
  refNo: varchar('ref_no', { length: 40 }),
  isExternal: boolean('is_external').notNull().default(false),
  overrideReason: text('override_reason'),
  userId: bigint('user_id', { mode: 'number' })
    .notNull()
    .references(() => users.id, { onDelete: 'restrict' }),
  shiftId: bigint('shift_id', { mode: 'number' }).references(() => shifts.id, {
    onDelete: 'set null',
  }),
  drawerId: bigint('drawer_id', { mode: 'number' }).references(() => drawers.id, {
    onDelete: 'set null',
  }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

// 47. drawer_sessions
export const drawerSessions = pgTable('drawer_sessions', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  drawerId: bigint('drawer_id', { mode: 'number' })
    .notNull()
    .references(() => drawers.id, { onDelete: 'restrict' }),
  shiftId: bigint('shift_id', { mode: 'number' })
    .notNull()
    .references(() => shifts.id, { onDelete: 'restrict' }),
  openingBalance: numeric('opening_balance', { precision: 12, scale: 2 }).notNull(),
  expectedBalance: numeric('expected_balance', { precision: 12, scale: 2 }),
  countedBalance: numeric('counted_balance', { precision: 12, scale: 2 }),
  difference: numeric('difference', { precision: 12, scale: 2 }),
  differenceReason: text('difference_reason'),
  openedBy: bigint('opened_by', { mode: 'number' })
    .notNull()
    .references(() => users.id, { onDelete: 'restrict' }),
  closedBy: bigint('closed_by', { mode: 'number' }).references(() => users.id, {
    onDelete: 'set null',
  }),
  openedAt: timestamp('opened_at', { withTimezone: true }).notNull().defaultNow(),
  closedAt: timestamp('closed_at', { withTimezone: true }),
});

// 48. cash_movements
export const cashMovements = pgTable(
  'cash_movements',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    drawerId: bigint('drawer_id', { mode: 'number' })
      .notNull()
      .references(() => drawers.id, { onDelete: 'restrict' }),
    branchId: bigint('branch_id', { mode: 'number' })
      .notNull()
      .references(() => branches.id, { onDelete: 'restrict' }),
    direction: movementDirectionEnum('direction').notNull(),
    amount: numeric('amount', { precision: 12, scale: 2 }).notNull(),
    refType: varchar('ref_type', { length: 30 }).notNull(),
    refId: bigint('ref_id', { mode: 'number' }).notNull(),
    note: text('note'),
    userId: bigint('user_id', { mode: 'number' })
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    shiftId: bigint('shift_id', { mode: 'number' }).references(() => shifts.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('cash_movements_ref_idx').on(t.refType, t.refId)],
);

// 49. day_closes
export const dayCloses = pgTable(
  'day_closes',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    branchId: bigint('branch_id', { mode: 'number' })
      .notNull()
      .references(() => branches.id, { onDelete: 'restrict' }),
    businessDate: date('business_date').notNull(),
    summaryJson: jsonb('summary_json').notNull(),
    notes: text('notes'),
    closedBy: bigint('closed_by', { mode: 'number' })
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    sentAt: timestamp('sent_at', { withTimezone: true }),
  },
  (t) => [uniqueIndex('day_closes_branch_date_uq').on(t.branchId, t.businessDate)],
);

// ============================================================
// E. PURCHASES & SUPPLIERS (remaining 3 + goods receipts)
// ============================================================

// 29. purchase_items
export const purchaseItems = pgTable('purchase_items', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  purchaseId: bigint('purchase_id', { mode: 'number' })
    .notNull()
    .references(() => purchases.id, { onDelete: 'cascade' }),
  productId: bigint('product_id', { mode: 'number' })
    .notNull()
    .references(() => products.id, { onDelete: 'restrict' }),
  serialUnitId: bigint('serial_unit_id', { mode: 'number' }).references(() => serialUnits.id, {
    onDelete: 'set null',
  }),
  qty: numeric('qty', { precision: 12, scale: 2 }).notNull(),
  receivedQty: numeric('received_qty', { precision: 12, scale: 2 }).notNull().default('0.00'),
  unitCost: numeric('unit_cost', { precision: 12, scale: 2 }).notNull(),
});

// 78. goods_receipts (supports partial/complete receiving per PDF p.129)
export const goodsReceipts = pgTable('goods_receipts', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  receiptNo: varchar('receipt_no', { length: 30 }).notNull().unique(),
  purchaseId: bigint('purchase_id', { mode: 'number' })
    .notNull()
    .references(() => purchases.id, { onDelete: 'restrict' }),
  branchId: bigint('branch_id', { mode: 'number' })
    .notNull()
    .references(() => branches.id, { onDelete: 'restrict' }),
  receivedBy: bigint('received_by', { mode: 'number' })
    .notNull()
    .references(() => users.id, { onDelete: 'restrict' }),
  notes: text('notes'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

// 79. goods_receipt_items
export const goodsReceiptItems = pgTable('goods_receipt_items', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  goodsReceiptId: bigint('goods_receipt_id', { mode: 'number' })
    .notNull()
    .references(() => goodsReceipts.id, { onDelete: 'cascade' }),
  purchaseItemId: bigint('purchase_item_id', { mode: 'number' })
    .notNull()
    .references(() => purchaseItems.id, { onDelete: 'restrict' }),
  productId: bigint('product_id', { mode: 'number' })
    .notNull()
    .references(() => products.id, { onDelete: 'restrict' }),
  serialUnitId: bigint('serial_unit_id', { mode: 'number' }).references(() => serialUnits.id, {
    onDelete: 'set null',
  }),
  qtyReceived: numeric('qty_received', { precision: 12, scale: 2 }).notNull(),
});

// 30. supplier_payments
export const supplierPayments = pgTable('supplier_payments', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  supplierId: bigint('supplier_id', { mode: 'number' })
    .notNull()
    .references(() => suppliers.id, { onDelete: 'restrict' }),
  purchaseId: bigint('purchase_id', { mode: 'number' }).references(() => purchases.id, {
    onDelete: 'restrict',
  }),
  amount: numeric('amount', { precision: 12, scale: 2 }).notNull(),
  method: cashWalletMethodEnum('method').notNull(),
  drawerId: bigint('drawer_id', { mode: 'number' }).references(() => drawers.id, {
    onDelete: 'set null',
  }),
  walletId: bigint('wallet_id', { mode: 'number' }).references(() => wallets.id, {
    onDelete: 'set null',
  }),
  userId: bigint('user_id', { mode: 'number' })
    .notNull()
    .references(() => users.id, { onDelete: 'restrict' }),
  note: text('note'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

// 31. customer_acquisitions
export const customerAcquisitions = pgTable('customer_acquisitions', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  customerId: bigint('customer_id', { mode: 'number' })
    .notNull()
    .references(() => customers.id, { onDelete: 'restrict' }),
  productId: bigint('product_id', { mode: 'number' })
    .notNull()
    .references(() => products.id, { onDelete: 'restrict' }),
  serialUnitId: bigint('serial_unit_id', { mode: 'number' })
    .notNull()
    .references(() => serialUnits.id, { onDelete: 'restrict' }),
  cost: numeric('cost', { precision: 12, scale: 2 }).notNull(),
  paidAmount: numeric('paid_amount', { precision: 12, scale: 2 }).notNull(),
  paymentMethod: cashWalletMethodEnum('payment_method').notNull(),
  branchId: bigint('branch_id', { mode: 'number' })
    .notNull()
    .references(() => branches.id, { onDelete: 'restrict' }),
  userId: bigint('user_id', { mode: 'number' })
    .notNull()
    .references(() => users.id, { onDelete: 'restrict' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

// ============================================================
// F. SALES, ITEMS, PAYMENTS & RETURNS (remaining 4 tables)
// ============================================================

// 33. sale_items
export const saleItems = pgTable('sale_items', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  saleId: bigint('sale_id', { mode: 'number' })
    .notNull()
    .references(() => sales.id, { onDelete: 'cascade' }),
  productId: bigint('product_id', { mode: 'number' })
    .notNull()
    .references(() => products.id, { onDelete: 'restrict' }),
  serialUnitId: bigint('serial_unit_id', { mode: 'number' }).references(() => serialUnits.id, {
    onDelete: 'set null',
  }),
  qty: numeric('qty', { precision: 12, scale: 2 }).notNull(),
  unitPrice: numeric('unit_price', { precision: 12, scale: 2 }).notNull(),
  discount: numeric('discount', { precision: 12, scale: 2 }).notNull().default('0.00'),
  lineTotal: numeric('line_total', { precision: 12, scale: 2 }).notNull(),
  warrantyMonths: smallint('warranty_months').notNull().default(0),
  costAtSale: numeric('cost_at_sale', { precision: 12, scale: 2 }).notNull().default('0.00'),
  commissionPercent: numeric('commission_percent', { precision: 5, scale: 2 }).notNull().default('0.00'),
  commissionAmount: numeric('commission_amount', { precision: 12, scale: 2 }).notNull().default('0.00'),
});

// 34. sale_payments
export const salePayments = pgTable('sale_payments', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  saleId: bigint('sale_id', { mode: 'number' })
    .notNull()
    .references(() => sales.id, { onDelete: 'cascade' }),
  method: paymentMethodEnum('method').notNull(),
  amount: numeric('amount', { precision: 12, scale: 2 }).notNull(),
  walletId: bigint('wallet_id', { mode: 'number' }).references(() => wallets.id, {
    onDelete: 'set null',
  }),
  drawerId: bigint('drawer_id', { mode: 'number' }).references(() => drawers.id, {
    onDelete: 'set null',
  }),
  refNo: varchar('ref_no', { length: 60 }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

// 35. sale_returns
export const saleReturns = pgTable('sale_returns', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  returnNo: varchar('return_no', { length: 30 }).notNull().unique(),
  saleId: bigint('sale_id', { mode: 'number' })
    .notNull()
    .references(() => sales.id, { onDelete: 'restrict' }),
  branchId: bigint('branch_id', { mode: 'number' })
    .notNull()
    .references(() => branches.id, { onDelete: 'restrict' }),
  reason: text('reason').notNull(),
  underWarranty: boolean('under_warranty').notNull().default(false),
  amountDifference: numeric('amount_difference', { precision: 12, scale: 2 }).notNull().default('0.00'),
  refundMethod: paymentMethodEnum('refund_method').notNull(),
  drawerId: bigint('drawer_id', { mode: 'number' }).references(() => drawers.id, {
    onDelete: 'set null',
  }),
  userId: bigint('user_id', { mode: 'number' })
    .notNull()
    .references(() => users.id, { onDelete: 'restrict' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

// 36. sale_return_items
export const saleReturnItems = pgTable('sale_return_items', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  returnId: bigint('return_id', { mode: 'number' })
    .notNull()
    .references(() => saleReturns.id, { onDelete: 'cascade' }),
  productId: bigint('product_id', { mode: 'number' })
    .notNull()
    .references(() => products.id, { onDelete: 'restrict' }),
  serialUnitId: bigint('serial_unit_id', { mode: 'number' }).references(() => serialUnits.id, {
    onDelete: 'set null',
  }),
  qty: numeric('qty', { precision: 12, scale: 2 }).notNull(),
  unitPrice: numeric('unit_price', { precision: 12, scale: 2 }).notNull(),
  defective: boolean('defective').notNull().default(false),
});

// ============================================================
// G. DEFERRED SALES & RECEIVABLES (2 tables)
// ============================================================

// 37. receivables
export const receivables = pgTable('receivables', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  customerId: bigint('customer_id', { mode: 'number' })
    .notNull()
    .references(() => customers.id, { onDelete: 'restrict' }),
  saleId: bigint('sale_id', { mode: 'number' })
    .notNull()
    .unique()
    .references(() => sales.id, { onDelete: 'restrict' }),
  branchId: bigint('branch_id', { mode: 'number' })
    .notNull()
    .references(() => branches.id, { onDelete: 'restrict' }),
  originalAmount: numeric('original_amount', { precision: 12, scale: 2 }).notNull(),
  paidAmount: numeric('paid_amount', { precision: 12, scale: 2 }).notNull().default('0.00'),
  remainingAmount: numeric('remaining_amount', { precision: 12, scale: 2 }).notNull(),
  status: receivableStatusEnum('status').notNull().default('unpaid'),
  dueDate: date('due_date').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

// ============================================================
// SECTION 4: INSTALLMENTS (7 tables — pages 105–109)
// ============================================================

// 68. installment_plans
export const installmentPlans = pgTable('installment_plans', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  branchId: bigint('branch_id', { mode: 'number' }).references(() => branches.id, {
    onDelete: 'cascade',
  }),
  nameAr: varchar('name_ar', { length: 80 }).notNull(),
  durationMonths: smallint('duration_months').notNull(),
  annualReturnPct: numeric('annual_return_pct', { precision: 5, scale: 2 }).notNull(),
  downPaymentMinPct: numeric('down_payment_min_pct', { precision: 5, scale: 2 }).notNull().default('0.00'),
  maxAmount: numeric('max_amount', { precision: 12, scale: 2 }),
  graceDays: smallint('grace_days').notNull().default(3),
  lateFeeType: lateFeeTypeEnum('late_fee_type').notNull().default('none'),
  lateFeeValue: numeric('late_fee_value', { precision: 12, scale: 2 }),
  guarantorRequired: boolean('guarantor_required').notNull().default(false),
  earlySettleDiscount: boolean('early_settle_discount').notNull().default(true),
  active: boolean('active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

// 69. installment_contracts
export const installmentContracts = pgTable(
  'installment_contracts',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    contractNo: varchar('contract_no', { length: 30 }).notNull().unique(),
    branchId: bigint('branch_id', { mode: 'number' })
      .notNull()
      .references(() => branches.id, { onDelete: 'restrict' }),
    customerId: bigint('customer_id', { mode: 'number' })
      .notNull()
      .references(() => customers.id, { onDelete: 'restrict' }),
    saleId: bigint('sale_id', { mode: 'number' })
      .notNull()
      .unique()
      .references(() => sales.id, { onDelete: 'restrict' }),
    receivableId: bigint('receivable_id', { mode: 'number' })
      .notNull()
      .references(() => receivables.id, { onDelete: 'restrict' }),
    planId: bigint('plan_id', { mode: 'number' })
      .notNull()
      .references(() => installmentPlans.id, { onDelete: 'restrict' }),
    contractDate: date('contract_date').notNull(),
    cashPrice: numeric('cash_price', { precision: 12, scale: 2 }).notNull(),
    downPayment: numeric('down_payment', { precision: 12, scale: 2 }).notNull(),
    financedAmount: numeric('financed_amount', { precision: 12, scale: 2 }).notNull(),
    annualReturnPct: numeric('annual_return_pct', { precision: 5, scale: 2 }).notNull(),
    totalReturnAmount: numeric('total_return_amount', { precision: 12, scale: 2 }).notNull(),
    totalSalePrice: numeric('total_sale_price', { precision: 12, scale: 2 }).notNull(),
    durationMonths: smallint('duration_months').notNull(),
    installmentCount: smallint('installment_count').notNull(),
    installmentAmount: numeric('installment_amount', { precision: 12, scale: 2 }).notNull(),
    firstDueDate: date('first_due_date').notNull(),
    dueDay: smallint('due_day').notNull(),
    graceDays: smallint('grace_days').notNull().default(3),
    lateFeeType: lateFeeTypeEnum('late_fee_type').notNull().default('none'),
    lateFeeValue: numeric('late_fee_value', { precision: 12, scale: 2 }),
    financedBy: financedByEnum('financed_by').notNull().default('store'),
    guarantorName: varchar('guarantor_name', { length: 160 }),
    guarantorPhone: varchar('guarantor_phone', { length: 20 }),
    guarantorNationalId: varchar('guarantor_national_id', { length: 20 }),
    status: contractStatusEnum('status').notNull().default('draft'),
    version: smallint('version').notNull().default(1),
    signedAt: timestamp('signed_at', { withTimezone: true }),
    approvedBy: bigint('approved_by', { mode: 'number' }).references(() => users.id, {
      onDelete: 'set null',
    }),
    cancelReason: text('cancel_reason'),
    createdBy: bigint('created_by', { mode: 'number' })
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('inst_contracts_branch_status_idx').on(t.branchId, t.status),
    index('inst_contracts_customer_idx').on(t.customerId),
    check('inst_financed_chk', sql`${t.financedAmount} = ${t.cashPrice} - ${t.downPayment}`),
    check('inst_total_chk', sql`${t.totalSalePrice} = ${t.financedAmount} + ${t.totalReturnAmount}`),
  ],
);

// 70. installment_contract_items
export const installmentContractItems = pgTable('installment_contract_items', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  contractId: bigint('contract_id', { mode: 'number' })
    .notNull()
    .references(() => installmentContracts.id, { onDelete: 'cascade' }),
  saleItemId: bigint('sale_item_id', { mode: 'number' })
    .notNull()
    .references(() => saleItems.id, { onDelete: 'restrict' }),
  productId: bigint('product_id', { mode: 'number' })
    .notNull()
    .references(() => products.id, { onDelete: 'restrict' }),
  serialUnitId: bigint('serial_unit_id', { mode: 'number' }).references(() => serialUnits.id, {
    onDelete: 'set null',
  }),
  description: varchar('description', { length: 200 }).notNull(),
  cashPrice: numeric('cash_price', { precision: 12, scale: 2 }).notNull(),
  warrantyMonths: smallint('warranty_months').notNull().default(0),
});

// 71. installments
export const installments = pgTable(
  'installments',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    contractId: bigint('contract_id', { mode: 'number' })
      .notNull()
      .references(() => installmentContracts.id, { onDelete: 'restrict' }),
    version: smallint('version').notNull().default(1),
    seq: smallint('seq').notNull(),
    dueDate: date('due_date').notNull(),
    amount: numeric('amount', { precision: 12, scale: 2 }).notNull(),
    paidAmount: numeric('paid_amount', { precision: 12, scale: 2 }).notNull().default('0.00'),
    lateFeeAmount: numeric('late_fee_amount', { precision: 12, scale: 2 }).notNull().default('0.00'),
    status: installmentStatusEnum('status').notNull().default('pending'),
    paidAt: timestamp('paid_at', { withTimezone: true }),
    notes: text('notes'),
  },
  (t) => [
    uniqueIndex('installments_contract_ver_seq_uq').on(t.contractId, t.version, t.seq),
    index('installments_due_status_idx').on(t.dueDate, t.status),
  ],
);

// 38. receivable_payments (includes the 5 installment extension columns from PDF p.107)
export const receivablePayments = pgTable(
  'receivable_payments',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    receivableId: bigint('receivable_id', { mode: 'number' })
      .notNull()
      .references(() => receivables.id, { onDelete: 'restrict' }),
    customerId: bigint('customer_id', { mode: 'number' })
      .notNull()
      .references(() => customers.id, { onDelete: 'restrict' }),
    amount: numeric('amount', { precision: 12, scale: 2 }).notNull(),
    method: cashWalletMethodEnum('method').notNull(),
    drawerId: bigint('drawer_id', { mode: 'number' }).references(() => drawers.id, {
      onDelete: 'set null',
    }),
    walletId: bigint('wallet_id', { mode: 'number' }).references(() => wallets.id, {
      onDelete: 'set null',
    }),
    shiftId: bigint('shift_id', { mode: 'number' })
      .notNull()
      .references(() => shifts.id, { onDelete: 'restrict' }),
    userId: bigint('user_id', { mode: 'number' })
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    installmentId: bigint('installment_id', { mode: 'number' }).references(() => installments.id, {
      onDelete: 'set null',
    }),
    receiptNo: varchar('receipt_no', { length: 30 }).unique(),
    lateFeeAmount: numeric('late_fee_amount', { precision: 12, scale: 2 }).notNull().default('0.00'),
    reversedBy: bigint('reversed_by', { mode: 'number' }).references(
      (): AnyPgColumn => receivablePayments.id,
      { onDelete: 'set null' },
    ),
    reversedAt: timestamp('reversed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('receivable_payments_installment_idx').on(t.installmentId)],
);

// 72. installment_settlements
export const installmentSettlements = pgTable('installment_settlements', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  contractId: bigint('contract_id', { mode: 'number' })
    .notNull()
    .references(() => installmentContracts.id, { onDelete: 'restrict' }),
  settlementNo: varchar('settlement_no', { length: 30 }).notNull().unique(),
  type: settlementTypeEnum('type').notNull(),
  settlementDate: date('settlement_date').notNull(),
  remainingPrincipal: numeric('remaining_principal', { precision: 12, scale: 2 }).notNull(),
  remainingReturn: numeric('remaining_return', { precision: 12, scale: 2 }).notNull(),
  discountAmount: numeric('discount_amount', { precision: 12, scale: 2 }).notNull().default('0.00'),
  paidAmount: numeric('paid_amount', { precision: 12, scale: 2 }).notNull().default('0.00'),
  newContractId: bigint('new_contract_id', { mode: 'number' }).references(
    () => installmentContracts.id,
    { onDelete: 'set null' },
  ),
  reason: text('reason').notNull(),
  approvedBy: bigint('approved_by', { mode: 'number' })
    .notNull()
    .references(() => users.id, { onDelete: 'restrict' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

// 73. installment_followups
export const installmentFollowups = pgTable(
  'installment_followups',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    contractId: bigint('contract_id', { mode: 'number' })
      .notNull()
      .references(() => installmentContracts.id, { onDelete: 'restrict' }),
    installmentId: bigint('installment_id', { mode: 'number' }).references(() => installments.id, {
      onDelete: 'set null',
    }),
    type: followupTypeEnum('type').notNull(),
    auto: boolean('auto').notNull().default(false),
    byUserId: bigint('by_user_id', { mode: 'number' }).references(() => users.id, {
      onDelete: 'set null',
    }),
    at: timestamp('at', { withTimezone: true }).notNull().defaultNow(),
    result: text('result').notNull(),
    promiseDate: date('promise_date'),
    nextActionDate: date('next_action_date'),
  },
  (t) => [index('inst_followups_contract_at_idx').on(t.contractId, t.at)],
);

// 74. installment_documents
export const installmentDocuments = pgTable('installment_documents', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  contractId: bigint('contract_id', { mode: 'number' })
    .notNull()
    .references(() => installmentContracts.id, { onDelete: 'restrict' }),
  kind: contractDocKindEnum('kind').notNull(),
  fileRef: varchar('file_ref', { length: 255 }).notNull(),
  uploadedBy: bigint('uploaded_by', { mode: 'number' })
    .notNull()
    .references(() => users.id, { onDelete: 'restrict' }),
  uploadedAt: timestamp('uploaded_at', { withTimezone: true }).notNull().defaultNow(),
  notes: text('notes'),
});

// ============================================================
// H. MAINTENANCE, SPARE PARTS & TECHNICIANS (5 tables)
// ============================================================

// 42. technicians
export const technicians = pgTable('technicians', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  userId: bigint('user_id', { mode: 'number' }).references(() => users.id, {
    onDelete: 'set null',
  }),
  name: varchar('name', { length: 120 }).notNull(),
  phone: varchar('phone', { length: 20 }).notNull(),
  profitSharePercent: numeric('profit_share_percent', { precision: 5, scale: 2 })
    .notNull()
    .default('40.00'),
  active: boolean('active').notNull().default(true),
});

// 39. repair_orders
export const repairOrders = pgTable('repair_orders', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  orderNo: varchar('order_no', { length: 30 }).notNull().unique(),
  branchId: bigint('branch_id', { mode: 'number' })
    .notNull()
    .references(() => branches.id, { onDelete: 'restrict' }),
  customerId: bigint('customer_id', { mode: 'number' })
    .notNull()
    .references(() => customers.id, { onDelete: 'restrict' }),
  deviceType: varchar('device_type', { length: 60 }).notNull(),
  deviceModel: varchar('device_model', { length: 120 }).notNull(),
  serialNumber: varchar('serial_number', { length: 60 }),
  imei: varchar('imei', { length: 20 }),
  reportedFault: text('reported_fault').notNull(),
  accessoriesReceived: text('accessories_received'),
  intakeCondition: text('intake_condition'),
  intakeChecksJson: jsonb('intake_checks_json'),
  intakePhoto: text('intake_photo'),
  receivedBy: bigint('received_by', { mode: 'number' })
    .notNull()
    .references(() => users.id, { onDelete: 'restrict' }),
  status: repairStatusEnum('status').notNull().default('received'),
  technicianId: bigint('technician_id', { mode: 'number' }).references(() => technicians.id, {
    onDelete: 'set null',
  }),
  repairPrice: numeric('repair_price', { precision: 12, scale: 2 }).notNull().default('0.00'),
  technicianCost: numeric('technician_cost', { precision: 12, scale: 2 }).notNull().default('0.00'),
  partsCost: numeric('parts_cost', { precision: 12, scale: 2 }).notNull().default('0.00'),
  profit: numeric('profit', { precision: 12, scale: 2 }).notNull().default('0.00'),
  technicianShare: numeric('technician_share', { precision: 12, scale: 2 }).notNull().default('0.00'),
  shopShare: numeric('shop_share', { precision: 12, scale: 2 }).notNull().default('0.00'),
  warrantyMonths: smallint('warranty_months').notNull().default(0),
  isWarrantyReturn: boolean('is_warranty_return').notNull().default(false),
  parentOrderId: bigint('parent_order_id', { mode: 'number' }).references(
    (): AnyPgColumn => repairOrders.id,
    { onDelete: 'set null' },
  ),
  paidAmount: numeric('paid_amount', { precision: 12, scale: 2 }).notNull().default('0.00'),
  paymentMethod: paymentMethodEnum('payment_method'),
  techNotes: text('tech_notes'),
  promisedAt: date('promised_at'),
  deliveredAt: timestamp('delivered_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

// 40. repair_status_history
export const repairStatusHistory = pgTable('repair_status_history', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  orderId: bigint('order_id', { mode: 'number' })
    .notNull()
    .references(() => repairOrders.id, { onDelete: 'cascade' }),
  status: varchar('status', { length: 24 }).notNull(),
  userId: bigint('user_id', { mode: 'number' })
    .notNull()
    .references(() => users.id, { onDelete: 'restrict' }),
  note: text('note'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

// 41. repair_parts
export const repairParts = pgTable('repair_parts', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  orderId: bigint('order_id', { mode: 'number' })
    .notNull()
    .references(() => repairOrders.id, { onDelete: 'cascade' }),
  productId: bigint('product_id', { mode: 'number' })
    .notNull()
    .references(() => products.id, { onDelete: 'restrict' }),
  qty: numeric('qty', { precision: 12, scale: 2 }).notNull(),
  unitCost: numeric('unit_cost', { precision: 12, scale: 2 }).notNull(),
});

// 43. technician_payouts
export const technicianPayouts = pgTable('technician_payouts', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  technicianId: bigint('technician_id', { mode: 'number' })
    .notNull()
    .references(() => technicians.id, { onDelete: 'restrict' }),
  orderId: bigint('order_id', { mode: 'number' }).references(() => repairOrders.id, {
    onDelete: 'set null',
  }),
  amount: numeric('amount', { precision: 12, scale: 2 }).notNull(),
  method: cashWalletMethodEnum('method').notNull(),
  drawerId: bigint('drawer_id', { mode: 'number' }).references(() => drawers.id, {
    onDelete: 'set null',
  }),
  userId: bigint('user_id', { mode: 'number' })
    .notNull()
    .references(() => users.id, { onDelete: 'restrict' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

// ============================================================
// K. COMMISSIONS (remaining 2 tables)
// ============================================================

// 54. commission_rules
export const commissionRules = pgTable('commission_rules', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  employeeId: bigint('employee_id', { mode: 'number' }).references(() => employees.id, {
    onDelete: 'cascade',
  }),
  itemTreeId: bigint('item_tree_id', { mode: 'number' })
    .notNull()
    .references(() => itemTree.id, { onDelete: 'cascade' }),
  level: smallint('level').notNull(),
  percent: numeric('percent', { precision: 5, scale: 2 }).notNull(),
  effectiveFrom: date('effective_from').notNull(),
  effectiveTo: date('effective_to'),
});

// 55. employee_commission_payouts
export const employeeCommissionPayouts = pgTable('employee_commission_payouts', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  employeeId: bigint('employee_id', { mode: 'number' })
    .notNull()
    .references(() => employees.id, { onDelete: 'restrict' }),
  periodStart: date('period_start').notNull(),
  periodEnd: date('period_end').notNull(),
  amount: numeric('amount', { precision: 12, scale: 2 }).notNull(),
  method: cashWalletMethodEnum('method').notNull(),
  drawerId: bigint('drawer_id', { mode: 'number' }).references(() => drawers.id, {
    onDelete: 'set null',
  }),
  userId: bigint('user_id', { mode: 'number' })
    .notNull()
    .references(() => users.id, { onDelete: 'restrict' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

// ============================================================
// L. EXPENSES & OTHER INCOME (3 tables)
// ============================================================

// 56. expense_categories
export const expenseCategories = pgTable('expense_categories', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  name: varchar('name', { length: 80 }).notNull(),
  type: expenseCatTypeEnum('type').notNull(),
  active: boolean('active').notNull().default(true),
});

// 57. expenses
export const expenses = pgTable('expenses', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  branchId: bigint('branch_id', { mode: 'number' })
    .notNull()
    .references(() => branches.id, { onDelete: 'restrict' }),
  categoryId: bigint('category_id', { mode: 'number' })
    .notNull()
    .references(() => expenseCategories.id, { onDelete: 'restrict' }),
  amount: numeric('amount', { precision: 12, scale: 2 }).notNull(),
  drawerId: bigint('drawer_id', { mode: 'number' }).references(() => drawers.id, {
    onDelete: 'set null',
  }),
  status: expenseStatusEnum('status').notNull().default('paid'),
  paidAt: timestamp('paid_at', { withTimezone: true }),
  receiptPhoto: text('receipt_photo'),
  notes: text('notes'),
  userId: bigint('user_id', { mode: 'number' })
    .notNull()
    .references(() => users.id, { onDelete: 'restrict' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

// 58. other_income
export const otherIncome = pgTable('other_income', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  branchId: bigint('branch_id', { mode: 'number' })
    .notNull()
    .references(() => branches.id, { onDelete: 'restrict' }),
  categoryId: bigint('category_id', { mode: 'number' })
    .notNull()
    .references(() => expenseCategories.id, { onDelete: 'restrict' }),
  amount: numeric('amount', { precision: 12, scale: 2 }).notNull(),
  drawerId: bigint('drawer_id', { mode: 'number' })
    .notNull()
    .references(() => drawers.id, { onDelete: 'restrict' }),
  notes: text('notes'),
  userId: bigint('user_id', { mode: 'number' })
    .notNull()
    .references(() => users.id, { onDelete: 'restrict' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

// ============================================================
// M. PARTNERSHIPS & PROFIT DISTRIBUTION (3 tables)
// ============================================================

// 59. partners
export const partners = pgTable('partners', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  name: varchar('name', { length: 160 }).notNull(),
  phone: varchar('phone', { length: 20 }),
  active: boolean('active').notNull().default(true),
});

// 60. partner_shares
export const partnerShares = pgTable('partner_shares', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  partnerId: bigint('partner_id', { mode: 'number' })
    .notNull()
    .references(() => partners.id, { onDelete: 'restrict' }),
  branchId: bigint('branch_id', { mode: 'number' }).references(() => branches.id, {
    onDelete: 'restrict',
  }),
  percent: numeric('percent', { precision: 5, scale: 2 }).notNull(),
  effectiveFrom: date('effective_from').notNull(),
  effectiveTo: date('effective_to'),
});

// 61. partner_settlements
export const partnerSettlements = pgTable('partner_settlements', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  partnerId: bigint('partner_id', { mode: 'number' })
    .notNull()
    .references(() => partners.id, { onDelete: 'restrict' }),
  periodStart: date('period_start').notNull(),
  periodEnd: date('period_end').notNull(),
  amount: numeric('amount', { precision: 12, scale: 2 }).notNull(),
  method: cashWalletMethodEnum('method').notNull(),
  drawerId: bigint('drawer_id', { mode: 'number' }).references(() => drawers.id, {
    onDelete: 'set null',
  }),
  userId: bigint('user_id', { mode: 'number' })
    .notNull()
    .references(() => users.id, { onDelete: 'restrict' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

// ============================================================
// N. WEBSITE, ETA TAX & DELIVERY (6 tables)
// ============================================================

// 62. channel_orders
export const channelOrders = pgTable('channel_orders', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  source: saleSourceEnum('source').notNull().default('website'),
  externalOrderId: varchar('external_order_id', { length: 60 }).notNull().unique(),
  branchId: bigint('branch_id', { mode: 'number' })
    .notNull()
    .references(() => branches.id, { onDelete: 'restrict' }),
  customerId: bigint('customer_id', { mode: 'number' }).references(() => customers.id, {
    onDelete: 'set null',
  }),
  saleId: bigint('sale_id', { mode: 'number' }).references(() => sales.id, {
    onDelete: 'set null',
  }),
  itemsJson: jsonb('items_json'),
  total: numeric('total', { precision: 12, scale: 2 }).notNull().default('0.00'),
  status: varchar('status', { length: 30 }).notNull().default('pending'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

// 63. tax_settings
export const taxSettings = pgTable('tax_settings', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  branchId: bigint('branch_id', { mode: 'number' }).references(() => branches.id, {
    onDelete: 'cascade',
  }),
  legalName: varchar('legal_name', { length: 200 }).notNull(),
  taxRegistrationNo: varchar('tax_registration_no', { length: 40 }).notNull(),
  etaRegistrationNo: varchar('eta_registration_no', { length: 60 }),
  vatPercent: numeric('vat_percent', { precision: 5, scale: 2 }).notNull().default('14.00'),
  vatEnabled: boolean('vat_enabled').notNull().default(false),
  updatedBy: bigint('updated_by', { mode: 'number' }).references(() => users.id, {
    onDelete: 'set null',
  }),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

// 64. tax_invoices
export const taxInvoices = pgTable('tax_invoices', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  saleId: bigint('sale_id', { mode: 'number' })
    .notNull()
    .unique()
    .references(() => sales.id, { onDelete: 'restrict' }),
  invoiceUuid: uuid('invoice_uuid').notNull().defaultRandom(),
  submittedAt: timestamp('submitted_at', { withTimezone: true }),
  etaReference: varchar('eta_reference', { length: 80 }),
  status: taxInvoiceStatusEnum('status').notNull().default('pending'),
  responseJson: jsonb('response_json'),
});

// 65. delivery_companies
export const deliveryCompanies = pgTable('delivery_companies', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  name: varchar('name', { length: 120 }).notNull(),
  phone: varchar('phone', { length: 20 }),
  feePercent: numeric('fee_percent', { precision: 5, scale: 2 }).notNull().default('0.00'),
  feeFixed: numeric('fee_fixed', { precision: 12, scale: 2 }).notNull().default('0.00'),
  active: boolean('active').notNull().default(true),
});

// 66. delivery_orders
export const deliveryOrders = pgTable('delivery_orders', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  deliveryNo: varchar('delivery_no', { length: 30 }).notNull().unique(),
  saleId: bigint('sale_id', { mode: 'number' })
    .notNull()
    .references(() => sales.id, { onDelete: 'restrict' }),
  branchId: bigint('branch_id', { mode: 'number' })
    .notNull()
    .references(() => branches.id, { onDelete: 'restrict' }),
  customerId: bigint('customer_id', { mode: 'number' })
    .notNull()
    .references(() => customers.id, { onDelete: 'restrict' }),
  address: text('address').notNull(),
  codAmount: numeric('cod_amount', { precision: 12, scale: 2 }).notNull().default('0.00'),
  companyId: bigint('company_id', { mode: 'number' })
    .notNull()
    .references(() => deliveryCompanies.id, { onDelete: 'restrict' }),
  trackingNo: varchar('tracking_no', { length: 60 }),
  status: deliveryOrderStatusEnum('status').notNull().default('created'),
  deliveredAt: timestamp('delivered_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

// 67. delivery_settlements
export const deliverySettlements = pgTable('delivery_settlements', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  companyId: bigint('company_id', { mode: 'number' })
    .notNull()
    .references(() => deliveryCompanies.id, { onDelete: 'restrict' }),
  periodStart: date('period_start').notNull(),
  periodEnd: date('period_end').notNull(),
  collectedAmount: numeric('collected_amount', { precision: 12, scale: 2 }).notNull(),
  feeAmount: numeric('fee_amount', { precision: 12, scale: 2 }).notNull().default('0.00'),
  remittedAmount: numeric('remitted_amount', { precision: 12, scale: 2 }).notNull(),
  drawerId: bigint('drawer_id', { mode: 'number' })
    .notNull()
    .references(() => drawers.id, { onDelete: 'restrict' }),
  userId: bigint('user_id', { mode: 'number' })
    .notNull()
    .references(() => users.id, { onDelete: 'restrict' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});
