import React, { useState, useEffect, useRef } from 'react';
import api from '../api/client';
import { Product, Sale } from '../types';
import { InvoiceModal } from '../components/billing/InvoiceModal';
import { numberToIndianWords } from '../utils/numberToWords';
import {
  Plus,
  Trash2,
  Check,
  AlertCircle,
  FileText,
  User,
  Phone,
  MapPin,
  CreditCard,
  QrCode,
  Banknote,
  Tag,
  Zap,
  ShoppingBag,
  Percent,
  Layers,
  Globe2,
  Landmark,
  Calendar,
} from 'lucide-react';

interface BillItem {
  id: string;
  productId?: string;
  name: string;
  unitPrice: number; // Product Price (Base Selling Price, GST EXCLUSIVE)
  quantity: number;
  gstAmount: number; // Manual per-unit GST amount in ₹ (e.g. ₹1,000)
  gstRate: number; // Effective rate for information (e.g. 5%)
  discount: number;
  taxableAmount: number; // Taxable Base Amount (unitPrice * quantity - discount)
  cgstAmount: number; // CGST (50% of GST for Intrastate)
  sgstAmount: number; // SGST (50% of GST for Intrastate)
  igstAmount: number; // IGST (100% of GST for Interstate)
  taxAmount: number; // Total GST Amount = perUnitGst * quantity
  totalPrice: number; // Grand Total = Taxable Amount + Total GST
  hsnCode?: string;
  chassisNumber?: string;
}

function createBillIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `bill-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export const PosPage: React.FC = () => {
  // GST & Pricing Settings: Product price is strictly treated as GST EXCLUSIVE (Base Price)
  const [supplyType, setSupplyType] = useState<'INTRA_STATE' | 'INTER_STATE'>('INTRA_STATE');

  // Fast Add Product inputs
  const [productNameInput, setProductNameInput] = useState<string>('');
  const [priceInput, setPriceInput] = useState<string>('');
  const [gstAmountInput, setGstAmountInput] = useState<string>('0');
  const [chassisNumberInput, setChassisNumberInput] = useState<string>('');

  // Optional customer details
  const [customerName, setCustomerName] = useState<string>('');
  const [customerPhone, setCustomerPhone] = useState<string>('');
  const [customerAddress, setCustomerAddress] = useState<string>('');

  // Bill items list & checkout
  const [items, setItems] = useState<BillItem[]>([]);
  const [overallDiscountInput, setOverallDiscountInput] = useState<string>('');
  const [paymentMethod, setPaymentMethod] = useState<'CASH' | 'UPI' | 'CARD' | 'BANK_TRANSFER' | 'EMI' | 'OTHER'>('CASH');
  const [amountReceived, setAmountReceived] = useState<string>('');

  // EMI Payment Details state
  const [emiFinanceCompany, setEmiFinanceCompany] = useState<string>('');
  const [emiDownPaymentInput, setEmiDownPaymentInput] = useState<string>('0');
  const [emiDurationInput, setEmiDurationInput] = useState<string>('10');
  const [emiMonthlyInput, setEmiMonthlyInput] = useState<string>('');
  const [isMonthlyEmiManual, setIsMonthlyEmiManual] = useState<boolean>(false);
  const [emiRefNumber, setEmiRefNumber] = useState<string>('');
  const [emiStartDate, setEmiStartDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [emiInterestFeeInput, setEmiInterestFeeInput] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [billIdempotencyKey, setBillIdempotencyKey] = useState<string>(() => createBillIdempotencyKey());

  // Live Catalog for smart suggestions
  const [catalog, setCatalog] = useState<Product[]>([]);
  const [filteredSuggestions, setFilteredSuggestions] = useState<Product[]>([]);
  const [showSuggestions, setShowSuggestions] = useState<boolean>(false);

  // Completed invoice modal
  const [completedSale, setCompletedSale] = useState<Sale | null>(null);
  const [showInvoiceModal, setShowInvoiceModal] = useState<boolean>(false);

  const productNameRef = useRef<HTMLInputElement>(null);
  const priceInputRef = useRef<HTMLInputElement>(null);
  const isSubmittingRef = useRef<boolean>(false);

  useEffect(() => {
    fetchProducts();
  }, []);

  // Rotate idempotency key whenever the draft bill content changes so edited retries
  // create a fresh billing request, while unmodified retries safely reuse the same key.
  useEffect(() => {
    setBillIdempotencyKey(createBillIdempotencyKey());
  }, [
    items,
    customerName,
    customerPhone,
    customerAddress,
    overallDiscountInput,
    paymentMethod,
    amountReceived,
    supplyType,
    emiFinanceCompany,
    emiDownPaymentInput,
    emiDurationInput,
    emiMonthlyInput,
    emiRefNumber,
    emiStartDate,
    emiInterestFeeInput,
  ]);

  const fetchProducts = async () => {
    try {
      const res = await api.get('/products');
      if (res.data.success) {
        setCatalog(res.data.data);
      }
    } catch (e) {
      console.error('Failed to load catalog:', e);
    }
  };

  /**
   * GST EXCLUSIVE Calculation Formula with Manual GST Amount:
   * Taxable Subtotal = Base Price * Qty - Discount (Never extract GST from price)
   * Total GST = Per-Unit GST Amount * Qty (Add GST on top)
   * Intrastate: CGST = Total GST / 2, SGST = Total GST / 2
   * Interstate: IGST = Total GST
   * Grand Total = Taxable Subtotal + Total GST
   */
  const calculateLine = (
    unitPrice: number,
    perUnitGst: number,
    qty: number,
    discount: number,
    isInterStateSale?: boolean
  ) => {
    const validUnitPrice = isNaN(unitPrice) || unitPrice < 0 ? 0 : unitPrice;
    const validPerUnitGst = isNaN(perUnitGst) || perUnitGst < 0 ? 0 : perUnitGst;
    const validQty = Math.max(1, qty);
    const validDiscount = isNaN(discount) || discount < 0 ? 0 : discount;

    const taxableAmount = Math.max(0, validUnitPrice * validQty - validDiscount);
    const totalTax = Math.round(validPerUnitGst * validQty * 100) / 100;
    const isInter = isInterStateSale !== undefined ? isInterStateSale : supplyType === 'INTER_STATE';
    const cgstAmount = !isInter ? Math.round((totalTax / 2) * 100) / 100 : 0;
    const sgstAmount = !isInter ? Math.round((totalTax / 2) * 100) / 100 : 0;
    const igstAmount = isInter ? totalTax : 0;
    const totalPrice = Math.round((taxableAmount + totalTax) * 100) / 100;
    const effectiveGstRate = validUnitPrice > 0 ? Math.round(((validPerUnitGst / validUnitPrice) * 100) * 100) / 100 : 0;

    return {
      taxableAmount: Math.round(taxableAmount * 100) / 100,
      cgstAmount,
      sgstAmount,
      igstAmount,
      taxAmount: totalTax,
      totalPrice,
      effectiveGstRate,
      gstAmount: validPerUnitGst,
    };
  };

  // Re-calculate all items when Supply Type changes between Intra-State & Inter-State
  const handleSupplyTypeChange = (newSupplyType: 'INTRA_STATE' | 'INTER_STATE') => {
    setSupplyType(newSupplyType);
    const isInter = newSupplyType === 'INTER_STATE';
    setItems((prev) =>
      prev.map((item) => {
        const calcs = calculateLine(item.unitPrice, item.gstAmount, item.quantity, item.discount, isInter);
        return {
          ...item,
          ...calcs,
        };
      })
    );
  };

  const handleProductNameChange = (value: string) => {
    setProductNameInput(value);
    if (value.trim().length > 1) {
      const matches = catalog.filter(
        (p) =>
          p.name.toLowerCase().includes(value.toLowerCase()) ||
          p.productCode.toLowerCase().includes(value.toLowerCase()) ||
          p.barcode?.toLowerCase().includes(value.toLowerCase()) ||
          p.category?.name?.toLowerCase().includes(value.toLowerCase())
      );
      setFilteredSuggestions(matches.slice(0, 5));
      setShowSuggestions(true);
    } else {
      setShowSuggestions(false);
    }
  };

  const parseChassisNumbers = (raw?: string): string[] => {
    if (!raw) return [];
    return raw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  };

  const getUsedChassisSet = (excludeItemId?: string): Set<string> => {
    const used = new Set<string>();
    for (const item of items) {
      if (excludeItemId && item.id === excludeItemId) continue;
      for (const ch of parseChassisNumbers(item.chassisNumber)) {
        used.add(ch.toUpperCase());
      }
    }
    return used;
  };

  const getAvailableChassisOptions = (productId?: string, excludeItemId?: string): string[] => {
    if (!productId) return [];
    const prod = catalog.find((p) => p.id === productId);
    if (!prod?.serialNumbers || prod.serialNumbers.length === 0) return [];
    const used = getUsedChassisSet(excludeItemId);
    return prod.serialNumbers
      .map((sn) => (sn.chassisNumber || sn.serialNumber || '').trim())
      .filter((val) => val.length > 0 && !used.has(val.toUpperCase()));
  };

  const matchedFastAddProduct = catalog.find(
    (p) => p.name.toLowerCase() === productNameInput.trim().toLowerCase()
  );
  const availableFastAddChassis = getAvailableChassisOptions(matchedFastAddProduct?.id);

  const handleSelectSuggestion = (prod: Product) => {
    setProductNameInput(prod.name);
    setPriceInput(String(prod.sellingPrice));
    const gstAmt = prod.gstAmount !== undefined && prod.gstAmount !== null ? prod.gstAmount : 0;
    setGstAmountInput(String(gstAmt));
    setChassisNumberInput('');
    setShowSuggestions(false);
    priceInputRef.current?.focus();
  };

  const handleAddProduct = (e?: React.FormEvent) => {
    if (e) e.preventDefault();

    if (!productNameInput.trim()) {
      setError('Please enter a product name');
      productNameRef.current?.focus();
      return;
    }

    const price = parseFloat(priceInput);
    if (isNaN(price) || price < 0) {
      setError('Please enter a valid product price');
      priceInputRef.current?.focus();
      return;
    }

    const manualGst = parseFloat(gstAmountInput);
    const gstAmt = isNaN(manualGst) || manualGst < 0 ? 0 : manualGst;
    const isInter = supplyType === 'INTER_STATE';
    const calcs = calculateLine(price, gstAmt, 1, 0, isInter);

    // Check if matched in catalog
    const matchedProd = catalog.find(
      (p) => p.name.toLowerCase() === productNameInput.trim().toLowerCase()
    );

    const enteredChassis = parseChassisNumbers(chassisNumberInput);
    if (enteredChassis.length > 0) {
      const usedInBill = getUsedChassisSet();
      const seenHere = new Set<string>();
      for (const ch of enteredChassis) {
        const key = ch.toUpperCase();
        if (seenHere.has(key) || usedInBill.has(key)) {
          setError(`Duplicate Chassis Number "${ch}" is already added in this bill.`);
          return;
        }
        seenHere.add(key);
      }
    }

    const newItem: BillItem = {
      id: `item-${Date.now()}-${Math.random()}`,
      productId: matchedProd?.id,
      name: productNameInput.trim(),
      unitPrice: price,
      quantity: 1,
      gstAmount: gstAmt,
      gstRate: calcs.effectiveGstRate,
      discount: 0,
      taxableAmount: calcs.taxableAmount,
      cgstAmount: calcs.cgstAmount,
      sgstAmount: calcs.sgstAmount,
      igstAmount: calcs.igstAmount,
      taxAmount: calcs.taxAmount,
      totalPrice: calcs.totalPrice,
      hsnCode: matchedProd?.brand ? '8711' : '9503',
      chassisNumber: enteredChassis.length > 0 ? enteredChassis.join(', ') : undefined,
    };

    setItems((prev) => [...prev, newItem]);
    setProductNameInput('');
    setPriceInput('');
    setGstAmountInput('0');
    setChassisNumberInput('');
    setError(null);
    setShowSuggestions(false);
    productNameRef.current?.focus();
  };

  const handleRemoveItem = (id: string) => {
    setItems((prev) => prev.filter((item) => item.id !== id));
  };

  const handleUpdateQuantity = (id: string, delta: number) => {
    setItems((prev) =>
      prev
        .map((item) => {
          if (item.id === id) {
            const newQty = Math.max(1, item.quantity + delta);
            const calcs = calculateLine(
              item.unitPrice,
              item.gstAmount,
              newQty,
              item.discount,
              supplyType === 'INTER_STATE'
            );
            return {
              ...item,
              quantity: newQty,
              ...calcs,
            };
          }
          return item;
        })
        .filter((i) => i.quantity > 0)
    );
  };

  const handleUpdatePrice = (id: string, newPrice: number) => {
    setItems((prev) =>
      prev.map((item) => {
        if (item.id === id) {
          const validPrice = isNaN(newPrice) || newPrice < 0 ? 0 : newPrice;
          const calcs = calculateLine(
            validPrice,
            item.gstAmount,
            item.quantity,
            item.discount,
            supplyType === 'INTER_STATE'
          );
          return {
            ...item,
            unitPrice: validPrice,
            ...calcs,
          };
        }
        return item;
      })
    );
  };

  const handleUpdateGstAmount = (id: string, newGst: number) => {
    setItems((prev) =>
      prev.map((item) => {
        if (item.id === id) {
          const validGst = isNaN(newGst) || newGst < 0 ? 0 : newGst;
          const calcs = calculateLine(
            item.unitPrice,
            validGst,
            item.quantity,
            item.discount,
            supplyType === 'INTER_STATE'
          );
          return {
            ...item,
            ...calcs,
          };
        }
        return item;
      })
    );
  };

  const handleUpdateChassis = (id: string, value: string) => {
    setItems((prev) =>
      prev.map((item) => (item.id === id ? { ...item, chassisNumber: value } : item))
    );
  };

  const clearBill = () => {
    setItems([]);
    setCustomerName('');
    setCustomerPhone('');
    setCustomerAddress('');
    setAmountReceived('');
    setOverallDiscountInput('');
    setGstAmountInput('0');
    setChassisNumberInput('');
    setEmiFinanceCompany('');
    setEmiDownPaymentInput('0');
    setEmiDurationInput('10');
    setEmiMonthlyInput('');
    setIsMonthlyEmiManual(false);
    setEmiRefNumber('');
    setEmiStartDate(new Date().toISOString().slice(0, 10));
    setEmiInterestFeeInput('');
    setError(null);
    setBillIdempotencyKey(createBillIdempotencyKey());
  };

  // Real-time automatic calculations
  const taxableSubtotal = items.reduce((sum, item) => sum + item.taxableAmount, 0);
  const totalTax = items.reduce((sum, item) => sum + item.taxAmount, 0);
  const overallDiscount = parseFloat(overallDiscountInput) || 0;
  const rawGrandTotal = items.reduce((sum, item) => sum + item.totalPrice, 0) - overallDiscount;
  const grandTotal = Math.max(0, Math.round(rawGrandTotal * 100) / 100);

  // Intra-State vs Inter-State GST breakdown
  const isInterState = supplyType === 'INTER_STATE';
  const cgst = !isInterState ? Math.round((totalTax / 2) * 100) / 100 : 0;
  const sgst = !isInterState ? Math.round((totalTax / 2) * 100) / 100 : 0;
  const igst = isInterState ? Math.round(totalTax * 100) / 100 : 0;

  const receivedNum = parseFloat(amountReceived) || grandTotal;
  const changeDue = Math.max(0, receivedNum - grandTotal);

  // EMI Calculations (Remaining = Final Price - Down Payment; Monthly = Remaining / Duration)
  const parsedDownPayment = Math.max(0, Math.round((parseFloat(emiDownPaymentInput) || 0) * 100) / 100);
  const emiRemainingAmount = Math.max(0, Math.round((grandTotal - parsedDownPayment) * 100) / 100);
  const parsedEmiDuration = Math.max(1, Math.floor(parseFloat(emiDurationInput) || 1));
  const calculatedMonthlyEmi = Math.round((emiRemainingAmount / parsedEmiDuration) * 100) / 100;
  const effectiveMonthlyEmi =
    isMonthlyEmiManual && emiMonthlyInput !== ''
      ? Math.max(0, Math.round((parseFloat(emiMonthlyInput) || 0) * 100) / 100)
      : calculatedMonthlyEmi;

  useEffect(() => {
    if (!isMonthlyEmiManual) {
      setEmiMonthlyInput(calculatedMonthlyEmi > 0 ? String(calculatedMonthlyEmi) : '0');
    }
  }, [calculatedMonthlyEmi, isMonthlyEmiManual]);

  // Live input preview calculations
  const parsedPrice = parseFloat(priceInput) || 0;
  const parsedGstAmount = parseFloat(gstAmountInput) || 0;
  const livePreview = calculateLine(parsedPrice, parsedGstAmount, 1, 0, isInterState);

  const handleGenerateBill = async () => {
    if (isSubmittingRef.current || isSubmitting) {
      return;
    }

    if (items.length === 0) {
      setError('Please add at least one product to generate the bill.');
      productNameRef.current?.focus();
      return;
    }

    const seenChassis = new Set<string>();
    for (const item of items) {
      const itemChassis = parseChassisNumbers(item.chassisNumber);
      for (const ch of itemChassis) {
        const key = ch.toUpperCase();
        if (seenChassis.has(key)) {
          setError(`Chassis Number "${ch}" cannot be assigned to multiple items in the same bill.`);
          return;
        }
        seenChassis.add(key);
      }
    }

    if (paymentMethod === 'EMI') {
      if (!emiFinanceCompany.trim()) {
        setError('Please enter Finance Company / Bank Name for EMI payment.');
        return;
      }
      if (!customerName.trim()) {
        setError('Please enter Customer Name for EMI payment.');
        return;
      }
      if (!customerPhone.trim()) {
        setError('Please enter Customer Mobile Number for EMI payment.');
        return;
      }
      if (parsedDownPayment < 0 || parsedDownPayment > grandTotal) {
        setError('EMI Down Payment cannot be negative or greater than the Grand Total.');
        return;
      }
      const rawMonths = parseFloat(emiDurationInput);
      if (!Number.isFinite(rawMonths) || rawMonths < 1) {
        setError('EMI Duration (Months) must be at least 1.');
        return;
      }
    }

    isSubmittingRef.current = true;
    setIsSubmitting(true);
    setError(null);
    setSuccessMessage(null);

    try {
      const parsedInterestFee = parseFloat(emiInterestFeeInput);
      const payload = {
        idempotencyKey: billIdempotencyKey,
        customerName: customerName.trim() || undefined,
        customerPhone: customerPhone.trim() || undefined,
        customerAddress: customerAddress.trim() || undefined,
        paymentMethod,
        amountReceived: paymentMethod === 'EMI' ? parsedDownPayment : receivedNum,
        discountAmount: overallDiscount,
        pricingMode: 'EXCLUSIVE',
        isInterState,
        ...(paymentMethod === 'EMI'
          ? {
              emiDetails: {
                financeCompany: emiFinanceCompany.trim(),
                customerName: customerName.trim(),
                customerPhone: customerPhone.trim(),
                downPayment: parsedDownPayment,
                remainingAmount: emiRemainingAmount,
                tenureMonths: parsedEmiDuration,
                monthlyEmi: effectiveMonthlyEmi,
                referenceNumber: emiRefNumber.trim() || undefined,
                emiStartDate: emiStartDate || undefined,
                ...(Number.isFinite(parsedInterestFee) && parsedInterestFee > 0
                  ? { interestOrFee: Math.round(parsedInterestFee * 100) / 100 }
                  : {}),
              },
            }
          : {}),
        items: items.map((i) => {
          const itemChassis = parseChassisNumbers(i.chassisNumber);
          return {
            productId: i.productId,
            productName: i.name,
            quantity: i.quantity,
            unitPrice: i.unitPrice,
            gstAmount: i.gstAmount,
            gstRate: i.gstRate,
            discount: i.discount,
            hsnCode: i.hsnCode,
            pricingMode: 'EXCLUSIVE',
            ...(itemChassis.length > 0 ? { serialNumbers: itemChassis } : {}),
          };
        }),
      };

      const res = await api.post('/billing', payload, {
        headers: { 'Idempotency-Key': billIdempotencyKey },
      });

      if (res.data?.success && res.data?.data) {
        const createdSale: Sale = res.data.data;
        setCompletedSale(createdSale);
        setShowInvoiceModal(true);
        setSuccessMessage(`Invoice #${createdSale.invoiceNumber} generated successfully.`);
        clearBill();
        fetchProducts(); // Non-blocking stock refresh
      } else {
        setError(res.data?.message || 'Unable to generate invoice. All bill items have been preserved — please retry.');
      }
    } catch (err: any) {
      const isTimeout = err?.code === 'ECONNABORTED' || String(err?.message || '').toLowerCase().includes('timeout');
      const isNetwork = !err?.response && err?.message === 'Network Error';
      const serverMsg = err?.response?.data?.message;

      if (isTimeout || isNetwork) {
        setError(
          'Connection timed out or network interrupted while generating the invoice. Your entered items and customer details are preserved — click Generate Bill again to safely retry without duplicating.'
        );
      } else {
        setError(
          serverMsg || err?.message || 'Failed to generate invoice. Your bill items are preserved — please retry.'
        );
      }
    } finally {
      isSubmittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  return (
    <div className="space-y-6 max-w-6xl mx-auto pb-16">
      {/* 1. TOP HEADER & STORE IDENTITY */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-5 bg-gradient-to-r from-slate-950 via-navy-900 to-slate-900 text-white rounded-2xl shadow-md border-b-2 border-orange-500">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-orange-600 flex items-center justify-center shadow-lg shadow-orange-600/40">
              <Zap className="w-5 h-5 text-white fill-white" />
            </div>
            <div>
              <h2 className="text-xl font-black tracking-wider uppercase">DEEP E-BIKE & TOY</h2>
              <p className="text-[11px] font-bold text-orange-400 uppercase tracking-widest">
                Sales | Service | Accessories
              </p>
            </div>
          </div>
          <p className="text-[11px] text-slate-300 pt-1">
            Near Datta Mandir, Ward Road, Morshi, Maharashtra - 444905 • Mobile:{' '}
            <strong className="text-white">9890256419</strong> • Email:{' '}
            <strong className="text-white">deepebiketoy@gmail.com</strong>
          </p>
        </div>

        <div className="flex items-center gap-3">
          <div className="bg-slate-800/80 border border-slate-700 p-2.5 rounded-xl text-right">
            <p className="text-[10px] text-slate-400 font-bold uppercase tracking-wider">Date & Time</p>
            <p className="text-xs font-mono font-bold text-orange-400">
              {new Date().toLocaleDateString('en-IN')}{' '}
              {new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
            </p>
          </div>
        </div>
      </div>

      {/* 2. GST & TAX CONFIGURATION BAR */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Pricing Mode Display (Strictly GST Exclusive) */}
        <div className="p-4 bg-white dark:bg-navy-850 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-2">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Percent className="w-4 h-4 text-orange-500" />
              <label className="text-xs font-bold text-slate-900 dark:text-white uppercase tracking-wider">
                Pricing Policy: GST EXCLUSIVE (Base Price)
              </label>
            </div>
            <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 font-bold">
              Base Price + Tax On Top
            </span>
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Entered product price is treated as <strong>Base Taxable Price</strong>. GST is never extracted from the price; it is calculated and added directly on top.
          </p>
        </div>

        {/* Supply Type: Intra-State vs Inter-State */}
        <div className="p-4 bg-white dark:bg-navy-850 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-2">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Globe2 className="w-4 h-4 text-blue-500" />
              <label className="text-xs font-bold text-slate-900 dark:text-white uppercase tracking-wider">
                Supply / GST Jurisdiction
              </label>
            </div>
            <span className="text-[10px] text-slate-400">
              {supplyType === 'INTRA_STATE' ? 'Intra-State: CGST (50%) + SGST (50%)' : 'Inter-State: IGST (100%)'}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => handleSupplyTypeChange('INTRA_STATE')}
              className={`py-2 px-3 rounded-xl text-xs font-bold transition-all border ${
                supplyType === 'INTRA_STATE'
                  ? 'bg-blue-600 text-white border-blue-600 shadow-md shadow-blue-600/20'
                  : 'bg-slate-50 dark:bg-navy-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100'
              }`}
            >
              Intra-State (CGST + SGST)
            </button>
            <button
              type="button"
              onClick={() => handleSupplyTypeChange('INTER_STATE')}
              className={`py-2 px-3 rounded-xl text-xs font-bold transition-all border ${
                supplyType === 'INTER_STATE'
                  ? 'bg-blue-600 text-white border-blue-600 shadow-md shadow-blue-600/20'
                  : 'bg-slate-50 dark:bg-navy-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100'
              }`}
            >
              Inter-State (IGST)
            </button>
          </div>
        </div>
      </div>

      {error && (
        <div className="p-3.5 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-xl text-rose-700 dark:text-rose-300 text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 flex-shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {successMessage && (
        <div className="p-3.5 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-xl text-emerald-700 dark:text-emerald-300 text-xs flex items-center gap-2">
          <Check className="w-4 h-4 flex-shrink-0" />
          <span>{successMessage}</span>
        </div>
      )}

      {/* 3. FAST ADD PRODUCT SECTION */}
      <div className="p-5 bg-white dark:bg-navy-850 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
        <div className="flex items-center justify-between pb-2 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <Plus className="w-4 h-4 text-orange-500 font-black" />
            <h3 className="font-bold text-sm text-slate-900 dark:text-white uppercase tracking-wide">
              Fast Add Product to Bill
            </h3>
          </div>
          <span className="text-[11px] text-slate-400">
            Mode: <strong className="text-orange-500">GST Exclusive (Base Price)</strong> • GST added on top
          </span>
        </div>

        <form onSubmit={handleAddProduct} className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
          {/* Product Name Input */}
          <div className="md:col-span-5 relative">
            <label className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block mb-1">
              Product Name <span className="text-orange-500">*</span>
            </label>
            <input
              ref={productNameRef}
              type="text"
              required
              value={productNameInput}
              onChange={(e) => handleProductNameChange(e.target.value)}
              placeholder="e.g. Deep Thunder Pro E-Bike 250W..."
              className="w-full px-3.5 py-2.5 text-xs bg-slate-50 dark:bg-navy-900 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white placeholder-slate-400 font-semibold focus:outline-none focus:border-orange-500 focus:ring-1 focus:ring-orange-500"
            />

            {/* Smart Autocomplete Dropdown */}
            {showSuggestions && filteredSuggestions.length > 0 && (
              <div className="absolute left-0 right-0 top-full mt-1 bg-white dark:bg-navy-800 border border-slate-200 dark:border-slate-700 rounded-xl shadow-xl z-20 overflow-hidden divide-y divide-slate-100 dark:divide-slate-700">
                {filteredSuggestions.map((prod) => {
                  const gstAmt = prod.gstAmount !== undefined && prod.gstAmount !== null ? prod.gstAmount : 0;
                  const itemFinal = prod.sellingPrice + gstAmt;

                  return (
                    <div
                      key={prod.id}
                      onClick={() => handleSelectSuggestion(prod)}
                      className="p-2.5 hover:bg-slate-50 dark:hover:bg-navy-900 cursor-pointer flex items-center justify-between text-xs transition-colors"
                    >
                      <div>
                        <p className="font-bold text-slate-900 dark:text-white">{prod.name}</p>
                        <p className="text-[10px] text-slate-400">
                          {prod.productCode} • {prod.category?.name || 'Item'} • Stock: {prod.availableQuantity} • Base: ₹{prod.sellingPrice.toLocaleString()} + GST: ₹{gstAmt.toLocaleString()}
                        </p>
                      </div>
                      <div className="text-right">
                        <span className="font-extrabold text-orange-600 dark:text-orange-400 block">
                          ₹ {itemFinal.toLocaleString()}
                        </span>
                        <span className="text-[9px] text-slate-400">Final (Incl. GST)</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Selling Price (Base Price) Input */}
          <div className="md:col-span-3">
            <label className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block mb-1">
              Base Price (₹) <span className="text-orange-500">*</span>
            </label>
            <input
              ref={priceInputRef}
              type="number"
              step="0.01"
              required
              value={priceInput}
              onChange={(e) => setPriceInput(e.target.value)}
              placeholder="e.g. 55000"
              className="w-full px-3.5 py-2.5 text-xs bg-slate-50 dark:bg-navy-900 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white placeholder-slate-400 font-mono font-bold focus:outline-none focus:border-orange-500 focus:ring-1 focus:ring-orange-500"
            />
          </div>

          {/* GST Amount (₹) - Manual Entry & Quick Calc */}
          <div className="md:col-span-2">
            <div className="flex items-center justify-between mb-1">
              <label className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                GST Amount (₹) <span className="text-orange-500">*</span>
              </label>
              <div className="flex gap-1">
                {[0, 5, 12, 18, 28].map((pct) => (
                  <button
                    key={pct}
                    type="button"
                    onClick={() => {
                      const p = parseFloat(priceInput) || 0;
                      const calcGst = p > 0 ? Math.round(((p * pct) / 100) * 100) / 100 : 0;
                      setGstAmountInput(String(calcGst));
                    }}
                    className="text-[9px] px-1 py-0.5 rounded font-mono font-bold bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300 hover:bg-orange-400 hover:text-white"
                  >
                    {pct}%
                  </button>
                ))}
              </div>
            </div>
            <input
              type="number"
              step="0.01"
              min="0"
              value={gstAmountInput}
              onChange={(e) => setGstAmountInput(e.target.value)}
              placeholder="e.g. 1000"
              className="w-full px-3 py-2.5 text-xs bg-slate-50 dark:bg-navy-900 border border-slate-200 dark:border-slate-700 rounded-xl font-mono font-bold text-amber-600 dark:text-amber-400 focus:outline-none focus:border-orange-500"
            />
          </div>

          {/* Add Product Button */}
          <div className="md:col-span-2">
            <button
              type="submit"
              className="w-full py-2.5 px-4 rounded-xl bg-orange-600 hover:bg-orange-500 text-white font-black text-xs shadow-md shadow-orange-600/30 transition-all flex items-center justify-center gap-1.5"
            >
              <Plus className="w-4 h-4" />
              <span>Add to Bill</span>
            </button>
          </div>

          {/* Optional Chassis Number Entry / Selection (E-Bikes) */}
          <div className="md:col-span-12 flex flex-col sm:flex-row sm:items-center gap-2 pt-1">
            <label className="text-[11px] font-bold text-slate-500 uppercase tracking-wider shrink-0">
              Chassis Number <span className="font-normal text-slate-400">(Optional — E-Bikes):</span>
            </label>
            <div className="flex-1 flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                list="fast-add-chassis-options"
                value={chassisNumberInput}
                onChange={(e) => setChassisNumberInput(e.target.value)}
                placeholder="Enter or select Chassis Number (leave blank for toys/accessories)..."
                className="flex-1 px-3 py-1.5 text-xs bg-slate-50 dark:bg-navy-900 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white placeholder-slate-400 font-mono font-semibold focus:outline-none focus:border-orange-500"
              />
              <datalist id="fast-add-chassis-options">
                {availableFastAddChassis.map((ch) => (
                  <option key={ch} value={ch} />
                ))}
              </datalist>
              {availableFastAddChassis.length > 0 && (
                <select
                  aria-label="Select registered chassis number"
                  value={availableFastAddChassis.includes(chassisNumberInput.trim()) ? chassisNumberInput.trim() : ''}
                  onChange={(e) => {
                    if (e.target.value) setChassisNumberInput(e.target.value);
                  }}
                  className="px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-navy-900 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-200 font-mono focus:outline-none focus:border-orange-500"
                >
                  <option value="">Select Registered ({availableFastAddChassis.length})</option>
                  {availableFastAddChassis.map((ch) => (
                    <option key={ch} value={ch}>
                      {ch}
                    </option>
                  ))}
                </select>
              )}
            </div>
          </div>
        </form>

        {/* Live Calculation Preview Banner */}
        {parsedPrice > 0 && (
          <div className="p-3 bg-slate-50 dark:bg-navy-900 rounded-xl border border-slate-200 dark:border-slate-700 flex flex-wrap items-center justify-between text-xs font-mono">
            <span className="text-slate-500 font-bold">
              Live Preview:
            </span>
            <div className="flex flex-wrap items-center gap-3">
              <span>
                Base Price: <strong className="text-slate-900 dark:text-white">₹ {parsedPrice.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</strong>
              </span>
              <span>+</span>
              <span>
                GST Amount: <strong className="text-amber-600 dark:text-amber-400">₹ {parsedGstAmount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</strong>
              </span>
              <span>=</span>
              <span>
                Final Unit Price:{' '}
                <strong className="text-orange-600 dark:text-orange-400 text-sm">
                  ₹ {(parsedPrice + parsedGstAmount).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                </strong>
              </span>
              <span className="text-slate-300 dark:text-slate-700">|</span>
              {supplyType === 'INTRA_STATE' ? (
                <>
                  <span>
                    CGST: <strong className="text-amber-600 dark:text-amber-400">₹ {livePreview.cgstAmount.toFixed(2)}</strong>
                  </span>
                  <span>+</span>
                  <span>
                    SGST: <strong className="text-amber-600 dark:text-amber-400">₹ {livePreview.sgstAmount.toFixed(2)}</strong>
                  </span>
                </>
              ) : (
                <span>
                  IGST: <strong className="text-blue-600 dark:text-blue-400">₹ {livePreview.igstAmount.toFixed(2)}</strong>
                </span>
              )}
            </div>
          </div>
        )}
      </div>

      {/* 4. OPTIONAL CUSTOMER DETAILS */}
      <div className="p-4 bg-white dark:bg-navy-850 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm">
        <div className="flex items-center justify-between pb-2 mb-3 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <User className="w-4 h-4 text-slate-400" />
            <h4 className="text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
              Customer Details (Optional)
            </h4>
          </div>
          <span className="text-[10px] text-slate-400">
            Leave blank if not provided; bill will generate as "Walk-in Retail Customer"
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="relative">
            <User className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              placeholder="Customer Name (Optional)"
              className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 dark:bg-navy-900 border rounded-xl"
            />
          </div>

          <div className="relative">
            <Phone className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={customerPhone}
              onChange={(e) => setCustomerPhone(e.target.value)}
              placeholder="Mobile Number (Optional)"
              className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 dark:bg-navy-900 border rounded-xl"
            />
          </div>

          <div className="relative">
            <MapPin className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={customerAddress}
              onChange={(e) => setCustomerAddress(e.target.value)}
              placeholder="Address / State (Optional)"
              className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 dark:bg-navy-900 border rounded-xl"
            />
          </div>
        </div>
      </div>

      {/* 5. CURRENT BILL ITEMS TABLE */}
      <div className="bg-white dark:bg-navy-850 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
        <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-slate-50/50 dark:bg-navy-900/50">
          <div className="flex items-center gap-2">
            <FileText className="w-4 h-4 text-orange-500" />
            <h3 className="font-bold text-sm text-slate-900 dark:text-white">
              Invoice Items ({items.length})
            </h3>
          </div>
          {items.length > 0 && (
            <button
              onClick={clearBill}
              className="text-xs text-rose-500 hover:text-rose-600 font-semibold"
            >
              Clear All Items
            </button>
          )}
        </div>

        {items.length === 0 ? (
          <div className="p-12 text-center text-slate-400 space-y-2">
            <ShoppingBag className="w-12 h-12 mx-auto stroke-1 text-slate-300 dark:text-slate-700" />
            <p className="font-semibold text-sm">No items added to current bill</p>
            <p className="text-xs">
              Type Product Name & Price above and click <strong>Add to Bill</strong>
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-100 dark:bg-navy-900 text-slate-500 dark:text-slate-400 uppercase font-bold border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="py-2.5 px-3 text-center w-10">Sr.</th>
                  <th className="py-2.5 px-3">Product / Description</th>
                  <th className="py-2.5 px-2 text-center w-16">HSN</th>
                  <th className="py-2.5 px-2 text-right w-28">Base Price (₹)</th>
                  <th className="py-2.5 px-2 text-right w-28">GST Amount (₹)</th>
                  <th className="py-2.5 px-2 text-center w-24">Quantity</th>
                  <th className="py-2.5 px-3 text-right w-24">Subtotal (₹)</th>
                  <th className="py-2.5 px-3 text-right w-28">Total GST (₹)</th>
                  <th className="py-2.5 px-3 text-right w-28">Total Amount (₹)</th>
                  <th className="py-2.5 px-2 text-center w-12">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {items.map((item, idx) => {
                  const rowChassisOptions = getAvailableChassisOptions(item.productId, item.id);
                  return (
                  <tr key={item.id} className="hover:bg-slate-50 dark:hover:bg-navy-900/40">
                    <td className="py-3 px-3 text-center font-bold text-slate-400">{idx + 1}</td>
                    <td className="py-3 px-3 font-bold text-slate-900 dark:text-white">
                      <div>{item.name}</div>
                      <div className="mt-1 flex items-center gap-1.5">
                        <span className="text-[10px] font-semibold text-slate-400 uppercase shrink-0">
                          Chassis:
                        </span>
                        <input
                          type="text"
                          list={`chassis-list-${item.id}`}
                          value={item.chassisNumber || ''}
                          onChange={(e) => handleUpdateChassis(item.id, e.target.value)}
                          placeholder="Optional (E-Bike)"
                          className="w-44 px-2 py-0.5 text-[11px] font-mono font-semibold bg-slate-50 dark:bg-navy-900 border border-slate-200 dark:border-slate-700 rounded text-orange-600 dark:text-orange-400 placeholder-slate-400 focus:outline-none focus:border-orange-500"
                        />
                        <datalist id={`chassis-list-${item.id}`}>
                          {rowChassisOptions.map((ch) => (
                            <option key={ch} value={ch} />
                          ))}
                        </datalist>
                      </div>
                    </td>
                    <td className="py-3 px-2 text-center text-slate-500 font-mono">{item.hsnCode || '8711'}</td>
                    <td className="py-3 px-2 text-right">
                      <input
                        type="number"
                        step="0.01"
                        value={item.unitPrice}
                        onChange={(e) => handleUpdatePrice(item.id, parseFloat(e.target.value) || 0)}
                        className="w-24 px-1.5 py-1 text-right text-xs bg-slate-50 dark:bg-navy-900 border rounded font-mono font-bold"
                      />
                    </td>
                    <td className="py-3 px-2 text-right">
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={item.gstAmount}
                        onChange={(e) => handleUpdateGstAmount(item.id, parseFloat(e.target.value) || 0)}
                        className="w-20 px-1.5 py-1 text-right text-xs bg-slate-50 dark:bg-navy-900 border rounded font-mono font-bold text-amber-600 dark:text-amber-400"
                      />
                    </td>
                    <td className="py-3 px-2 text-center">
                      <div className="inline-flex items-center gap-1 border border-slate-300 dark:border-slate-700 rounded-lg p-0.5">
                        <button
                          type="button"
                          onClick={() => handleUpdateQuantity(item.id, -1)}
                          className="w-5 h-5 flex items-center justify-center text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-700 rounded"
                        >
                          -
                        </button>
                        <span className="w-5 text-center font-bold text-slate-900 dark:text-white">
                          {item.quantity}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleUpdateQuantity(item.id, 1)}
                          className="w-5 h-5 flex items-center justify-center text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-700 rounded"
                        >
                          +
                        </button>
                      </div>
                    </td>
                    <td className="py-3 px-3 text-right font-mono font-semibold text-slate-700 dark:text-slate-300">
                      ₹ {item.taxableAmount.toFixed(2)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono text-amber-600 dark:text-amber-400">
                      <div>₹ {item.taxAmount.toFixed(2)}</div>
                      {supplyType === 'INTRA_STATE' ? (
                        <div className="text-[10px] text-slate-400 font-normal">
                          CGST: ₹{item.cgstAmount.toFixed(2)} + SGST: ₹{item.sgstAmount.toFixed(2)}
                        </div>
                      ) : (
                        <div className="text-[10px] text-blue-500 font-normal">
                          IGST: ₹{item.igstAmount.toFixed(2)}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-3 text-right font-black text-slate-900 dark:text-white">
                      ₹ {item.totalPrice.toFixed(2)}
                    </td>
                    <td className="py-3 px-2 text-center">
                      <button
                        onClick={() => handleRemoveItem(item.id)}
                        className="p-1 text-slate-400 hover:text-rose-600 rounded transition-colors"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* 6. TOTAL SECTION & CHECKOUT */}
      {items.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-12 gap-6">
          {/* Left Column: Amount in Words, Discount, Payment Method */}
          <div className="md:col-span-7 bg-white dark:bg-navy-850 p-5 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
            <div>
              <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                Amount In Words:
              </p>
              <p className="text-sm font-bold text-slate-900 dark:text-white mt-1">
                {numberToIndianWords(grandTotal)}
              </p>
            </div>

            {/* Overall Bill Discount */}
            <div className="p-3 bg-slate-50 dark:bg-navy-900 rounded-xl border border-slate-200 dark:border-slate-700 flex items-center justify-between">
              <label className="text-xs font-bold text-slate-600 dark:text-slate-300">
                Overall Bill Discount (₹):
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={overallDiscountInput}
                onChange={(e) => setOverallDiscountInput(e.target.value)}
                placeholder="0.00"
                className="w-32 px-3 py-1.5 text-right text-xs bg-white dark:bg-navy-800 border rounded-xl font-mono font-bold"
              />
            </div>

            <div>
              <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-2">
                Select Payment Method:
              </p>
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                {[
                  { id: 'CASH', label: 'Cash', icon: Banknote },
                  { id: 'UPI', label: 'UPI / QR', icon: QrCode },
                  { id: 'CARD', label: 'Card', icon: CreditCard },
                  { id: 'BANK_TRANSFER', label: 'Bank Transfer', icon: Landmark },
                  { id: 'EMI', label: 'EMI', icon: Calendar },
                  { id: 'OTHER', label: 'Other', icon: Tag },
                ].map((m) => {
                  const Icon = m.icon;
                  const isSelected = paymentMethod === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setPaymentMethod(m.id as any)}
                      className={`p-3 rounded-xl border flex flex-col items-center gap-1.5 transition-all ${
                        isSelected
                          ? 'bg-orange-600 text-white border-orange-600 font-bold shadow-md shadow-orange-600/30'
                          : 'bg-slate-50 dark:bg-navy-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                      <span className="text-[11px] leading-tight text-center">{m.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {paymentMethod === 'EMI' ? (
              <div className="p-4 bg-slate-50 dark:bg-navy-900 rounded-xl border border-orange-200 dark:border-orange-800/60 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-black text-slate-900 dark:text-white uppercase tracking-wider">
                    EMI Finance & Installment Details
                  </span>
                  <span className="text-[10px] font-semibold text-slate-500">
                    No automatic interest • Zero GST change
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">
                      Finance Company / Bank <span className="text-orange-500">*</span>
                    </label>
                    <input
                      type="text"
                      value={emiFinanceCompany}
                      onChange={(e) => setEmiFinanceCompany(e.target.value)}
                      placeholder="e.g. Bajaj Finserv / HDFC"
                      className="w-full px-3 py-2 text-xs bg-white dark:bg-navy-800 border border-slate-200 dark:border-slate-700 rounded-lg font-semibold"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">
                      Customer Name <span className="text-orange-500">*</span>
                    </label>
                    <input
                      type="text"
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                      placeholder="Full Name"
                      className="w-full px-3 py-2 text-xs bg-white dark:bg-navy-800 border border-slate-200 dark:border-slate-700 rounded-lg font-semibold"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">
                      Customer Mobile <span className="text-orange-500">*</span>
                    </label>
                    <input
                      type="text"
                      value={customerPhone}
                      onChange={(e) => setCustomerPhone(e.target.value)}
                      placeholder="Mobile Number"
                      className="w-full px-3 py-2 text-xs bg-white dark:bg-navy-800 border border-slate-200 dark:border-slate-700 rounded-lg font-semibold"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div>
                    <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">
                      Down Payment (₹)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      max={grandTotal}
                      value={emiDownPaymentInput}
                      onChange={(e) => {
                        setEmiDownPaymentInput(e.target.value);
                        setIsMonthlyEmiManual(false);
                      }}
                      placeholder="e.g. 10000"
                      className="w-full px-3 py-2 text-xs bg-white dark:bg-navy-800 border border-slate-200 dark:border-slate-700 rounded-lg font-mono font-bold"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">
                      Remaining EMI (₹)
                    </label>
                    <div className="px-3 py-2 text-xs font-mono font-black bg-slate-100 dark:bg-navy-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white">
                      ₹ {emiRemainingAmount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                    </div>
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">
                      Duration (Months)
                    </label>
                    <input
                      type="number"
                      min="1"
                      step="1"
                      value={emiDurationInput}
                      onChange={(e) => {
                        setEmiDurationInput(e.target.value);
                        setIsMonthlyEmiManual(false);
                      }}
                      placeholder="e.g. 10"
                      className="w-full px-3 py-2 text-xs bg-white dark:bg-navy-800 border border-slate-200 dark:border-slate-700 rounded-lg font-mono font-bold"
                    />
                  </div>
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-[10px] font-bold text-slate-500 uppercase">
                        Monthly EMI (₹)
                      </label>
                      {isMonthlyEmiManual && (
                        <button
                          type="button"
                          onClick={() => {
                            setIsMonthlyEmiManual(false);
                            setEmiMonthlyInput(String(calculatedMonthlyEmi));
                          }}
                          className="text-[9px] font-bold text-orange-600 hover:underline"
                        >
                          Auto
                        </button>
                      )}
                    </div>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={emiMonthlyInput}
                      onChange={(e) => {
                        setIsMonthlyEmiManual(true);
                        setEmiMonthlyInput(e.target.value);
                      }}
                      placeholder={String(calculatedMonthlyEmi)}
                      className="w-full px-3 py-2 text-xs bg-white dark:bg-navy-800 border border-slate-200 dark:border-slate-700 rounded-lg font-mono font-black text-orange-600 dark:text-orange-400"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">
                      Transaction / Ref No.
                    </label>
                    <input
                      type="text"
                      value={emiRefNumber}
                      onChange={(e) => setEmiRefNumber(e.target.value)}
                      placeholder="Loan / Ref Number"
                      className="w-full px-3 py-2 text-xs bg-white dark:bg-navy-800 border border-slate-200 dark:border-slate-700 rounded-lg font-mono"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">
                      EMI Start Date
                    </label>
                    <input
                      type="date"
                      value={emiStartDate}
                      onChange={(e) => setEmiStartDate(e.target.value)}
                      className="w-full px-3 py-2 text-xs bg-white dark:bg-navy-800 border border-slate-200 dark:border-slate-700 rounded-lg font-mono"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">
                      Interest / Proc. Fee (₹, Separate)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={emiInterestFeeInput}
                      onChange={(e) => setEmiInterestFeeInput(e.target.value)}
                      placeholder="Optional (not added to bill)"
                      className="w-full px-3 py-2 text-xs bg-white dark:bg-navy-800 border border-slate-200 dark:border-slate-700 rounded-lg font-mono"
                    />
                  </div>
                </div>
              </div>
            ) : (
              /* Received & Change */
              <div className="grid grid-cols-2 gap-3 pt-2">
                <div>
                  <label className="text-[10px] font-bold text-slate-400 uppercase">Received (₹)</label>
                  <input
                    type="number"
                    value={amountReceived}
                    onChange={(e) => setAmountReceived(e.target.value)}
                    placeholder={grandTotal ? grandTotal.toFixed(2) : '0.00'}
                    className="w-full mt-1 px-3 py-2 text-xs font-bold bg-slate-50 dark:bg-navy-900 border rounded-xl"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-400 uppercase">Change Due (₹)</label>
                  <div className="mt-1 px-3 py-2 text-xs font-bold bg-slate-100 dark:bg-navy-900 rounded-xl text-emerald-600 dark:text-emerald-400">
                    ₹ {changeDue.toFixed(2)}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Right Column: GST Breakdown & Big Generate Button */}
          <div className="md:col-span-5 bg-white dark:bg-navy-850 p-5 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-3 flex flex-col justify-between">
            <div className="space-y-2 text-xs">
              <div className="flex justify-between text-slate-500">
                <span>Taxable Subtotal:</span>
                <span className="font-semibold text-slate-900 dark:text-white">
                  ₹ {taxableSubtotal.toFixed(2)}
                </span>
              </div>

              {isInterState ? (
                <div className="flex justify-between text-slate-500">
                  <span>IGST (Integrated Tax 100%):</span>
                  <span className="font-semibold text-blue-600 dark:text-blue-400">
                    ₹ {igst.toFixed(2)}
                  </span>
                </div>
              ) : (
                <>
                  <div className="flex justify-between text-slate-500">
                    <span>CGST (Central Tax 50%):</span>
                    <span className="font-semibold text-amber-600 dark:text-amber-400">
                      ₹ {cgst.toFixed(2)}
                    </span>
                  </div>
                  <div className="flex justify-between text-slate-500">
                    <span>SGST (State Tax 50%):</span>
                    <span className="font-semibold text-amber-600 dark:text-amber-400">
                      ₹ {sgst.toFixed(2)}
                    </span>
                  </div>
                </>
              )}

              {overallDiscount > 0 && (
                <div className="flex justify-between text-slate-500">
                  <span>Discount:</span>
                  <span className="font-semibold text-rose-600">
                    (-) ₹ {overallDiscount.toFixed(2)}
                  </span>
                </div>
              )}

              <div className="pt-3 border-t border-slate-200 dark:border-slate-700 flex justify-between items-center">
                <div>
                  <span className="text-sm font-black text-slate-900 dark:text-white block">GRAND TOTAL</span>
                  <span className="text-[10px] text-slate-400">
                    {isInterState ? 'Includes IGST' : 'Includes CGST + SGST'}
                  </span>
                </div>
                <span className="text-2xl font-black text-orange-600 dark:text-orange-400">
                  ₹ {grandTotal.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                </span>
              </div>
            </div>

            {error && (
              <div className="mt-2 p-2.5 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-xl text-rose-700 dark:text-rose-300 text-xs flex items-start gap-2">
                <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            <button
              onClick={handleGenerateBill}
              disabled={isSubmitting}
              className="w-full mt-4 py-4 px-6 rounded-xl bg-orange-600 hover:bg-orange-500 text-white font-black text-sm tracking-wider uppercase shadow-xl shadow-orange-600/30 transition-all flex items-center justify-center gap-2 disabled:opacity-50"
            >
              {isSubmitting ? (
                <span>Generating Invoice...</span>
              ) : (
                <>
                  <Check className="w-5 h-5" />
                  <span>GENERATE BILL (₹ {grandTotal.toLocaleString('en-IN', { minimumFractionDigits: 2 })})</span>
                </>
              )}
            </button>
          </div>
        </div>
      )}

      {/* Invoice Viewer Modal */}
      <InvoiceModal
        sale={completedSale}
        isOpen={showInvoiceModal}
        onClose={() => setShowInvoiceModal(false)}
      />
    </div>
  );
};
