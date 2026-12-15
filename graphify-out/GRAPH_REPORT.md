# Graph Report - dokan  (2026-12-14)

## Corpus Check
- cluster-only mode — file stats not available

## Summary
- 2855 nodes · 7413 edges · 199 communities (117 shown, 82 thin omitted)
- Extraction: 99% EXTRACTED · 1% INFERRED · 0% AMBIGUOUS · INFERRED: 53 edges (avg confidence: 0.77)
- Token cost: 8,229 input · 2,391 output

## Graph Freshness
- Built from commit: `949b61d0`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- Project and Audit Schema
- Order Session Management
- Kitchen Display Client
- Public Menu and Boards
- Next.js Routing and Config
- Inventory and Status Logic
- Project Administration API
- Subscription and Auth Logic
- Order Flow Testing
- Table and Floor Management
- UI Components and Errors
- Auth and Health API
- Customer Menu and Cart
- Kitchen and Loyalty Pages
- Inventory and Recipe Management
- Performance and Accessibility Scripts
- Product and Settings Management
- User Authentication UI
- Point of Sale Client
- Product and Station Management
- Customer Loyalty Program
- Order Notifications and API
- Dashboard and Sales Analytics
- Order Status Tracking
- Menu and Product UI
- Refunds and Invoicing
- Monitoring and Instrumentation
- Development Dependencies
- QR Code Table Management
- Page Loading States
- Kitchen Order Management
- Super Admin Analytics
- POS Payment Processing
- Currency and Rounding Logic
- Kitchen Ticket Database
- CI/CD Workflow Configuration
- Order History and Filtering
- Dashboard Widgets and Cart
- Database Maintenance and Counters
- Order Integrity and Addons
- Development and Audit Scripts
- Analytics Client and KPIs
- Product Categories and Options
- Order Management UI
- POS Offline Queue
- Onboarding and Design Preview
- Application Sidebar Navigation
- E2E Environment Targets
- Smoke Testing and Cleanup
- Core Library Dependencies
- Realtime Order Monitoring
- POS API and Types
- Content Security Policy
- TypeScript Configuration
- Responsive Layout Testing
- Environment Variable Validation
- Subscription Management UI
- Kitchen Operations Testing
- User Signup and Turnstile
- Project Setup and Templates
- Auth Impersonation Cookies
- Service Worker Logic
- Marketing Landing Page
- Payment Database Schema
- Unit Testing Utilities
- Checkout and Cart UI
- Toast Notification System
- API Resilience Testing
- Global Layout and PWA
- Build and Performance Audits
- Design System Linting
- RTL and CSS Linting
- Environment Configuration Keys
- Service Worker Security Tests
- Dashboard Layout and State
- Customer Waitlist Management
- Quality Assurance Workflows
- POS Payment Methods
- Design Token Validation
- Customer Journey Testing
- CI Workflow and Security
- Documentation Consistency Check
- Legal and Privacy Pages
- PWA Registration and Events
- Brand Asset Generation
- Bundle Size Budgeting
- Feature-Specific Error Pages
- Error Categorization and Logging
- Order Receipt Generation
- Menu Data Import
- Accessibility Testing
- Multi-Role Feature Audit
- GitHub Action Steps
- Product Component Rendering
- API Route Validation
- CI Artifact Caching
- Build Tooling Dependencies
- Security Access Audits
- Core Web Vitals
- Product Stock Management
- Rate Limiting
- Order Idempotency Tests
- Product Stock Tests
- ESLint Configuration
- Subscription Route Tests
- Guest Push Subscriptions
- Vercel Deployment Config
- GitHub Action Triggers
- CI Job Configuration
- Order Amount Validation
- Accessibility Linting
- Migration Approval Check
- Migration Naming Check
- Route Rendering Check
- Smoke Test Script
- Lighthouse CI Job
- Responsive Design CI
- Webkit Browser CI
- Workflow Schedule Config
- POS Page Components
- Login Layout
- Reset Password Layout
- Pull to Refresh Logic
- Race Condition Tests
- Inventory Movement Tests
- Brand Icon Build
- Database Connection Script
- Onboarding Layout
- Update Password Layout
- Auth Signup Provisioning
- Z-Report Error Handling
- Product Upsert Logic
- Lighthouse Configuration
- PostCSS Configuration
- Order Split Behavior

## God Nodes (most connected - your core abstractions)
1. `next` - 128 edges
2. `public.orders` - 106 edges
3. `createClient()` - 87 edges
4. `react` - 83 edges
5. `public.projects` - 75 edges
6. `lucide-react` - 73 edges
7. `createClient()` - 72 edges
8. `Button` - 68 edges
9. `vitest` - 68 edges
10. `createAdminClient()` - 63 edges

