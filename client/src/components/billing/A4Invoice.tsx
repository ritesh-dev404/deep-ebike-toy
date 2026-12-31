import React from 'react';
import { Sale } from '../../types';
import { numberToIndianWords } from '../../utils/numberToWords';
import { getSaleEmiDetails } from '../../utils/emi';
import {
  TOP_BANNER_BASE64 as TOP_BANNER_IMG,
  BOTTOM_BANNER_BASE64 as BOTTOM_BANNER_IMG,
  SCOOTERS_BASE64 as SCOOTERS_IMG,
  TOYS_BASE64 as TOYS_IMG,
  THANK_YOU_BASE64 as THANK_YOU_IMG,
} from './invoiceAssets';
import {
  ShieldCheck,
  Wrench,
  Zap,
  Headphones,
  CheckCircle2,
  FileText,
  User,
} from 'lucide-react';

interface A4InvoiceProps {
  sale: Sale;
}

export const A4Invoice: React.FC<A4InvoiceProps> = ({ sale }) => {
  // Format numbers into Indian comma format with 2 decimals
  const formatInr = (val: number = 0) => {
    return val.toLocaleString('en-IN', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  };

  const saleDateObj = new Date(sale.saleDate);
  const formattedDate = saleDateObj.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
  const formattedTime = saleDateObj.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });

  const totalDiscount = sale.discountAmount || 0;
  const grandTotal = sale.grandTotal || 0;
  const taxAmount = sale.taxAmount || 0;
  const halfTax = taxAmount / 2;
  const taxableAmount = sale.subtotal ? Math.max(0, sale.subtotal - totalDiscount) : Math.max(0, grandTotal - taxAmount);
  const subtotal = sale.subtotal || (taxableAmount + totalDiscount);
  const isInterState = Boolean(sale.notes?.includes('[INTER_STATE]') || (sale as any).isInterState);
  const emiDetails = sale.paymentMethod === 'EMI' ? getSaleEmiDetails(sale) : null;

  // Compute average or dominant CGST/SGST percentage
  const avgGst =
    taxableAmount > 0 ? Math.round((taxAmount / taxableAmount) * 100) : 5;
  const halfGst = avgGst / 2;

  // Adaptive print layout controls: keep 1-14 product invoices (including 12-item ₹4,82,700)
  // cleanly inside 1 A4 sheet (210x297mm, 6mm margins = 285mm usable height) without blank pages
  // or clipped footers; allow 15+ item bills to flow cleanly onto additional A4 pages.
  const itemCount = sale.items?.length || 0;
  const isCompactPrint = itemCount >= 7 && itemCount <= 14;
  const isSinglePagePrint = itemCount <= 14;

  return (
    <div
      id="printable-a4-invoice"
      className={`bg-white text-slate-900 font-sans mx-auto shadow-2xl border border-slate-300 print:shadow-none print:border print:border-slate-300 print:m-0 w-full max-w-[210mm] min-h-[296mm] ${
        isSinglePagePrint ? 'print:min-h-[278mm]' : 'print:min-h-0'
      } text-[10px] leading-tight select-none flex flex-col justify-between`}
      style={{
        boxSizing: 'border-box',
        WebkitPrintColorAdjust: 'exact',
        printColorAdjust: 'exact',
      }}
    >
      <div>
        {/* 1. TOP HEADER BANNER */}
        <div className="w-full relative">
          <img
            src={TOP_BANNER_IMG}
            alt="DEEP E-BIKE & TOY Header"
            className="w-full block object-cover"
          />
          {/* Category Sub-strip */}
          <div className="w-full bg-[#082C50] text-[#E5A823] font-black text-[9px] tracking-wider uppercase py-0.5 text-center flex justify-center items-center gap-3 border-t border-[#EDC554]">
            <span>ELECTRIC VEHICLES</span>
            <span className="text-white/40">|</span>
            <span>TOYS & GIFTS</span>
            <span className="text-white/40">|</span>
            <span>SPARE PARTS</span>
            <span className="text-white/40">|</span>
            <span>ACCESSORIES</span>
          </div>
        </div>

        <div className={`px-4 pt-1.5 pb-1 ${isCompactPrint ? 'space-y-2 print:space-y-1 print:px-3' : 'space-y-2'}`}>
          {/* 2. HERO VISUAL SECTION: SCOOTERS | TAX INVOICE | TOYS */}
          <div className="grid grid-cols-12 items-center gap-1">
            {/* Left: Electric Scooters */}
            <div className="col-span-4 flex justify-start items-center">
              <img
                src={SCOOTERS_IMG}
                alt="Electric Scooters"
                className={`${isCompactPrint ? 'h-20 print:h-14' : 'h-20'} object-contain`}
              />
            </div>

            {/* Center: Tax Invoice Ribbon */}
            <div className="col-span-4 text-center space-y-0.5">
              <div className="relative inline-flex items-center justify-center">
                {/* Angled Golden Accents on Left */}
                <div className="flex gap-1 mr-1.5 text-[#E5A823] font-black text-sm select-none">
                  <span>/</span>
                  <span>/</span>
                </div>

                {/* Navy Banner */}
                <div className="bg-[#082C50] text-white font-black text-xs px-5 py-1 rounded-sm tracking-widest uppercase shadow-sm">
                  TAX INVOICE
                </div>

                {/* Angled Golden Accents on Right */}
                <div className="flex gap-1 ml-1.5 text-[#E5A823] font-black text-sm select-none">
                  <span>/</span>
                  <span>/</span>
                </div>
              </div>

              <p className="text-[#082C50] font-serif italic text-[11px] font-bold tracking-wide">
                Sales Invoice
              </p>
            </div>

            {/* Right: Toys */}
            <div className="col-span-4 flex justify-end items-center">
              <img
                src={TOYS_IMG}
                alt="Kids Toys"
                className={`${isCompactPrint ? 'h-18 print:h-14' : 'h-18'} object-contain`}
              />
            </div>
          </div>

          {/* 3. INVOICE META INFORMATION BOX */}
          <div className="border border-slate-300 rounded-lg p-2 bg-white shadow-xs">
            <div className="grid grid-cols-2 divide-x divide-slate-300">
              {/* Left Meta */}
              <div className="pr-3 space-y-0.5">
                <div className="flex">
                  <span className="w-24 text-slate-700 font-semibold">Invoice No.</span>
                  <span className="text-slate-500 mr-2">:</span>
                  <span className="font-bold text-[#082C50] font-mono">
                    {sale.invoiceNumber || 'INV-2026-0013'}
                  </span>
                </div>
                <div className="flex">
                  <span className="w-24 text-slate-700 font-semibold">Invoice Date</span>
                  <span className="text-slate-500 mr-2">:</span>
                  <span className="font-bold text-slate-900">{formattedDate}</span>
                </div>
                <div className="flex">
                  <span className="w-24 text-slate-700 font-semibold">Invoice Time</span>
                  <span className="text-slate-500 mr-2">:</span>
                  <span className="font-bold text-slate-900">{formattedTime}</span>
                </div>
              </div>

              {/* Right Meta */}
              <div className="pl-3 space-y-0.5">
                <div className="flex items-center">
                  <span className="w-26 text-slate-700 font-semibold">Payment Status</span>
                  <span className="text-slate-500 mr-2">:</span>
                  <span className="bg-[#16A34A] text-white text-[9px] font-bold px-2.5 py-0.5 rounded-full shadow-xs">
                    {sale.paymentStatus === 'PENDING' ? 'Pending' : 'Paid'}
                  </span>
                </div>
                <div className="flex">
                  <span className="w-26 text-slate-700 font-semibold">Payment Mode</span>
                  <span className="text-slate-500 mr-2">:</span>
                  <span className="font-bold text-slate-900">{sale.paymentMethod || 'UPI'}</span>
                </div>
                <div className="flex">
                  <span className="w-26 text-slate-700 font-semibold">Sales Executive</span>
                  <span className="text-slate-500 mr-2">:</span>
                  <span className="font-bold text-slate-900">
                    {sale.createdBy?.fullName || 'Ritesh Tihile'}
                  </span>
                </div>
              </div>
            </div>

            {emiDetails && (
              <div className="mt-1.5 pt-1.5 border-t border-slate-200 grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-0.5 text-[9px] text-slate-700">
                <div>
                  <span className="font-semibold">Payment Method:</span>{' '}
                  <span className="font-bold text-[#082C50]">EMI</span>
                </div>
                <div>
                  <span className="font-semibold">Finance Company:</span>{' '}
                  <span className="font-bold text-slate-900">{emiDetails.financeCompany}</span>
                </div>
                <div>
                  <span className="font-semibold">Down Payment:</span>{' '}
                  <span className="font-bold text-slate-900">₹ {formatInr(emiDetails.downPayment)}</span>
                </div>
                <div>
                  <span className="font-semibold">Remaining EMI Amount:</span>{' '}
                  <span className="font-bold text-slate-900">₹ {formatInr(emiDetails.remainingAmount)}</span>
                </div>
                <div>
                  <span className="font-semibold">EMI Duration:</span>{' '}
                  <span className="font-bold text-slate-900">{emiDetails.tenureMonths} Months</span>
                </div>
                <div>
                  <span className="font-semibold">Monthly EMI Amount:</span>{' '}
                  <span className="font-bold text-[#082C50]">₹ {formatInr(emiDetails.monthlyEmi)}</span>
                </div>
                {emiDetails.referenceNumber && (
                  <div>
                    <span className="font-semibold">Ref. Number:</span>{' '}
                    <span className="font-mono font-semibold text-slate-900">{emiDetails.referenceNumber}</span>
                  </div>
                )}
                {emiDetails.emiStartDate && (
                  <div>
                    <span className="font-semibold">EMI Start Date:</span>{' '}
                    <span className="font-semibold text-slate-900">{emiDetails.emiStartDate}</span>
                  </div>
                )}
                {emiDetails.interestOrFee !== undefined && emiDetails.interestOrFee > 0 && (
                  <div>
                    <span className="font-semibold">Interest / Proc. Fee (Separate):</span>{' '}
                    <span className="font-bold text-slate-900">₹ {formatInr(emiDetails.interestOrFee)}</span>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* 4. CUSTOMER DETAILS BOX */}
          <div className="border border-slate-300 rounded-lg overflow-hidden bg-white shadow-xs">
            {/* Header */}
            <div className="bg-[#082C50] text-white px-2.5 py-0.5 flex items-center gap-1.5 text-[10.5px] font-bold">
              <User className="w-3 h-3 fill-white text-white" />
              <span>Customer Details</span>
            </div>
            {/* Body */}
            <div className="p-2 space-y-0.5 bg-white">
              <div className="flex">
                <span className="w-26 text-slate-700 font-semibold">Customer Name</span>
                <span className="text-slate-500 mr-2">:</span>
                <span className="font-bold text-slate-900">
                  {sale.customer?.name || sale.customerName || 'Rahul Sharma'}
                </span>
              </div>
              <div className="flex">
                <span className="w-26 text-slate-700 font-semibold">Mobile Number</span>
                <span className="text-slate-500 mr-2">:</span>
                <span className="font-bold text-slate-900">
                  {sale.customer?.phone || sale.customerPhone || '9876543210'}
                </span>
              </div>
              <div className="flex">
                <span className="w-26 text-slate-700 font-semibold">Address</span>
                <span className="text-slate-500 mr-2">:</span>
                <span className="font-semibold text-slate-800">
                  {sale.customer?.address || sale.customerAddress || 'Morshi, Amravati, Maharashtra - 444905'}
                </span>
              </div>
            </div>
          </div>

          {/* 5. PRODUCT TABLE */}
          <div className="border border-slate-300 rounded-lg overflow-hidden bg-white shadow-xs">
            <table className="w-full border-collapse text-[9.5px]">
              <thead>
                <tr className="bg-[#082C50] text-white font-bold text-center border-b border-slate-300">
                  <th className="py-1.5 px-1 border-r border-slate-600/50 w-7">Sr.<br />No.</th>
                  <th className="py-1.5 px-2 text-left border-r border-slate-600/50">Product / Description</th>
                  <th className="py-1.5 px-1 border-r border-slate-600/50 w-16">HSN /<br />SAC</th>
                  <th className="py-1.5 px-1.5 text-right border-r border-slate-600/50 w-24">Base Price<br />(₹)</th>
                  <th className="py-1.5 px-1.5 text-right border-r border-slate-600/50 w-24">GST Amount<br />(₹)</th>
                  <th className="py-1.5 px-1 border-r border-slate-600/50 w-10">Qty</th>
                  <th className="py-1.5 px-2 text-right w-24">Total Amount<br />(₹)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-300 text-slate-800">
                {sale.items && sale.items.length > 0 ? (
                  sale.items.map((item, idx) => {
                    const serials = item.serialNumbersJson
                      ? JSON.parse(item.serialNumbersJson)
                      : [];

                    const cellPy = isCompactPrint ? 'py-1 print:py-0.5' : 'py-1';

                    return (
                      <tr key={idx} className="hover:bg-slate-50/60">
                        <td className={`${cellPy} px-1 text-center font-bold border-r border-slate-300`}>
                          {idx + 1}
                        </td>
                        <td className={`${cellPy} px-2 text-left border-r border-slate-300`}>
                          <div className="font-bold text-slate-900">{item.productName}</div>
                          {serials.length > 0 ? (
                            <div className="text-[8.5px] text-orange-600 font-semibold">
                              Chassis Number: {serials.join(', ')}
                            </div>
                          ) : (
                            <div className="text-[8.5px] text-slate-500">
                              {item.product?.category?.name || 'Retail Product'}
                            </div>
                          )}
                        </td>
                        <td className={`${cellPy} px-1 text-center border-r border-slate-300 font-mono text-slate-600`}>
                          {item.hsnCode || (item.gstRate === 5 ? '871160' : item.gstRate === 12 ? '950300' : '851290')}
                        </td>
                        <td className={`${cellPy} px-1.5 text-right border-r border-slate-300 font-semibold font-mono`}>
                          <div>{formatInr(item.unitPrice)}</div>
                        </td>
                        <td className={`${cellPy} px-1.5 text-right border-r border-slate-300 font-mono text-amber-700`}>
                          <div>{formatInr(item.taxAmount)}</div>
                          {item.quantity > 1 && (
                            <div className="text-[8px] text-slate-400 font-normal">
                              ₹ {formatInr(item.taxAmount / item.quantity)}/u
                            </div>
                          )}
                        </td>
                        <td className={`${cellPy} px-1 text-center font-bold border-r border-slate-300`}>
                          {item.quantity}
                        </td>
                        <td className={`${cellPy} px-2 text-right font-black text-slate-900 font-mono`}>
                          {formatInr(item.totalPrice)}
                        </td>
                      </tr>
                    );
                  })
                ) : (
                  <tr>
                    <td colSpan={7} className="py-3 text-center text-slate-400">
                      No items in this invoice
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {/* 6. FOUR FEATURE BADGES */}
          <div className="grid grid-cols-4 gap-2 invoice-footer-block">
            <div className={`border border-slate-300 rounded-lg ${isCompactPrint ? 'p-1.5 print:p-1' : 'p-1.5'} text-center bg-white shadow-xs space-y-0.5`}>
              <div className="flex justify-center text-[#E5A823]">
                <ShieldCheck className="w-4 h-4 fill-[#E5A823]/20" />
              </div>
              <div className="font-bold text-[9px] text-slate-900 leading-none">Warranty Available</div>
            </div>

            <div className={`border border-slate-300 rounded-lg ${isCompactPrint ? 'p-1.5 print:p-1' : 'p-1.5'} text-center bg-white shadow-xs space-y-0.5`}>
              <div className="flex justify-center text-[#E5A823]">
                <Wrench className="w-4 h-4 fill-[#E5A823]/20" />
              </div>
              <div className="font-bold text-[9px] text-slate-900 leading-none">After-Sales Support</div>
            </div>

            <div className={`border border-slate-300 rounded-lg ${isCompactPrint ? 'p-1.5 print:p-1' : 'p-1.5'} text-center bg-white shadow-xs space-y-0.5`}>
              <div className="flex justify-center text-[#E5A823]">
                <Zap className="w-4 h-4 fill-[#E5A823]" />
              </div>
              <div className="font-bold text-[9px] text-slate-900 leading-none">Genuine Accessories</div>
            </div>

            <div className={`border border-slate-300 rounded-lg ${isCompactPrint ? 'p-1.5 print:p-1' : 'p-1.5'} text-center bg-white shadow-xs space-y-0.5`}>
              <div className="flex justify-center text-[#E5A823]">
                <Headphones className="w-4 h-4 fill-[#E5A823]/20" />
              </div>
              <div className="font-bold text-[9px] text-slate-900 leading-none">Service & Maintenance</div>
            </div>
          </div>

          {/* 7. AMOUNT IN WORDS & TOTALS BREAKDOWN */}
          <div className="grid grid-cols-12 gap-2.5 items-stretch invoice-footer-block">
            {/* Left Column: Amount in Words */}
            <div className="col-span-6 bg-[#FDF6E2] border border-[#FDE68A] rounded-lg p-2.5 flex items-start gap-2 shadow-xs">
              {/* Golden Rupee Icon Coin */}
              <div className="w-6 h-6 rounded-full bg-[#E5A823] flex items-center justify-center text-white font-black text-xs shrink-0 shadow-xs">
                ₹
              </div>
              <div className="space-y-0.5">
                <div className="text-[9px] font-bold text-slate-800 uppercase tracking-wide">
                  Amount in Words :
                </div>
                <div className="font-bold text-[10px] text-[#082C50] leading-snug">
                  {numberToIndianWords(grandTotal)}
                </div>
              </div>
            </div>

            {/* Right Column: Calculations Breakdown & Grand Total */}
            <div className="col-span-6 border border-slate-300 rounded-lg overflow-hidden bg-white shadow-xs">
              <div className="p-1.5 space-y-0.5 text-[9.5px]">
                <div className="flex justify-between text-slate-700">
                  <span className="font-medium">Subtotal (Base Price)</span>
                  <span className="font-bold text-slate-900">₹ {formatInr(subtotal)}</span>
                </div>
                {totalDiscount > 0 && (
                  <div className="flex justify-between text-slate-700">
                    <span className="font-medium">Product Discount</span>
                    <span className="font-bold text-rose-600">(-) ₹ {formatInr(totalDiscount)}</span>
                  </div>
                )}
                {isInterState ? (
                  <div className="flex justify-between text-slate-700">
                    <span className="font-medium">IGST (Integrated Tax)</span>
                    <span className="font-bold text-blue-700">₹ {formatInr(taxAmount)}</span>
                  </div>
                ) : (
                  <>
                    <div className="flex justify-between text-slate-700">
                      <span className="font-medium">CGST (Central Tax 50%)</span>
                      <span className="font-bold text-amber-700">₹ {formatInr(halfTax)}</span>
                    </div>
                    <div className="flex justify-between text-slate-700">
                      <span className="font-medium">SGST (State Tax 50%)</span>
                      <span className="font-bold text-amber-700">₹ {formatInr(halfTax)}</span>
                    </div>
                  </>
                )}
                <div className="flex justify-between text-slate-700 border-t border-slate-200 pt-0.5 font-semibold">
                  <span>Total GST Amount</span>
                  <span className="font-bold text-slate-900">₹ {formatInr(taxAmount)}</span>
                </div>
              </div>

              {/* Grand Total Golden Bar */}
              <div className="bg-[#E5A823] text-[#082C50] font-black px-3 py-1.5 flex justify-between items-center text-[11px] border-t border-[#EDC554]">
                <span className="uppercase tracking-wide">Grand Total</span>
                <span className="text-sm tracking-tight">₹ {formatInr(grandTotal)}</span>
              </div>
            </div>
          </div>

          {/* 8. TERMS & CONDITIONS (FULL WIDTH, PAYMENT DETAILS BOX REMOVED) */}
          <div className="w-full invoice-footer-block">
            <div className="border border-slate-300 rounded-lg overflow-hidden bg-white shadow-xs flex flex-col justify-between">
              <div>
                <div className="bg-[#082C50] text-white px-2.5 py-0.5 flex items-center gap-1.5 text-[10px] font-bold">
                  <FileText className="w-3 h-3" />
                  <span>Terms & Conditions :</span>
                </div>
                <div className="p-2 grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-0.5 text-[9px] text-slate-700">
                  <div className="flex items-start gap-1">
                    <CheckCircle2 className="w-2.5 h-2.5 text-slate-900 shrink-0 mt-0.5" />
                    <span>Goods once sold will not be taken back or exchanged.</span>
                  </div>
                  <div className="flex items-start gap-1">
                    <CheckCircle2 className="w-2.5 h-2.5 text-slate-900 shrink-0 mt-0.5" />
                    <span>Warranty as per manufacturer's policy.</span>
                  </div>
                  <div className="flex items-start gap-1">
                    <CheckCircle2 className="w-2.5 h-2.5 text-slate-900 shrink-0 mt-0.5" />
                    <span>Physical damage / misused products are not covered under warranty.</span>
                  </div>
                  <div className="flex items-start gap-1">
                    <CheckCircle2 className="w-2.5 h-2.5 text-slate-900 shrink-0 mt-0.5" />
                    <span>All disputes are subject to Morshi jurisdiction only.</span>
                  </div>
                  <div className="flex items-start gap-1 sm:col-span-2">
                    <CheckCircle2 className="w-2.5 h-2.5 text-slate-900 shrink-0 mt-0.5" />
                    <span>Please keep the invoice for future service and warranty claims.</span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* 9. SIGNATURES & THANK YOU (EXACT 3-COLUMN CSS GRID - BLANK SIGNATURE SPACES) */}
          <div className={`grid grid-cols-12 items-end ${isCompactPrint ? 'pt-3 pb-2 print:pt-1.5 print:pb-1' : 'pt-3 pb-2'} text-center invoice-footer-block`}>
            {/* Left Column: Customer Signature (Blank 25-30mm White Space + Line + Text) */}
            <div className="col-span-4 flex flex-col items-center justify-end">
              {/* 25-30mm blank white space for handwritten customer signature */}
              <div className={`${isCompactPrint ? 'h-16 print:h-10' : 'h-16'} w-full bg-white`} />
              {/* Thin black signature line */}
              <div className="w-44 border-t border-slate-900 mx-auto" />
              {/* Customer Signature text below */}
              <p className="font-bold text-[10.5px] text-slate-900 mt-1.5 tracking-wide">
                Customer Signature
              </p>
            </div>

            {/* Center Column: Thank You Section (Centered, Uncropped, No Overlap) */}
            <div className="col-span-4 flex flex-col items-center justify-center">
              <img
                src={THANK_YOU_IMG}
                alt="Thank You for Shopping with DEEP E-BIKE & TOY"
                className={`${isCompactPrint ? 'h-16 print:h-12' : 'h-16'} w-auto object-contain mx-auto`}
              />
            </div>

            {/* Right Column: Authorized Signature (Blank 25-30mm White Space + Line + Text) */}
            <div className="col-span-4 flex flex-col items-center justify-end">
              {/* 25-30mm blank white space for handwritten authorized signature */}
              <div className={`${isCompactPrint ? 'h-16 print:h-10' : 'h-16'} w-full bg-white`} />
              {/* Thin black signature line */}
              <div className="w-44 border-t border-slate-900 mx-auto" />
              {/* Authorized Signature text below */}
              <p className="font-bold text-[10.5px] text-slate-900 mt-1.5 tracking-wide">
                Authorized Signature
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* 10. FOOTER (COMPLETE NAVY & GOLD FOOTER RIBBON, CLEANLY PLACED BELOW SIGNATURES) */}
      <div className="w-full">
        <img
          src={BOTTOM_BANNER_IMG}
          alt="DEEP E-BIKE & TOY Footer"
          className="w-full block object-cover"
        />
      </div>
    </div>
  );
};
