import crypto from 'crypto';
import prisma from '../config/prisma';
import { EmiDetails, parseEmiFromNotes, serializeEmiNotesTag } from '../utils/emi';

export interface CreateSaleItemInput {
  productId?: string;
  productName?: string;
  quantity?: number; // Defaults to 1
  unitPrice: number; // Base selling price
  gstAmount?: number; // Manual per-unit GST amount in ₹ (e.g. ₹1000)
  hsnCode?: string;
  gstRate?: number;
  discount?: number;
  serialNumbers?: string[];
  chassisNumber?: string;
  chassisNumbers?: string[];
  pricingMode?: 'EXCLUSIVE' | 'INCLUSIVE';
}

export interface CreateSaleInput {
  customerId?: string;
  customerName?: string;
  customerPhone?: string;
  customerAddress?: string;
  items: CreateSaleItemInput[];
  discountAmount?: number;
  paymentMethod: 'CASH' | 'UPI' | 'CARD' | 'BANK_TRANSFER' | 'EMI' | 'OTHER' | 'SPLIT';
  amountReceived?: number;
  emiDetails?: EmiDetails;
  notes?: string;
  createdById: string;
  pricingMode?: 'EXCLUSIVE' | 'INCLUSIVE';
  isInterState?: boolean;
  idempotencyKey?: string;
}

const TRANSACTION_OPTIONS = {
  maxWait: 10000,
  timeout: 30000,
};

const IDEM_KEY_PREFIX = 'IDEM_SALE:';

export class IdempotencyConflictError extends Error {
  statusCode = 409;
  constructor(message: string) {
    super(message);
    this.name = 'IdempotencyConflictError';
  }
}

interface StoredIdempotencyRecord {
  saleId: string;
  requestHash?: string;
  createdById?: string;
}

// Coalesces simultaneous identical idempotent requests within the same server process
const inFlightSaleRequests = new Map<
  string,
  { promise: Promise<any>; requestHash: string; createdById: string }
>();

function extractItemChassisNumbers(item: CreateSaleItemInput): string[] {
  const collected: string[] = [];
  if (Array.isArray(item.serialNumbers)) {
    for (const s of item.serialNumbers) {
      if (typeof s === 'string' && s.trim()) collected.push(s.trim());
    }
  }
  if (Array.isArray(item.chassisNumbers)) {
    for (const s of item.chassisNumbers) {
      if (typeof s === 'string' && s.trim()) collected.push(s.trim());
    }
  }
  if (typeof item.chassisNumber === 'string' && item.chassisNumber.trim()) {
    for (const part of item.chassisNumber.split(',')) {
      if (part.trim()) collected.push(part.trim());
    }
  }
  return collected;
}

function computeBillingRequestHash(input: CreateSaleInput): string {
  const canonicalPayload = {
    createdById: input.createdById,
    customerId: input.customerId || null,
    customerName: input.customerName?.trim() || null,
    customerPhone: input.customerPhone?.trim() || null,
    customerAddress: input.customerAddress?.trim() || null,
    discountAmount: Number(input.discountAmount || 0),
    paymentMethod: input.paymentMethod || 'CASH',
    amountReceived:
      input.amountReceived !== undefined && input.amountReceived !== null
        ? Number(input.amountReceived)
        : null,
    emiDetails: input.emiDetails || null,
    notes: input.notes?.trim() || null,
    pricingMode: input.pricingMode || 'EXCLUSIVE',
    isInterState: Boolean(input.isInterState),
    items: (input.items || []).map((i) => ({
      productId: i.productId || null,
      productName: i.productName?.trim() || null,
      quantity: i.quantity !== undefined ? Number(i.quantity) : 1,
      unitPrice: Number(i.unitPrice ?? 0),
      gstAmount: i.gstAmount !== undefined && i.gstAmount !== null ? Number(i.gstAmount) : null,
      gstRate: i.gstRate !== undefined && i.gstRate !== null ? Number(i.gstRate) : null,
      discount: Number(i.discount || 0),
      hsnCode: i.hsnCode || null,
      serialNumbers: [...extractItemChassisNumbers(i)].sort(),
    })),
  };

  return crypto.createHash('sha256').update(JSON.stringify(canonicalPayload)).digest('hex');
}

function parseStoredIdempotencyValue(rawValue: string): StoredIdempotencyRecord | null {
  if (!rawValue) return null;
  try {
    const parsed = JSON.parse(rawValue);
    if (parsed && typeof parsed === 'object' && typeof parsed.saleId === 'string') {
      return parsed as StoredIdempotencyRecord;
    }
  } catch {
    // Backward compatibility if a legacy record stored raw saleId
    return { saleId: rawValue };
  }
  return null;
}