## Surprising Connections (you probably didn't know these)
- `beforeBreadcrumb()` --calls--> `scrubSentryBreadcrumb()`  [EXTRACTED]
  sentry.edge.config.ts → src/lib/sentry-scrub.ts
- `beforeSend()` --calls--> `scrubSentryEvent()`  [EXTRACTED]
  sentry.edge.config.ts → src/lib/sentry-scrub.ts
- `beforeBreadcrumb()` --calls--> `scrubSentryBreadcrumb()`  [EXTRACTED]
  sentry.server.config.ts → src/lib/sentry-scrub.ts
- `beforeSend()` --calls--> `scrubSentryEvent()`  [EXTRACTED]
  sentry.server.config.ts → src/lib/sentry-scrub.ts
- `copyBill()` --calls--> `formatMoney()`  [EXTRACTED]
  src/components/dashboard/table-session-drawer.tsx → src/lib/money.ts

## Import Cycles
- None detected.

## Communities (199 total, 82 thin omitted)

### Community 0 - "Project and Audit Schema"
Cohesion: 0.03
Nodes (90): idx_order_audit_order, idx_order_audit_project_created, idx_orders_created, idx_orders_project, idx_orders_project_created, idx_orders_project_number, idx_orders_project_number_unique, idx_orders_project_status (+82 more)

### Community 1 - "Order Session Management"
Cohesion: 0.05
Nodes (45): public.orders, orders_attach_session_trg, orders_session, orders_session_table_match_trg, orders_session_unpaid, public.auto_close_stale_sessions(), public.close_table_session(), public.collect_table_session() (+37 more)

### Community 2 - "Kitchen Display Client"
Cohesion: 0.05
Nodes (47): KitchenClient(), KitchenTicket(), KitchenTicketData, KitchenTicketLine, OVERDUE_MIN_PENDING, OVERDUE_MIN_PREPARING, Station, useKitchenActions() (+39 more)

### Community 3 - "Public Menu and Boards"
Cohesion: 0.07
Nodes (47): dynamic, generateMetadata(), StatusBoardPage(), Board, StatusBoard(), dynamic, generateMetadata(), getMenuTable() (+39 more)

### Community 4 - "Next.js Routing and Config"
Cohesion: 0.05
Nodes (27): nextConfig, securityHeaders, next, GET(), Handler, junk, POST(), POST() (+19 more)

### Community 5 - "Inventory and Status Logic"
Cohesion: 0.08
Nodes (35): public.advance_order_status(), public.order_audit_logs, public.order_items, public.products, public.advance_order_status(), public.advance_order_status(), public.advance_order_status(), ingredients_project_id_name_idx (+27 more)

### Community 6 - "Project Administration API"
Cohesion: 0.09
Nodes (37): @sentry/nextjs, POST, POST, POST, POST, POST, POST, clearSupportCookies() (+29 more)

### Community 7 - "Subscription and Auth Logic"
Cohesion: 0.06
Nodes (34): public.create_order_transactional(), public.is_project_publicly_available(), public.sync_business_subscription_status(), public.onboard_project_transactional(), public.renew_subscription(), idx_subscription_payments_project, public.record_payment_and_renew(), public.subscription_payments (+26 more)

### Community 8 - "Order Flow Testing"
Cohesion: 0.11
Nodes (36): email, cancelOrder(), email, email, admin, anonKey(), cleanupTestUser(), createTestUser() (+28 more)

### Community 9 - "Table and Floor Management"
Cohesion: 0.06
Nodes (41): TableRow, ADR-0008, CollectMethod, CollectMethodDialog(), autoPositions(), CHIP_STYLE, clamp(), FloorPlan() (+33 more)

### Community 10 - "UI Components and Errors"
Cohesion: 0.10
Nodes (28): lucide-react, react, sonner, FormAddon, CollectTarget, DAY, StationRow, QUICK_REASONS (+20 more)

### Community 11 - "Auth and Health API"
Cohesion: 0.11
Nodes (36): POST(), POST(), Check, dynamic, GET(), timed(), PATCH(), Moved (+28 more)

### Community 12 - "Customer Menu and Cart"
Cohesion: 0.09
Nodes (45): toggleOption(), CartSheet, MenuClient(), applyOrderSuccess(), callService(), confirmAdd(), placeOrder(), pollServiceRequest() (+37 more)

### Community 13 - "Kitchen and Loyalty Pages"
Cohesion: 0.07
Nodes (35): KitchenPage(), KIND_LABEL, LoyaltyClient(), LoyaltyEventRow, dynamic, LoyaltyPage(), dynamic, UnpaidPage() (+27 more)

