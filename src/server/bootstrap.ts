import { eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  branches,
  warehouses,
  roles,
  rolePermissions,
  drawers,
  documentSequences,
  itemTree,
  products,
  serialUnits,
  stockLevels,
  stockMovements,
  reorderRules,
  suppliers,
  customers,
  technicians,
  wallets,
  expenseCategories,
  settings,
  taxSettings,
  whatsappTemplates,
  installmentPlans,
  deliveryCompanies,
  partners,
  partnerShares,
  users,
  employees,
} from '../db/schema.ts';
import { ALL_PERMISSION_KEYS } from './permissions.ts';
import { toCents, fromCents, mulMoneyQty } from './utils.ts';

/**
 * Idempotent reference & realistic Egyptian retail seed data for Jacob Store ERP.
 * Safe to call multiple times — never duplicates rows or overwrites existing balances.
 * Note: Does NOT seed users with unreachable hardcoded passwords; admin claims their account via first-run setup or Google Sign-In.
 */
export async function ensureBaseCatalogSeeded(actorUserId?: number): Promise<{ seeded: boolean }> {
  const existingBranches = await db.select({ id: branches.id }).from(branches).limit(1);
  if (existingBranches.length > 0) {
    return { seeded: false };
  }

  // 1. Branches (exact 3 branches from PDF)
  const insertedBranches = await db
    .insert(branches)
    .values([
      {
        nameAr: 'Palm Hills',
        nameEn: 'Palm Hills',
        address: 'بالم هيلز — العصافرة، الإسكندرية',
        phone: '01001112233',
        active: true,
      },
      {
        nameAr: 'الصفا والمروة',
        nameEn: 'El-Safa & El-Marwa',
        address: 'شارع الصفا والمروة — العصافرة، الإسكندرية',
        phone: '01002223344',
        active: true,
      },
      {
        nameAr: 'أمام مستشفى النيل',
        nameEn: 'In Front of Nile Hospital',
        address: 'أمام مستشفى النيل — الإسكندرية',
        phone: '01003334455',
        active: true,
      },
    ])
    .returning();

  const [b1, b2, b3] = insertedBranches;

  // 2. Warehouses (at least 1 per branch)
  await db.insert(warehouses).values([
    { branchId: b1.id, name: 'مخزن Palm Hills الرئيسي', type: 'main', active: true },
    { branchId: b2.id, name: 'مخزن الصفا والمروة الرئيسي', type: 'main', active: true },
    { branchId: b3.id, name: 'مخزن أمام مستشفى النيل الرئيسي', type: 'main', active: true },
  ]);

  // 3. Drawers (exact 4 drawers per branch: cash, accessories, maintenance, wallets)
  const drawerRows = [];
  for (const br of insertedBranches) {
    drawerRows.push(
      { branchId: br.id, type: 'cash' as const, name: `درج الكاش — ${br.nameAr}`, active: true },
      { branchId: br.id, type: 'accessories' as const, name: `درج الإكسسوار — ${br.nameAr}`, active: true },
      { branchId: br.id, type: 'maintenance' as const, name: `درج الصيانة — ${br.nameAr}`, active: true },
      { branchId: br.id, type: 'wallets' as const, name: `درج المحافظ — ${br.nameAr}`, active: true },
    );
  }
  await db.insert(drawers).values(drawerRows).onConflictDoNothing();

  // 4. Document sequences per branch
  const docTypes = [
    ['sale', 'INV'],
    ['sale_return', 'RET'],
    ['purchase', 'PO'],
    ['goods_receipt', 'GRN'],
    ['stock_transfer', 'TR'],
    ['repair_order', 'R'],
    ['stock_count', 'SC'],
    ['installment_contract', 'IN'],
    ['installment_receipt', 'IR'],
    ['installment_settlement', 'IS'],
    ['delivery_order', 'DLV'],
  ] as const;
  const seqRows = [];
  for (const br of insertedBranches) {
    for (const [docType, prefix] of docTypes) {
      seqRows.push({
        branchId: br.id,
        docType,
        prefix: `${prefix}-${br.id}`,
        nextNo: 1,
      });
    }
  }
  await db.insert(documentSequences).values(seqRows).onConflictDoNothing();

  // 5. Roles & granular permissions
  const roleDefs = [
    { key: 'admin', name: 'أدمن / المالك' },
    { key: 'seller', name: 'بائع / كاشير' },
    { key: 'technician', name: 'فني صيانة' },
    { key: 'warehouse', name: 'أمين مخزن' },
  ];
  for (const r of roleDefs) {
    await db.insert(roles).values(r).onConflictDoNothing();
  }
  const allRoles = await db.select().from(roles);
  const roleMap = new Map(allRoles.map((r) => [r.key, r.id]));

  const sellerPerms = new Set([
    'give_discount',
    'close_drawer',
    'installment.contract.create',
    'installment.collect',
    'installment.view',
  ]);
  const techPerms = new Set(['installment.view']);
  const warehousePerms = new Set(['adjust_stock', 'view_reports']);

  const permRows = [];
  for (const [key, roleId] of roleMap.entries()) {
    for (const permKey of ALL_PERMISSION_KEYS) {
      let allowed = false;
      if (key === 'admin') allowed = true;
      else if (key === 'seller') allowed = sellerPerms.has(permKey);
      else if (key === 'technician') allowed = techPerms.has(permKey);
      else if (key === 'warehouse') allowed = warehousePerms.has(permKey);
      permRows.push({ roleId, permissionKey: permKey, allowed });
    }
  }
  await db.insert(rolePermissions).values(permRows).onConflictDoNothing();

  // 6. 3-level item_tree (مجموعة الصنف -> نوع الصنف -> اسم الصنف)
  const [grpPhones] = await db
    .insert(itemTree)
    .values({ level: 1, nameAr: 'موبايلات', nameEn: 'Phones', sortOrder: 1 })
    .returning();
  const [grpAccessories] = await db
    .insert(itemTree)
    .values({ level: 1, nameAr: 'إكسسوارات', nameEn: 'Accessories', sortOrder: 2 })
    .returning();
  const [grpVape] = await db
    .insert(itemTree)
    .values({ level: 1, nameAr: 'فيب', nameEn: 'Vape', sortOrder: 3 })
    .returning();
  const [grpGaming] = await db
    .insert(itemTree)
    .values({ level: 1, nameAr: 'جيمنج', nameEn: 'Gaming', sortOrder: 4 })
    .returning();
  const [grpSpare] = await db
    .insert(itemTree)
    .values({ level: 1, nameAr: 'قطع غيار', nameEn: 'Spare Parts', sortOrder: 5 })
    .returning();

  const [typeNewPhones] = await db
    .insert(itemTree)
    .values({ parentId: grpPhones.id, level: 2, nameAr: 'موبايلات جديدة', nameEn: 'New Phones', sortOrder: 1 })
    .returning();
  const [typeUsedPhones] = await db
    .insert(itemTree)
    .values({ parentId: grpPhones.id, level: 2, nameAr: 'موبايلات مستعملة', nameEn: 'Used Phones', sortOrder: 2 })
    .returning();
  const [typeChargers] = await db
    .insert(itemTree)
    .values({ parentId: grpAccessories.id, level: 2, nameAr: 'شواحن وكابلات', nameEn: 'Chargers & Cables', sortOrder: 1 })
    .returning();
  const [typeAudio] = await db
    .insert(itemTree)
    .values({ parentId: grpAccessories.id, level: 2, nameAr: 'سماعات', nameEn: 'Audio', sortOrder: 2 })
    .returning();
  const [typeCases] = await db
    .insert(itemTree)
    .values({ parentId: grpAccessories.id, level: 2, nameAr: 'جرابات وحماية', nameEn: 'Cases & Protection', sortOrder: 3 })
    .returning();
  const [typeVapePods] = await db
    .insert(itemTree)
    .values({ parentId: grpVape.id, level: 2, nameAr: 'بودات وسوائل', nameEn: 'Pods & Liquids', sortOrder: 1 })
    .returning();
  const [typeGamingAcc] = await db
    .insert(itemTree)
    .values({ parentId: grpGaming.id, level: 2, nameAr: 'إكسسوارات ألعاب', nameEn: 'Gaming Accessories', sortOrder: 1 })
    .returning();
  const [typeScreens] = await db
    .insert(itemTree)
    .values({ parentId: grpSpare.id, level: 2, nameAr: 'شاشات وبطاريات', nameEn: 'Screens & Batteries', sortOrder: 1 })
    .returning();

  const l3Nodes = await db
    .insert(itemTree)
    .values([
      { parentId: typeNewPhones.id, level: 3, nameAr: 'آيفون جديد', nameEn: 'New iPhone', sortOrder: 1 },
      { parentId: typeNewPhones.id, level: 3, nameAr: 'سامسونج وريدمي', nameEn: 'Samsung & Redmi', sortOrder: 2 },
      { parentId: typeUsedPhones.id, level: 3, nameAr: 'آيفون مستعمل', nameEn: 'Used iPhone', sortOrder: 1 },
      { parentId: typeChargers.id, level: 3, nameAr: 'شواحن سريعة', nameEn: 'Fast Chargers', sortOrder: 1 },
      { parentId: typeChargers.id, level: 3, nameAr: 'كابلات وباور بانك', nameEn: 'Cables & Powerbanks', sortOrder: 2 },
      { parentId: typeAudio.id, level: 3, nameAr: 'سماعات أصلية', nameEn: 'Original Earphones', sortOrder: 1 },
      { parentId: typeCases.id, level: 3, nameAr: 'جرابات وإسكرينات', nameEn: 'Cases & Screen Guards', sortOrder: 1 },
      { parentId: typeVapePods.id, level: 3, nameAr: 'أجهزة فيب وبود', nameEn: 'Vape Devices & Pods', sortOrder: 1 },
      { parentId: typeGamingAcc.id, level: 3, nameAr: 'أذرع وسماعات جيمنج', nameEn: 'Controllers & Headsets', sortOrder: 1 },
      { parentId: typeScreens.id, level: 3, nameAr: 'قطع غيار صيانة', nameEn: 'Repair Parts', sortOrder: 1 },
    ])
    .returning();

  const [l3NewIp, l3Sam, l3UsedIp, l3Chargers, l3Cables, l3Audio, l3Cases, l3Vape, l3Gaming, l3Parts] = l3Nodes;

  // 7. Suppliers
  const [sup1, sup2, sup3] = await db
    .insert(suppliers)
    .values([
      { name: 'مؤسسة النيل لتجارة المحمول', phone: '01223344556', address: 'وسط البلد — الإسكندرية', openingBalance: '25000.00' },
      { name: 'الإسكندرية للإكسسوارات والتوزيع', phone: '01112233445', address: 'سموحة — الإسكندرية', openingBalance: '8500.00' },
      { name: 'المتحدة لقطع الغيار الأصلية', phone: '01099887766', address: 'ميامي — الإسكندرية', openingBalance: '4200.00' },
    ])
    .returning();

  // 8. Customers
  await db.insert(customers).values([
    { name: 'أحمد سمير عبد الرحمن', phone: '01001234567', nationalId: '29505121201873', address: 'العصافرة — شارع 30', creditLimit: '15000.00' },
    { name: 'محمود عبد الرحمن سيد', phone: '01098765432', nationalId: '29805121201874', address: 'خالد بن الوليد — الإسكندرية', creditLimit: '35000.00' },
    { name: 'سارة إبراهيم حسن', phone: '01122334455', nationalId: '29603181200451', address: 'سيدي بشر بحري', creditLimit: '10000.00' },
    { name: 'كريم فتحي محمد', phone: '01033445566', nationalId: '29211041200912', address: 'ميامي — الإسكندرية', creditLimit: '12000.00' },
    { name: 'هدى مصطفى علي', phone: '01277889900', nationalId: '29907151200334', address: 'لوران — الإسكندرية', creditLimit: '20000.00' },
  ]);

  // 9. Technicians
  await db.insert(technicians).values([
    { name: 'كريم منصور', phone: '01055667788', profitSharePercent: '40.00', active: true },
    { name: 'يوسف عادل', phone: '01233449988', profitSharePercent: '35.00', active: true },
  ]);

  // 10. Products (exact realistic catalog from PDF Section 3)
  const insertedProducts = await db
    .insert(products)
    .values([
      {
        sku: 'IP13-128-NEW',
        nameAr: 'آيفون 13 · 128 جيجا',
        nameEn: 'iPhone 13 128GB',
        itemTreeId: l3NewIp.id,
        trackingType: 'serialized',
        costPrice: '25500.00',
        salePrice: '29000.00',
        minSalePrice: '28000.00',
        barcode: '880100000001',
        warrantyMonths: 12,
      },
      {
        sku: 'SAM-A15-128',
        nameAr: 'سامسونج جالاكسي A15',
        nameEn: 'Samsung Galaxy A15',
        itemTreeId: l3Sam.id,
        trackingType: 'serialized',
        costPrice: '6300.00',
        salePrice: '7200.00',
        minSalePrice: '6900.00',
        barcode: '880100000002',
        warrantyMonths: 12,
      },
      {
        sku: 'IP11-128-USED',
        nameAr: 'آيفون 11 مستعمل · 128 جيجا',
        nameEn: 'Used iPhone 11 128GB',
        itemTreeId: l3UsedIp.id,
        trackingType: 'serialized',
        costPrice: '12200.00',
        salePrice: '14500.00',
        minSalePrice: '13800.00',
        barcode: '880100000003',
        warrantyMonths: 3,
      },
      {
        sku: 'CHG-SAM-25W',
        nameAr: 'شاحن سامسونج 25 وات',
        nameEn: 'Samsung 25W Charger',
        itemTreeId: l3Chargers.id,
        trackingType: 'quantity',
        costPrice: '220.00',
        salePrice: '350.00',
        minSalePrice: '300.00',
        barcode: '8801234567',
        warrantyMonths: 6,
      },
      {
        sku: 'CHG-ANK-20W',
        nameAr: 'شاحن أنكر 20 وات',
        nameEn: 'Anker 20W Charger',
        itemTreeId: l3Chargers.id,
        trackingType: 'quantity',
        costPrice: '310.00',
        salePrice: '450.00',
        minSalePrice: '400.00',
        barcode: '8801234568',
        warrantyMonths: 12,
      },
      {
        sku: 'CAS-IP13-SIL',
        nameAr: 'جراب سيليكون آيفون 13',
        nameEn: 'iPhone 13 Silicone Case',
        itemTreeId: l3Cases.id,
        trackingType: 'quantity',
        costPrice: '55.00',
        salePrice: '120.00',
        minSalePrice: '90.00',
        barcode: '8801234611',
        warrantyMonths: 0,
      },
      {
        sku: 'AUD-JBL-T110',
        nameAr: 'سماعة JBL T110',
        nameEn: 'JBL T110 Earphones',
        itemTreeId: l3Audio.id,
        trackingType: 'quantity',
        costPrice: '580.00',
        salePrice: '850.00',
        minSalePrice: '780.00',
        barcode: '8801234628',
        warrantyMonths: 6,
      },
      {
        sku: 'PB-ANK-10K',
        nameAr: 'باور بانك أنكر 10000',
        nameEn: 'Anker Powerbank 10000',
        itemTreeId: l3Cables.id,
        trackingType: 'quantity',
        costPrice: '920.00',
        salePrice: '1250.00',
        minSalePrice: '1150.00',
        barcode: '8801234702',
        warrantyMonths: 12,
      },
      {
        sku: 'CBL-ANK-TC1M',
        nameAr: 'كابل تايب سي أنكر 1م',
        nameEn: 'Anker Type-C Cable 1m',
        itemTreeId: l3Cables.id,
        trackingType: 'quantity',
        costPrice: '95.00',
        salePrice: '180.00',
        minSalePrice: '150.00',
        barcode: '8801234745',
        warrantyMonths: 6,
      },
      {
        sku: 'SCR-9H-GLS',
        nameAr: 'حماية شاشة زجاج 9H',
        nameEn: '9H Glass Screen Protector',
        itemTreeId: l3Cases.id,
        trackingType: 'quantity',
        costPrice: '30.00',
        salePrice: '100.00',
        minSalePrice: '70.00',
        barcode: '8801234789',
        warrantyMonths: 0,
      },
      {
        sku: 'VP-XROS3-MINI',
        nameAr: 'جهاز فيب XROS 3 Mini',
        nameEn: 'Vaporesso XROS 3 Mini',
        itemTreeId: l3Vape.id,
        trackingType: 'quantity',
        costPrice: '680.00',
        salePrice: '950.00',
        minSalePrice: '880.00',
        barcode: '8801234801',
        warrantyMonths: 1,
      },
      {
        sku: 'GM-PS5-DUAL',
        nameAr: 'دراع بلايستيشن 5 أصلي',
        nameEn: 'PS5 DualSense Controller',
        itemTreeId: l3Gaming.id,
        trackingType: 'quantity',
        costPrice: '2850.00',
        salePrice: '3450.00',
        minSalePrice: '3250.00',
        barcode: '8801234901',
        warrantyMonths: 6,
      },
      {
        sku: 'SP-IP11-SCR',
        nameAr: 'شاشة آيفون 11 أصلية',
        nameEn: 'iPhone 11 Original Screen',
        itemTreeId: l3Parts.id,
        trackingType: 'quantity',
        costPrice: '1650.00',
        salePrice: '2100.00',
        minSalePrice: '1900.00',
        barcode: '8809000001',
        isSparePart: true,
        warrantyMonths: 3,
      },
      {
        sku: 'SP-IP11-BAT',
        nameAr: 'بطارية آيفون 11',
        nameEn: 'iPhone 11 Battery',
        itemTreeId: l3Parts.id,
        trackingType: 'quantity',
        costPrice: '240.00',
        salePrice: '350.00',
        minSalePrice: '300.00',
        barcode: '8809000002',
        isSparePart: true,
        warrantyMonths: 3,
      },
      {
        sku: 'SP-SEAL-IP',
        nameAr: 'لاصق مقاوم للماء',
        nameEn: 'Waterproof Seal Adhesive',
        itemTreeId: l3Parts.id,
        trackingType: 'quantity',
        costPrice: '15.00',
        salePrice: '40.00',
        minSalePrice: '30.00',
        barcode: '8809000003',
        isSparePart: true,
        warrantyMonths: 0,
      },
    ])
    .returning();

  const prodBySku = new Map(insertedProducts.map((p) => [p.sku, p]));

  // 11. Serial Units across branches (including 2 dead stock units > 60 days old)
  const oldDate = new Date(Date.now() - 68 * 86400_000).toISOString().slice(0, 10);
  const recentDate = new Date(Date.now() - 8 * 86400_000).toISOString().slice(0, 10);

  await db.insert(serialUnits).values([
    { productId: prodBySku.get('IP13-128-NEW')!.id, serialNumber: 'SN-IP13-PH-001', imei: '356789123456789', branchId: b1.id, status: 'in_stock', supplierId: sup1.id, costPrice: '25500.00', acquiredAt: recentDate },
    { productId: prodBySku.get('IP13-128-NEW')!.id, serialNumber: 'SN-IP13-PH-002', imei: '356789123456790', branchId: b1.id, status: 'in_stock', supplierId: sup1.id, costPrice: '25500.00', acquiredAt: recentDate },
    { productId: prodBySku.get('IP13-128-NEW')!.id, serialNumber: 'SN-IP13-SF-001', imei: '356789123456791', branchId: b2.id, status: 'in_stock', supplierId: sup1.id, costPrice: '25500.00', acquiredAt: oldDate },
    { productId: prodBySku.get('IP13-128-NEW')!.id, serialNumber: 'SN-IP13-NL-001', imei: '356789123456792', branchId: b3.id, status: 'in_stock', supplierId: sup1.id, costPrice: '25500.00', acquiredAt: recentDate },
    { productId: prodBySku.get('SAM-A15-128')!.id, serialNumber: 'SN-A15-PH-001', imei: '358881122334455', branchId: b1.id, status: 'in_stock', supplierId: sup1.id, costPrice: '6300.00', acquiredAt: recentDate },
    { productId: prodBySku.get('SAM-A15-128')!.id, serialNumber: 'SN-A15-SF-001', imei: '358881122334456', branchId: b2.id, status: 'in_stock', supplierId: sup1.id, costPrice: '6300.00', acquiredAt: recentDate },
    { productId: prodBySku.get('IP11-128-USED')!.id, serialNumber: 'SN-IP11U-PH-001', imei: '354400112233441', branchId: b1.id, status: 'in_stock', acquisitionType: 'customer', costPrice: '12200.00', acquiredAt: oldDate },
    { productId: prodBySku.get('IP11-128-USED')!.id, serialNumber: 'SN-IP11U-NL-001', imei: '354400112233442', branchId: b3.id, status: 'in_stock', acquisitionType: 'supplier', supplierId: sup1.id, costPrice: '12400.00', acquiredAt: recentDate },
  ]);

  // 12. Initial stock_levels + reorder_rules for quantity items across 3 branches
  const qtyInit: Array<[string, number, number, number, number]> = [
    ['CHG-SAM-25W', 12, 8, 6, 4],
    ['CHG-ANK-20W', 4, 2, 0, 5],
    ['CAS-IP13-SIL', 2, 10, 5, 5],
    ['AUD-JBL-T110', 7, 5, 4, 3],
    ['PB-ANK-10K', 1, 4, 3, 3],
    ['CBL-ANK-TC1M', 21, 15, 12, 6],
    ['SCR-9H-GLS', 33, 20, 18, 10],
    ['VP-XROS3-MINI', 6, 4, 2, 3],
    ['GM-PS5-DUAL', 3, 2, 1, 2],
    ['SP-IP11-SCR', 5, 3, 2, 2],
    ['SP-IP11-BAT', 9, 6, 4, 3],
    ['SP-SEAL-IP', 25, 15, 10, 10],
  ];

  const stockRows = [];
  const reorderRows = [];
  for (const [sku, q1, q2, q3, lvl] of qtyInit) {
    const p = prodBySku.get(sku)!;
    stockRows.push(
      { productId: p.id, branchId: b1.id, qtyOnHand: `${q1}.00` },
      { productId: p.id, branchId: b2.id, qtyOnHand: `${q2}.00` },
      { productId: p.id, branchId: b3.id, qtyOnHand: `${q3}.00` },
    );
    reorderRows.push(
      { productId: p.id, branchId: b1.id, reorderLevel: `${lvl}.00` },
      { productId: p.id, branchId: b2.id, reorderLevel: `${lvl}.00` },
      { productId: p.id, branchId: b3.id, reorderLevel: `${lvl}.00` },
    );
  }
  await db.insert(stockLevels).values(stockRows).onConflictDoNothing();
  await db.insert(reorderRules).values(reorderRows).onConflictDoNothing();

  // If actor user exists, record matching opening stock_movements
  if (actorUserId) {
    const movRows = stockRows
      .filter((r) => toCents(r.qtyOnHand) > 0n)
      .map((r) => ({
        productId: r.productId,
        branchId: r.branchId,
        qty: r.qtyOnHand,
        direction: 'in' as const,
        reason: 'opening' as const,
        refType: 'opening',
        refId: r.branchId,
        userId: actorUserId,
        note: 'رصيد افتتاحي تأسيسي',
      }));
    if (movRows.length) await db.insert(stockMovements).values(movRows);
  }

  // 13. Wallets (Vodafone Cash, InstaPay, Orange Cash) per branch
  await db.insert(wallets).values([
    { branchId: b1.id, name: 'فودافون كاش — Palm Hills', provider: 'Vodafone Cash', walletType: 'mobile_wallet', phoneNumber: '01009990001', balance: '15000.00', maxBalance: '200000.00', dailyLimit: '60000.00', monthlyLimit: '200000.00', internalDailyLimit: '60000.00', externalDailyLimit: '30000.00' },
    { branchId: b1.id, name: 'إنستاباي — Jacob Store', provider: 'InstaPay', walletType: 'bank_transfer', phoneNumber: '01009990002', balance: '42000.00', maxBalance: '500000.00', dailyLimit: '120000.00', monthlyLimit: '400000.00', internalDailyLimit: '120000.00', externalDailyLimit: '70000.00' },
    { branchId: b2.id, name: 'فودافون كاش — الصفا والمروة', provider: 'Vodafone Cash', walletType: 'mobile_wallet', phoneNumber: '01009990003', balance: '9500.00', maxBalance: '200000.00', dailyLimit: '60000.00', monthlyLimit: '200000.00', internalDailyLimit: '60000.00', externalDailyLimit: '30000.00' },
    { branchId: b3.id, name: 'أورنج كاش — أمام مستشفى النيل', provider: 'Orange Cash', walletType: 'mobile_wallet', phoneNumber: '01209990004', balance: '7800.00', maxBalance: '200000.00', dailyLimit: '60000.00', monthlyLimit: '200000.00', internalDailyLimit: '60000.00', externalDailyLimit: '30000.00' },
  ]);

  // 14. Expense & Other Income Categories
  await db.insert(expenseCategories).values([
    { name: 'إيجار', type: 'expense' },
    { name: 'كهرباء ومياه', type: 'expense' },
    { name: 'رواتب وأجور', type: 'expense' },
    { name: 'إنترنت واتصالات', type: 'expense' },
    { name: 'صيانة ومستلزمات محل', type: 'expense' },
    { name: 'مواصلات ونقل', type: 'expense' },
    { name: 'مصروفات أخرى', type: 'expense' },
    { name: 'رد من مورد', type: 'income' },
    { name: 'تحويل داخل', type: 'income' },
    { name: 'غرامة تأخير قسط', type: 'income' },
    { name: 'إيرادات أخرى', type: 'income' },
  ]);

  // 15. Default Settings
  await db.insert(settings).values([
    { key: 'dead_stock_days', valueJson: 45 },
    { key: 'daily_discount_cap', valueJson: 500 },
    { key: 'invoice_discount_cap_pct', valueJson: 10 },
    { key: 'default_warranty_months', valueJson: 12 },
    { key: 'aging_buckets', valueJson: [30, 60, 90] },
    { key: 'backup_retention_days', valueJson: 30 },
    {
      key: 'drawer_routing',
      valueJson: {
        phone_sale: 'cash',
        accessory_sale: 'accessories',
        maintenance: 'maintenance',
        wallet: 'wallets',
        deferred_collection: 'cash',
      },
    },
    {
      key: 'installment_legal_disclaimer',
      valueJson: 'مسودة عقد قابلة للتعديل — يجب مراجعة الصياغة القانونية والتحقق من متطلبات قانون حماية المستهلك رقم 181 لسنة 2018 وقانون التمويل الاستهلاكي رقم 18 لسنة 2020 بواسطة محامي المتجر قبل إصدار عقود حقيقية.',
    },
  ]).onConflictDoNothing();

  // 16. Tax Settings (VAT disabled by default, configurable per branch)
  await db.insert(taxSettings).values([
    {
      legalName: 'Jacob Store للإلكترونيات والمحمول',
      taxRegistrationNo: '000-000-000',
      etaRegistrationNo: '',
      vatPercent: '14.00',
      vatEnabled: false,
    },
  ]);

  // 17. WhatsApp Templates
  await db.insert(whatsappTemplates).values([
    {
      key: 'repair_ready',
      titleAr: 'جهاز الصيانة جاهز للاستلام',
      bodyAr: 'أهلاً {{customer_name}}، جهازك {{device_model}} رقم أمر {{order_no}} جاهز للاستلام في فرع {{branch_name}}. المبلغ المطلوب: {{amount}} ج.م.',
    },
    {
      key: 'deferred_reminder',
      titleAr: 'تذكير برصيد أجل',
      bodyAr: 'أهلاً {{customer_name}}، نود تذكيرك بوجود رصيد أجل متبقي قدره {{amount}} ج.م لدى Jacob Store فرع {{branch_name}}.',
    },
    {
      key: 'installment_reminder',
      titleAr: 'تذكير بقسط مستحق',
      bodyAr: 'أهلاً {{customer_name}}، القسط رقم {{seq}} لعقد {{contract_no}} بقيمة {{amount}} ج.م يستحق بتاريخ {{due_date}}. شكراً لتعاملك مع Jacob Store.',
    },
    {
      key: 'invoice_share',
      titleAr: 'مشاركة الفاتورة',
      bodyAr: 'شكراً لتعاملك مع Jacob Store فرع {{branch_name}}. فاتورتك رقم {{invoice_no}} بإجمالي {{amount}} ج.م. المتبقي: {{remaining}} ج.م.',
    },
    {
      key: 'day_close_owner',
      titleAr: 'ملخص إقفال اليوم للمالك',
      bodyAr: 'إقفال يوم {{date}} — فرع {{branch_name}}: مبيعات {{sales_total}} ج.م | تحصيل أجل {{receivables_collected}} ج.م | مصروفات {{expenses_total}} ج.م | فرق الدروج {{drawer_diff}} ج.م.',
    },
  ]).onConflictDoNothing();

  // 18. Installment Plans (configurable, late fee OFF by default, guarantor optional by default)
  await db.insert(installmentPlans).values([
    { nameAr: 'خطة 6 شهور — 18% سنوي', durationMonths: 6, annualReturnPct: '18.00', downPaymentMinPct: '20.00', graceDays: 3, lateFeeType: 'none', lateFeeValue: null, guarantorRequired: false, earlySettleDiscount: true },
    { nameAr: 'خطة 12 شهر — 24% سنوي', durationMonths: 12, annualReturnPct: '24.00', downPaymentMinPct: '15.00', graceDays: 3, lateFeeType: 'none', lateFeeValue: null, guarantorRequired: false, earlySettleDiscount: true },
    { nameAr: 'خطة 18 شهر — 28% سنوي', durationMonths: 18, annualReturnPct: '28.00', downPaymentMinPct: '25.00', graceDays: 5, lateFeeType: 'none', lateFeeValue: null, guarantorRequired: true, earlySettleDiscount: true },
  ]);

  // 19. Delivery Companies
  await db.insert(deliveryCompanies).values([
    { name: 'بوسطة الإسكندرية', phone: '19043', feePercent: '1.50', feeFixed: '45.00', active: true },
    { name: 'مندوب Jacob Store', phone: '01007778899', feePercent: '0.00', feeFixed: '35.00', active: true },
  ]);

  // 20. Sample Partner (configurable)
  const [partner1] = await db
    .insert(partners)
    .values({ name: 'الشريك المؤسس', phone: '01000000001', active: true })
    .returning();
  await db.insert(partnerShares).values({
    partnerId: partner1.id,
    branchId: null,
    percent: '20.00',
    effectiveFrom: '2026-01-01',
  });

  // Unused imports guard: keep clean
  void sup2;
  void sup3;
  void mulMoneyQty;
  void fromCents;

  return { seeded: true };
}