function isUniqueConstraintError(err: any, fieldHint?: string): boolean {
  if (!err || err.code !== 'P2002') return false;
  if (!fieldHint) return true;
  const hint = fieldHint.toLowerCase();
  const target = err.meta?.target;
  const modelName = String(err.meta?.modelName || '').toLowerCase();

  if (hint === 'application_setting_key') {
    if (modelName === 'applicationsetting') return true;
    if (Array.isArray(target)) {
      return target.length === 1 && String(target[0]).toLowerCase() === 'key';
    }
    if (typeof target === 'string') {
      const t = target.toLowerCase();
      return t === 'key' || t.includes('application_settings_key');
    }
    return false;
  }

  if (Array.isArray(target)) {
    return target.some((t) => String(t).toLowerCase() === hint || String(t).toLowerCase().includes(`_${hint}_`));
  }
  if (typeof target === 'string') {
    const t = target.toLowerCase();
    return t === hint || t.includes(hint);
  }
  return String(err.message || '').toLowerCase().includes(hint);
}

export class BillingService {
  /**
   * Generates next sequential invoice number e.g. INV-2026-0004.
   * Accepts an optional transaction client so numbering stays consistent inside tx.
   */
  static async generateInvoiceNumber(dbClient: any = prisma): Promise<string> {
    const year = new Date().getFullYear();
    const prefix = `INV-${year}-`;

    const recentSales = await dbClient.sale.findMany({
      where: { invoiceNumber: { startsWith: prefix } },
      orderBy: { createdAt: 'desc' },
      take: 25,
      select: { invoiceNumber: true },
    });

    let maxSeq = 0;
    for (const s of recentSales) {
      if (s?.invoiceNumber) {
        const parts = s.invoiceNumber.split('-');
        const parsed = parseInt(parts[parts.length - 1], 10);
        if (!isNaN(parsed) && parsed > maxSeq) {
          maxSeq = parsed;
        }
      }
    }

    return `${prefix}${String(maxSeq + 1).padStart(4, '0')}`;
  }

  /**
   * Fetches an already-created sale by its stored idempotency key and verifies payload & creator match.
   */
  private static async findSaleByIdempotencyKey(
    cleanKey: string,
    requestHash: string,
    createdById: string,
    dbClient: any = prisma
  ) {
    const record = await dbClient.applicationSetting.findUnique({
      where: { key: `${IDEM_KEY_PREFIX}${cleanKey}` },
    });
    if (!record?.value) return null;

    const parsed = parseStoredIdempotencyValue(record.value);
    if (!parsed?.saleId) return null;

    if (
      (parsed.createdById && parsed.createdById !== createdById) ||
      (parsed.requestHash && parsed.requestHash !== requestHash)
    ) {
      throw new IdempotencyConflictError(
        'Idempotency key conflict: this billing key was already used for a different invoice or user.'
      );
    }

    const existingSale = await dbClient.sale.findUnique({
      where: { id: parsed.saleId },
      include: {
        items: true,
        customer: true,
        createdBy: { select: { fullName: true } },
      },
    });

    if (existingSale && existingSale.createdById !== createdById) {
      throw new IdempotencyConflictError(
        'Idempotency key conflict: this billing key belongs to another user.'
      );
    }

    return existingSale
      ? { ...existingSale, emiDetails: parseEmiFromNotes(existingSale.notes) }
      : null;
  }

  /**
   * Atomic Transaction for creating a sale with idempotency, batch queries,
   * deadlock-safe sorted stock decrements, and concurrency-safe invoice numbering.
   */
  static async createSale(input: CreateSaleInput) {
    if (!input.items || !Array.isArray(input.items) || input.items.length === 0) {
      throw new Error('Sale must contain at least one item');
    }

    // Pre-validate items before opening any database connection / transaction
    for (let idx = 0; idx < input.items.length; idx++) {
      const item = input.items[idx];
      const qty = item.quantity !== undefined ? Number(item.quantity) : 1;
      const unitPrice = parseFloat(String(item.unitPrice ?? 0));
      const discount = parseFloat(String(item.discount ?? 0));

      if (!Number.isFinite(qty) || qty <= 0) {
        throw new Error(`Invalid quantity for item #${idx + 1}`);
      }
      if (!Number.isFinite(unitPrice) || unitPrice < 0) {
        throw new Error('Unit price cannot be negative');
      }
      if (!Number.isFinite(discount) || discount < 0) {
        throw new Error('Item discount cannot be negative');
      }
    }

    const cleanIdempotencyKey = input.idempotencyKey?.trim() || '';
    const requestHash = cleanIdempotencyKey ? computeBillingRequestHash(input) : '';

    if (cleanIdempotencyKey) {
      // 1. Coalesce concurrent identical submissions in-memory; reject conflicting ones
      const existingInFlight = inFlightSaleRequests.get(cleanIdempotencyKey);
      if (existingInFlight) {
        if (
          existingInFlight.createdById !== input.createdById ||
          existingInFlight.requestHash !== requestHash
        ) {
          throw new IdempotencyConflictError(
            'Idempotency key conflict: another invoice request with this key is already in progress.'
          );
        }
        return await existingInFlight.promise;
      }

      // 2. Fast-path DB replay check before opening a transaction
      const existingSale = await BillingService.findSaleByIdempotencyKey(
        cleanIdempotencyKey,
        requestHash,
        input.createdById
      );
      if (existingSale) {
        return existingSale;
      }
    }

    const executionPromise = BillingService.executeCreateSaleWithRetries(
      input,
      cleanIdempotencyKey,
      requestHash
    );

    if (cleanIdempotencyKey) {
      inFlightSaleRequests.set(cleanIdempotencyKey, {
        promise: executionPromise,
        requestHash,
        createdById: input.createdById,
      });
      try {
        return await executionPromise;
      } finally {
        inFlightSaleRequests.delete(cleanIdempotencyKey);
      }
    }

    return await executionPromise;
  }