### Community 14 - "Inventory and Recipe Management"
Cohesion: 0.10
Nodes (38): InventoryClient(), ProductOption, Tab, dynamic, InventoryPage(), IngredientsTab(), MovementsHistoryTab(), ProductOption (+30 more)

### Community 15 - "Performance and Accessibility Scripts"
Cohesion: 0.05
Nodes (29): envFile, have, NEEDED, result, biggest, offenders, walk(), documented (+21 more)

### Community 16 - "Product and Settings Management"
Cohesion: 0.07
Nodes (34): ProductsPage(), SettingsPage(), expiryFmt, FieldErrors, hourLabel(), saveRoundingPolicy(), SettingsClient(), onSubmit() (+26 more)

### Community 17 - "User Authentication UI"
Cohesion: 0.09
Nodes (28): loadClient(), LoginForm(), onSubmit(), LoginPage(), RegisteredNotice(), RegisterPage(), RegisterForm(), ResetPasswordPage() (+20 more)

### Community 18 - "Point of Sale Client"
Cohesion: 0.11
Nodes (35): PosAddonPicker, PosClient(), addLine(), capToStock(), confirmOptions(), openProduct(), setQty(), updateQty() (+27 more)

### Community 19 - "Product and Station Management"
Cohesion: 0.09
Nodes (37): ProductsClient(), deleteProduct(), toggleAvailability(), UpdatePasswordPage(), onSubmit(), StationsDialog(), add(), remove() (+29 more)

### Community 20 - "Customer Loyalty Program"
Cohesion: 0.11
Nodes (32): customers_project_idx, loyalty_events_actor_idx, loyalty_events_customer_idx, loyalty_events_order_idx, loyalty_events_project_idx, public.customers, public.loyalty_add_stamp(), public.loyalty_events (+24 more)

### Community 21 - "Order Notifications and API"
Cohesion: 0.11
Nodes (29): POST(), POST(), POST(), POST(), POST(), tooLargeBody(), requireTableToken(), allDevicesDeadReports (+21 more)

### Community 22 - "Dashboard and Sales Analytics"
Cohesion: 0.11
Nodes (30): DashboardPage(), ChecklistItem, ChecklistSection(), HourlySalesChart(), WeeklySalesChart(), ChecklistProgress(), BAHRAIN_OFFSET_MS, bahrainDayKey() (+22 more)

### Community 23 - "Order Status Tracking"
Cohesion: 0.12
Nodes (31): Banner, OrderStatusClient(), PHASE_LABEL, StatusPayload, STEPS, OrderStatus, OrderSuccessState(), enablePush() (+23 more)

### Community 24 - "Menu and Product UI"
Cohesion: 0.12
Nodes (21): MenuHeader(), MenuProductRowBase(), ProductPickerSheet(), Sheet(), PosAddonPicker(), langOfText(), isNewProduct(), NEW_BADGE_WINDOW_MS (+13 more)

### Community 25 - "Refunds and Invoicing"
Cohesion: 0.10
Nodes (25): public.cancel_and_refund_order(), public.refunds, refunds_actor_idx, refunds_one_per_order, refunds_project_created, public.cancel_and_refund_order(), invoices_number_uq, invoices_order_uq (+17 more)

### Community 26 - "Monitoring and Instrumentation"
Cohesion: 0.12
Nodes (21): beforeBreadcrumb(), beforeSend(), beforeBreadcrumb(), beforeSend(), beforeBreadcrumb(), beforeSend(), onRouterTransitionStart(), register() (+13 more)

### Community 27 - "Development Dependencies"
Cohesion: 0.08
Nodes (31): devDependencies, @axe-core/playwright@^4.13.0, @lhci/cli@^0.15.1, @playwright/test@^1.62.1, tailwindcss@^4.0.9, @tailwindcss/postcss@^4.0.9, @types/node@^22.5.0, @types/qrcode@^1.5.5 (+23 more)

### Community 28 - "QR Code Table Management"
Cohesion: 0.13
Nodes (21): RFC-4122, qrcode, stateTone(), TablesClient(), createTable(), openCreateModal(), printAllQrs(), retireTable() (+13 more)

### Community 29 - "Page Loading States"
Cohesion: 0.14
Nodes (14): Loading(), Loading(), DashboardLoading(), Loading(), Loading(), Loading(), Loading(), Loading() (+6 more)

### Community 30 - "Kitchen Order Management"
Cohesion: 0.12
Nodes (20): formatOrderDateTime(), formatOrderTime(), OrderCard(), orderItemCount(), OrderDetailSheet(), BAHRAIN_TZ, STATUS_STEPS, ProjectContext (+12 more)

