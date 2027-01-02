'use client';

import { useState, type FormEvent } from 'react';
import { AlertTriangle, ArrowDownToLine, ArrowUpFromLine, Boxes, Pencil, Plus, Truck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { Modal } from '@/components/ui/modal';
import {
  MOVEMENT_LABELS,
  UNIT_LABELS,
  lowStockCount as countLowStock,
  prevRecipeUses,
  quantity,
} from '@/lib/inventory';
import { useInventoryActions } from '@/components/dashboard/inventory/use-inventory-actions';
import {
  IngredientsTab,
  MovementsHistoryTab,
  RecipesTab,
  SuppliersTab,
} from '@/components/dashboard/inventory/inventory-tabs';
import type {
  Ingredient,
  InventoryMovement,
  Product,
  ProductIngredient,
  Supplier,
} from '@/lib/types';

type ProductOption = Pick<Product, 'id' | 'project_id' | 'name' | 'name_en' | 'stock'>;
type Tab = 'ingredients' | 'recipes' | 'suppliers' | 'history';

export function InventoryClient({
  projectId,
  ingredients,
  suppliers,
  products,
  recipes,
  movements,
}: {
  projectId: string;
  ingredients: Ingredient[];
  suppliers: Supplier[];
  products: ProductOption[];
  recipes: ProductIngredient[];
  movements: InventoryMovement[];
}) {
  // The four writes + their validation live in the hook / lib/inventory.
  const actions = useInventoryActions({ projectId });
  const busy = actions.busy;
  const [tab, setTab] = useState<Tab>('ingredients');
  const [ingredientToEdit, setIngredientToEdit] = useState<Ingredient | null>(null);
  const [showIngredientForm, setShowIngredientForm] = useState(false);
  const [supplierToEdit, setSupplierToEdit] = useState<Supplier | null>(null);
  const [showSupplierForm, setShowSupplierForm] = useState(false);
  const [stockTarget, setStockTarget] = useState<Ingredient | null>(null);
  const [recipeProduct, setRecipeProduct] = useState<ProductOption | null>(null);
  const [recipeLines, setRecipeLines] = useState<{ ingredient_id: string; quantity: string }[]>([]);

  const lowStockCount = countLowStock(ingredients);

  function openNewIngredient() {
    setIngredientToEdit(null);
    setShowIngredientForm(true);
  }

  function openRecipe(product: ProductOption) {
    setRecipeProduct(product);
    setRecipeLines(
      recipes
        .filter((line) => line.product_id === product.id)
        .map((line) => ({
          ingredient_id: line.ingredient_id,
          quantity: String(line.quantity_per_product),
        }))
    );
  }

  /** Each action returns true when the write landed; this page owns the dialogs. */
  async function saveIngredient(event: FormEvent<HTMLFormElement>) {
    if (await actions.saveIngredient(event, ingredientToEdit)) {
      setShowIngredientForm(false);
      setIngredientToEdit(null);
    }
  }

  async function saveSupplier(event: FormEvent<HTMLFormElement>) {
    if (await actions.saveSupplier(event, supplierToEdit)) {
      setShowSupplierForm(false);
      setSupplierToEdit(null);
    }
  }

  async function saveMovement(event: FormEvent<HTMLFormElement>) {
    if (await actions.saveMovement(event, stockTarget)) setStockTarget(null);
  }

  async function saveRecipe(event: FormEvent<HTMLFormElement>) {
    if (await actions.saveRecipe(event, recipeProduct, recipeLines)) setRecipeProduct(null);
  }

  return (
    <div className="page">
      <div className="page-header flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1>مخزون المكونات</h1>
          <p>تابع الكميات، الموردين، وصفات المنتجات، وحركات المخزون.</p>
        </div>
        <Button onClick={openNewIngredient}>
          <Plus className="h-4 w-4" />
          مكوّن جديد
        </Button>
      </div>

      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="card card-body flex items-center gap-3">
          <Boxes className="h-5 w-5 text-[var(--color-primary)]" />
          <div>
            <div className="text-caption text-[var(--color-text-secondary)]">المكونات</div>
            <div className="text-lg font-bold">{ingredients.length}</div>
          </div>
        </div>
        <div className="card card-body flex items-center gap-3">
          <AlertTriangle className="h-5 w-5 text-[var(--color-primary)]" />
          <div>
            <div className="text-caption text-[var(--color-text-secondary)]">عند نقطة إعادة الطلب أو أقل</div>
            <div className="text-lg font-bold">{lowStockCount}</div>
          </div>
        </div>
        <div className="card card-body flex items-center gap-3">
          <Truck className="h-5 w-5 text-[var(--color-primary)]" />
          <div>
            <div className="text-caption text-[var(--color-text-secondary)]">الموردون</div>
            <div className="text-lg font-bold">{suppliers.length}</div>
          </div>
        </div>
      </div>

      <section className="card overflow-hidden">
        <div className="flex flex-wrap gap-1 border-b border-[var(--color-border)] p-2">
          {([
            ['ingredients', 'المكونات'],
            ['recipes', 'الوصفات'],
            ['suppliers', 'الموردون'],
            ['history', 'سجل الحركات'],
          ] as [Tab, string][]).map(([value, label]) => (
            <button
              key={value}
              type="button"
              onClick={() => setTab(value)}
              className={`min-h-12 rounded-[var(--radius-md)] px-3 text-sm font-semibold ${
                tab === value
                  ? 'bg-[var(--color-primary-tint-strong)] text-[var(--color-primary)]'
                  : 'text-[var(--color-text-secondary)] hover:bg-[var(--color-bg)]'
              }`}
              aria-pressed={tab === value}
            >
              {label}
            </button>
          ))}
        </div>

        {tab === 'ingredients' && (
          <IngredientsTab
            ingredients={ingredients}
            suppliers={suppliers}
            onNewIngredient={openNewIngredient}
            onOpenStockMovement={setStockTarget}
            onEditIngredient={(ingredient) => {
              setIngredientToEdit(ingredient);
              setShowIngredientForm(true);
            }}
          />
        )}

        {tab === 'recipes' && (
          <RecipesTab
            products={products}
            recipes={recipes}
            hasIngredients={ingredients.length > 0}
            onOpenRecipe={openRecipe}
          />
        )}

        {tab === 'suppliers' && (
          <SuppliersTab
            suppliers={suppliers}
            onNewSupplier={() => {
              setSupplierToEdit(null);
              setShowSupplierForm(true);
            }}
            onEditSupplier={(supplier) => {
              setSupplierToEdit(supplier);
              setShowSupplierForm(true);
            }}
          />
        )}

        {tab === 'history' && <MovementsHistoryTab movements={movements} ingredients={ingredients} />}
      </section>

      {showIngredientForm && (
        <Modal
          title={ingredientToEdit ? 'تعديل المكوّن' : 'مكوّن جديد'}
          onClose={() => { setShowIngredientForm(false); setIngredientToEdit(null); }}
        >
          <form onSubmit={saveIngredient} className="space-y-3">
            <label className="block">
              <span className="label">اسم المكوّن *</span>
              <input className="input" name="name" required maxLength={120} defaultValue={ingredientToEdit?.name ?? ''} />
            </label>
            {!ingredientToEdit && (
              <label className="block">
                <span className="label">وحدة القياس *</span>
                <select className="select" name="unit" defaultValue="g">
                  <option value="g">غرام (g)</option>
                  <option value="ml">ملليلتر (ml)</option>
                  <option value="each">حبة (each)</option>
                </select>
              </label>
            )}
            <label className="block">
              <span className="label">نقطة إعادة الطلب ({UNIT_LABELS[ingredientToEdit?.unit ?? 'g']})</span>
              <input
                className="input"
                name="reorder_point"
                type="number"
                min="0"
                step="0.001"
                max="1000000000"
                maxLength={16}
                inputMode="decimal"
                defaultValue={ingredientToEdit?.reorder_point ?? 0}
              />
            </label>
            <label className="block">
              <span className="label">المورّد</span>
              <select className="select" name="supplier_id" defaultValue={ingredientToEdit?.supplier_id ?? ''}>
                <option value="">بدون مورّد</option>
                {suppliers.map((supplier) => <option key={supplier.id} value={supplier.id}>{supplier.name}</option>)}
              </select>
            </label>
            <label className="block">
              <span className="label">رمز SKU لدى المورّد</span>
              <input className="input" name="supplier_sku" maxLength={100} defaultValue={ingredientToEdit?.supplier_sku ?? ''} />
            </label>
            <div className="flex gap-2 pt-2">
              <Button type="submit" isLoading={busy} block>حفظ</Button>
              <Button type="button" variant="secondary" onClick={() => { setShowIngredientForm(false); setIngredientToEdit(null); }}>إلغاء</Button>
            </div>
          </form>
        </Modal>
      )}

      {showSupplierForm && (
        <Modal
          title={supplierToEdit ? 'تعديل بيانات المورّد' : 'مورّد جديد'}
          onClose={() => { setShowSupplierForm(false); setSupplierToEdit(null); }}
        >
          <form onSubmit={saveSupplier} className="space-y-3">
            <label className="block">
              <span className="label">اسم المورّد *</span>
              <input className="input" name="name" required maxLength={120} defaultValue={supplierToEdit?.name ?? ''} />
            </label>
            <label className="block">
              <span className="label">اسم جهة التواصل</span>
              <input className="input" name="contact_name" maxLength={120} defaultValue={supplierToEdit?.contact_name ?? ''} />
            </label>
            <label className="block">
              <span className="label">البريد الإلكتروني</span>
              <input className="input" name="email" type="email" maxLength={254} defaultValue={supplierToEdit?.email ?? ''} />
            </label>
            <label className="block">
              <span className="label">الهاتف</span>
              <input className="input" name="phone" type="tel" maxLength={40} defaultValue={supplierToEdit?.phone ?? ''} />
            </label>
            <div className="flex gap-2 pt-2">
              <Button type="submit" isLoading={busy} block>حفظ</Button>
              <Button type="button" variant="secondary" onClick={() => { setShowSupplierForm(false); setSupplierToEdit(null); }}>إلغاء</Button>
            </div>
          </form>
        </Modal>
      )}

      {stockTarget && (
        <Modal title={`حركة مخزون — ${stockTarget.name}`} onClose={() => setStockTarget(null)}>
          <form onSubmit={saveMovement} className="space-y-3">
            <p className="text-caption text-[var(--color-text-secondary)]">
              الرصيد الحالي: {quantity(stockTarget.quantity_on_hand)} {UNIT_LABELS[stockTarget.unit]}
            </p>
            <label className="block">
              <span className="label">نوع الحركة</span>
              <select className="select" name="movement_type" defaultValue="receive">
                <option value="receive">استلام كمية</option>
                <option value="adjustment">تسوية رصيد (+ أو -)</option>
              </select>
            </label>
            <label className="block">
              <span className="label">الكمية ({UNIT_LABELS[stockTarget.unit]}) *</span>
              <input className="input" name="quantity" type="number" step="0.001" max="1000000000" maxLength={16} inputMode="decimal" required />
            </label>
            <label className="block">
              <span className="label">ملاحظة</span>
              <input className="input" name="notes" maxLength={500} />
            </label>
            <div className="flex gap-2 pt-2">
              <Button type="submit" isLoading={busy} block>تسجيل الحركة</Button>
              <Button type="button" variant="secondary" onClick={() => setStockTarget(null)}>إلغاء</Button>
            </div>
          </form>
        </Modal>
      )}

      {recipeProduct && (
        <Modal title={`وصفة: ${recipeProduct.name}`} onClose={() => setRecipeProduct(null)}>
          <form onSubmit={saveRecipe} className="space-y-3">
            <p className="text-caption text-[var(--color-text-secondary)]">
              الكميات لكل منتج واحد. تستخدم كل مادة وحدة الأساس المسجلة لها.
            </p>
            {recipeLines.map((line, index) => {
              const ingredient = ingredients.find((item) => item.id === line.ingredient_id);
              return (
                <div key={`${recipeProduct.id}-${index}`} className="grid grid-cols-[minmax(0,1fr)_7rem_2.75rem] items-end gap-2">
                  <label className="block min-w-0">
                    <span className="label">المكوّن</span>
                    <select
                      className="select"
                      value={line.ingredient_id}
                      onChange={(event) => setRecipeLines((prev) => prev.map((item, i) => i === index ? { ...item, ingredient_id: event.target.value } : item))}
                    >
                      <option value="">اختر مكوّنًا</option>
                      {ingredients.map((item) => (
                        <option key={item.id} value={item.id} disabled={prevRecipeUses(recipeLines, index, item.id)}>
                          {item.name} ({UNIT_LABELS[item.unit]})
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block">
                    <span className="label">الكمية {ingredient ? `(${UNIT_LABELS[ingredient.unit]})` : ''}</span>
                    <input
                      className="input"
                      type="number"
                      min="0.001"
                      max="1000000000"
                      step="0.001"
                      maxLength={16}
                      inputMode="decimal"
                      value={line.quantity}
                      onChange={(event) => setRecipeLines((prev) => prev.map((item, i) => i === index ? { ...item, quantity: event.target.value } : item))}
                    />
                  </label>
                  <button
                    type="button"
                    className="btn btn-secondary h-12"
                    aria-label={`حذف السطر ${index + 1}`}
                    onClick={() => setRecipeLines((prev) => prev.filter((_, i) => i !== index))}
                  >
                    ×
                  </button>
                </div>
              );
            })}
            <Button
              type="button"
              variant="secondary"
              block
              disabled={recipeLines.length >= Math.min(50, ingredients.length)}
              onClick={() => setRecipeLines((prev) => [...prev, { ingredient_id: '', quantity: '' }])}
            >
              <Plus className="h-4 w-4" />
              إضافة مكوّن للوصفة
            </Button>
            <p className="text-caption text-[var(--color-text-muted)]">
              حذف جميع الأسطر يحوّل المنتج إلى غير متتبّع، ولا يغيّر رصيد المكونات.
            </p>
            <div className="flex gap-2 pt-2">
              <Button type="submit" isLoading={busy} block>حفظ الوصفة</Button>
              <Button type="button" variant="secondary" onClick={() => setRecipeProduct(null)}>إلغاء</Button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
