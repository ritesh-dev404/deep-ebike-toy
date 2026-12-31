import React, { useState, useEffect } from 'react';
import api, { API_BASE_URL } from '../api/client';
import { Product, Category } from '../types';
import { useAuth } from '../context/AuthContext';
import { Badge } from '../components/common/Badge';
import { Modal } from '../components/common/Modal';
import {
  Package,
  Plus,
  Search,
  Filter,
  Download,
  Edit2,
  Trash2,
  AlertTriangle,
  Hash,
  Barcode,
  Check,
  Boxes,
  CheckCircle2,
  AlertCircle,
  X,
} from 'lucide-react';

export const ProductsPage: React.FC = () => {
  const { isOwner } = useAuth();
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('ALL');
  const [filterLowStock, setFilterLowStock] = useState(false);
  const [isLoading, setIsLoading] = useState(true);

  // Notifications
  const [notification, setNotification] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Modals
  const [showAddModal, setShowAddModal] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [viewingSerials, setViewingSerials] = useState<Product | null>(null);

  // Stock Edit Modal State
  const [stockEditingProduct, setStockEditingProduct] = useState<Product | null>(null);
  const [stockForm, setStockForm] = useState<{
    adjustmentType: 'SET_EXACT' | 'ADD' | 'REDUCE';
    quantity: string;
    reason: string;
  }>({
    adjustmentType: 'SET_EXACT',
    quantity: '',
    reason: 'Physical inventory audit / count update',
  });
  const [isSavingStock, setIsSavingStock] = useState(false);

  // Delete Confirmation Modal State
  const [productToDelete, setProductToDelete] = useState<Product | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // Form state
  const [formData, setFormData] = useState({
    productCode: '',
    name: '',
    categoryId: '',
    brand: '',
    modelNumber: '',
    barcode: '',
    purchasePrice: '',
    sellingPrice: '',
    gstAmount: '',
    pricingMode: 'EXCLUSIVE' as 'EXCLUSIVE' | 'INCLUSIVE',
    gstRate: '18',
    availableQuantity: '0',
    minStockLevel: '3',
    description: '',
    isSerialTracked: false,
    initialSerials: '',
  });

  useEffect(() => {
    fetchProducts();
    fetchCategories();
  }, [selectedCategory, filterLowStock]);

  const fetchProducts = async () => {
    setIsLoading(true);
    try {
      let url = `/products?categoryId=${selectedCategory}`;
      if (filterLowStock) url += '&lowStock=true';
      const res = await api.get(url);
      if (res.data.success) setProducts(res.data.data);
    } catch (e) {
      console.error(e);
    } finally {
      setIsLoading(false);
    }
  };

  const fetchCategories = async () => {
    try {
      const res = await api.get('/categories');
      if (res.data.success) setCategories(res.data.data);
    } catch (e) {
      console.error(e);
    }
  };

  const handleExportExcel = () => {
    window.open(`${API_BASE_URL}/products/export/excel`, '_blank');
  };

  const handleOpenAddModal = () => {
    setFormData({
      productCode: `DEB-${Date.now().toString().slice(-4)}`,
      name: '',
      categoryId: categories[0]?.id || '',
      brand: '',
      modelNumber: '',
      barcode: '',
      purchasePrice: '',
      sellingPrice: '',
      gstAmount: '',
      pricingMode: 'EXCLUSIVE',
      gstRate: '18',
      availableQuantity: '0',
      minStockLevel: '3',
      description: '',
      isSerialTracked: false,
      initialSerials: '',
    });
    setShowAddModal(true);
  };

  const handleOpenEditModal = (p: Product) => {
    setEditingProduct(p);
    const initialGstAmt =
      p.gstAmount !== undefined && p.gstAmount !== null
        ? String(p.gstAmount)
        : p.gstRate && p.sellingPrice
        ? String(Math.round(((p.sellingPrice * p.gstRate) / 100) * 100) / 100)
        : '0';

    setFormData({
      productCode: p.productCode,
      name: p.name,
      categoryId: p.categoryId,
      brand: p.brand || '',
      modelNumber: p.modelNumber || '',
      barcode: p.barcode || '',
      purchasePrice: p.purchasePrice !== undefined ? String(p.purchasePrice) : '',
      sellingPrice: String(p.sellingPrice),
      gstAmount: initialGstAmt,
      pricingMode: 'EXCLUSIVE',
      gstRate: String(p.gstRate !== undefined ? p.gstRate : 18),
      availableQuantity: String(p.availableQuantity),
      minStockLevel: String(p.minStockLevel),
      description: p.description || '',
      isSerialTracked: p.isSerialTracked,
      initialSerials: '',
    });
  };

  const handleOpenStockModal = (p: Product) => {
    setStockEditingProduct(p);
    setStockForm({
      adjustmentType: 'SET_EXACT',
      quantity: String(p.availableQuantity),
      reason: 'Physical inventory audit / count update',
    });
  };

  const handleSaveStockAdjustment = async () => {
    if (!stockEditingProduct) return;

    const cur = stockEditingProduct.availableQuantity;
    const val = parseInt(stockForm.quantity, 10);
    if (isNaN(val)) {
      setNotification({ type: 'error', message: 'Please enter a valid numeric quantity.' });
      return;
    }

    let calculatedNewStock = cur;
    if (stockForm.adjustmentType === 'SET_EXACT') {
      calculatedNewStock = val;
    } else if (stockForm.adjustmentType === 'ADD') {
      calculatedNewStock = cur + val;
    } else if (stockForm.adjustmentType === 'REDUCE') {
      calculatedNewStock = cur - val;
    }

    if (calculatedNewStock < 0) {
      setNotification({
        type: 'error',
        message: `Adjustment prohibited. Stock cannot be negative (${calculatedNewStock} units).`,
      });
      return;
    }

    const confirmMsg = `Are you sure you want to adjust stock for "${stockEditingProduct.name}" from ${cur} to ${calculatedNewStock} units?`;
    if (!window.confirm(confirmMsg)) return;

    setIsSavingStock(true);
    try {
      const res = await api.post('/stock/adjust', {
        productId: stockEditingProduct.id,
        adjustmentType: stockForm.adjustmentType,
        quantity: stockForm.adjustmentType === 'SET_EXACT' ? calculatedNewStock : val,
        notes: stockForm.reason.trim(),
      });

      if (res.data.success) {
        // Immediate UI update
        setProducts((prev) =>
          prev.map((item) =>
            item.id === stockEditingProduct.id
              ? {
                  ...item,
                  availableQuantity: calculatedNewStock,
                  status: calculatedNewStock <= 0 ? 'OUT_OF_STOCK' : 'ACTIVE',
                }
              : item
          )
        );

        setNotification({
          type: 'success',
          message:
            res.data.message ||
            `Available stock for "${stockEditingProduct.name}" successfully updated to ${calculatedNewStock} units.`,
        });
        setStockEditingProduct(null);
        fetchProducts();
      }
    } catch (err: any) {
      setNotification({
        type: 'error',
        message: err.response?.data?.message || err.message || 'Failed to adjust stock',
      });
    } finally {
      setIsSavingStock(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const enteredSp = parseFloat(formData.sellingPrice || '0');
      const manualGstAmt = formData.gstAmount !== '' ? parseFloat(formData.gstAmount || '0') : 0;
      let gst = parseFloat(formData.gstRate || '0');
      if (manualGstAmt > 0 && enteredSp > 0) {
        gst = Math.round(((manualGstAmt / enteredSp) * 100) * 100) / 100;
      }

      const payload = {
        ...formData,
        purchasePrice: formData.purchasePrice ? parseFloat(formData.purchasePrice) : undefined,
        sellingPrice: enteredSp,
        gstAmount: manualGstAmt,
        gstRate: gst,
        minStockLevel: parseInt(formData.minStockLevel, 10),
      };

      if (editingProduct) {
        await api.put(`/products/${editingProduct.id}`, payload);
        setEditingProduct(null);
        setNotification({ type: 'success', message: 'Product updated successfully.' });
      } else {
        const serialArray = formData.initialSerials
          .split('\n')
          .map((s) => s.trim())
          .filter(Boolean);

        await api.post('/products', {
          ...payload,
          purchasePrice: parseFloat(formData.purchasePrice || '0'),
          availableQuantity: parseInt(formData.availableQuantity, 10),
          serialNumbers: serialArray,
        });
        setShowAddModal(false);
        setNotification({ type: 'success', message: 'Product created successfully.' });
      }
      fetchProducts();
    } catch (err: any) {
      setNotification({
        type: 'error',
        message: err.response?.data?.message || err.message || 'Operation failed',
      });
    }
  };

  const handleConfirmDelete = async () => {
    if (!productToDelete) return;

    setIsDeleting(true);
    try {
      const res = await api.delete(`/products/${productToDelete.id}`);
      if (res.data.success) {
        // Immediate UI update
        setProducts((prev) => prev.filter((p) => p.id !== productToDelete.id));
        setNotification({
          type: 'success',
          message: res.data.message || `Product "${productToDelete.name}" deleted successfully.`,
        });
        setProductToDelete(null);
        fetchProducts();
      }
    } catch (err: any) {
      setNotification({
        type: 'error',
        message: err.response?.data?.message || err.message || 'Failed to delete product',
      });
    } finally {
      setIsDeleting(false);
    }
  };

  const filteredProducts = products.filter((p) => {
    const q = search.toLowerCase();
    return (
      p.name.toLowerCase().includes(q) ||
      p.productCode.toLowerCase().includes(q) ||
      p.barcode?.toLowerCase().includes(q) ||
      p.brand?.toLowerCase().includes(q) ||
      p.category?.name?.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-6">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-black text-slate-900 dark:text-white">
            Product & Inventory Catalog
          </h2>
          <p className="text-xs text-slate-500">
            Manage electric vehicles, scooters, toys, spare parts, and pricing
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={handleExportExcel}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-navy-800 text-xs font-bold text-slate-700 dark:text-slate-300 hover:bg-slate-50"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export Excel</span>
          </button>

          {isOwner && (
            <button
              onClick={handleOpenAddModal}
              className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-orange-600 hover:bg-orange-500 text-white text-xs font-bold shadow-md shadow-orange-600/30 transition-all"
            >
              <Plus className="w-4 h-4" />
              <span>Add New Product</span>
            </button>
          )}
        </div>
      </div>

      {/* Notification Toast Banner */}
      {notification && (
        <div
          className={`p-3.5 rounded-xl border text-xs flex items-center justify-between transition-all ${
            notification.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
              : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-300'
          }`}
        >
          <div className="flex items-center gap-2">
            {notification.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 flex-shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 flex-shrink-0" />
            )}
            <span className="font-semibold">{notification.message}</span>
          </div>
          <button
            onClick={() => setNotification(null)}
            className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Filter and Search Bar */}
      <div className="p-4 bg-white dark:bg-navy-850 rounded-2xl border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-sm">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by name, SKU, brand, or barcode..."
            className="w-full pl-10 pr-4 py-2 text-xs bg-slate-50 dark:bg-navy-900 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:border-orange-500"
          />
        </div>

        <div className="flex items-center gap-2">
          <select
            value={selectedCategory}
            onChange={(e) => setSelectedCategory(e.target.value)}
            className="px-3 py-2 text-xs font-semibold bg-slate-50 dark:bg-navy-900 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-700 dark:text-slate-300 focus:outline-none"
          >
            <option value="ALL">All Categories</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>

          <button
            onClick={() => setFilterLowStock(!filterLowStock)}
            className={`px-3 py-2 rounded-xl text-xs font-bold border transition-colors flex items-center gap-1.5 ${
              filterLowStock
                ? 'bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300 border-amber-300'
                : 'bg-slate-50 dark:bg-navy-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
            }`}
          >
            <AlertTriangle className="w-3.5 h-3.5" />
            <span>Low Stock Only</span>
          </button>
        </div>
      </div>

      {/* Products Table */}
      <div className="bg-white dark:bg-navy-850 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-navy-900 text-slate-500 dark:text-slate-400 uppercase font-bold border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="py-3 px-4">SKU / Code</th>
                <th className="py-3 px-4">Product Name</th>
                <th className="py-3 px-4">Category</th>
                <th className="py-3 px-4">Brand / Model</th>
                <th className="py-3 px-4">Barcode</th>
                {isOwner && <th className="py-3 px-4 text-right">Cost Price (₹)</th>}
                <th className="py-3 px-4 text-right">Selling Price (Base) (₹)</th>
                <th className="py-3 px-4 text-right">GST Amount (₹)</th>
                <th className="py-3 px-4 text-right">Final Selling Price (₹)</th>
                <th className="py-3 px-4 text-center">Available Stock</th>
                <th className="py-3 px-4 text-center">Status</th>
                {isOwner && <th className="py-3 px-4 text-right">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {isLoading ? (
                <tr>
                  <td colSpan={isOwner ? 12 : 11} className="py-12 text-center text-slate-400">
                    Loading inventory...
                  </td>
                </tr>
              ) : filteredProducts.length === 0 ? (
                <tr>
                  <td colSpan={isOwner ? 12 : 11} className="py-12 text-center text-slate-400">
                    No products found matching filters
                  </td>
                </tr>
              ) : (
                filteredProducts.map((p) => {
                  const isOutOfStock = p.availableQuantity <= 0;
                  const isLow = !isOutOfStock && p.availableQuantity <= p.minStockLevel;
                  const basePrice = p.sellingPrice;
                  const gstAmt =
                    p.gstAmount !== undefined && p.gstAmount !== null
                      ? p.gstAmount
                      : p.gstRate
                      ? Math.round(((p.sellingPrice * p.gstRate) / 100) * 100) / 100
                      : 0;
                  const finalPrice = basePrice + gstAmt;

                  return (
                    <tr key={p.id} className="hover:bg-slate-50 dark:hover:bg-navy-900/40">
                      <td className="py-3.5 px-4 font-mono font-bold text-slate-900 dark:text-white">
                        {p.productCode}
                      </td>
                      <td className="py-3.5 px-4 font-bold text-slate-900 dark:text-white max-w-xs">
                        <div className="flex items-center gap-1.5">
                          <span>{p.name}</span>
                          {p.isSerialTracked && (
                            <button
                              onClick={() => setViewingSerials(p)}
                              title="Click to view serial & chassis numbers"
                              className="p-1 rounded bg-blue-50 text-blue-600 hover:bg-blue-100 text-[10px] font-bold"
                            >
                              <Hash className="w-3 h-3 inline" />
                            </button>
                          )}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-slate-600 dark:text-slate-300">
                        {p.category?.name || '-'}
                      </td>
                      <td className="py-3.5 px-4 text-slate-500">
                        {p.brand ? `${p.brand} (${p.modelNumber || '-'})` : '-'}
                      </td>
                      <td className="py-3.5 px-4 font-mono text-slate-500">
                        {p.barcode || '-'}
                      </td>
                      {isOwner && (
                        <td className="py-3.5 px-4 text-right font-medium text-slate-500">
                          ₹ {p.purchasePrice !== undefined ? p.purchasePrice.toLocaleString('en-IN', { minimumFractionDigits: 2 }) : '-'}
                        </td>
                      )}
                      <td className="py-3.5 px-4 text-right font-mono font-bold text-slate-800 dark:text-slate-200">
                        ₹ {basePrice.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono font-bold text-amber-600 dark:text-amber-400">
                        ₹ {gstAmt.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                        {p.gstRate !== undefined && p.gstRate > 0 && (
                          <span className="block text-[10px] text-slate-400 font-normal">
                            ({p.gstRate}%)
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-right font-black text-orange-600 dark:text-orange-400 font-mono">
                        ₹ {finalPrice.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                      </td>
                      <td className="py-3.5 px-4 text-center">
                        <span
                          className={`font-bold px-2.5 py-1 rounded-full ${
                            isOutOfStock
                              ? 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-400'
                              : isLow
                              ? 'bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-400'
                              : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-400'
                          }`}
                        >
                          {p.availableQuantity} units
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-center">
                        <Badge
                          variant={
                            p.status === 'ACTIVE'
                              ? 'success'
                              : p.status === 'OUT_OF_STOCK'
                              ? 'danger'
                              : 'neutral'
                          }
                          size="sm"
                        >
                          {p.status}
                        </Badge>
                      </td>
                      {isOwner && (
                        <td className="py-3.5 px-4 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              onClick={() => handleOpenEditModal(p)}
                              title="Edit Product Details"
                              className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-navy-800 transition-colors"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() => handleOpenStockModal(p)}
                              title="Edit Available Stock"
                              className="p-1.5 rounded-lg text-blue-600 hover:text-blue-700 dark:text-blue-400 dark:hover:text-blue-300 hover:bg-blue-50 dark:hover:bg-blue-950/40 transition-colors"
                            >
                              <Boxes className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() => setProductToDelete(p)}
                              title="Delete Product"
                              className="p-1.5 rounded-lg text-rose-500 hover:text-rose-700 dark:text-rose-400 dark:hover:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Edit Available Stock Modal */}
      {stockEditingProduct && (
        <Modal
          isOpen={true}
          onClose={() => setStockEditingProduct(null)}
          title="Edit Available Stock"
          maxWidth="md"
        >
          <div className="space-y-4">
            {/* Product Summary */}
            <div className="p-3 bg-slate-50 dark:bg-navy-900 rounded-xl border border-slate-200 dark:border-slate-800">
              <div className="flex items-start justify-between">
                <div>
                  <h4 className="font-bold text-sm text-slate-900 dark:text-white">
                    {stockEditingProduct.name}
                  </h4>
                  <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-0.5">
                    SKU: {stockEditingProduct.productCode} {stockEditingProduct.brand ? `• ${stockEditingProduct.brand}` : ''}
                  </p>
                </div>
                <div className="text-right">
                  <span className="text-[10px] uppercase font-bold text-slate-400 block">Current Stock</span>
                  <span className="text-sm font-black text-slate-900 dark:text-white">
                    {stockEditingProduct.availableQuantity} units
                  </span>
                </div>
              </div>
            </div>

            {/* Stock Adjustment Type Selector */}
            <div>
              <label className="text-[11px] font-bold text-slate-500 uppercase block mb-1.5">
                Adjustment Method
              </label>
              <div className="grid grid-cols-3 gap-1.5 p-1 bg-slate-100 dark:bg-navy-900 rounded-xl">
                <button
                  type="button"
                  onClick={() => {
                    setStockForm((prev) => ({
                      ...prev,
                      adjustmentType: 'SET_EXACT',
                      quantity: String(stockEditingProduct.availableQuantity),
                    }));
                  }}
                  className={`py-2 px-1 text-center rounded-lg text-xs font-bold transition-all ${
                    stockForm.adjustmentType === 'SET_EXACT'
                      ? 'bg-white dark:bg-navy-800 text-blue-600 dark:text-blue-400 shadow-sm'
                      : 'text-slate-500 hover:text-slate-800 dark:hover:text-white'
                  }`}
                >
                  Set Exact Qty (=)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setStockForm((prev) => ({
                      ...prev,
                      adjustmentType: 'ADD',
                      quantity: '1',
                    }));
                  }}
                  className={`py-2 px-1 text-center rounded-lg text-xs font-bold transition-all ${
                    stockForm.adjustmentType === 'ADD'
                      ? 'bg-white dark:bg-navy-800 text-emerald-600 dark:text-emerald-400 shadow-sm'
                      : 'text-slate-500 hover:text-slate-800 dark:hover:text-white'
                  }`}
                >
                  Add Stock (+)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setStockForm((prev) => ({
                      ...prev,
                      adjustmentType: 'REDUCE',
                      quantity: '1',
                    }));
                  }}
                  className={`py-2 px-1 text-center rounded-lg text-xs font-bold transition-all ${
                    stockForm.adjustmentType === 'REDUCE'
                      ? 'bg-white dark:bg-navy-800 text-amber-600 dark:text-amber-400 shadow-sm'
                      : 'text-slate-500 hover:text-slate-800 dark:hover:text-white'
                  }`}
                >
                  Reduce Stock (-)
                </button>
              </div>
            </div>

            {/* Quantity Input with Live Calculated Preview */}
            <div>
              <label className="text-[11px] font-bold text-slate-500 uppercase block mb-1">
                {stockForm.adjustmentType === 'SET_EXACT'
                  ? 'New Stock Quantity'
                  : stockForm.adjustmentType === 'ADD'
                  ? 'Units to Add'
                  : 'Units to Deduct'}
              </label>
              <input
                type="number"
                min="0"
                value={stockForm.quantity}
                onChange={(e) => setStockForm((prev) => ({ ...prev, quantity: e.target.value }))}
                placeholder="Enter quantity"
                className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-navy-900 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white font-bold focus:outline-none focus:border-blue-500"
              />
            </div>

            {/* Live Preview Calculation */}
            {(() => {
              const cur = stockEditingProduct.availableQuantity;
              const val = parseInt(stockForm.quantity, 10);
              let calcNew = cur;
              let delta = 0;
              if (!isNaN(val)) {
                if (stockForm.adjustmentType === 'SET_EXACT') {
                  calcNew = val;
                  delta = calcNew - cur;
                } else if (stockForm.adjustmentType === 'ADD') {
                  calcNew = cur + val;
                  delta = val;
                } else if (stockForm.adjustmentType === 'REDUCE') {
                  calcNew = cur - val;
                  delta = -val;
                }
              }
              const isNegative = calcNew < 0;

              return (
                <div className="space-y-2">
                  <div className="p-3 bg-blue-50/60 dark:bg-navy-900/60 rounded-xl border border-blue-200 dark:border-blue-900/40 flex items-center justify-between text-xs">
                    <div>
                      <span className="text-slate-500 block">Stock Summary Preview</span>
                      <span className="font-bold text-slate-700 dark:text-slate-300">
                        {cur} units →{' '}
                        <span className={isNegative ? 'text-rose-600 font-extrabold' : 'text-blue-600 dark:text-blue-400 font-extrabold'}>
                          {calcNew} units
                        </span>
                      </span>
                    </div>
                    <div className="text-right">
                      <span className="text-slate-500 block">Change</span>
                      <span className={`font-mono font-bold ${delta > 0 ? 'text-emerald-600' : delta < 0 ? 'text-rose-600' : 'text-slate-500'}`}>
                        {delta > 0 ? `+${delta}` : delta}
                      </span>
                    </div>
                  </div>

                  {isNegative && (
                    <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs flex items-center gap-2">
                      <AlertCircle className="w-4 h-4 flex-shrink-0" />
                      <span>Negative stock is prohibited. Final stock cannot be less than 0 units.</span>
                    </div>
                  )}
                </div>
              );
            })()}

            {/* Reason for Adjustment */}
            <div>
              <label className="text-[11px] font-bold text-slate-500 uppercase block mb-1">
                Reason for Adjustment
              </label>
              <select
                value={stockForm.reason}
                onChange={(e) => setStockForm((prev) => ({ ...prev, reason: e.target.value }))}
                className="w-full mb-2 px-3 py-2 text-xs bg-slate-50 dark:bg-navy-900 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-700 dark:text-slate-300 focus:outline-none"
              >
                <option value="Physical inventory audit / count update">Physical inventory audit / count discrepancy</option>
                <option value="Supplier shipment / direct restock">Supplier shipment / direct restock</option>
                <option value="Damaged / defective stock write-off">Damaged / defective stock write-off</option>
                <option value="Customer return without invoice">Customer return without invoice</option>
                <option value="Store display / demonstration unit">Store display / demonstration unit</option>
                <option value="Custom correction">Custom reason...</option>
              </select>
              <input
                type="text"
                value={stockForm.reason}
                onChange={(e) => setStockForm((prev) => ({ ...prev, reason: e.target.value }))}
                placeholder="Specify reason for stock history..."
                className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-navy-900 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white focus:outline-none focus:border-blue-500"
              />
            </div>

            {/* Modal Actions */}
            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setStockEditingProduct(null)}
                disabled={isSavingStock}
                className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-navy-800"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveStockAdjustment}
                disabled={
                  isSavingStock ||
                  isNaN(parseInt(stockForm.quantity, 10)) ||
                  (stockForm.adjustmentType === 'SET_EXACT' && parseInt(stockForm.quantity, 10) < 0) ||
                  (stockForm.adjustmentType === 'REDUCE' && stockEditingProduct.availableQuantity - parseInt(stockForm.quantity, 10) < 0)
                }
                className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold shadow-md shadow-blue-600/20 disabled:opacity-50 transition-all flex items-center gap-1.5"
              >
                {isSavingStock ? 'Updating Stock...' : 'Save Changes'}
              </button>
            </div>
          </div>
        </Modal>
      )}

      {/* Delete Product Confirmation Modal */}
      {productToDelete && (
        <Modal
          isOpen={true}
          onClose={() => setProductToDelete(null)}
          title="Delete Product"
          maxWidth="md"
        >
          <div className="space-y-4">
            <div className="flex items-start gap-3 p-3 bg-rose-50/70 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/50 rounded-xl">
              <div className="p-2 rounded-lg bg-rose-100 dark:bg-rose-900/50 text-rose-600 flex-shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div>
                <h4 className="font-bold text-sm text-slate-900 dark:text-white">
                  Are you sure you want to delete this product?
                </h4>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
                  This will remove <span className="font-bold text-slate-900 dark:text-white">"{productToDelete.name}"</span> ({productToDelete.productCode}) from the active catalog.
                </p>
              </div>
            </div>

            <div className="p-3 bg-slate-50 dark:bg-navy-900 rounded-xl border border-slate-200 dark:border-slate-800 text-xs space-y-1.5">
              <div className="flex justify-between">
                <span className="text-slate-500">Product Name:</span>
                <span className="font-bold text-slate-900 dark:text-white">{productToDelete.name}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">SKU / Code:</span>
                <span className="font-mono font-bold text-slate-900 dark:text-white">{productToDelete.productCode}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Current Stock:</span>
                <span className="font-bold text-slate-900 dark:text-white">{productToDelete.availableQuantity} units</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Category:</span>
                <span className="text-slate-700 dark:text-slate-300">{productToDelete.category?.name || '-'}</span>
              </div>
            </div>

            <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/40 text-amber-800 dark:text-amber-300 text-[11px] leading-relaxed">
              <strong>Automatic Protection:</strong> If this item has existing sales or purchase records, it will be safely archived and hidden from the catalog with its stock cleared to preserve business records. If it has no transaction history, it will be permanently deleted.
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setProductToDelete(null)}
                disabled={isDeleting}
                className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-navy-800"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                disabled={isDeleting}
                className="px-5 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold shadow-md shadow-rose-600/20 disabled:opacity-50 transition-all flex items-center gap-1.5"
              >
                {isDeleting ? 'Deleting Product...' : 'Delete Product'}
              </button>
            </div>
          </div>
        </Modal>
      )}

      {/* Add / Edit Product Modal */}
      {(showAddModal || editingProduct) && (
        <Modal
          isOpen={true}
          onClose={() => {
            setShowAddModal(false);
            setEditingProduct(null);
          }}
          title={editingProduct ? 'Edit Product' : 'Add New Product'}
          maxWidth="2xl"
        >
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-[11px] font-bold text-slate-500 uppercase">Product Code / SKU</label>
                <input
                  type="text"
                  required
                  value={formData.productCode}
                  onChange={(e) => setFormData({ ...formData, productCode: e.target.value })}
                  className="w-full mt-1 px-3 py-2 text-xs bg-slate-50 dark:bg-navy-900 border rounded-xl"
                />
              </div>
              <div>
                <label className="text-[11px] font-bold text-slate-500 uppercase">Barcode</label>
                <input
                  type="text"
                  value={formData.barcode}
                  onChange={(e) => setFormData({ ...formData, barcode: e.target.value })}
                  className="w-full mt-1 px-3 py-2 text-xs bg-slate-50 dark:bg-navy-900 border rounded-xl"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-[11px] font-bold text-slate-500 uppercase">Product Name</label>
                <input
                  type="text"
                  required
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  className="w-full mt-1 px-3 py-2 text-xs bg-slate-50 dark:bg-navy-900 border rounded-xl"
                />
              </div>
              <div>
                <label className="text-[11px] font-bold text-slate-500 uppercase">Category</label>
                <select
                  value={formData.categoryId}
                  onChange={(e) => setFormData({ ...formData, categoryId: e.target.value })}
                  className="w-full mt-1 px-3 py-2 text-xs bg-slate-50 dark:bg-navy-900 border rounded-xl"
                >
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-[11px] font-bold text-slate-500 uppercase">Brand</label>
                <input
                  type="text"
                  value={formData.brand}
                  onChange={(e) => setFormData({ ...formData, brand: e.target.value })}
                  className="w-full mt-1 px-3 py-2 text-xs bg-slate-50 dark:bg-navy-900 border rounded-xl"
                />
              </div>
              <div>
                <label className="text-[11px] font-bold text-slate-500 uppercase">Model Number</label>
                <input
                  type="text"
                  value={formData.modelNumber}
                  onChange={(e) => setFormData({ ...formData, modelNumber: e.target.value })}
                  className="w-full mt-1 px-3 py-2 text-xs bg-slate-50 dark:bg-navy-900 border rounded-xl"
                />
              </div>
            </div>

            {/* Price & GST Section: Selling Price (Base Price), GST Amount (₹) - Manually Entered, Final Selling Price */}
            <div className="p-3.5 bg-slate-50 dark:bg-navy-900 rounded-xl border border-slate-200 dark:border-slate-800 space-y-3">
              <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2">
                <span className="text-[11px] font-black uppercase text-slate-700 dark:text-slate-300 tracking-wider">
                  Price & GST Configuration
                </span>
                <span className="text-[10px] font-mono font-bold text-orange-600 dark:text-orange-400">
                  Formula: Final Selling Price = Selling Price + GST Amount
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {isOwner && (
                  <div>
                    <label className="text-[11px] font-bold text-slate-500 uppercase block mb-1">
                      Cost Price (₹)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      value={formData.purchasePrice}
                      onChange={(e) => setFormData({ ...formData, purchasePrice: e.target.value })}
                      placeholder="e.g. 50000"
                      className="w-full px-3 py-2 text-xs bg-white dark:bg-navy-800 border rounded-xl font-mono font-bold"
                    />
                  </div>
                )}
                <div>
                  <label className="text-[11px] font-bold text-slate-500 uppercase block mb-1">
                    Selling Price (Base Price) (₹) <span className="text-orange-500">*</span>
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    required
                    value={formData.sellingPrice}
                    onChange={(e) => {
                      const newSp = e.target.value;
                      setFormData((prev) => ({ ...prev, sellingPrice: newSp }));
                    }}
                    placeholder="e.g. 55000"
                    className="w-full px-3 py-2 text-xs bg-white dark:bg-navy-800 border rounded-xl font-mono font-bold"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-bold text-slate-500 uppercase block mb-1">
                    Min Stock Alert
                  </label>
                  <input
                    type="number"
                    value={formData.minStockLevel}
                    onChange={(e) => setFormData({ ...formData, minStockLevel: e.target.value })}
                    className="w-full px-3 py-2 text-xs bg-white dark:bg-navy-800 border rounded-xl font-bold"
                  />
                </div>
              </div>

              {/* GST Amount (₹) - Manually Entered with Quick % Calc Buttons */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end pt-1">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-[11px] font-bold text-slate-500 uppercase tracking-tight">
                      GST Amount (₹) – Manually Entered <span className="text-orange-500">*</span>
                    </label>
                    {/* Quick percentage helper presets */}
                    <div className="flex items-center gap-1">
                      <span className="text-[9px] text-slate-400">Quick %:</span>
                      {[0, 5, 12, 18, 28].map((pct) => (
                        <button
                          key={pct}
                          type="button"
                          onClick={() => {
                            const sp = parseFloat(formData.sellingPrice || '0');
                            const calculatedGst = sp > 0 ? Math.round(((sp * pct) / 100) * 100) / 100 : 0;
                            setFormData((prev) => ({
                              ...prev,
                              gstRate: String(pct),
                              gstAmount: String(calculatedGst),
                            }));
                          }}
                          className="text-[9px] px-1.5 py-0.5 rounded font-mono font-bold bg-slate-200 dark:bg-slate-700 hover:bg-orange-500 hover:text-white text-slate-700 dark:text-slate-300 transition-colors"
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
                    value={formData.gstAmount}
                    onChange={(e) => {
                      const newGstAmt = e.target.value;
                      const sp = parseFloat(formData.sellingPrice || '0');
                      const amtVal = parseFloat(newGstAmt || '0');
                      const derivedRate = sp > 0 ? Math.round(((amtVal / sp) * 100) * 100) / 100 : parseFloat(formData.gstRate || '0');
                      setFormData((prev) => ({
                        ...prev,
                        gstAmount: newGstAmt,
                        gstRate: String(derivedRate),
                      }));
                    }}
                    placeholder="e.g. 1000"
                    className="w-full px-3 py-2 text-xs bg-white dark:bg-navy-800 border rounded-xl font-mono font-bold text-amber-600 dark:text-amber-400"
                  />
                  <span className="text-[10px] text-slate-400 mt-0.5 block">
                    Type rupee amount directly (e.g. ₹1000) or click % above to calculate
                  </span>
                </div>

                {!editingProduct && (
                  <div>
                    <label className="text-[11px] font-bold text-slate-500 uppercase block mb-1">
                      Opening Stock Qty
                    </label>
                    <input
                      type="number"
                      value={formData.availableQuantity}
                      onChange={(e) => setFormData({ ...formData, availableQuantity: e.target.value })}
                      className="w-full px-3 py-2 text-xs bg-white dark:bg-navy-800 border rounded-xl font-bold"
                    />
                  </div>
                )}
              </div>

              {/* Automatic Calculation & Formula Display Card */}
              {(() => {
                const cost = parseFloat(formData.purchasePrice) || 0;
                const sp = parseFloat(formData.sellingPrice) || 0;
                const gstAmt = parseFloat(formData.gstAmount) || 0;
                const finalSellingPrice = sp + gstAmt;
                const margin = isOwner && cost > 0 ? sp - cost : 0;
                const marginPct = isOwner && cost > 0 ? (margin / cost) * 100 : 0;

                return (
                  <div className="p-3 bg-white dark:bg-navy-800 rounded-xl border border-slate-200 dark:border-slate-700 space-y-2">
                    <div className="flex items-center justify-between text-xs font-bold text-slate-700 dark:text-slate-300">
                      <span>Automatic Calculation & Pricing Breakdown:</span>
                      <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-mono">
                        Formula: Final Selling Price = Selling Price + GST Amount
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-2 text-xs">
                      <div className="p-2 rounded-lg bg-slate-50 dark:bg-navy-900 border">
                        <span className="text-[10px] text-slate-400 block font-bold uppercase">
                          Selling Price (Base)
                        </span>
                        <span className="font-mono font-bold text-slate-900 dark:text-white">
                          ₹ {sp.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                        </span>
                      </div>
                      <div className="p-2 rounded-lg bg-slate-50 dark:bg-navy-900 border">
                        <span className="text-[10px] text-slate-400 block font-bold uppercase">
                          GST Amount (₹)
                        </span>
                        <span className="font-mono font-bold text-amber-600 dark:text-amber-400">
                          ₹ {gstAmt.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                          {sp > 0 && gstAmt > 0 && (
                            <span className="text-[10px] font-normal text-slate-400 ml-1">
                              ({((gstAmt / sp) * 100).toFixed(1)}%)
                            </span>
                          )}
                        </span>
                      </div>
                      <div className="p-2 rounded-lg bg-orange-50 dark:bg-orange-950/40 border border-orange-200 dark:border-orange-900/50">
                        <span className="text-[10px] text-orange-600 dark:text-orange-400 block font-bold uppercase">
                          Final Selling Price (₹)
                        </span>
                        <span className="font-mono font-black text-orange-600 dark:text-orange-400">
                          ₹ {finalSellingPrice.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                        </span>
                      </div>
                    </div>
                    {isOwner && cost > 0 && sp > 0 && (
                      <div className="text-[11px] text-slate-500 flex justify-between pt-1 border-t border-slate-100 dark:border-slate-800">
                        <span>Estimated Profit Margin (Selling Price - Cost):</span>
                        <span className={`font-mono font-bold ${margin >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                          ₹ {margin.toLocaleString('en-IN', { minimumFractionDigits: 2 })} ({marginPct.toFixed(1)}%)
                        </span>
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>

            <div className="flex items-center gap-2 p-3 bg-slate-50 dark:bg-navy-900 rounded-xl">
              <input
                type="checkbox"
                id="isSerialTracked"
                checked={formData.isSerialTracked}
                onChange={(e) => setFormData({ ...formData, isSerialTracked: e.target.checked })}
                className="w-4 h-4 text-orange-600 rounded"
              />
              <label htmlFor="isSerialTracked" className="text-xs font-bold text-slate-700 dark:text-slate-300">
                Track individual chassis and serial numbers (Recommended for E-Bikes, Scooters, and Ride-On Cars)
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t">
              <button
                type="button"
                onClick={() => {
                  setShowAddModal(false);
                  setEditingProduct(null);
                }}
                className="px-4 py-2 rounded-xl border text-xs font-bold"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-5 py-2 rounded-xl bg-orange-600 hover:bg-orange-500 text-white text-xs font-bold shadow-md"
              >
                {editingProduct ? 'Save Changes' : 'Create Product'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* View Serials Modal */}
      {viewingSerials && (
        <Modal
          isOpen={true}
          onClose={() => setViewingSerials(null)}
          title={`Chassis & Serial Numbers: ${viewingSerials.name}`}
          maxWidth="lg"
        >
          <div className="space-y-3">
            <p className="text-xs text-slate-500">
              Total {viewingSerials.serialNumbers?.length || 0} unit(s) currently registered in stock.
            </p>
            <div className="max-h-60 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
              {viewingSerials.serialNumbers?.map((s) => (
                <div key={s.id} className="py-2 flex items-center justify-between text-xs">
                  <div>
                    <p className="font-mono font-bold text-slate-900 dark:text-white">
                      {s.serialNumber}
                    </p>
                    {s.chassisNumber && (
                      <p className="text-[10px] text-slate-400">Chassis: {s.chassisNumber}</p>
                    )}
                  </div>
                  <Badge variant={s.status === 'AVAILABLE' ? 'success' : 'neutral'} size="sm">
                    {s.status}
                  </Badge>
                </div>
              ))}
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
};