### Community 31 - "Super Admin Analytics"
Cohesion: 0.09
Nodes (21): bahrainDayFmt, bahrainDayKey(), bahrainDaysBack(), dynamic, lastActiveFmt, numFmt, ProjectRow, SuperAdminAnalyticsPage() (+13 more)

### Community 32 - "POS Payment Processing"
Cohesion: 0.13
Nodes (19): PosPaymentSheet(), buildPickedLine(), buildQuickLine(), cartTotal(), lineKey(), reorderLines(), FormGroupInput, messageForRpcError() (+11 more)

### Community 33 - "Currency and Rounding Logic"
Cohesion: 0.14
Nodes (23): classifyPayment(), FILS_PER_BHD, fromFils(), paidTolerance(), PaymentVerdict, roundAwayFromZero(), RoundingInput, RoundingMode (+15 more)

### Community 34 - "Kitchen Ticket Database"
Cohesion: 0.16
Nodes (19): kitchen_ticket_items_live_line_uq, kitchen_ticket_items_order_item_idx, kitchen_ticket_items_project_idx, kitchen_ticket_items_ticket_idx, kitchen_tickets_board_idx, orders_close_tickets_trg, public.bump_kitchen_ticket_item(), public.close_tickets_on_order_cancel() (+11 more)

### Community 35 - "CI/CD Workflow Configuration"
Cohesion: 0.10
Nodes (26): name, runs-on, steps, timeout-minutes, name, runs-on, steps, timeout-minutes (+18 more)

### Community 36 - "Order History and Filtering"
Cohesion: 0.19
Nodes (17): OrdersPage(), OrderRow, useOrdersFeed(), bahrainDayStart(), dateKeyFmt, dayRange(), FilterableOrder, filterOrders() (+9 more)

### Community 37 - "Dashboard Widgets and Cart"
Cohesion: 0.19
Nodes (16): KpiCards(), RecentOrdersTable(), TopProducts(), CartSheet(), MenuCartBar(), CartLineItem(), StatusBadge(), Money() (+8 more)

### Community 38 - "Database Maintenance and Counters"
Cohesion: 0.10
Nodes (18): public.daily_order_counters, public.next_order_number(), public.next_order_number(), public.purge_daily_order_counters(), public.purge_impersonation_sessions(), public.purge_order_audit_logs(), public.purge_super_admin_audit_log(), public.next_order_number() (+10 more)

### Community 39 - "Order Integrity and Addons"
Cohesion: 0.12
Nodes (10): idx_addons_product, idx_product_addons_product_available, public.product_addons, public.create_order_transactional(), orders_client_request_id_uniq, public.create_order_transactional(), idx_orders_project_number_unique, public.create_order_transactional() (+2 more)

### Community 40 - "Development and Audit Scripts"
Cohesion: 0.09
Nodes (23): scripts, a11y, build, check:design, check:rtl, db:types, dev, env:check (+15 more)

### Community 41 - "Analytics Client and KPIs"
Cohesion: 0.13
Nodes (17): AnalyticsClient(), DeltaBadge(), KpiCard(), pctChange(), RANGES, AnalyticsData, AnalyticsPage(), arWeekdayFmt (+9 more)

### Community 42 - "Product Categories and Options"
Cohesion: 0.17
Nodes (12): idx_categories_project, idx_categories_project_sort, public.categories, idx_option_choices_group, idx_option_choices_group_available, idx_option_groups_product, public.create_order_transactional(), public.option_choices (+4 more)

### Community 43 - "Order Management UI"
Cohesion: 0.19
Nodes (13): OrdersClient(), OrdersFilterChips(), OrdersToolbar(), MenuProductArea(), Card(), StatCard(), DateField(), formatDateDisplay() (+5 more)

### Community 44 - "POS Offline Queue"
Cohesion: 0.15
Nodes (16): submit(), classifyFailure(), enqueuePosOrder(), listPosQueue(), openDb(), pendingPosCount(), PosQueueItem, PosQueuePayload (+8 more)

### Community 45 - "Onboarding and Design Preview"
Cohesion: 0.21
Nodes (14): OnboardingPage(), StorePreviewHeader(), channelLuminance(), clamp255(), compositeOver(), contrastRatio(), hslToHex(), LegibleFill (+6 more)

### Community 46 - "Application Sidebar Navigation"
Cohesion: 0.14
Nodes (16): handleLogout(), AppSidebar(), allowed(), isActive(), logout(), navList(), navRow(), NAV_BAR (+8 more)

