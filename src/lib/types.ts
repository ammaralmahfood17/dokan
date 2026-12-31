/**
 * Dokan domain types — aligned with the exact product schema.
 * Money values use 3 decimal places (BHD).
 */

import type { OpeningHours } from './opening-hours';

export type Currency = 'BHD' | 'SAR' | 'KWD' | 'AED' | 'OMR' | 'QAR';

export type OrderType = 'dinein' | 'walkin' | 'drivethru';

export type OrderStatus =
  | 'pending'
  | 'preparing'
  | 'ready'
  | 'delivered'
  | 'cancelled';

/** Per-item cooking state on the KDS (item-level kanban). */
export type OrderItemStatus = 'pending' | 'preparing' | 'ready';

export type StaffRole = 'owner' | 'manager' | 'staff';

export interface Project {
  id: string;
  name: string;
  slug: string;
  currency: string;
  primary_color: string;
  logo_url: string | null;
  is_active: boolean;
  /** BenefitPay collection IBAN (ADR 0008). null = cash only. */
  iban?: string | null;
  /** Hour (Asia/Bahrain) the trading day rolls over: 0 = midnight. Set it after
   *  the last order so a shift that ends at 01:30 stays one report. */
  day_end_hour?: number;
  /** Phase 3 — how long a ready number stays on the public pickup board (minutes). */
  ready_ttl_minutes?: number;
  /** false = the menu is browsable but ordering/waiter/bill are refused (F1). */
  is_accepting_orders?: boolean;
  /** PROD-02a: opening hours (Asia/Bahrain). null/undefined = always open. */
  opening_hours?: OpeningHours | null;
  subscription_expires_at: string | null;
  deleted_at: string | null;
  /** Platform suspension (super-admin). Non-null = store + dashboard are cut;
   *  the merchant's own open/close switch is `is_active`. */
  suspended_at?: string | null;
  created_at: string;
  /** When the merchant reprinted the table QR sheets (owner decision 1). NULL = pending. */
  qr_reprinted_at: string | null;
  /** Phase 1: supplier identity printed on every invoice. All optional — a store
   *  with no VAT number prints an ordinary receipt (spec 60 AC 3). */
  legal_name_ar?: string | null;
  legal_name_en?: string | null;
  vat_number?: string | null;
  cr_number?: string | null;
  address_ar?: string | null;
  address_en?: string | null;
  receipt_footer_ar?: string | null;
  receipt_footer_en?: string | null;
  /** Standard VAT rate in percent. null = not VAT-registered. Prices are stored
   *  VAT-INCLUSIVE, so the invoice extracts the tax rather than adding it. */
  vat_rate?: number | null;
}

export interface Table {
  id: string;
  project_id: string;
  branch_id: string | null;
  number: number;
  slug: string;
  qrcode: string;
  is_active: boolean;
  /** Floor-plan placement (0..1000 grid). NULL = not placed yet. */
  pos_x?: number | null;
  pos_y?: number | null;
  seats?: number | null;
  zone?: string | null;
  created_at?: string;
}

export interface Category {
  id: string;
  project_id: string;
  name: string;
  name_en: string | null;
  sort_order: number;
  is_active?: boolean;
  created_at?: string;
}

export interface Product {
  id: string;
  project_id: string;
  category_id: string | null;
  name: string;
  name_en: string | null;
  description: string | null;
  price: number;
  image_url: string | null;
  is_available: boolean;
  /** NULL = untracked (unlimited). Otherwise portions left; 0 = sold out.
   *  Never merged into is_available — that switch belongs to the merchant. */
  stock: number | null;
  /** Daily portions (2026-12-16): counted per business day; `stock` is what
   *  is left TODAY. A daily product not counted today reads sold out. */
  daily_stock?: boolean;
  /** Business day the `stock` number belongs to (Asia/Bahrain). */
  stock_day?: string | null;
  sort_order: number;
  created_at?: string;
  /** «جديد» badge switch (owner decision 2026-12-05). Absent/true = show it for
   *  48h after creation; false = never show it, whatever the clock says. */
  show_new_badge?: boolean;
  /** Phase 2b — the kitchen station that cooks this dish. NULL = the default
   *  route (the first active station), or the single board when none exist. */
  kitchen_station_id?: string | null;
}

export type IngredientUnit = 'g' | 'ml' | 'each';

export interface Supplier {
  id: string;
  project_id: string;
  name: string;
  contact_name: string | null;
  email: string | null;
  phone: string | null;
  notes: string | null;
  created_at: string;
}

export interface Ingredient {
  id: string;
  project_id: string;
  name: string;
  unit: IngredientUnit;
  quantity_on_hand: number;
  reorder_point: number;
  supplier_id: string | null;
  supplier_sku: string | null;
  created_at: string;
}

export interface ProductIngredient {
  id: string;
  project_id: string;
  product_id: string;
  ingredient_id: string;
  quantity_per_product: number;
  created_at: string;
}

export type InventoryMovementType = 'receive' | 'adjustment' | 'consume' | 'restore';

export interface InventoryMovement {
  id: string;
  project_id: string;
  ingredient_id: string;
  order_id: string | null;
  movement_type: InventoryMovementType;
  quantity_delta: number;
  stock_after: number;
  unit: IngredientUnit;
  notes: string | null;
  actor_user_id: string | null;
  created_at: string;
}

/**
 * A product can carry MANY option groups («خيارات»), and each group holds its
 * own varieties («أنواع») with their own price. This replaced the flat,
 * single-level addon list on 2026-10-06 (owner decision: options only).
 *
 * min_select = 0 → optional; >= 1 → the customer must pick that many.
 * max_select = 1 → single choice (radios); higher → multi-select.
 */