/**
 * Ensures any stock_levels rows without opening stock_movements get one when the first admin claims the system.
 */
export async function backfillOpeningMovements(adminUserId: number): Promise<void> {
  const existing = await db.select({ id: stockMovements.id }).from(stockMovements).limit(1);
  if (existing.length > 0) return;

  const levels = await db.select().from(stockLevels);
  const rows = levels
    .filter((l) => toCents(l.qtyOnHand) > 0n)
    .map((l) => ({
      productId: l.productId,
      branchId: l.branchId,
      qty: l.qtyOnHand,
      direction: 'in' as const,
      reason: 'opening' as const,
      refType: 'opening',
      refId: l.branchId,
      userId: adminUserId,
      note: 'رصيد افتتاحي تأسيسي',
    }));

  if (rows.length > 0) {
    await db.insert(stockMovements).values(rows);
  }
}

export async function linkAdminToAllBranchesAndEmployee(userId: number, name: string, phone: string): Promise<void> {
  const allBranches = await db.select({ id: branches.id }).from(branches);
  const { userBranches } = await import('../db/schema.ts');
  for (const br of allBranches) {
    await db.insert(userBranches).values({ userId, branchId: br.id }).onConflictDoNothing();
  }
  const [emp] = await db.select().from(employees).where(eq(employees.userId, userId)).limit(1);
  if (!emp) {
    await db.insert(employees).values({ userId, name, phone, active: true });
  }
}

export async function isSystemBootstrapped(): Promise<boolean> {
  const existing = await db.select({ id: users.id }).from(users).limit(1);
  return existing.length > 0;
}