### Community 47 - "E2E Environment Targets"
Cohesion: 0.17
Nodes (9): assertWritableDatabase(), FALLBACK_BASE_URL, hostOf(), IS_PROD_TARGET, isLocalDatabase(), resolveBaseUrl(), @playwright/test, ENV_KEYS (+1 more)

### Community 48 - "Smoke Testing and Cleanup"
Cohesion: 0.11
Nodes (14): admin, countFor(), countOptions(), email, main(), TABLES, badResponses, consoleErrors (+6 more)

### Community 49 - "Core Library Dependencies"
Cohesion: 0.10
Nodes (20): dependencies, clsx@^2.1.1, lucide-react@^0.462.0, next@16.4.6, qrcode@^1.5.4, react@^19.0.0, react-dom@^19.0.0, @sentry/nextjs@10.78.0 (+12 more)

### Community 50 - "Realtime Order Monitoring"
Cohesion: 0.14
Nodes (16): Args, Check, checks, log(), main(), parseArgs(), record(), sleep() (+8 more)

### Community 51 - "POS API and Types"
Cohesion: 0.13
Nodes (16): POST(), CompositeTypes, Constants, Database, DatabaseWithoutInternals, DefaultSchema, Enums, Tables (+8 more)

### Community 52 - "Content Security Policy"
Cohesion: 0.20
Nodes (15): assemble(), buildCsp(), buildStaticCsp(), CspOptions, DYNAMIC_EXACT, DYNAMIC_PREFIXES, isNoncePath(), siteIsHttps() (+7 more)

### Community 53 - "TypeScript Configuration"
Cohesion: 0.11
Nodes (18): compilerOptions, allowJs, esModuleInterop, incremental, isolatedModules, jsx, lib, module (+10 more)

### Community 54 - "Responsive Layout Testing"
Cohesion: 0.14
Nodes (14): Cookie, cookies, email, gotoWithRetry(), openAuthed(), ROUTES, sweepStaleFixtures(), VIEWPORTS (+6 more)

### Community 55 - "Environment Variable Validation"
Cohesion: 0.11
Nodes (16): complainedAboutTurnstile, dev, env, env2, env3, envImplicit, envPaused, implicit (+8 more)

### Community 56 - "Subscription Management UI"
Cohesion: 0.16
Nodes (12): dateFmt, daysLeft(), dynamic, EmailCache, ownerEmails(), ProjectRow, statusBadge(), SuperAdminSubscriptionsPage() (+4 more)

### Community 57 - "Kitchen Operations Testing"
Cohesion: 0.14
Nodes (11): AuthCookie, authCookies, columnLacks(), dbOrder(), dbState(), email, expectInStage(), OrderSnapshot (+3 more)

### Community 58 - "User Signup and Turnstile"
Cohesion: 0.20
Nodes (12): POST(), json(), post(), provision, resend, VALID, isProduction(), turnstileConfigured() (+4 more)

### Community 59 - "Project Setup and Templates"
Cohesion: 0.20
Nodes (13): POST(), VALID_CURRENCIES, isMenuTemplateId(), MENU_TEMPLATE_IDS, MENU_TEMPLATES, MenuTemplate, MenuTemplateId, PRICE_FACTOR (+5 more)

### Community 60 - "Auth Impersonation Cookies"
Cohesion: 0.23
Nodes (11): AUTH_COOKIE_CHUNK_SIZE, authCookieNames(), clearAuthCookies(), CookieJar, cookieOptions(), encodeAuthCookie(), MAX_AUTH_COOKIE_CHUNKS, supabaseProjectRef() (+3 more)

### Community 61 - "Service Worker Logic"
Cohesion: 0.25
Nodes (13): cacheFirst(), deletePendingOrder(), networkFirst(), notifyCustomer(), notifyWindowClients(), OFFLINE_FALLBACK(), openPendingDb(), readJsonResponse() (+5 more)

### Community 62 - "Marketing Landing Page"
Cohesion: 0.17
Nodes (11): COPYRIGHT_YEAR, dynamic, FAQ, FEATURES, LandingPage(), PLAN_ITEMS, STEPS, DokanMark() (+3 more)

### Community 63 - "Payment Database Schema"
Cohesion: 0.19
Nodes (11): cash_rounding_profiles_one_active, order_payments_created_by_idx, order_payments_order_idx, order_payments_project_created_idx, order_payments_project_method_idx, orders_id_project_uq, public.cash_rounding_profiles, public.mark_order_paid() (+3 more)

### Community 64 - "Unit Testing Utilities"
Cohesion: 0.14
Nodes (9): vitest, CSS, LAYOUT, eq, from, maybeSingle, projectRow, rpc (+1 more)

