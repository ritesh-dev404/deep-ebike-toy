import { Request, Response } from 'express';
import prisma from '../config/prisma';
import { logAudit } from '../services/audit.service';
import { ExcelService } from '../services/excel.service';

export const getAllProducts = async (req: Request, res: Response) => {
  try {
    const { search, categoryId, lowStock, status } = req.query;
    const isOwner = req.user?.roleName === 'OWNER';

    const where: any = {};

    if (search && typeof search === 'string') {
      const q = search.trim();
      where.OR = [
        { name: { contains: q } },
        { productCode: { contains: q } },
        { barcode: { contains: q } },
        { brand: { contains: q } },
        { modelNumber: { contains: q } },
        { category: { name: { contains: q } } },
      ];
    }

    if (categoryId && typeof categoryId === 'string' && categoryId !== 'ALL') {
      where.categoryId = categoryId;
    }

    if (status && typeof status === 'string' && status !== 'ALL') {
      where.status = status;
    } else if (status !== 'ALL') {
      // By default, hide inactive/archived products from the active catalog
      where.status = { not: 'INACTIVE' };
    }

    let products = await prisma.product.findMany({
      where,
      include: {
        category: {
          select: { id: true, name: true, code: true },
        },
        serialNumbers: {
          where: { status: 'AVAILABLE' },
          select: { id: true, serialNumber: true, chassisNumber: true },
        },
      },
      orderBy: { name: 'asc' },
    });

    if (lowStock === 'true') {
      products = products.filter((p) => p.availableQuantity <= p.minStockLevel);
    }

    // Role-based security: Hide purchasePrice from employees!
    const sanitizedProducts = products.map((p) => {
      const item: any = { ...p };
      if (!isOwner) {
        delete item.purchasePrice;
      }
      return item;
    });

    return res.json({ success: true, data: sanitizedProducts });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

export const getProductById = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const isOwner = req.user?.roleName === 'OWNER';

    const product = await prisma.product.findUnique({
      where: { id },
      include: {
        category: true,
        serialNumbers: true,
      },
    });

    if (!product) {
      return res.status(404).json({ success: false, message: 'Product not found' });
    }

    const item: any = { ...product };
    if (!isOwner) {
      delete item.purchasePrice;
    }

    return res.json({ success: true, data: item });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

export const getProductByBarcode = async (req: Request, res: Response) => {
  try {
    const { barcode } = req.params;
    const isOwner = req.user?.roleName === 'OWNER';

    const product = await prisma.product.findFirst({
      where: {
        OR: [{ barcode: barcode.trim() }, { productCode: barcode.trim() }],
      },
      include: {
        category: true,
        serialNumbers: {
          where: { status: 'AVAILABLE' },
        },
      },
    });

    if (!product) {
      return res.status(404).json({ success: false, message: 'No product matches this barcode or SKU' });
    }

    const item: any = { ...product };
    if (!isOwner) {
      delete item.purchasePrice;
    }

    return res.json({ success: true, data: item });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

export const createProduct = async (req: Request, res: Response) => {
  try {
    const {
      productCode,
      name,
      categoryId,
      brand,
      modelNumber,
      barcode,
      purchasePrice,
      sellingPrice,
      gstRate,
      gstAmount,
      availableQuantity,
      minStockLevel,
      description,
      isSerialTracked,
      serialNumbers,
    } = req.body;

    if (!name || !categoryId || sellingPrice === undefined) {
      return res.status(400).json({ success: false, message: 'Name, Category, and Selling Price are required' });
    }

    // Generate product code if not provided
    const code = productCode?.trim() || `PRD-${Date.now().toString().slice(-6)}`;

    const existingCode = await prisma.product.findUnique({ where: { productCode: code } });
    if (existingCode) {
      return res.status(400).json({ success: false, message: `Product code '${code}' is already in use` });
    }

    if (barcode?.trim()) {
      const existingBarcode = await prisma.product.findUnique({ where: { barcode: barcode.trim() } });
      if (existingBarcode) {
        return res.status(400).json({ success: false, message: `Barcode '${barcode}' is already assigned to another product` });
      }
    }

    const qty = parseInt(availableQuantity || '0', 10);
    const minStock = parseInt(minStockLevel || '3', 10);
    const sp = parseFloat(sellingPrice || '0');
    const manualGstAmount = gstAmount !== undefined && gstAmount !== '' ? parseFloat(gstAmount) : 0;
    let rate = gstRate !== undefined && gstRate !== '' ? parseFloat(gstRate) : 0;
    if (rate === 0 && sp > 0 && manualGstAmount > 0) {
      rate = Math.round(((manualGstAmount / sp) * 100) * 100) / 100;
    }

    const product = await prisma.$transaction(async (tx) => {
      const newProd = await tx.product.create({
        data: {
          productCode: code,
          name: name.trim(),
          categoryId,
          brand: brand?.trim(),
          modelNumber: modelNumber?.trim(),
          barcode: barcode?.trim() || null,
          purchasePrice: parseFloat(purchasePrice || '0'),
          sellingPrice: sp,
          gstRate: rate,
          gstAmount: manualGstAmount,
          availableQuantity: qty,
          minStockLevel: minStock,
          description: description?.trim(),
          isSerialTracked: !!isSerialTracked,
          status: qty <= 0 ? 'OUT_OF_STOCK' : 'ACTIVE',
        },
      });

      // Initial stock movement record
      if (qty > 0) {
        await tx.stockMovement.create({
          data: {
            productId: newProd.id,
            movementType: 'ADJUSTMENT_ADD',
            quantity: qty,
            previousStock: 0,
            newStock: qty,
            notes: 'Initial opening inventory setup',
            createdById: req.user!.id,
          },
        });
      }

      // If serial numbers supplied
      if (isSerialTracked && Array.isArray(serialNumbers)) {
        const serialData = serialNumbers
          .map((item) => {
            const sNum = typeof item === 'string' ? item : item.serialNumber;
            const cNum = typeof item === 'object' ? item.chassisNumber : null;
            return sNum?.trim()
              ? {
                  productId: newProd.id,
                  serialNumber: sNum.trim(),
                  chassisNumber: cNum?.trim() || null,
                  status: 'AVAILABLE',
                }
              : null;
          })
          .filter((s): s is NonNullable<typeof s> => s !== null);

        if (serialData.length > 0) {
          await tx.productSerialNumber.createMany({ data: serialData });
        }
      }

      return newProd;
    }, { maxWait: 10000, timeout: 30000 });

    await logAudit({
      userId: req.user?.id,
      action: 'CREATE_PRODUCT',
      entityName: 'Product',
      entityId: product.id,
      newValues: product,
      ipAddress: req.ip,
    });

    return res.status(201).json({ success: true, message: 'Product created successfully', data: product });
  } catch (error: any) {
    console.error('Create product error:', error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

export const updateProduct = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const {
      name,
      categoryId,
      brand,
      modelNumber,
      barcode,
      purchasePrice,
      sellingPrice,
      gstRate,
      gstAmount,
      minStockLevel,
      description,
      isSerialTracked,
      status,
    } = req.body;

    const oldProduct = await prisma.product.findUnique({ where: { id } });
    if (!oldProduct) {
      return res.status(404).json({ success: false, message: 'Product not found' });
    }

    if (barcode?.trim() && barcode.trim() !== oldProduct.barcode) {
      const existing = await prisma.product.findUnique({ where: { barcode: barcode.trim() } });
      if (existing && existing.id !== id) {
        return res.status(400).json({ success: false, message: 'Barcode is already in use by another item' });
      }
    }

    const sp = sellingPrice !== undefined ? parseFloat(sellingPrice) : oldProduct.sellingPrice;
    let manualGst = gstAmount !== undefined ? parseFloat(gstAmount) : oldProduct.gstAmount;
    if (manualGst !== undefined && isNaN(manualGst)) manualGst = 0;
    let rate = gstRate !== undefined ? parseFloat(gstRate) : oldProduct.gstRate;
    if (gstAmount !== undefined && sp > 0) {
      rate = manualGst > 0 ? Math.round(((manualGst / sp) * 100) * 100) / 100 : 0;
    }

    const updated = await prisma.product.update({
      where: { id },
      data: {
        name: name !== undefined ? name.trim() : undefined,
        categoryId: categoryId || undefined,
        brand: brand !== undefined ? brand.trim() : undefined,
        modelNumber: modelNumber !== undefined ? modelNumber.trim() : undefined,
        barcode: barcode !== undefined ? barcode.trim() : undefined,
        purchasePrice: purchasePrice !== undefined ? parseFloat(purchasePrice) : undefined,
        sellingPrice: sellingPrice !== undefined ? sp : undefined,
        gstRate: rate,
        gstAmount: manualGst,
        minStockLevel: minStockLevel !== undefined ? parseInt(minStockLevel, 10) : undefined,
        description: description !== undefined ? description.trim() : undefined,
        isSerialTracked: isSerialTracked !== undefined ? !!isSerialTracked : undefined,
        status: status || undefined,
      },
    });

    await logAudit({
      userId: req.user?.id,
      action: 'UPDATE_PRODUCT',
      entityName: 'Product',
      entityId: id,
      oldValues: oldProduct,
      newValues: updated,
      ipAddress: req.ip,
    });

    return res.json({ success: true, message: 'Product updated successfully', data: updated });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

export const deleteProduct = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;

    const product = await prisma.product.findUnique({
      where: { id },
      include: {
        _count: {
          select: {
            saleItems: true,
            purchaseItems: true,
          },
        },
      },
    });

    if (!product) {
      return res.status(404).json({ success: false, message: 'Product not found' });
    }

    const hasTransactionHistory = product._count.saleItems > 0 || product._count.purchaseItems > 0;

    if (hasTransactionHistory) {
      // Archive product and hide from active catalog, removing its available stock
      const previousStock = product.availableQuantity;

      await prisma.$transaction(async (tx) => {
        await tx.product.update({
          where: { id },
          data: {
            status: 'INACTIVE',
            availableQuantity: 0,
          },
        });

        // Record stock adjustment if previous stock was > 0
        if (previousStock > 0) {
          await tx.stockMovement.create({
            data: {
              productId: id,
              movementType: 'ADJUSTMENT_SUB',
              quantity: -previousStock,
              previousStock,
              newStock: 0,
              notes: `Stock removed upon archiving product "${product.name}"`,
              createdById: req.user!.id,
            },
          });
        }

        // Archive available serial numbers
        await tx.productSerialNumber.updateMany({
          where: { productId: id, status: 'AVAILABLE' },
          data: { status: 'ARCHIVED' },
        });

        // Enqueue to syncQueue for offline/online synchronization
        await tx.syncQueue.create({
          data: {
            entityName: 'Product',
            entityId: id,
            action: 'DELETE',
            payload: JSON.stringify({
              id,
              action: 'ARCHIVE',
              status: 'INACTIVE',
              availableQuantity: 0,
            }),
            status: 'PENDING',
          },
        });
      }, { maxWait: 10000, timeout: 30000 });

      await logAudit({
        userId: req.user?.id,
        action: 'ARCHIVE_PRODUCT',
        entityName: 'Product',
        entityId: id,
        oldValues: { name: product.name, status: product.status, availableQuantity: product.availableQuantity },
        newValues: { status: 'INACTIVE', availableQuantity: 0 },
        ipAddress: req.ip,
      });

      return res.json({
        success: true,
        action: 'ARCHIVED',
        message: `Product "${product.name}" has existing transaction history. It was safely archived and its stock removed from active inventory.`,
      });
    }

    // No transaction history: Permanent deletion allowed
    await prisma.$transaction(async (tx) => {
      // Delete serial numbers and stock movements so foreign keys don't block
      await tx.productSerialNumber.deleteMany({ where: { productId: id } });
      await tx.stockMovement.deleteMany({ where: { productId: id } });
      await tx.product.delete({ where: { id } });

      await tx.syncQueue.create({
        data: {
          entityName: 'Product',
          entityId: id,
          action: 'DELETE',
          payload: JSON.stringify({ id, action: 'PERMANENT_DELETE' }),
          status: 'PENDING',
        },
      });
    }, { maxWait: 10000, timeout: 30000 });

    await logAudit({
      userId: req.user?.id,
      action: 'DELETE_PRODUCT',
      entityName: 'Product',
      entityId: id,
      oldValues: { name: product.name, productCode: product.productCode },
      ipAddress: req.ip,
    });

    return res.json({
      success: true,
      action: 'DELETED',
      message: `Product "${product.name}" has been permanently deleted from catalog.`,
    });
  } catch (error: any) {
    console.error('Delete product error:', error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

export const exportProductsExcel = async (req: Request, res: Response) => {
  try {
    const isOwner = req.user?.roleName === 'OWNER';
    const products = await prisma.product.findMany({
      include: { category: true },
      orderBy: { name: 'asc' },
    });

    const columns: any[] = [
      { header: 'Product Code', key: 'productCode', width: 16 },
      { header: 'Product Name', key: 'name', width: 35 },
      { header: 'Category', key: 'category', width: 20 },
      { header: 'Brand', key: 'brand', width: 18 },
      { header: 'Model Number', key: 'modelNumber', width: 16 },
      { header: 'Barcode', key: 'barcode', width: 18 },
    ];

    if (isOwner) {
      columns.push({ header: 'Purchase Price (₹)', key: 'purchasePrice', width: 18 });
    }

    columns.push(
      { header: 'Selling Price (Base) (₹)', key: 'sellingPrice', width: 22 },
      { header: 'GST Amount (₹)', key: 'gstAmount', width: 16 },
      { header: 'Final Selling Price (₹)', key: 'finalPrice', width: 22 },
      { header: 'Stock Qty', key: 'availableQuantity', width: 14 },
      { header: 'Min Stock Level', key: 'minStockLevel', width: 16 },
      { header: 'Serial Tracked', key: 'isSerialTracked', width: 15 },
      { header: 'Status', key: 'status', width: 14 }
    );

    const rows = products.map((p) => {
      const gstAmt = p.gstAmount || 0;
      return {
        productCode: p.productCode,
        name: p.name,
        category: p.category.name,
        brand: p.brand || '-',
        modelNumber: p.modelNumber || '-',
        barcode: p.barcode || '-',
        purchasePrice: isOwner ? p.purchasePrice : undefined,
        sellingPrice: p.sellingPrice,
        gstAmount: gstAmt,
        finalPrice: p.sellingPrice + gstAmt,
        availableQuantity: p.availableQuantity,
        minStockLevel: p.minStockLevel,
        isSerialTracked: p.isSerialTracked ? 'YES' : 'NO',
        status: p.status,
      };
    });

    await ExcelService.exportToStream(
      res,
      'Products Inventory',
      columns,
      rows,
      `DEEP_EBIKE_PRODUCTS_${Date.now()}.xlsx`
    );
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
};