  private static async executeCreateSaleWithRetries(
    input: CreateSaleInput,
    cleanIdempotencyKey: string,
    requestHash: string
  ) {
    const MAX_ATTEMPTS = 4;

    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      try {
        return await BillingService.createSaleTransaction(input, cleanIdempotencyKey, requestHash);
      } catch (err: any) {
        // Concurrent request with the same idempotencyKey won the commit race (cross-instance DB check)
        if (cleanIdempotencyKey && isUniqueConstraintError(err, 'application_setting_key')) {
          const existingSale = await BillingService.findSaleByIdempotencyKey(
            cleanIdempotencyKey,
            requestHash,
            input.createdById
          );
          if (existingSale) {
            return existingSale;
          }
        }

        // Concurrent request tried to claim the exact same chassis/serial number -> reject cleanly
        if (isUniqueConstraintError(err, 'serialNumber')) {
          throw new Error('This chassis number is already assigned to a sold vehicle and cannot be used again.');
        }

        // Concurrent request raced for sequential invoiceNumber, new customer phone, or ad-hoc productCode ->
        // the entire failed transaction has rolled back cleanly; restart a fresh transaction with jitter.
        if (
          attempt < MAX_ATTEMPTS &&
          (isUniqueConstraintError(err, 'invoiceNumber') ||
            isUniqueConstraintError(err, 'phone') ||
            isUniqueConstraintError(err, 'productCode'))
        ) {
          const jitterMs = 25 + Math.floor(Math.random() * 65);
          await new Promise((resolve) => setTimeout(resolve, jitterMs));
          continue;
        }

        throw err;
      }
    }