### Community 65 - "Checkout and Cart UI"
Cohesion: 0.30
Nodes (9): CartPanel(), ORDER_TYPE_OPTIONS, CheckoutButton(), Badge(), STATUS_TONE, Segmented(), Switch(), cn() (+1 more)

### Community 66 - "Toast Notification System"
Cohesion: 0.21
Nodes (12): dismiss(), emit(), EMPTY, Item, Kind, LightToaster(), listeners, push() (+4 more)

### Community 67 - "API Resilience Testing"
Cohesion: 0.19
Nodes (9): countPublicOrderCall(), expectErrorBody(), expectNoLeak(), hex32(), JSON_CT, LEAK_MARKERS, REQUIRED_HEADERS, Seeded (+1 more)

### Community 68 - "Global Layout and PWA"
Cohesion: 0.21
Nodes (8): metadata, RootLayout(), SPLASH_SCREENS, viewport, APP_ROUTE_PREFIXES, BeforeInstallPromptEvent, InstallPrompt(), WebVitals()

### Community 69 - "Build and Performance Audits"
Cohesion: 0.15
Nodes (7): files, offenders, files, offenders, out, ROUTES, RUNS

### Community 70 - "Design System Linting"
Cohesion: 0.17
Nodes (9): docFiles, files, HEX_ALLOW, isTest(), LABEL_SYNONYMS, RADIUS_SCALE, rules, walk() (+1 more)

### Community 71 - "RTL and CSS Linting"
Cohesion: 0.20
Nodes (9): text(), ALLOWLIST, base, CLASS_RULES, CSS_RULES, isCommentLine(), offenders, selfTest() (+1 more)

### Community 72 - "Environment Configuration Keys"
Cohesion: 0.17
Nodes (12): ANON_KEY, CHROME_PATH, E2E_ALLOW_PROD, E2E_BASE_URL, E2E_FONT_PATHS, LH_BASE_URL, LH_RUNS, PW_CHANNEL (+4 more)

### Community 73 - "Service Worker Security Tests"
Cohesion: 0.18
Nodes (5): FetchEvent, loadFetchHandler(), loadServiceWorker(), SyncEvent, WorkerEvent

### Community 74 - "Dashboard Layout and State"
Cohesion: 0.29
Nodes (7): DashboardLayout(), dynamic, ImpersonationBanner(), OfflineBanner(), subscribe(), useOnline(), getImpersonationById()

### Community 75 - "Customer Waitlist Management"
Cohesion: 0.33
Nodes (9): public.waitlist_advance(), public.waitlist_entries, public.waitlist_join(), public.waitlist_leave(), public.waitlist_status(), waitlist_closed_by_idx, waitlist_one_active_per_phone, waitlist_project_phone_idx (+1 more)

### Community 76 - "Quality Assurance Workflows"
Cohesion: 0.20
Nodes (7): jobs, name, permissions, contents, PATHS, BUDGETS, measured

### Community 77 - "POS Payment Methods"
Cohesion: 0.24
Nodes (9): METHOD_ICONS, METHODS, Mode, QUICK_TENDERS, SplitRow, PAYMENT_METHOD_LABELS, PaymentMethod, PaymentTender (+1 more)

### Community 78 - "Design Token Validation"
Cohesion: 0.24
Nodes (8): channel(), css, luminance(), PAIRS, ratio(), resolveColor(), statusChip, token()

### Community 79 - "Customer Journey Testing"
Cohesion: 0.27
Nodes (7): cartTotal(), email, expectedTotal(), optionUnit(), OrderRow, parseMoney(), totalOf()

### Community 80 - "CI Workflow and Security"
Cohesion: 0.20
Nodes (7): concurrency, cancel-in-progress, group, name, files, helperCode, offenders

### Community 81 - "Documentation Consistency Check"
Cohesion: 0.20
Nodes (9): declared, declaredMatch, doc, files, listed, missing, onDisk, problems (+1 more)

### Community 82 - "Legal and Privacy Pages"
Cohesion: 0.29
Nodes (7): dynamic, metadata, PrivacyPage(), dynamic, metadata, TermsPage(), LegalPage()

### Community 83 - "PWA Registration and Events"
Cohesion: 0.33
Nodes (6): ServiceWorkerRegister(), UpdateBanner(), isPendingOrderSyncMessage(), PENDING_ORDER_EVENT, PendingOrderSyncMessage, SubmittedOrder

### Community 84 - "Brand Asset Generation"
Cohesion: 0.22
Nodes (6): FONT_CSS, markBlack, markWhite, og, SPLASH, splashJobs