export interface ProductOptionChoice {
  id: string;
  group_id: string;
  name: string;
  name_en: string | null;
  price: number;
  is_available: boolean;
  sort_order: number;
}

export interface ProductOptionGroup {
  id: string;
  product_id: string;
  name: string;
  name_en: string | null;
  min_select: number;
  max_select: number;
  sort_order: number;
  option_choices: ProductOptionChoice[];
}

/**
 * A product with its whole option tree attached — the shape the dashboard, the
 * public menu and the POS all read and render. Declared ONCE here: it used to be
 * re-declared identically in product-form-modal, menu-client, pos-client and
 * pos/page (architecture review 2026-10-13).
 */
export type ProductWithOptions = Product & { option_groups: ProductOptionGroup[] };

/**
 * Snapshot of the chosen varieties stored on an order line. The FIELD that
 * carries it keeps the name `addons` because it mirrors the `order_items.addons`
 * column (renaming the column would ripple through the cart, the KDS, the POS
 * and the offline queue for no behavioural gain) — but the concept is options.
 */
export interface OrderItemOption {
  id: string;
  name: string;
  price: number;
}

export interface Order {
  id: string;
  project_id: string;
  table_id: string | null;
  type: OrderType;
  status: OrderStatus;
  total_amount: number;
  order_number: number;
  notes: string | null;
  created_at: string;
  /** Live table session this order belongs to (NULL for takeaway/service rows). */
  session_id?: string | null;
  /** Set when staff collected the money; NULL = unpaid. */
  paid_at?: string | null;
  /** Device-scoped identity that groups one customer's orders at a shared table. */
  guest_id?: string | null;
  /** Optional human name the customer enters, shown to staff on the ticket. */
  guest_label?: string | null;
  /** M10 (audit 2026-11-30): how a POS sale was collected — cash | benefitpay. */
  payment_method?: string | null;
  /** PROD-02b: car pickup fields. NULL on every table/POS order. */
  guest_phone?: string | null;
  car_plate?: string | null;
  car_description?: string | null;
  payment_preference?: string | null;
  /** PROD-02b: when the customer tapped «وصلت» (set once, idempotent). */
  arrived_at?: string | null;
  /** PROD-04: when the customer said «أرسلت التحويل» — a claim, not a payment. */
  payment_claimed_at?: string | null;
}

/** One occupancy of a table — the source of truth for «مشغولة». */
export interface TableSession {
  id: string;
  project_id: string;
  table_id: string;
  opened_at: string;
  opened_by: string | null;
  closed_at: string | null;
  closed_by: string | null;
  close_reason: string | null;
  closed_automatically: boolean;
  bill_requested_at: string | null;
}

/** One row of `table_board()` — a table plus its live session totals. */
export interface TableBoardRow {
  table_id: string;
  number: number;
  slug: string;
  zone: string | null;
  seats: number | null;
  is_active: boolean;
  session_id: string | null;
  opened_at: string | null;
  bill_requested_at: string | null;
  orders_count: number;
  active_orders: number;
  total_amount: number;
  paid_amount: number;
  unpaid_amount: number;
  /** Last closed session, for the «أُغلق آليًا» marker. */
  last_closed_at: string | null;
  last_closed_automatically: boolean | null;
}

export interface OrderItem {
  id: string;
  order_id: string;
  product_id: string | null;
  product_name: string;
  quantity: number;
  unit_price: number;
  addons: OrderItemOption[];
  notes: string | null;
  /** KDS cooking state — derived order status syncs automatically. */
  status?: OrderItemStatus;
}

export interface StaffMember {
  id: string;
  project_id: string;
  user_id: string;
  role: StaffRole;
  created_at?: string;
}

/** Public order API request body */
export interface PublicOrderItemInput {
  productId: string;
  quantity: number;
  optionIds?: string[];
  notes?: string;
}



/** Cart line used on the public menu */
export interface CartLine {
  key: string;
  productId: string;
  productName: string;
  unitPrice: number;
  quantity: number;
  addons: OrderItemOption[];
  notes: string;
}

/** One line of a past order, as the customer's device sees it in «طلباتي». */
export interface MyOrderItem {
  product_id: string | null;
  product_name: string;
  quantity: number;
  notes: string | null;
  addons: OrderItemOption[] | null;
}

/** A past order for this device — no guest label, no table, no payment data. */
export interface MyOrder {
  id: string;
  order_number: number;
  status: OrderStatus;
  total_amount: number;
  created_at: string;
  order_items: MyOrderItem[];
}

/** Dashboard onboarding checklist item */
export interface ChecklistItem {
  id: string;
  label: string;
  done: boolean;
  href: string;
}

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  pending: 'قيد الانتظار',
  preparing: 'قيد التحضير',
  ready: 'جاهز',
  delivered: 'تم التسليم',
  cancelled: 'ملغى',
};

export const ORDER_TYPE_LABELS: Record<OrderType, string> = {
  dinein: 'طاولة',
  walkin: 'سفري',
  drivethru: 'سيارة',
};

export const CURRENCIES: { value: Currency; label: string }[] = [
  { value: 'BHD', label: 'دينار بحريني (BHD)' },
  { value: 'SAR', label: 'ريال سعودي (SAR)' },
  { value: 'KWD', label: 'دينار كويتي (KWD)' },
  { value: 'AED', label: 'درهم إماراتي (AED)' },
  { value: 'OMR', label: 'ريال عُماني (OMR)' },
  { value: 'QAR', label: 'ريال قطري (QAR)' },
];

export const DEFAULT_PRIMARY_COLOR = '#B4234A';
