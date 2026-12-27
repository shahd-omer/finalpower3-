import React from 'react';
import { Printer, MessageCircle } from 'lucide-react';
import { Modal } from './Modal';
import { BarcodeSvg } from './BarcodeSvg';
import {
  formatEGP,
  formatCairoDate,
  formatCairoDateTime,
  buildWhatsAppUrl,
  PAYMENT_METHOD_AR,
} from '@/src/lib/format';
import type { SaleDetailResponse, InstallmentContract, Product } from '@/src/types/erp';

export function SalePrintModal({
  open,
  onClose,
  data,
  mode,
  onChangeMode,
}: {
  open: boolean;
  onClose: () => void;
  data: SaleDetailResponse | null;
  mode: 'receipt' | 'a4';
  onChangeMode: (m: 'receipt' | 'a4') => void;
}) {
  if (!data) return null;
  const { sale, items, payments, taxSettings } = data;
  const waMessage = `مرحباً ${sale.customerName || 'عميلنا العزيز'}، فاتورة شراء رقم ${sale.invoiceNo} من Jacob Store (${sale.branchName}) بإجمالي ${formatEGP(sale.total)}. شكراً لتعاملكم معنا.`;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`طباعة فاتورة ${sale.invoiceNo}`}
      subtitle="معاينة إيصال 80mm حراري أو فاتورة A4 ضريبية"
      size="lg"
      footer={
        <>
          <div className="flex items-center gap-1 me-auto">
            <button
              type="button"
              onClick={() => onChangeMode('receipt')}
              className={`h-8 rounded-[4px] border px-3 text-[12px] font-semibold ${
                mode === 'receipt' ? 'border-[#17548C] bg-[#E8F0F8] text-[#17548C]' : 'border-[#DCE2E8] bg-white text-[#5A6875]'
              }`}
            >
              حراري 80mm
            </button>
            <button
              type="button"
              onClick={() => onChangeMode('a4')}
              className={`h-8 rounded-[4px] border px-3 text-[12px] font-semibold ${
                mode === 'a4' ? 'border-[#17548C] bg-[#E8F0F8] text-[#17548C]' : 'border-[#DCE2E8] bg-white text-[#5A6875]'
              }`}
            >
              فاتورة A4
            </button>
          </div>
          {sale.customerPhone && (
            <a
              href={buildWhatsAppUrl(sale.customerPhone, waMessage)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-9 items-center gap-1.5 rounded-[4px] border border-[#C6E3D3] bg-[#E7F3EC] px-3 text-[13px] font-semibold text-[#1E6B43] hover:opacity-90"
            >
              <MessageCircle className="h-4 w-4" />
              إرسال واتساب
            </a>
          )}
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex h-9 items-center gap-1.5 rounded-[4px] bg-[#17548C] px-4 text-[13px] font-semibold text-white hover:bg-[#123F69]"
          >
            <Printer className="h-4 w-4" />
            طباعة
          </button>
        </>
      }
    >
      <div className="flex justify-center bg-[#F4F6F8] p-4 rounded-[6px]">
        {mode === 'receipt' ? (
          <div className="print-area-receipt w-[78mm] rounded-[4px] border border-[#DCE2E8] bg-white p-3 text-[#16202A]">
            <div className="text-center border-b border-dashed border-[#C3CCD4] pb-2 mb-2">
              <div className="text-[16px] font-bold">Jacob Store</div>
              <div className="text-[11px] text-[#5A6875]">فرع: {sale.branchName}</div>
              {sale.branchPhone && <div className="text-[11px] text-[#5A6875]">ت: {sale.branchPhone}</div>}
              {taxSettings?.taxRegistrationNo && (
                <div className="text-[10px] text-[#5A6875]">س.ض: {taxSettings.taxRegistrationNo}</div>
              )}
            </div>
            <div className="text-[11px] space-y-0.5 border-b border-dashed border-[#C3CCD4] pb-2 mb-2">
              <div className="flex justify-between">
                <span>رقم الفاتورة:</span>
                <span className="font-bold">{sale.invoiceNo}</span>
              </div>
              <div className="flex justify-between">
                <span>التاريخ:</span>
                <span>{formatCairoDateTime(sale.createdAt)}</span>
              </div>
              <div className="flex justify-between">
                <span>الكاشير:</span>
                <span>{sale.cashierName}</span>
              </div>
              {sale.customerName && (
                <div className="flex justify-between">
                  <span>العميل:</span>
                  <span>{sale.customerName}</span>
                </div>
              )}
            </div>
            <table className="w-full text-[11px] border-b border-dashed border-[#C3CCD4] mb-2">
              <thead>
                <tr className="border-b border-[#DCE2E8] text-start">
                  <th className="py-1 text-start">الصنف</th>
                  <th className="py-1 text-center">ك</th>
                  <th className="py-1 text-end">الإجمالي</th>
                </tr>
              </thead>
              <tbody>
                {items.map((it) => (
                  <tr key={it.id} className="align-top">
                    <td className="py-1">
                      <div className="font-semibold">{it.productName}</div>
                      {(it.serialNumber || it.imei) && (
                        <div className="text-[9px] text-[#5A6875] font-mono">{it.imei || it.serialNumber}</div>
                      )}
                      {it.warrantyMonths > 0 && (
                        <div className="text-[9px] text-[#5A6875]">ضمان: {it.warrantyMonths} شهر</div>
                      )}
                    </td>
                    <td className="py-1 text-center">{Number(it.qty)}</td>
                    <td className="py-1 text-end font-semibold">{formatEGP(it.lineTotal, false)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="space-y-1 text-[11px] border-b border-dashed border-[#C3CCD4] pb-2 mb-2">
              <div className="flex justify-between">
                <span>قبل الخصم</span>
                <span>{formatEGP(sale.subtotal)}</span>
              </div>
              {Number(sale.discountTotal) > 0 && (
                <div className="flex justify-between">
                  <span>الخصم</span>
                  <span>- {formatEGP(sale.discountTotal)}</span>
                </div>
              )}
              {Number(sale.vatAmount) > 0 && (
                <div className="flex justify-between">
                  <span>ضريبة القيمة المضافة</span>
                  <span>{formatEGP(sale.vatAmount)}</span>
                </div>
              )}
              <div className="flex justify-between text-[13px] font-bold pt-1 border-t border-[#DCE2E8]">
                <span>الإجمالي</span>
                <span>{formatEGP(sale.total)}</span>
              </div>
              {payments.map((p) => (
                <div key={p.id} className="flex justify-between text-[10px] text-[#5A6875]">
                  <span>{PAYMENT_METHOD_AR[p.method] || p.method}</span>
                  <span>{formatEGP(p.amount)}</span>
                </div>
              ))}
              {Number(sale.remainingAmount) > 0 && (
                <div className="flex justify-between text-[11px] font-bold text-[#A32A2A]">
                  <span>المتبقي (آجل)</span>
                  <span>{formatEGP(sale.remainingAmount)}</span>
                </div>
              )}
            </div>
            <div className="flex flex-col items-center pt-1">
              <BarcodeSvg value={sale.invoiceNo} height={32} />
              <div className="mt-1 text-[10px] text-center text-[#5A6875]">الاستبدال أو المرتجع خلال 14 يوماً بأصل الفاتورة</div>
              <div className="text-[10px] font-semibold">شكراً لتعاملكم مع Jacob Store</div>
            </div>
          </div>
        ) : (
          <div className="print-area-a4 w-full rounded-[4px] border border-[#DCE2E8] bg-white p-6 text-[#16202A]">
            <div className="flex items-start justify-between border-b-2 border-[#17548C] pb-4 mb-4">
              <div>
                <h2 className="text-[20px] font-bold text-[#17548C]">Jacob Store — فاتورة بيع</h2>
                <p className="text-[12px] text-[#5A6875]">فرع {sale.branchName} · {sale.branchAddress || 'الإسكندرية، مصر'}</p>
                {taxSettings?.taxRegistrationNo && (
                  <p className="text-[12px] text-[#5A6875]">
                    {taxSettings.legalName} · رقم التسجيل الضريبي: {taxSettings.taxRegistrationNo}
                  </p>
                )}
              </div>
              <div className="text-end">
                <div className="text-[16px] font-bold">{sale.invoiceNo}</div>
                <div className="text-[12px] text-[#5A6875]">{formatCairoDateTime(sale.createdAt)}</div>
                <BarcodeSvg value={sale.invoiceNo} height={28} showText={false} className="mt-1" />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-4 mb-4 rounded-[6px] border border-[#DCE2E8] bg-[#FAFBFC] p-3 text-[12px]">
              <div>
                <span className="text-[#5A6875]">العميل: </span>
                <span className="font-bold">{sale.customerName || 'عميل نقدي'}</span>
                {sale.customerPhone && <span className="ms-2 font-mono">{sale.customerPhone}</span>}
              </div>
              <div>
                <span className="text-[#5A6875]">الكاشير: </span>
                <span className="font-bold">{sale.cashierName}</span>
                <span className="mx-2 text-[#C3CCD4]">·</span>
                <span className="text-[#5A6875]">الدفع: </span>
                <span className="font-bold">{PAYMENT_METHOD_AR[sale.paymentType] || sale.paymentType}</span>
              </div>
            </div>
            <table className="w-full text-[12px] border-collapse border border-[#DCE2E8] mb-4">
              <thead className="bg-[#FAFBFC]">
                <tr>
                  <th className="border border-[#DCE2E8] p-2 text-start">الصنف</th>
                  <th className="border border-[#DCE2E8] p-2 text-center">السيريال / IMEI</th>
                  <th className="border border-[#DCE2E8] p-2 text-center">الكمية</th>
                  <th className="border border-[#DCE2E8] p-2 text-end">السعر</th>
                  <th className="border border-[#DCE2E8] p-2 text-end">الخصم</th>
                  <th className="border border-[#DCE2E8] p-2 text-end">الإجمالي</th>
                </tr>
              </thead>
              <tbody>
                {items.map((it) => (
                  <tr key={it.id}>
                    <td className="border border-[#DCE2E8] p-2 font-semibold">{it.productName}</td>
                    <td className="border border-[#DCE2E8] p-2 text-center font-mono text-[11px]">{it.imei || it.serialNumber || '—'}</td>
                    <td className="border border-[#DCE2E8] p-2 text-center">{Number(it.qty)}</td>
                    <td className="border border-[#DCE2E8] p-2 text-end">{formatEGP(it.unitPrice, false)}</td>
                    <td className="border border-[#DCE2E8] p-2 text-end">{formatEGP(it.discount, false)}</td>
                    <td className="border border-[#DCE2E8] p-2 text-end font-bold">{formatEGP(it.lineTotal, false)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="flex justify-end">
              <div className="w-64 space-y-1.5 text-[13px]">
                <div className="flex justify-between">
                  <span className="text-[#5A6875]">المجموع الفرعي:</span>
                  <span>{formatEGP(sale.subtotal)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#5A6875]">إجمالي الخصم:</span>
                  <span>{formatEGP(sale.discountTotal)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#5A6875]">ضريبة القيمة المضافة:</span>
                  <span>{formatEGP(sale.vatAmount)}</span>
                </div>
                <div className="flex justify-between border-t-2 border-[#16202A] pt-1.5 text-[15px] font-bold">
                  <span>الصافي المستحق:</span>
                  <span>{formatEGP(sale.total)}</span>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}

export function InstallmentContractPrintModal({
  open,
  onClose,
  contract,
  items,
  schedule,
}: {
  open: boolean;
  onClose: () => void;
  contract: InstallmentContract | null;
  items: Array<{ id: number; description: string; cashPrice: string; serialNumber: string | null; imei: string | null }>;
  schedule: Array<{ id: number; seq: number; dueDate: string; amount: string; paidAmount: string; status: string }>;
}) {
  if (!contract) return null;
  const half = Math.ceil(schedule.length / 2);
  const col1 = schedule.slice(0, half);
  const col2 = schedule.slice(half);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`عقد بيع بالتقسيط — ${contract.contractNo}`}
      subtitle="نسخة A4 مطبوعة مطابقة لنموذج المواصفات (مع تنبيه المراجعة القانونية)"
      size="xl"
      footer={
        <button
          type="button"
          onClick={() => window.print()}
          className="inline-flex h-9 items-center gap-1.5 rounded-[4px] bg-[#17548C] px-4 text-[13px] font-semibold text-white hover:bg-[#123F69]"
        >
          <Printer className="h-4 w-4" />
          طباعة العقد A4
        </button>
      }
    >
      <div className="print-area-a4 rounded-[6px] border border-[#DCE2E8] bg-white p-6 text-[#16202A] space-y-4">
        <div className="rounded-[4px] border border-[#EFD9AC] bg-[#FBF1DE] px-3 py-2 text-[12px] font-semibold text-[#8A5A06]">
          تنبيه قانوني: هذا النموذج تشغيلي داخلي ويلزم مراجعته واعتماده من محامٍ مصري قبل إصدار عقود ملزمة قانونياً للعملاء.
        </div>

        <div className="flex items-start justify-between border-b-2 border-[#17548C] pb-3">
          <div>
            <h2 className="text-[19px] font-bold text-[#17548C]">عقد بيع بالتقسيط — Jacob Store</h2>
            <p className="text-[12px] text-[#5A6875]">فرع: {contract.branchName} · الإسكندرية، جمهورية مصر العربية</p>
          </div>
          <div className="text-end text-[12px]">
            <div className="font-bold text-[15px]">{contract.contractNo}</div>
            <div className="text-[#5A6875]">تاريخ التحرير: {formatCairoDate(contract.contractDate)}</div>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-[12px]">
          <div className="rounded-[6px] border border-[#DCE2E8] p-3 space-y-1">
            <div className="font-bold text-[#17548C] mb-1">بيانات المشتري (العميل)</div>
            <div>الاسم: <span className="font-semibold">{contract.customerName}</span></div>
            <div>الموبايل: <span className="font-mono">{contract.customerPhone}</span></div>
            <div>الرقم القومي: <span className="font-mono">{contract.customerNationalId || '__________________'}</span></div>
            <div>العنوان: {contract.customerAddress || '__________________'}</div>
          </div>
          <div className="rounded-[6px] border border-[#DCE2E8] p-3 space-y-1">
            <div className="font-bold text-[#17548C] mb-1">الضامن (إن وجد)</div>
            <div>الاسم: <span className="font-semibold">{contract.guarantorName || 'لا يوجد (اختياري)'}</span></div>
            <div>الموبايل: <span className="font-mono">{contract.guarantorPhone || '__________________'}</span></div>
            <div>الرقم القومي: <span className="font-mono">{contract.guarantorNationalId || '__________________'}</span></div>
          </div>
        </div>

        <div>
          <div className="font-bold text-[13px] mb-1.5">البضاعة محل العقد</div>
          <table className="w-full text-[12px] border border-[#DCE2E8]">
            <thead className="bg-[#FAFBFC]">
              <tr>
                <th className="border border-[#DCE2E8] p-1.5 text-start">البيان</th>
                <th className="border border-[#DCE2E8] p-1.5 text-center">IMEI / السيريال</th>
                <th className="border border-[#DCE2E8] p-1.5 text-end">السعر النقدي</th>
              </tr>
            </thead>
            <tbody>
              {items.map((it) => (
                <tr key={it.id}>
                  <td className="border border-[#DCE2E8] p-1.5 font-semibold">{it.description}</td>
                  <td className="border border-[#DCE2E8] p-1.5 text-center font-mono">{it.imei || it.serialNumber || '—'}</td>
                  <td className="border border-[#DCE2E8] p-1.5 text-end">{formatEGP(it.cashPrice)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-3 gap-2 rounded-[6px] border border-[#DCE2E8] bg-[#FAFBFC] p-3 text-[12px]">
          <div>السعر النقدي: <strong className="block text-[14px]">{formatEGP(contract.cashPrice)}</strong></div>
          <div>المقدم المدفوع: <strong className="block text-[14px]">{formatEGP(contract.downPayment)}</strong></div>
          <div>المبلغ المموّل: <strong className="block text-[14px]">{formatEGP(contract.financedAmount)}</strong></div>
          <div>العائد المتفق ({contract.annualReturnPct}%): <strong className="block text-[14px]">{formatEGP(contract.totalReturnAmount)}</strong></div>
          <div>إجمالي الأقساط (الرصيد): <strong className="block text-[14px] text-[#17548C]">{formatEGP(contract.totalInstallmentAmount)}</strong></div>
          <div>إجمالي ما يدفعه العميل: <strong className="block text-[14px]">{formatEGP(contract.totalCustomerPayment)}</strong></div>
        </div>

        <div>
          <div className="font-bold text-[13px] mb-1.5">جدول استحقاق الأقساط ({contract.installmentCount} قسط شهري)</div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {[col1, col2].map((col, idx) => (
              <table key={idx} className="w-full text-[11px] border border-[#DCE2E8]">
                <thead className="bg-[#FAFBFC]">
                  <tr>
                    <th className="border border-[#DCE2E8] p-1 text-center">#</th>
                    <th className="border border-[#DCE2E8] p-1 text-center">تاريخ الاستحقاق</th>
                    <th className="border border-[#DCE2E8] p-1 text-end">المبلغ</th>
                  </tr>
                </thead>
                <tbody>
                  {col.map((row) => (
                    <tr key={row.id}>
                      <td className="border border-[#DCE2E8] p-1 text-center font-semibold">{row.seq}</td>
                      <td className="border border-[#DCE2E8] p-1 text-center font-mono">{row.dueDate}</td>
                      <td className="border border-[#DCE2E8] p-1 text-end font-semibold">{formatEGP(row.amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-3 gap-6 pt-8 text-center text-[12px]">
          <div>
            <div className="border-t border-[#16202A] pt-1.5 font-semibold">توقيع البائع (Jacob Store)</div>
          </div>
          <div>
            <div className="border-t border-[#16202A] pt-1.5 font-semibold">توقيع المشتري</div>
          </div>
          <div>
            <div className="border-t border-[#16202A] pt-1.5 font-semibold">توقيع الضامن</div>
          </div>
        </div>
      </div>
    </Modal>
  );
}

export function BarcodeLabelsPrintModal({
  open,
  onClose,
  products,
}: {
  open: boolean;
  onClose: () => void;
  products: Product[];
}) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="طباعة ملصقات الباركود (40×25mm)"
      subtitle={`عدد الأصناف المختارة للطباعة: ${products.length}`}
      size="lg"
      footer={
        <button
          type="button"
          onClick={() => window.print()}
          className="inline-flex h-9 items-center gap-1.5 rounded-[4px] bg-[#17548C] px-4 text-[13px] font-semibold text-white hover:bg-[#123F69]"
        >
          <Printer className="h-4 w-4" />
          طباعة الملصقات
        </button>
      }
    >
      <div className="print-area-labels grid grid-cols-2 sm:grid-cols-3 gap-3">
        {products.map((p) => (
          <div key={p.id} className="flex flex-col items-center justify-center rounded-[4px] border border-[#DCE2E8] bg-white p-2.5 text-center">
            <div className="text-[11px] font-bold text-[#16202A] truncate w-full">{p.nameAr}</div>
            <div className="text-[12px] font-bold text-[#17548C] my-0.5">{formatEGP(p.salePrice)}</div>
            <BarcodeSvg value={p.barcode || p.sku} height={32} />
          </div>
        ))}
      </div>
    </Modal>
  );
}
