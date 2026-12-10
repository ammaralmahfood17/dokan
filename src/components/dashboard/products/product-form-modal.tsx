'use client';

// FIX-C-001: ProductFormModal — extracted VERBATIM from products-client.tsx.
// Create/edit product: name (ar/en), description, price, category + quick-add,
// image upload, addons, availability toggle. All form state lives here.
import { useCallback, useRef, useState, type FormEvent } from 'react';
import { Plus, Trash2, X } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { currencyDecimals } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
import { Toggle } from '@/components/ui/toggle';
import type { Category, Product, ProductOptionGroup, ProductWithOptions } from '@/lib/types';
import { toast } from 'sonner';
import { validateProduct, revalidateMenuCache, type FieldErrors } from '@/lib/products-utils';
import { ImageUploader } from '@/components/dashboard/products/image-uploader';
import { saveProduct, validateStockInput } from '@/lib/product-form';
import { calorieError, formatAllergens, parseAllergens, parseCalories } from '@/lib/product-meta';
import { useOptionGroupEditor } from '@/components/dashboard/products/use-option-group-editor';
import { OptionGroupEditor } from '@/components/dashboard/products/option-group-editor';

/** Re-exported for existing importers; the type itself lives in lib/types. */
export type { ProductWithOptions };


export function ProductFormModal({
  projectId,
  currency,
  categories,
  products,
  stations = [],
  editing,
  onClose,
  onSaved,
  onRequestDelete,
}: {
  projectId: string;
  currency: string;
  categories: Category[];
  products: ProductWithOptions[];
  /** Phase 2b: the kitchen's stations, when it has any. Empty = one board, no field. */
  stations?: { id: string; name: string }[];
  /** المنتج الجاري تعديله — null = إنشاء جديد */
  editing: ProductWithOptions | null;
  onClose: () => void;
  /** (product, editingId|null) — يحدّث القائمة في الـ parent */
  onSaved: (product: ProductWithOptions, editingId: string | null) => void;
  /** طلب فتح تأكيد الحذف (زر الحذف داخل نموذج التعديل) */
  onRequestDelete: (p: ProductWithOptions) => void;
}) {
  const [loading, setLoading] = useState(false);
  const [name, setName] = useState(editing?.name ?? '');
  const [nameEn, setNameEn] = useState(editing?.name_en ?? '');
  const [description, setDescription] = useState(editing?.description ?? '');
  // Wave 0 (2026-12-10): what the customer reads on the dish card. The English
  // description is what the EN toggle shows; calories and allergens are the two
  // chips. All optional — an untouched form sends nulls and the card renders
  // exactly as it did before.
  const [descriptionEn, setDescriptionEn] = useState(editing?.description_en ?? '');
  const [extraInfo, setExtraInfo] = useState(editing?.extra_info ?? '');
  const [calories, setCalories] = useState(
    typeof editing?.calories === 'number' ? String(editing.calories) : ''
  );
  const [allergensText, setAllergensText] = useState(formatAllergens(editing?.allergens));
  const [caloriesError, setCaloriesError] = useState<string | null>(null);
  const [price, setPrice] = useState(editing ? String(editing.price) : '');
  const [categoryId, setCategoryId] = useState(editing?.category_id ?? categories[0]?.id ?? '');
  // Phase 2b: '' means «no explicit route» — the dish follows the first active station.
  const [stationId, setStationId] = useState(editing?.kitchen_station_id ?? '');
  const [isAvailable, setIsAvailable] = useState(editing?.is_available ?? true);
  // «جديد» badge switch (2026-12-05). On by default: a product the merchant just
  // added IS new; the switch exists to take the mark off early.
  const [showNewBadge, setShowNewBadge] = useState(editing?.show_new_badge ?? true);
  // Stock (0018). '' = untracked/unlimited — the honest default for every
  // product that existed before the feature and for merchants who don't count
  // portions; is_available above remains their manual switch.
  const [stock, setStock] = useState(editing?.stock != null ? String(editing.stock) : '');
  const [imageUrl, setImageUrl] = useState(editing?.image_url ?? '');
  // The option tree: state + mutators in the hook, markup in OptionGroupEditor.
  const optionGroups = useOptionGroupEditor(editing);

  // Validation errors
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});

  // Inline category quick-add
  const [showQuickCat, setShowQuickCat] = useState(false);
  const [quickCatName, setQuickCatName] = useState('');

  // ----- Inline Quick Category -----
  async function addQuickCategory() {
    const name = quickCatName.trim();
    if (!name) return;
    setLoading(true);
    try {
      const supabase = createClient();
      const { data, error } = await supabase
        .from('categories')
        .insert({ project_id: projectId, name, sort_order: categories.length })
        .select('*')
        .single();
      if (error || !data) {
        toast.error('فشل إنشاء التصنيف');
        return;
      }
      const cat = data as Category;
      setCategoryId(cat.id);
      setQuickCatName('');
      setShowQuickCat(false);
      toast.success(`تم إنشاء «${cat.name}»`);
    } finally {
      setLoading(false);
    }
  }

  // ----- Save Product -----
  // ONE call: lib/product-form validates and sends the product + its whole
  // option tree to upsert_product_with_options, which commits atomically.
  async function handleSaveProduct(e: FormEvent) {
    e.preventDefault();
    const errors = validateProduct(name, price);
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) return;

    const stockCheck = validateStockInput(stock);
    if (!stockCheck.ok) {
      toast.error(stockCheck.message);
      return;
    }

    // Wave 0: calories are optional but must be whole and non-negative when typed.
    const kcalErr = calorieError(calories);
    setCaloriesError(kcalErr);
    if (kcalErr) return;

    setLoading(true);
    const supabase = createClient();
    try {
      const result = await saveProduct(supabase, {
        projectId,
        productId: editing?.id ?? null,
        values: { name, nameEn, description, price, categoryId, isAvailable, imageUrl, stock, showNewBadge },
        groups: optionGroups.groups,
        currency,
        stockAtLoad: editing?.stock ?? null,
      });

      if (!result.ok) {
        toast.error(result.message);
        return;
      }

      // Phase 2b — which station cooks this dish. Routing metadata, not money, so it is
      // one extra guarded write after the product exists: `upsert_product_with_options`
      // has a fixed argument list, and adding an optional one would create an OVERLOAD
      // (a two-sided DB change this feature does not need).
      //
      // Wave 0 (2026-12-10) rides the SAME write for the same reason: the card's
      // metadata is not part of the money path and the RPC signature stays untouched.
      // The columns are additive (migration 20261210200000_storefront_brand), so an
      // empty form writes nulls/«{}» and the card renders as it did before.
      const nextStation = stationId || null;
      const metaPatch = {
        description_en: descriptionEn.trim() || null,
        extra_info: extraInfo.trim() || null,
        calories: parseCalories(calories),
        allergens: parseAllergens(allergensText),
      };
      const { error: metaError } = await supabase
        .from('products')
        .update({ kitchen_station_id: nextStation, ...metaPatch })
        .eq('id', result.product.id);
      if (metaError) toast.error('حُفظ المنتج، لكن بيانات البطاقة (المحطة/السعرات) فشلت');

      onSaved({ ...result.product, kitchen_station_id: nextStation, ...metaPatch }, editing?.id ?? null);
      toast.success(editing ? 'تم تحديث المنتج' : 'تمت إضافة المنتج');
      onClose();
      revalidateMenuCache(projectId);
    } catch {
      console.error('[Products] saveProduct unexpected error');
      toast.error('خطأ غير متوقع — حاول مجددًا');
    } finally {
      setLoading(false);
    }
  }

  return (
    <Modal title={editing ? 'تعديل منتج' : 'منتج جديد'} onClose={onClose}>
      <form onSubmit={handleSaveProduct} className="space-y-5">
        {/* NAME + NAME EN (2-col) */}
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="field">
            <label className="label" htmlFor="product-name">الاسم بالعربي</label>
            <input
              id="product-name"
              className={`input ${fieldErrors.name ? 'input-error' : ''}`}
              aria-invalid={!!fieldErrors.name}
              aria-describedby={fieldErrors.name ? 'product-name-error' : undefined}
              required
              maxLength={100}
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (fieldErrors.name) setFieldErrors((prev) => ({ ...prev, name: undefined }));
              }}
              onBlur={() => {
                const err = validateProduct(name, price);
                if (err.name) setFieldErrors((prev) => ({ ...prev, name: err.name }));
              }}
              placeholder="مثال: قهوة عربية"
            />
            {fieldErrors.name && <p id="product-name-error" className="error-text" role="alert">{fieldErrors.name}</p>}
          </div>
          <div className="field">
            <label htmlFor="product-name-en" className="label">بالإنجليزي</label>
            <input
              id="product-name-en"
              className="input"
              dir="ltr"
              maxLength={100}
              value={nameEn}
              onChange={(e) => setNameEn(e.target.value)}
              placeholder="Arabic Coffee"
            />
          </div>
        </div>

        {/* DESCRIPTION */}
        <div className="field">
          <label htmlFor="product-description" className="label">الوصف</label>
          <textarea
            id="product-description"
            className="textarea"
            rows={3}
            maxLength={500}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="وصف مختصر للمنتج يظهر للعملاء في القائمة"
          />
        </div>

        {/* Wave 0 (2026-12-10): what the customer reads on the dish card.
            Legal but optional: a dish with none of these renders as before. */}
        <div className="field">
          <label htmlFor="product-description-en" className="label">الوصف بالإنجليزي</label>
          <textarea
            id="product-description-en"
            className="textarea"
            dir="ltr"
            rows={2}
            maxLength={500}
            value={descriptionEn}
            onChange={(e) => setDescriptionEn(e.target.value)}
            placeholder="Shown when the customer switches the menu to EN"
          />
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="field">
            <label htmlFor="product-calories" className="label">السعرات</label>
            <input
              id="product-calories"
              className={`input ${caloriesError ? 'input-error' : ''}`}
              aria-invalid={!!caloriesError}
              aria-describedby={caloriesError ? 'product-calories-error' : undefined}
              inputMode="numeric"
              dir="ltr"
              value={calories}
              onChange={(e) => {
                setCalories(e.target.value);
                if (caloriesError) setCaloriesError(null);
              }}
              placeholder="240 — اتركه فارغًا إذا ما تعرفه"
            />
            {caloriesError && (
              <p id="product-calories-error" className="error-text" role="alert">{caloriesError}</p>
            )}
          </div>
          <div className="field">
            <label htmlFor="product-allergens" className="label">مسببات الحساسية</label>
            <input
              id="product-allergens"
              className="input"
              value={allergensText}
              onChange={(e) => setAllergensText(e.target.value)}
              placeholder="جلوتين، مكسرات"
              aria-describedby="product-allergens-hint"
              maxLength={200}
            />
            <p id="product-allergens-hint" className="hint">
              افصل بينها بفاصلة. تظهر شريحة صغيرة على كرت الصنف.
            </p>
          </div>
        </div>

        <div className="field">
          <label htmlFor="product-extra-info" className="label">ملاحظة قصيرة</label>
          <input
            id="product-extra-info"
            className="input"
            value={extraInfo}
            onChange={(e) => setExtraInfo(e.target.value)}
            placeholder="مثال: يقدم مع خبز طازج"
            maxLength={120}
          />
        </div>

        {/* PRICE + CATEGORY (2-col) */}
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="field">
            <label className="label" htmlFor="product-price">
              السعر <span className="text-[var(--color-text-muted)]">({currency})</span>
            </label>
            <div className="relative">
              <input
                id="product-price"
                className={`input ${fieldErrors.price ? 'input-error' : ''}`}
                aria-invalid={!!fieldErrors.price}
                aria-describedby={fieldErrors.price ? 'product-price-error' : undefined}
                type="number"
                inputMode="decimal"
                step="0.001"
                min="0"
                required
                dir="ltr"
                value={price}
                onChange={(e) => {
                  setPrice(e.target.value);
                  if (fieldErrors.price) setFieldErrors((prev) => ({ ...prev, price: undefined }));
                }}
                onBlur={() => {
                  const err = validateProduct(name, price);
                  if (err.price) setFieldErrors((prev) => ({ ...prev, price: err.price }));
                }}
                placeholder={`0.${'0'.repeat(currencyDecimals(currency))}`}
              />
            </div>
            {fieldErrors.price && <p id="product-price-error" className="error-text" role="alert">{fieldErrors.price}</p>}
          </div>

          {/* Category select with inline quick-add */}
          <div className="field">
            <label htmlFor="product-category" className="label">التصنيف</label>
            <div className="flex gap-1">
              <select
                id="product-category"
                className="select flex-1"
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
              >
                <option value="">بدون تصنيف</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => { setShowQuickCat(true); setQuickCatName(''); }}
                className="btn btn-secondary btn-sm min-h-11 min-w-11 flex items-center justify-center"
                title="تصنيف جديد"
              >
                <Plus className="h-4 w-4" />
              </button>
            </div>
            {/* Inline quick-add category */}
            {showQuickCat && (
              <div className="mt-2 flex items-center gap-2 rounded-[var(--radius-md)] border border-[var(--color-primary)] bg-[var(--color-primary-tint)] p-2">
                <input
                  className="input flex-1 border-0 bg-white text-sm"
                  placeholder="اسم التصنيف الجديد"
                  maxLength={50}
                  value={quickCatName}
                  onChange={(e) => setQuickCatName(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addQuickCategory(); } }}
                  autoFocus
                />
                <button
                  type="button"
                  onClick={addQuickCategory}
                  disabled={loading || !quickCatName.trim()}
                  className="btn btn-primary btn-sm whitespace-nowrap"
                >
                  {loading ? '…' : 'إضافة'}
                </button>
                <button
                  type="button"
                  onClick={() => setShowQuickCat(false)}
                  aria-label="إلغاء إضافة تصنيف"
                  className="btn btn-ghost btn-sm"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            )}
          </div>

          {/* Phase 2b — where this dish is cooked. Hidden when the shop has no stations:
              a café should never meet the concept. */}
          {stations.length > 0 && (
            <div className="field">
              <label htmlFor="product-station" className="label">
                محطة التحضير
              </label>
              <select
                id="product-station"
                className="select w-full"
                value={stationId}
                onChange={(e) => setStationId(e.target.value)}
              >
                <option value="">المحطة الافتراضية</option>
                {stations.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
              <p className="text-caption text-[var(--color-text-tertiary)]">
                الطبق يظهر في تذكرة هذه المحطة وحدها.
              </p>
            </div>
          )}
        </div>

        {/* ======== IMAGE UPLOAD — extracted component ======== */}
        {/* AR-2: اسم المنتج يُمرَّر للـ alt الوصفي */}
        <ImageUploader
          projectId={projectId}
          imageUrl={imageUrl}
          onImageUrlChange={setImageUrl}
          productName={name.trim() || undefined}
        />

        {/* ======== OPTIONS — «خيارات» وكل خيار له «أنواع» بسعر لكل نوع ======== */}
        <OptionGroupEditor
          groups={optionGroups.groups}
          currency={currency}
          onAddGroup={optionGroups.addGroup}
          onUpdateGroup={optionGroups.updateGroup}
          onRemoveGroup={optionGroups.removeGroup}
          onAddChoice={optionGroups.addChoice}
          onUpdateChoice={optionGroups.updateChoice}
          onToggleChoice={optionGroups.toggleChoice}
          onRemoveChoice={optionGroups.removeChoice}
        />

        {/* ======== AVAILABLE TOGGLE ======== */}
        <div className="flex items-center gap-3">
          <Toggle
            id="product-available"
            checked={isAvailable}
            onChange={setIsAvailable}
            aria-label="المنتج متاح للطلب"
          />
          <label htmlFor="product-available" className="cursor-pointer text-sm font-semibold">
            المنتج متاح للطلب
          </label>
        </div>

        {/* ======== «جديد» BADGE TOGGLE ======== */}
        <div className="flex items-center gap-3">
          <Toggle
            id="product-new-badge"
            checked={showNewBadge}
            onChange={setShowNewBadge}
            aria-label="إظهار وسم «جديد» في المنيو"
          />
          <label htmlFor="product-new-badge" className="cursor-pointer text-sm font-semibold">
            وسم «جديد» في المنيو
            <span className="block text-caption font-normal text-[var(--color-text-secondary)]">
              يظهر تلقائياً لأول 48 ساعة من إضافة المنتج — أوقفه لإخفائه الآن
            </span>
          </label>
        </div>

        {/* ======== STOCK (0018) ======== */}
        <div className="field">
          <label className="label" htmlFor="product-stock">
            عدد الحصص <span className="text-[var(--color-text-muted)]">(اختياري)</span>
          </label>
          <input
            id="product-stock"
            className="input"
            type="number"
            inputMode="numeric"
            min="0"
            step="1"
            maxLength={4}
            dir="ltr"
            value={stock}
            onChange={(e) => setStock(e.target.value)}
            placeholder="اتركه فارغاً = بدون حد"
          />
          <p className="mt-1 text-xs text-[var(--color-text-muted)]">
            فارغ = بلا حد. عند وصول العدد إلى صفر يظهر الصنف «غير متوفر» تلقائياً، ويُرجَع
            العدد عند إلغاء الطلب. المتاح للطلب أعلاه يبقى مفتاحك اليدوي.
          </p>
        </div>

        {/* ======== BUTTONS ======== */}
        <div className="flex gap-2">
          <Button type="submit" block disabled={loading}>
            {loading
              ? 'جاري الحفظ…'
              : editing
              ? 'حفظ التغييرات'
              : 'إضافة المنتج'}
          </Button>
          {editing && (
            <Button
              type="button"
              variant="danger"
              onClick={() => onRequestDelete(editing)}
            >
              <Trash2 className="h-4 w-4" />
              حذف
            </Button>
          )}
          <Button type="button" variant="secondary" onClick={onClose}>
            إلغاء
          </Button>
        </div>
      </form>
    </Modal>
  );
}