### Community 85 - "Bundle Size Budgeting"
Cohesion: 0.22
Nodes (8): biggest, css, files, js, problems, totalCss, totalJs, walk()

### Community 87 - "Error Categorization and Logging"
Cohesion: 0.39
Nodes (6): DashboardError(), ErrorIcon(), categorizeError(), ErrorCategory, ErrorDetails, persistErrorLog()

### Community 88 - "Order Receipt Generation"
Cohesion: 0.31
Nodes (7): dynamic, METHOD_LABELS, money(), Payload, ReceiptPage(), TITLES, PrintButton()

### Community 89 - "Menu Data Import"
Cohesion: 0.36
Nodes (7): cleanName(), normalizeDigits(), ParsedMenuItem, ParseError, parseMenuText(), ParseResult, toPrice()

### Community 90 - "Accessibility Testing"
Cohesion: 0.25
Nodes (6): analyze(), AUTHED_ROUTES, email, PUBLIC_ROUTES, signIn(), VIEWPORTS

### Community 91 - "Multi-Role Feature Audit"
Cohesion: 0.29
Nodes (6): asOwner(), OWNER_COOKIES(), ownerEmail, SA_COOKIES(), saEmail, strangerEmail

### Community 92 - "GitHub Action Steps"
Cohesion: 0.54
Nodes (8): steps, steps, steps, if, name, run, uses, steps

### Community 93 - "Product Component Rendering"
Cohesion: 0.25
Nodes (4): renderProduct(), MenuProduct, MenuProductRow, baseProps

### Community 94 - "API Route Validation"
Cohesion: 0.32
Nodes (7): API_DIR, callSites(), DYNAMIC_CALL_SITES, ROOT, routesOnDisk(), SRC_DIR, walk()

### Community 95 - "CI Artifact Caching"
Cohesion: 0.29
Nodes (7): with, cache, if-no-files-found, name, node-version, path, retention-days

### Community 96 - "Build Tooling Dependencies"
Cohesion: 0.29
Nodes (7): postcss, overrides, fast-uri, js-yaml, nanoid, next, sharp

### Community 97 - "Security Access Audits"
Cohesion: 0.29
Nodes (5): ALLOW, files, serviceRole, stale, undocumented

### Community 98 - "Core Web Vitals"
Cohesion: 0.33
Nodes (5): breaches, budget(), days, judged, url

### Community 99 - "Product Stock Management"
Cohesion: 0.57
Nodes (5): LOW_STOCK_THRESHOLD, lowStockLabel(), maxOrderableQty(), remainingStock(), StockedProduct

### Community 100 - "Rate Limiting"
Cohesion: 0.43
Nodes (4): public.rate_limit_check(), public.rate_limits, public.rate_limit_check(), public.rate_limit_check()

### Community 103 - "ESLint Configuration"
Cohesion: 0.33
Nodes (4): eslint@^9.0.0, eslint-config-next@16.4.6, eslint, eslint-config-next

### Community 105 - "Guest Push Subscriptions"
Cohesion: 0.47
Nodes (4): guest_push_expiry, guest_push_order, public.guest_push_subscriptions, guest_push_project

### Community 106 - "Vercel Deployment Config"
Cohesion: 0.33
Nodes (5): buildCommand, framework, installCommand, outputDirectory, regions

### Community 107 - "GitHub Action Triggers"
Cohesion: 0.40
Nodes (5): on, pull_request, push, branches, branches

### Community 108 - "CI Job Configuration"
Cohesion: 0.40
Nodes (5): if, name, runs-on, timeout-minutes, authed-matrix

### Community 110 - "Accessibility Linting"
Cohesion: 0.50
Nodes (3): check(), offenders, walk()

### Community 111 - "Migration Approval Check"
Cohesion: 0.40
Nodes (4): files, listed, pendingNames, problems

### Community 112 - "Migration Naming Check"
Cohesion: 0.40
Nodes (4): files, LEGACY, presentLegacy, problems

### Community 113 - "Route Rendering Check"
Cohesion: 0.40
Nodes (4): ALLOWED_STATIC, dynamicOffenders, manifest, staticOffenders

### Community 114 - "Smoke Test Script"
Cohesion: 0.70
Nodes (4): fail(), pass(), smoke-test.sh script, skip()

### Community 115 - "Lighthouse CI Job"
Cohesion: 0.50
Nodes (4): lighthouse, name, runs-on, timeout-minutes

### Community 116 - "Responsive Design CI"
Cohesion: 0.50
Nodes (4): responsive, name, runs-on, timeout-minutes

### Community 117 - "Webkit Browser CI"
Cohesion: 0.50
Nodes (4): webkit, name, runs-on, timeout-minutes