    throw new Error('Failed to generate invoice after concurrent retry attempts');
  }

  private static async createSaleTransaction(
    input: CreateSaleInput,
    cleanIdempotencyKey: string,
    requestHash: string
  ) {
    return await prisma.$transaction(async (tx) => {
      // 0. Check idempotency inside transaction if key supplied
      if (cleanIdempotencyKey) {
        const existingSale = await BillingService.findSaleByIdempotencyKey(
          cleanIdempotencyKey,
          requestHash,
          input.createdById,
          tx
        );
        if (existingSale) {
          return existingSale;
        }
      }

      // 1. Optional Customer Upsert / Lookup (1-2 queries max)
      const effectiveCustomerName =
        input.customerName?.trim() || input.emiDetails?.customerName?.trim() || '';
      const effectiveCustomerPhone =
        input.customerPhone?.trim() || input.emiDetails?.customerPhone?.trim() || '';

      let customerId = input.customerId;
      if (!customerId && effectiveCustomerPhone) {
        const phone = effectiveCustomerPhone;
        const existingCust = await tx.customer.findUnique({ where: { phone } });
        if (existingCust) {
          customerId = existingCust.id;
          if (input.customerAddress?.trim() && !existingCust.address) {
            await tx.customer.update({
              where: { id: customerId },
              data: { address: input.customerAddress.trim() },
            });
          }
        } else {
          const newCust = await tx.customer.create({
            data: {
              name: effectiveCustomerName || 'Retail Customer',
              phone,
              address: input.customerAddress?.trim() || null,
            },
          });
          customerId = newCust.id;
        }
      }

      // 2. Batch Fetch All Existing Products (Eliminates N+1 findUnique queries)
      const uniqueProductIds = Array.from(
        new Set(input.items.map((i) => i.productId).filter((id): id is string => Boolean(id)))
      );
      const uniqueProductNames = Array.from(
        new Set(
          input.items
            .filter((i) => !i.productId && i.productName?.trim())
            .map((i) => i.productName!.trim())
        )
      );

      const [productsById, productsByName] = await Promise.all([
        uniqueProductIds.length > 0
          ? tx.product.findMany({ where: { id: { in: uniqueProductIds } } })
          : Promise.resolve([]),
        uniqueProductNames.length > 0
          ? tx.product.findMany({ where: { name: { in: uniqueProductNames } } })
          : Promise.resolve([]),
      ]);

      const productMapById = new Map<string, any>();
      const productMapByName = new Map<string, any>();

      for (const p of productsById) {
        productMapById.set(p.id, p);
        productMapByName.set(p.name.trim().toLowerCase(), p);
      }
      for (const p of productsByName) {
        productMapById.set(p.id, p);
        productMapByName.set(p.name.trim().toLowerCase(), p);
      }

      // 2b. Batch Fetch Serial/Chassis Numbers ONLY if any item includes chassis/serial values
      const requestedChassis = Array.from(
        new Set(input.items.flatMap((i) => extractItemChassisNumbers(i)))
      );
      const requestedChassisVariants = Array.from(
        new Set(requestedChassis.flatMap((s) => [s, s.toUpperCase(), s.toLowerCase()]))
      );
      const existingSerialRecords =
        requestedChassisVariants.length > 0
          ? await tx.productSerialNumber.findMany({
              where: {
                OR: [
                  { serialNumber: { in: requestedChassisVariants } },
                  { chassisNumber: { in: requestedChassisVariants } },
                ],
              },
            })
          : [];
      const serialRecordsByCode = new Map<string, any>();
      for (const s of existingSerialRecords) {
        if (s.serialNumber) serialRecordsByCode.set(s.serialNumber.trim().toLowerCase(), s);
        if (s.chassisNumber) serialRecordsByCode.set(s.chassisNumber.trim().toLowerCase(), s);
      }

      // 2c. Batch Create Any Ad-Hoc Products Not Found in Catalog
      const adHocSpecsByNormName = new Map<
        string,
        {
          productCode: string;
          name: string;
          unitPrice: number;
          gstRate: number;
          gstAmount: number;
          initialQty: number;
        }
      >();

      for (const item of input.items) {
        let matched = item.productId ? productMapById.get(item.productId) : undefined;
        if (!matched && item.productName?.trim()) {
          matched = productMapByName.get(item.productName.trim().toLowerCase());
        }
        if (!matched) {
          const prodName = item.productName?.trim() || 'Custom Retail Item';
          const normName = prodName.toLowerCase();
          const qty = item.quantity && item.quantity > 0 ? Math.floor(item.quantity) : 1;
          const unitPrice = parseFloat(String(item.unitPrice || 0));
          const existingSpec = adHocSpecsByNormName.get(normName);

          if (existingSpec) {
            existingSpec.initialQty = Math.max(999, existingSpec.initialQty + qty);
          } else {
            const uniqueSuffix = crypto.randomBytes(3).toString('hex').toUpperCase();
            adHocSpecsByNormName.set(normName, {
              productCode: `PRD-${Date.now().toString().slice(-6)}-${uniqueSuffix}`,
              name: prodName,
              unitPrice,
              gstRate: item.gstRate !== undefined ? Number(item.gstRate) : 5.0,
              gstAmount: item.gstAmount !== undefined && !isNaN(Number(item.gstAmount)) ? Number(item.gstAmount) : 0,
              initialQty: Math.max(999, qty + 100),
            });
          }
        }
      }

      if (adHocSpecsByNormName.size > 0) {
        let defaultCat = await tx.category.findFirst();
        if (!defaultCat) {
          defaultCat = await tx.category.create({
            data: {
              name: 'Electric Vehicles & Toys',
              code: 'GENERAL',
              description: 'General Products',
            },
          });
        }

        const adHocCreatePayload = Array.from(adHocSpecsByNormName.values()).map((spec) => ({
          productCode: spec.productCode,
          name: spec.name,
          categoryId: defaultCat!.id,
          sellingPrice: spec.unitPrice,
          purchasePrice: Math.round(spec.unitPrice * 0.7),
          gstRate: spec.gstRate,
          gstAmount: spec.gstAmount,
          availableQuantity: spec.initialQty,
          minStockLevel: 2,
          status: 'ACTIVE',
        }));

        await tx.product.createMany({ data: adHocCreatePayload });

        const createdAdHocProducts = await tx.product.findMany({
          where: { productCode: { in: adHocCreatePayload.map((a) => a.productCode) } },
        });

        for (const p of createdAdHocProducts) {
          productMapById.set(p.id, p);
          productMapByName.set(p.name.trim().toLowerCase(), p);
        }
      }

      // 3. Calculate Amounts, Validate Serials & Track Aggregated Stock Decrements In-Memory
      let calculatedSubtotal = 0;
      let calculatedTax = 0;
      const preparedItems: any[] = [];
      const stockMovementRecords: any[] = [];
      const serialUpdateIds: string[] = [];
      const manualSerialsToCreate: Array<{
        productId: string;
        serialNumber: string;
        chassisNumber: string;
      }> = [];
      const seenChassisInBill = new Set<string>();

      // Tracks cumulative deduction per productId (handles duplicate product lines safely)
      const totalDeductByProductId = new Map<string, number>();
      const runningStockByProductId = new Map<string, number>();

      for (const item of input.items) {
        const qty = item.quantity && item.quantity > 0 ? Math.floor(item.quantity) : 1;
        const unitPrice = parseFloat(String(item.unitPrice || 0));

        let product = item.productId ? productMapById.get(item.productId) : undefined;
        if (!product && item.productName?.trim()) {
          product = productMapByName.get(item.productName.trim().toLowerCase());
        }
        if (!product) {
          product = productMapByName.get('custom retail item');
        }
        if (!product) {
          throw new Error(`Unable to resolve product: ${item.productName || item.productId || 'Unknown'}`);
        }

        // Track cumulative quantity per product
        const prevRunningStock = runningStockByProductId.has(product.id)
          ? runningStockByProductId.get(product.id)!
          : product.availableQuantity;
        const newRunningStock = prevRunningStock - qty;

        if (newRunningStock < 0) {
          throw new Error(
            `Insufficient stock for "${product.name}". Available: ${prevRunningStock}, Requested: ${qty}`
          );
        }

        runningStockByProductId.set(product.id, newRunningStock);
        totalDeductByProductId.set(product.id, (totalDeductByProductId.get(product.id) || 0) + qty);

        // Validate chassis / serial numbers (supports both registered stock & manual unregistered entry)
        const itemChassisList = extractItemChassisNumbers(item);
        if (itemChassisList.length > 0) {
          for (const chassis of itemChassisList) {
            const normChassis = chassis.toLowerCase();
            if (seenChassisInBill.has(normChassis)) {
              throw new Error(
                `Duplicate chassis number "${chassis}" cannot be assigned to multiple vehicles in the same bill.`
              );
            }
            seenChassisInBill.add(normChassis);

            const existingRec = serialRecordsByCode.get(normChassis);
            if (existingRec) {
              if (existingRec.status === 'SOLD' || existingRec.saleId) {
                throw new Error(
                  `Chassis number "${chassis}" is already assigned to a sold vehicle and cannot be used again.`
                );
              }
              if (existingRec.productId !== product.id) {
                throw new Error(
                  `Chassis number "${chassis}" belongs to another product and cannot be assigned to "${product.name}".`
                );
              }
              if (existingRec.status !== 'AVAILABLE') {
                throw new Error(
                  `Chassis number "${chassis}" is not available (status: ${existingRec.status}).`
                );
              }
              serialUpdateIds.push(existingRec.id);
            } else {
              // Unregistered manual chassis number: ensure no legacy completed invoice already sold it
              const legacySoldItem = await tx.saleItem.findFirst({
                where: {
                  serialNumbersJson: { contains: chassis },
                  sale: { status: 'COMPLETED' },
                },
                select: { id: true },
              });
              if (legacySoldItem) {
                throw new Error(
                  `Chassis number "${chassis}" is already assigned to a sold vehicle and cannot be used again.`
                );
              }

              manualSerialsToCreate.push({
                productId: product.id,
                serialNumber: chassis,
                chassisNumber: chassis,
              });
            }
          }
        }

        const discount = item.discount || 0;
        // Product Selling Price is strictly treated as GST EXCLUSIVE (base price)
        const lineTaxableSubtotal = Math.max(0, unitPrice * qty - discount);

        let effectiveGstRate = 0;
        let lineTax = 0;

        // Add GST on top of the base selling price (never extract GST)
        // Manual per-unit GST amount (₹) takes highest precedence
        if (item.gstAmount !== undefined && item.gstAmount !== null && !isNaN(Number(item.gstAmount))) {
          const perUnitGst = parseFloat(String(item.gstAmount));
          lineTax = Math.max(0, Math.round(perUnitGst * qty * 100) / 100);
          effectiveGstRate = unitPrice > 0 ? Math.round(((perUnitGst / unitPrice) * 100) * 100) / 100 : 0;
        } else if (product.gstAmount !== undefined && product.gstAmount !== null && !isNaN(Number(product.gstAmount)) && Number(product.gstAmount) > 0) {
          const perUnitGst = parseFloat(String(product.gstAmount));
          lineTax = Math.max(0, Math.round(perUnitGst * qty * 100) / 100);
          effectiveGstRate = unitPrice > 0 ? Math.round(((perUnitGst / unitPrice) * 100) * 100) / 100 : 0;
        } else if (item.gstRate !== undefined && item.gstRate > 0) {
          lineTax = Math.round(((lineTaxableSubtotal * item.gstRate) / 100) * 100) / 100;
          effectiveGstRate = item.gstRate;
        } else if (product.gstRate && product.gstRate > 0) {
          lineTax = Math.round(((lineTaxableSubtotal * product.gstRate) / 100) * 100) / 100;
          effectiveGstRate = product.gstRate;
        }

        const lineTotal = lineTaxableSubtotal + lineTax;

        calculatedSubtotal += lineTaxableSubtotal;
        calculatedTax += lineTax;

        // Auto-assign HSN code based on category / product
        let hsn = item.hsnCode || product.hsnCode || '8711';
        if (product.name.toLowerCase().includes('toy') || product.name.toLowerCase().includes('drone')) {
          hsn = '9503';
        } else if (product.name.toLowerCase().includes('battery')) {
          hsn = '8507';
        }

        preparedItems.push({
          productId: product.id,
          productName: product.name,
          hsnCode: hsn,
          quantity: qty,
          unitPrice,
          costPrice: product.purchasePrice || Math.round(unitPrice * 0.7),
          discount,
          gstRate: effectiveGstRate,
          taxAmount: Math.round(lineTax * 100) / 100,
          totalPrice: Math.round(lineTotal * 100) / 100,
          serialNumbersJson: itemChassisList.length > 0 ? JSON.stringify(itemChassisList) : null,
        });

        stockMovementRecords.push({
          productId: product.id,
          movementType: 'SALE',
          quantity: -qty,
          previousStock: prevRunningStock,
          newStock: newRunningStock,
          notes: 'Deducted on POS Sale',
        });
      }

      // 4. Atomic Deadlock-Safe Stock Decrement (sorted by productId, parameterized Prisma)
      const sortedStockUpdates = Array.from(totalDeductByProductId.entries()).sort(([idA], [idB]) =>
        idA.localeCompare(idB)
      );

      for (const [prodId, totalQty] of sortedStockUpdates) {
        const prod = productMapById.get(prodId);
        const expectedRemaining = (prod?.availableQuantity ?? 0) - totalQty;
        const res = await tx.product.updateMany({
          where: {
            id: prodId,
            availableQuantity: { gte: totalQty },
          },
          data: {
            availableQuantity: { decrement: totalQty },
            status: expectedRemaining <= 0 ? 'OUT_OF_STOCK' : 'ACTIVE',
          },
        });
        if (res.count === 0) {
          throw new Error(
            `Insufficient stock for "${prod?.name || prodId}". Available: ${prod?.availableQuantity ?? 0}, Requested: ${totalQty}`
          );
        }
      }

      const overallDiscount = input.discountAmount || 0;
      const grandTotal = Math.round((calculatedSubtotal + calculatedTax - overallDiscount) * 100) / 100;

      let normalizedEmi: EmiDetails | null = null;
      if (input.paymentMethod === 'EMI') {
        const rawEmi = input.emiDetails;
        if (!rawEmi || !rawEmi.financeCompany || !rawEmi.financeCompany.trim()) {
          throw new Error('Finance Company / Bank Name is required for EMI payment.');
        }

        const downPayment = Math.round((parseFloat(String(rawEmi.downPayment ?? 0)) || 0) * 100) / 100;
        if (downPayment < 0 || downPayment > grandTotal) {
          throw new Error('EMI Down Payment must be between ₹0 and Grand Total.');
        }

        const tenureMonths = Math.floor(Number(rawEmi.tenureMonths));
        if (!Number.isFinite(tenureMonths) || tenureMonths < 1) {
          throw new Error('EMI Duration (Months) must be at least 1 month.');
        }

        const remainingAmount = Math.max(0, Math.round((grandTotal - downPayment) * 100) / 100);
        const defaultMonthlyEmi = Math.round((remainingAmount / tenureMonths) * 100) / 100;
        const parsedManualMonthly =
          rawEmi.monthlyEmi !== undefined && rawEmi.monthlyEmi !== null && !isNaN(Number(rawEmi.monthlyEmi))
            ? Math.round(Number(rawEmi.monthlyEmi) * 100) / 100
            : defaultMonthlyEmi;

        if (parsedManualMonthly < 0) {
          throw new Error('Monthly EMI Amount cannot be negative.');
        }

        const interestOrFee =
          rawEmi.interestOrFee !== undefined && rawEmi.interestOrFee !== null && !isNaN(Number(rawEmi.interestOrFee))
            ? Math.max(0, Math.round(Number(rawEmi.interestOrFee) * 100) / 100)
            : 0;

        normalizedEmi = {
          financeCompany: rawEmi.financeCompany.trim(),
          customerName: (rawEmi.customerName || effectiveCustomerName || undefined)?.trim(),
          customerPhone: (rawEmi.customerPhone || effectiveCustomerPhone || undefined)?.trim(),
          downPayment,
          remainingAmount,
          tenureMonths,
          monthlyEmi: parsedManualMonthly,
          referenceNumber: rawEmi.referenceNumber?.trim() || undefined,
          emiStartDate: rawEmi.emiStartDate?.trim() || new Date().toISOString().slice(0, 10),
          ...(interestOrFee > 0 ? { interestOrFee } : {}),
        };
      }

      const amountRcvd =
        normalizedEmi !== null
          ? input.amountReceived !== undefined
            ? input.amountReceived
            : normalizedEmi.downPayment
          : input.amountReceived !== undefined
            ? input.amountReceived
            : grandTotal;
      const changeAmount = normalizedEmi !== null ? 0 : Math.max(0, amountRcvd - grandTotal);
      const invoiceNumber = await BillingService.generateInvoiceNumber(tx);

      // Determine notes with structured tax & EMI tags
      let notesCombined = input.notes ? input.notes.trim() : '';
      if (input.isInterState && !notesCombined.includes('[INTER_STATE]')) {
        notesCombined = notesCombined ? `${notesCombined} [INTER_STATE]` : '[INTER_STATE]';
      }
      const modeTag = input.pricingMode || 'EXCLUSIVE';
      if (!notesCombined.includes('[GST_')) {
        notesCombined = notesCombined ? `${notesCombined} [GST_${modeTag}]` : `[GST_${modeTag}]`;
      }
      if (normalizedEmi && !notesCombined.includes('[EMI_DATA]')) {
        const emiTag = serializeEmiNotesTag(normalizedEmi);
        notesCombined = notesCombined ? `${notesCombined} ${emiTag}` : emiTag;
      }

      // 5. Create Sale Record + SaleItems + Payment in one atomic nested write
      const sale = await tx.sale.create({
        data: {
          invoiceNumber,
          customerId,
          customerName: effectiveCustomerName || (customerId ? undefined : 'Walk-in Customer'),
          customerPhone: effectiveCustomerPhone || undefined,
          subtotal: Math.round(calculatedSubtotal * 100) / 100,
          taxAmount: Math.round(calculatedTax * 100) / 100,
          discountAmount: overallDiscount,
          grandTotal,
          paymentMethod: input.paymentMethod || 'CASH',
          paymentStatus: 'PAID',
          amountReceived: amountRcvd,
          changeAmount,
          status: 'COMPLETED',
          notes: notesCombined || null,
          createdById: input.createdById,
          isSynced: false,
          items: {
            create: preparedItems,
          },
          payments: {
            create: [
              {
                referenceType: 'SALE',
                amount: normalizedEmi ? normalizedEmi.downPayment : grandTotal,
                paymentMethod: input.paymentMethod || 'CASH',
                transactionRef: normalizedEmi?.referenceNumber || null,
                notes: normalizedEmi ? serializeEmiNotesTag(normalizedEmi) : null,
                createdById: input.createdById,
              },
            ],
          },
        },
        include: {
          items: true,
          customer: true,
          createdBy: { select: { fullName: true } },
        },
      });

      // 6. Batch Update Pre-Registered Serial/Chassis Numbers & Register Manual Chassis Numbers to SOLD atomically
      const uniqueSerialIds = Array.from(new Set(serialUpdateIds));
      if (uniqueSerialIds.length > 0) {
        const serialRes = await tx.productSerialNumber.updateMany({
          where: {
            id: { in: uniqueSerialIds },
            status: 'AVAILABLE',
          },
          data: {
            status: 'SOLD',
            saleId: sale.id,
          },
        });
        if (serialRes.count !== uniqueSerialIds.length) {
          throw new Error(
            'One or more selected chassis/serial numbers were already sold. Please refresh and try again.'
          );
        }
      }

      if (manualSerialsToCreate.length > 0) {
        await tx.productSerialNumber.createMany({
          data: manualSerialsToCreate.map((m) => ({
            productId: m.productId,
            serialNumber: m.serialNumber,
            chassisNumber: m.chassisNumber,
            status: 'SOLD',
            saleId: sale.id,
            notes: `Chassis entered on POS invoice ${sale.invoiceNumber}`,
          })),
        });
      }

      // 7. Batch Create Stock Movement records (1 query instead of N queries)
      if (stockMovementRecords.length > 0) {
        await tx.stockMovement.createMany({
          data: stockMovementRecords.map((sm) => ({
            ...sm,
            referenceId: sale.id,
            referenceType: 'SALE',
            createdById: input.createdById,
          })),
        });
      }

      // 8. Update Customer stats
      if (customerId) {
        await tx.customer.update({
          where: { id: customerId },
          data: {
            totalPurchases: { increment: grandTotal },
            lastPurchaseDate: new Date(),
          },
        });
      }

      // 9. Push to Sync Queue for cloud background sync
      await tx.syncQueue.create({
        data: {
          entityName: 'Sale',
          entityId: sale.id,
          action: 'CREATE',
          payload: JSON.stringify({
            invoiceNumber: sale.invoiceNumber,
            grandTotal: sale.grandTotal,
            saleDate: sale.saleDate,
            itemsCount: preparedItems.length,
            paymentMethod: sale.paymentMethod,
            ...(normalizedEmi ? { emiDetails: normalizedEmi } : {}),
          }),
          status: 'PENDING',
        },
      });

      // 10. Persist Idempotency Lock atomically inside the same transaction
      if (cleanIdempotencyKey) {
        await tx.applicationSetting.create({
          data: {
            key: `${IDEM_KEY_PREFIX}${cleanIdempotencyKey}`,
            value: JSON.stringify({
              saleId: sale.id,
              requestHash,
              createdById: input.createdById,
            }),
            description: `Idempotency key for invoice ${sale.invoiceNumber}`,
          },
        });
      }

      return {
        ...sale,
        emiDetails: normalizedEmi ?? parseEmiFromNotes(sale.notes),
      };
    }, TRANSACTION_OPTIONS);
  }

  /**
   * Cancel an existing completed sale and restore stock (batch-optimized)
   */
  static async cancelSale(saleId: string, reason: string, cancelledById: string) {
    return await prisma.$transaction(async (tx) => {
      const sale = await tx.sale.findUnique({
        where: { id: saleId },
        include: {
          items: true,
          serialNumbers: true,
        },
      });

      if (!sale) {
        throw new Error('Sale not found');
      }

      if (sale.status === 'CANCELLED') {
        throw new Error('This invoice is already cancelled');
      }

      // 1. Batch fetch products & aggregate stock restoration
      const uniqueProdIds = Array.from(new Set(sale.items.map((i) => i.productId)));
      const products =
        uniqueProdIds.length > 0
          ? await tx.product.findMany({ where: { id: { in: uniqueProdIds } } })
          : [];
      const prodMap = new Map(products.map((p) => [p.id, p]));

      const restoreByProductId = new Map<string, number>();
      const runningStock = new Map<string, number>();
      const stockMovementsToCreate: any[] = [];

      for (const item of sale.items) {
        const prod = prodMap.get(item.productId);
        if (!prod) continue;

        const prevStock = runningStock.has(prod.id) ? runningStock.get(prod.id)! : prod.availableQuantity;
        const newStock = prevStock + item.quantity;
        runningStock.set(prod.id, newStock);
        restoreByProductId.set(prod.id, (restoreByProductId.get(prod.id) || 0) + item.quantity);

        stockMovementsToCreate.push({
          productId: prod.id,
          movementType: 'RETURN',
          quantity: item.quantity,
          previousStock: prevStock,
          newStock,
          referenceId: sale.id,
          referenceType: 'RETURN',
          notes: `Stock restored from cancelled invoice ${sale.invoiceNumber}. Reason: ${reason}`,
          createdById: cancelledById,
        });
      }

      const sortedRestoreEntries = Array.from(restoreByProductId.entries()).sort(([a], [b]) =>
        a.localeCompare(b)
      );

      for (const [prodId, qty] of sortedRestoreEntries) {
        await tx.product.update({
          where: { id: prodId },
          data: {
            availableQuantity: { increment: qty },
            status: 'ACTIVE',
          },
        });
      }

      if (stockMovementsToCreate.length > 0) {
        await tx.stockMovement.createMany({ data: stockMovementsToCreate });
      }

      // 2. Batch restore serial numbers to AVAILABLE
      if (sale.serialNumbers.length > 0) {
        await tx.productSerialNumber.updateMany({
          where: { id: { in: sale.serialNumbers.map((s) => s.id) } },
          data: {
            status: 'AVAILABLE',
            saleId: null,
            notes: `Restored on sale cancellation: ${reason}`,
          },
        });
      }

      // 3. Mark Sale status as CANCELLED (never delete)
      const updatedSale = await tx.sale.update({
        where: { id: saleId },
        data: {
          status: 'CANCELLED',
          notes: sale.notes ? `${sale.notes} | CANCELLED: ${reason}` : `CANCELLED: ${reason}`,
        },
      });

      // 4. Update Customer totalPurchases
      if (sale.customerId) {
        await tx.customer.update({
          where: { id: sale.customerId },
          data: {
            totalPurchases: { decrement: sale.grandTotal },
          },
        });
      }

      // 5. Enqueue cancellation to SyncQueue
      await tx.syncQueue.create({
        data: {
          entityName: 'Sale',
          entityId: sale.id,
          action: 'UPDATE',
          payload: JSON.stringify({
            status: 'CANCELLED',
            reason,
            invoiceNumber: sale.invoiceNumber,
            grandTotal: sale.grandTotal,
            cancelledById,
          }),
          status: 'PENDING',
        },
      });

      return updatedSale;
    }, TRANSACTION_OPTIONS);
  }
}