### Community 118 - "Workflow Schedule Config"
Cohesion: 0.50
Nodes (4): on, schedule, workflow_dispatch, cron

### Community 119 - "POS Page Components"
Cohesion: 0.83
Nodes (3): PosClient, PosLoader(), PosPage()

### Community 123 - "Race Condition Tests"
Cohesion: 0.50
Nodes (3): race_a, race_b, race_env

### Community 124 - "Inventory Movement Tests"
Cohesion: 0.50
Nodes (3): inventory_test_movement_count, inventory_test_order, inventory_test_replay

## Knowledge Gaps
- **8 isolated node(s):** `PGCONNECT_TIMEOUT`, `ADR-0008`, `ADR-0008`, `RFC-4122`, `ADR-0008` (+3 more)
  These have ≤1 connection - possible missing edges. (Counts symbols only; 956 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **82 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `vitest` connect `Unit Testing Utilities` to `Kitchen Display Client`, `Public Menu and Boards`, `Next.js Routing and Config`, `Project Administration API`, `Table and Floor Management`, `Auth and Health API`, `Customer Menu and Cart`, `Kitchen and Loyalty Pages`, `Inventory and Recipe Management`, `Performance and Accessibility Scripts`, `Product and Settings Management`, `User Authentication UI`, `Point of Sale Client`, `Dashboard and Sales Analytics`, `Order Status Tracking`, `Menu and Product UI`, `Monitoring and Instrumentation`, `Development Dependencies`, `QR Code Table Management`, `POS Payment Processing`, `Currency and Rounding Logic`, `Order History and Filtering`, `POS Offline Queue`, `Onboarding and Design Preview`, `E2E Environment Targets`, `Content Security Policy`, `User Signup and Turnstile`, `Project Setup and Templates`, `Auth Impersonation Cookies`, `Toast Notification System`, `Service Worker Security Tests`, `Design Token Validation`, `PWA Registration and Events`, `Menu Data Import`, `Product Component Rendering`, `API Route Validation`, `Product Stock Management`, `Subscription Route Tests`?**
  _High betweenness centrality (0.151) - this node is a cross-community bridge._
- **What connects `PGCONNECT_TIMEOUT`, `ADR-0008`, `ADR-0008` to the rest of the system?**
  _8 weakly-connected nodes found - possible missing edges._
- **Should `Project and Audit Schema` be split into smaller, more focused modules?**
  _Cohesion score 0.03252710592160134 - nodes in this community are weakly interconnected._
- **Why does `next` connect `Next.js Routing and Config` to `Kitchen Display Client`, `Public Menu and Boards`, `Project Administration API`, `Table and Floor Management`, `UI Components and Errors`, `Auth and Health API`, `Customer Menu and Cart`, `Kitchen and Loyalty Pages`, `Inventory and Recipe Management`, `Product and Settings Management`, `User Authentication UI`, `Point of Sale Client`, `Order Notifications and API`, `Dashboard and Sales Analytics`, `Order Status Tracking`, `Menu and Product UI`, `Development Dependencies`, `Kitchen Order Management`, `Super Admin Analytics`, `Order History and Filtering`, `Dashboard Widgets and Cart`, `Analytics Client and KPIs`, `Order Management UI`, `Application Sidebar Navigation`, `Core Library Dependencies`, `POS API and Types`, `Content Security Policy`, `Subscription Management UI`, `User Signup and Turnstile`, `Project Setup and Templates`, `Marketing Landing Page`, `Global Layout and PWA`, `Dashboard Layout and State`, `Legal and Privacy Pages`, `Order Receipt Generation`, `Subscription Route Tests`, `POS Page Components`, `Login Layout`, `Reset Password Layout`?**
  _High betweenness centrality (0.107) - this node is a cross-community bridge._
- **Should `Order Session Management` be split into smaller, more focused modules?**
  _Cohesion score 0.05225576111652061 - nodes in this community are weakly interconnected._
- **Why does `@supabase/supabase-js` connect `Order Flow Testing` to `POS Payment Processing`, `Kitchen Display Client`, `Public Menu and Boards`, `Project Administration API`, `Auth and Health API`, `Performance and Accessibility Scripts`, `Smoke Testing and Cleanup`, `Customer Journey Testing`, `Core Library Dependencies`, `Realtime Order Monitoring`, `POS API and Types`, `Kitchen Operations Testing`, `Development Dependencies`?**
  _High betweenness centrality (0.052) - this node is a cross-community bridge._
- **Should `Kitchen Display Client` be split into smaller, more focused modules?**
  _Cohesion score 0.05365296803652968 - nodes in this community are weakly interconnected._