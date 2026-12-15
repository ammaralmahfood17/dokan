# Graph Report - dokan  (2026-12-14)

## Corpus Check
- cluster-only mode — file stats not available

## Summary
- 2855 nodes · 7413 edges · 199 communities (117 shown, 82 thin omitted)
- Extraction: 99% EXTRACTED · 1% INFERRED · 0% AMBIGUOUS · INFERRED: 53 edges (avg confidence: 0.77)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `949b61d0`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- 0000_init.sql
- public.orders
- kitchen-client.tsx
- getSiteUrl
- next
- public.order_items
- handler.ts
- PUBLIC
- helpers.ts
- tables-client.tsx
- react
- createAdminClient
- menu-client.tsx
- getCurrentProject
- inventory-client.tsx
- ref_node_fs
- settings-client.tsx
- Button
- pos-client.tsx
- createClient
- 20261210210000_phase7_gifts_and_packages.sql
- public/order/route.ts
- dashboard/page.tsx
- status-client.tsx
- menu/product-card.tsx
- public.refunds
- instrumentation-client.ts
- package.json
- utils.ts
- SectionLoading
- lib/types.ts
- super-admin/analytics/page.tsx
- currencyDecimals
- cash-rounding.ts
- public.kitchen_ticket_items
- with
- use-orders-feed.ts
- Num
- 20261207190000_business_day_end_hour.sql
- public.create_order_transactional
- scripts
- dashboard/analytics/page.tsx
- public.create_order_transactional
- orders-client.tsx
- pos-offline-queue.ts
- contrast.ts
- app-sidebar.tsx
- @playwright/test
- verify-cleanup.ts
- dependencies
- realtime-probe.ts
- order-pricing.ts
- proxy.ts
- compilerOptions
- authed-responsive.spec.ts
- check-prod-env-gate.mjs
- subscriptions/page.tsx
- kitchen-ops.spec.ts
- signup/route.ts
- project/route.ts
- impersonation-cookies.test.ts
- sw.js
- app/page.tsx
- public.order_payments
- vitest
- cn
- light-toast.tsx
- resilience.spec.ts
- app/layout.tsx
- ref_node_child_process
- check-design-gates.mjs
- check-rtl-logical.mjs
- env
- service-worker-security.test.ts
- dashboard/layout.tsx
- public.waitlist_entries
- quality-watch.yml
- pos-payment-sheet.tsx
- design-tokens.test.ts
- customer-journey.spec.ts
- ci.yml
- check-architecture-doc.mjs
- privacy/page.tsx
- service-worker-register.tsx
- build-brand-images.mjs
- check-js-budget.mjs
- section-error.tsx
- dashboard/error.tsx
- receipt/[orderId]/page.tsx
- menu-import.ts
- a11y.spec.ts
- full-feature-audit.spec.ts
- steps
- product-card.test.tsx
- api-route-contract.test.ts
- with
- overrides
- check-public-write-gates.mjs
- cwv-report.mjs
- product-stock.ts
- public.rate_limits
- idempotency.spec.ts
- product-stock.spec.ts
- eslint.config.mjs
- subscribe/route.test.ts
- public.guest_push_subscriptions
- vercel.json
- on
- authed-matrix
- public.orders_validate_amount_on_insert
- check-focus-visible.mjs
- check-migration-approval.mjs
- check-migration-naming.mjs
- check-route-rendering.mjs
- smoke-test.sh
- lighthouse
- responsive
- webkit
- on
- pos/page.tsx
- login/layout.tsx
- reset-password/layout.tsx
- PullToRefresh
- phase14_race_conditions.sql
- phase1_inventory.sql
- build-brand-icons.sh
- q.sh
- onboarding/layout.tsx
- update-password/layout.tsx
- auth_users_require_api_provisioning
- phase29_z_report_and_close_error.sql
- phase8_product_upsert.sql
- lighthouserc.js
- postcss.config.mjs
- phase39_split_behaviour.sql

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

### Community 0 - "0000_init.sql"
Cohesion: 0.03
Nodes (90): idx_order_audit_order, idx_order_audit_project_created, idx_orders_created, idx_orders_project, idx_orders_project_created, idx_orders_project_number, idx_orders_project_number_unique, idx_orders_project_status (+82 more)

### Community 1 - "public.orders"
Cohesion: 0.05
Nodes (45): public.orders, orders_attach_session_trg, orders_session, orders_session_table_match_trg, orders_session_unpaid, public.auto_close_stale_sessions(), public.close_table_session(), public.collect_table_session() (+37 more)

### Community 2 - "kitchen-client.tsx"
Cohesion: 0.05
Nodes (47): KitchenClient(), KitchenTicket(), KitchenTicketData, KitchenTicketLine, OVERDUE_MIN_PENDING, OVERDUE_MIN_PREPARING, Station, useKitchenActions() (+39 more)

### Community 3 - "getSiteUrl"
Cohesion: 0.07
Nodes (47): dynamic, generateMetadata(), StatusBoardPage(), Board, StatusBoard(), dynamic, generateMetadata(), getMenuTable() (+39 more)

### Community 4 - "next"
Cohesion: 0.05
Nodes (27): nextConfig, securityHeaders, next, GET(), Handler, junk, POST(), POST() (+19 more)

### Community 5 - "public.order_items"
Cohesion: 0.08
Nodes (35): public.advance_order_status(), public.order_audit_logs, public.order_items, public.products, public.advance_order_status(), public.advance_order_status(), public.advance_order_status(), ingredients_project_id_name_idx (+27 more)

### Community 6 - "handler.ts"
Cohesion: 0.09
Nodes (37): @sentry/nextjs, POST, POST, POST, POST, POST, POST, clearSupportCookies() (+29 more)

### Community 7 - "PUBLIC"
Cohesion: 0.06
Nodes (34): public.create_order_transactional(), public.is_project_publicly_available(), public.sync_business_subscription_status(), public.onboard_project_transactional(), public.renew_subscription(), idx_subscription_payments_project, public.record_payment_and_renew(), public.subscription_payments (+26 more)

### Community 8 - "helpers.ts"
Cohesion: 0.11
Nodes (36): email, cancelOrder(), email, email, admin, anonKey(), cleanupTestUser(), createTestUser() (+28 more)

### Community 9 - "tables-client.tsx"
Cohesion: 0.06
Nodes (41): TableRow, ADR-0008, CollectMethod, CollectMethodDialog(), autoPositions(), CHIP_STYLE, clamp(), FloorPlan() (+33 more)

### Community 10 - "react"
Cohesion: 0.10
Nodes (28): lucide-react, react, sonner, FormAddon, CollectTarget, DAY, StationRow, QUICK_REASONS (+20 more)

### Community 11 - "createAdminClient"
Cohesion: 0.11
Nodes (36): POST(), POST(), Check, dynamic, GET(), timed(), PATCH(), Moved (+28 more)

### Community 12 - "menu-client.tsx"
Cohesion: 0.09
Nodes (45): toggleOption(), CartSheet, MenuClient(), applyOrderSuccess(), callService(), confirmAdd(), placeOrder(), pollServiceRequest() (+37 more)

### Community 13 - "getCurrentProject"
Cohesion: 0.07
Nodes (35): KitchenPage(), KIND_LABEL, LoyaltyClient(), LoyaltyEventRow, dynamic, LoyaltyPage(), dynamic, UnpaidPage() (+27 more)

### Community 14 - "inventory-client.tsx"
Cohesion: 0.10
Nodes (38): InventoryClient(), ProductOption, Tab, dynamic, InventoryPage(), IngredientsTab(), MovementsHistoryTab(), ProductOption (+30 more)

### Community 15 - "ref_node_fs"
Cohesion: 0.05
Nodes (29): envFile, have, NEEDED, result, biggest, offenders, walk(), documented (+21 more)

### Community 16 - "settings-client.tsx"
Cohesion: 0.07
Nodes (34): ProductsPage(), SettingsPage(), expiryFmt, FieldErrors, hourLabel(), saveRoundingPolicy(), SettingsClient(), onSubmit() (+26 more)

### Community 17 - "Button"
Cohesion: 0.09
Nodes (28): loadClient(), LoginForm(), onSubmit(), LoginPage(), RegisteredNotice(), RegisterPage(), RegisterForm(), ResetPasswordPage() (+20 more)

### Community 18 - "pos-client.tsx"
Cohesion: 0.11
Nodes (35): PosAddonPicker, PosClient(), addLine(), capToStock(), confirmOptions(), openProduct(), setQty(), updateQty() (+27 more)

### Community 19 - "createClient"
Cohesion: 0.09
Nodes (37): ProductsClient(), deleteProduct(), toggleAvailability(), UpdatePasswordPage(), onSubmit(), StationsDialog(), add(), remove() (+29 more)

### Community 20 - "20261210210000_phase7_gifts_and_packages.sql"
Cohesion: 0.11
Nodes (32): customers_project_idx, loyalty_events_actor_idx, loyalty_events_customer_idx, loyalty_events_order_idx, loyalty_events_project_idx, public.customers, public.loyalty_add_stamp(), public.loyalty_events (+24 more)

### Community 21 - "public/order/route.ts"
Cohesion: 0.11
Nodes (29): POST(), POST(), POST(), POST(), POST(), tooLargeBody(), requireTableToken(), allDevicesDeadReports (+21 more)

### Community 22 - "dashboard/page.tsx"
Cohesion: 0.11
Nodes (30): DashboardPage(), ChecklistItem, ChecklistSection(), HourlySalesChart(), WeeklySalesChart(), ChecklistProgress(), BAHRAIN_OFFSET_MS, bahrainDayKey() (+22 more)

### Community 23 - "status-client.tsx"
Cohesion: 0.12
Nodes (31): Banner, OrderStatusClient(), PHASE_LABEL, StatusPayload, STEPS, OrderStatus, OrderSuccessState(), enablePush() (+23 more)

### Community 24 - "menu/product-card.tsx"
Cohesion: 0.12
Nodes (21): MenuHeader(), MenuProductRowBase(), ProductPickerSheet(), Sheet(), PosAddonPicker(), langOfText(), isNewProduct(), NEW_BADGE_WINDOW_MS (+13 more)

### Community 25 - "public.refunds"
Cohesion: 0.10
Nodes (25): public.cancel_and_refund_order(), public.refunds, refunds_actor_idx, refunds_one_per_order, refunds_project_created, public.cancel_and_refund_order(), invoices_number_uq, invoices_order_uq (+17 more)

### Community 26 - "instrumentation-client.ts"
Cohesion: 0.12
Nodes (21): beforeBreadcrumb(), beforeSend(), beforeBreadcrumb(), beforeSend(), beforeBreadcrumb(), beforeSend(), onRouterTransitionStart(), register() (+13 more)

### Community 27 - "package.json"
Cohesion: 0.08
Nodes (31): devDependencies, @axe-core/playwright@^4.13.0, @lhci/cli@^0.15.1, @playwright/test@^1.62.1, tailwindcss@^4.0.9, @tailwindcss/postcss@^4.0.9, @types/node@^22.5.0, @types/qrcode@^1.5.5 (+23 more)

### Community 28 - "utils.ts"
Cohesion: 0.13
Nodes (21): RFC-4122, qrcode, stateTone(), TablesClient(), createTable(), openCreateModal(), printAllQrs(), retireTable() (+13 more)

### Community 29 - "SectionLoading"
Cohesion: 0.14
Nodes (14): Loading(), Loading(), DashboardLoading(), Loading(), Loading(), Loading(), Loading(), Loading() (+6 more)

### Community 30 - "lib/types.ts"
Cohesion: 0.12
Nodes (20): formatOrderDateTime(), formatOrderTime(), OrderCard(), orderItemCount(), OrderDetailSheet(), BAHRAIN_TZ, STATUS_STEPS, ProjectContext (+12 more)

### Community 31 - "super-admin/analytics/page.tsx"
Cohesion: 0.09
Nodes (21): bahrainDayFmt, bahrainDayKey(), bahrainDaysBack(), dynamic, lastActiveFmt, numFmt, ProjectRow, SuperAdminAnalyticsPage() (+13 more)

### Community 32 - "currencyDecimals"
Cohesion: 0.13
Nodes (19): PosPaymentSheet(), buildPickedLine(), buildQuickLine(), cartTotal(), lineKey(), reorderLines(), FormGroupInput, messageForRpcError() (+11 more)

### Community 33 - "cash-rounding.ts"
Cohesion: 0.14
Nodes (23): classifyPayment(), FILS_PER_BHD, fromFils(), paidTolerance(), PaymentVerdict, roundAwayFromZero(), RoundingInput, RoundingMode (+15 more)

### Community 34 - "public.kitchen_ticket_items"
Cohesion: 0.16
Nodes (19): kitchen_ticket_items_live_line_uq, kitchen_ticket_items_order_item_idx, kitchen_ticket_items_project_idx, kitchen_ticket_items_ticket_idx, kitchen_tickets_board_idx, orders_close_tickets_trg, public.bump_kitchen_ticket_item(), public.close_tickets_on_order_cancel() (+11 more)

### Community 35 - "with"
Cohesion: 0.10
Nodes (26): name, runs-on, steps, timeout-minutes, name, runs-on, steps, timeout-minutes (+18 more)

### Community 36 - "use-orders-feed.ts"
Cohesion: 0.19
Nodes (17): OrdersPage(), OrderRow, useOrdersFeed(), bahrainDayStart(), dateKeyFmt, dayRange(), FilterableOrder, filterOrders() (+9 more)

### Community 37 - "Num"
Cohesion: 0.19
Nodes (16): KpiCards(), RecentOrdersTable(), TopProducts(), CartSheet(), MenuCartBar(), CartLineItem(), StatusBadge(), Money() (+8 more)

### Community 38 - "20261207190000_business_day_end_hour.sql"
Cohesion: 0.10
Nodes (18): public.daily_order_counters, public.next_order_number(), public.next_order_number(), public.purge_daily_order_counters(), public.purge_impersonation_sessions(), public.purge_order_audit_logs(), public.purge_super_admin_audit_log(), public.next_order_number() (+10 more)

### Community 39 - "public.create_order_transactional"
Cohesion: 0.12
Nodes (10): idx_addons_product, idx_product_addons_product_available, public.product_addons, public.create_order_transactional(), orders_client_request_id_uniq, public.create_order_transactional(), idx_orders_project_number_unique, public.create_order_transactional() (+2 more)

### Community 40 - "scripts"
Cohesion: 0.09
Nodes (23): scripts, a11y, build, check:design, check:rtl, db:types, dev, env:check (+15 more)

### Community 41 - "dashboard/analytics/page.tsx"
Cohesion: 0.13
Nodes (17): AnalyticsClient(), DeltaBadge(), KpiCard(), pctChange(), RANGES, AnalyticsData, AnalyticsPage(), arWeekdayFmt (+9 more)

### Community 42 - "public.create_order_transactional"
Cohesion: 0.17
Nodes (12): idx_categories_project, idx_categories_project_sort, public.categories, idx_option_choices_group, idx_option_choices_group_available, idx_option_groups_product, public.create_order_transactional(), public.option_choices (+4 more)

### Community 43 - "orders-client.tsx"
Cohesion: 0.19
Nodes (13): OrdersClient(), OrdersFilterChips(), OrdersToolbar(), MenuProductArea(), Card(), StatCard(), DateField(), formatDateDisplay() (+5 more)

### Community 44 - "pos-offline-queue.ts"
Cohesion: 0.15
Nodes (16): submit(), classifyFailure(), enqueuePosOrder(), listPosQueue(), openDb(), pendingPosCount(), PosQueueItem, PosQueuePayload (+8 more)

### Community 45 - "contrast.ts"
Cohesion: 0.21
Nodes (14): OnboardingPage(), StorePreviewHeader(), channelLuminance(), clamp255(), compositeOver(), contrastRatio(), hslToHex(), LegibleFill (+6 more)

### Community 46 - "app-sidebar.tsx"
Cohesion: 0.14
Nodes (16): handleLogout(), AppSidebar(), allowed(), isActive(), logout(), navList(), navRow(), NAV_BAR (+8 more)

### Community 47 - "@playwright/test"
Cohesion: 0.17
Nodes (9): assertWritableDatabase(), FALLBACK_BASE_URL, hostOf(), IS_PROD_TARGET, isLocalDatabase(), resolveBaseUrl(), @playwright/test, ENV_KEYS (+1 more)

### Community 48 - "verify-cleanup.ts"
Cohesion: 0.11
Nodes (14): admin, countFor(), countOptions(), email, main(), TABLES, badResponses, consoleErrors (+6 more)

### Community 49 - "dependencies"
Cohesion: 0.10
Nodes (20): dependencies, clsx@^2.1.1, lucide-react@^0.462.0, next@16.4.6, qrcode@^1.5.4, react@^19.0.0, react-dom@^19.0.0, @sentry/nextjs@10.78.0 (+12 more)

### Community 50 - "realtime-probe.ts"
Cohesion: 0.14
Nodes (16): Args, Check, checks, log(), main(), parseArgs(), record(), sleep() (+8 more)

### Community 51 - "order-pricing.ts"
Cohesion: 0.13
Nodes (16): POST(), CompositeTypes, Constants, Database, DatabaseWithoutInternals, DefaultSchema, Enums, Tables (+8 more)

### Community 52 - "proxy.ts"
Cohesion: 0.20
Nodes (15): assemble(), buildCsp(), buildStaticCsp(), CspOptions, DYNAMIC_EXACT, DYNAMIC_PREFIXES, isNoncePath(), siteIsHttps() (+7 more)

### Community 53 - "compilerOptions"
Cohesion: 0.11
Nodes (18): compilerOptions, allowJs, esModuleInterop, incremental, isolatedModules, jsx, lib, module (+10 more)

### Community 54 - "authed-responsive.spec.ts"
Cohesion: 0.14
Nodes (14): Cookie, cookies, email, gotoWithRetry(), openAuthed(), ROUTES, sweepStaleFixtures(), VIEWPORTS (+6 more)

### Community 55 - "check-prod-env-gate.mjs"
Cohesion: 0.11
Nodes (16): complainedAboutTurnstile, dev, env, env2, env3, envImplicit, envPaused, implicit (+8 more)

### Community 56 - "subscriptions/page.tsx"
Cohesion: 0.16
Nodes (12): dateFmt, daysLeft(), dynamic, EmailCache, ownerEmails(), ProjectRow, statusBadge(), SuperAdminSubscriptionsPage() (+4 more)

### Community 57 - "kitchen-ops.spec.ts"
Cohesion: 0.14
Nodes (11): AuthCookie, authCookies, columnLacks(), dbOrder(), dbState(), email, expectInStage(), OrderSnapshot (+3 more)

### Community 58 - "signup/route.ts"
Cohesion: 0.20
Nodes (12): POST(), json(), post(), provision, resend, VALID, isProduction(), turnstileConfigured() (+4 more)

### Community 59 - "project/route.ts"
Cohesion: 0.20
Nodes (13): POST(), VALID_CURRENCIES, isMenuTemplateId(), MENU_TEMPLATE_IDS, MENU_TEMPLATES, MenuTemplate, MenuTemplateId, PRICE_FACTOR (+5 more)

### Community 60 - "impersonation-cookies.test.ts"
Cohesion: 0.23
Nodes (11): AUTH_COOKIE_CHUNK_SIZE, authCookieNames(), clearAuthCookies(), CookieJar, cookieOptions(), encodeAuthCookie(), MAX_AUTH_COOKIE_CHUNKS, supabaseProjectRef() (+3 more)

### Community 61 - "sw.js"
Cohesion: 0.25
Nodes (13): cacheFirst(), deletePendingOrder(), networkFirst(), notifyCustomer(), notifyWindowClients(), OFFLINE_FALLBACK(), openPendingDb(), readJsonResponse() (+5 more)

### Community 62 - "app/page.tsx"
Cohesion: 0.17
Nodes (11): COPYRIGHT_YEAR, dynamic, FAQ, FEATURES, LandingPage(), PLAN_ITEMS, STEPS, DokanMark() (+3 more)

### Community 63 - "public.order_payments"
Cohesion: 0.19
Nodes (11): cash_rounding_profiles_one_active, order_payments_created_by_idx, order_payments_order_idx, order_payments_project_created_idx, order_payments_project_method_idx, orders_id_project_uq, public.cash_rounding_profiles, public.mark_order_paid() (+3 more)

### Community 64 - "vitest"
Cohesion: 0.14
Nodes (9): vitest, CSS, LAYOUT, eq, from, maybeSingle, projectRow, rpc (+1 more)

### Community 65 - "cn"
Cohesion: 0.30
Nodes (9): CartPanel(), ORDER_TYPE_OPTIONS, CheckoutButton(), Badge(), STATUS_TONE, Segmented(), Switch(), cn() (+1 more)

### Community 66 - "light-toast.tsx"
Cohesion: 0.21
Nodes (12): dismiss(), emit(), EMPTY, Item, Kind, LightToaster(), listeners, push() (+4 more)

### Community 67 - "resilience.spec.ts"
Cohesion: 0.19
Nodes (9): countPublicOrderCall(), expectErrorBody(), expectNoLeak(), hex32(), JSON_CT, LEAK_MARKERS, REQUIRED_HEADERS, Seeded (+1 more)

### Community 68 - "app/layout.tsx"
Cohesion: 0.21
Nodes (8): metadata, RootLayout(), SPLASH_SCREENS, viewport, APP_ROUTE_PREFIXES, BeforeInstallPromptEvent, InstallPrompt(), WebVitals()

### Community 69 - "ref_node_child_process"
Cohesion: 0.15
Nodes (7): files, offenders, files, offenders, out, ROUTES, RUNS

### Community 70 - "check-design-gates.mjs"
Cohesion: 0.17
Nodes (9): docFiles, files, HEX_ALLOW, isTest(), LABEL_SYNONYMS, RADIUS_SCALE, rules, walk() (+1 more)

### Community 71 - "check-rtl-logical.mjs"
Cohesion: 0.20
Nodes (9): text(), ALLOWLIST, base, CLASS_RULES, CSS_RULES, isCommentLine(), offenders, selfTest() (+1 more)

### Community 72 - "env"
Cohesion: 0.17
Nodes (12): ANON_KEY, CHROME_PATH, E2E_ALLOW_PROD, E2E_BASE_URL, E2E_FONT_PATHS, LH_BASE_URL, LH_RUNS, PW_CHANNEL (+4 more)

### Community 73 - "service-worker-security.test.ts"
Cohesion: 0.18
Nodes (5): FetchEvent, loadFetchHandler(), loadServiceWorker(), SyncEvent, WorkerEvent

### Community 74 - "dashboard/layout.tsx"
Cohesion: 0.29
Nodes (7): DashboardLayout(), dynamic, ImpersonationBanner(), OfflineBanner(), subscribe(), useOnline(), getImpersonationById()

### Community 75 - "public.waitlist_entries"
Cohesion: 0.33
Nodes (9): public.waitlist_advance(), public.waitlist_entries, public.waitlist_join(), public.waitlist_leave(), public.waitlist_status(), waitlist_closed_by_idx, waitlist_one_active_per_phone, waitlist_project_phone_idx (+1 more)

### Community 76 - "quality-watch.yml"
Cohesion: 0.20
Nodes (7): jobs, name, permissions, contents, PATHS, BUDGETS, measured

### Community 77 - "pos-payment-sheet.tsx"
Cohesion: 0.24
Nodes (9): METHOD_ICONS, METHODS, Mode, QUICK_TENDERS, SplitRow, PAYMENT_METHOD_LABELS, PaymentMethod, PaymentTender (+1 more)

### Community 78 - "design-tokens.test.ts"
Cohesion: 0.24
Nodes (8): channel(), css, luminance(), PAIRS, ratio(), resolveColor(), statusChip, token()

### Community 79 - "customer-journey.spec.ts"
Cohesion: 0.27
Nodes (7): cartTotal(), email, expectedTotal(), optionUnit(), OrderRow, parseMoney(), totalOf()

### Community 80 - "ci.yml"
Cohesion: 0.20
Nodes (7): concurrency, cancel-in-progress, group, name, files, helperCode, offenders

### Community 81 - "check-architecture-doc.mjs"
Cohesion: 0.20
Nodes (9): declared, declaredMatch, doc, files, listed, missing, onDisk, problems (+1 more)

### Community 82 - "privacy/page.tsx"
Cohesion: 0.29
Nodes (7): dynamic, metadata, PrivacyPage(), dynamic, metadata, TermsPage(), LegalPage()

### Community 83 - "service-worker-register.tsx"
Cohesion: 0.33
Nodes (6): ServiceWorkerRegister(), UpdateBanner(), isPendingOrderSyncMessage(), PENDING_ORDER_EVENT, PendingOrderSyncMessage, SubmittedOrder

### Community 84 - "build-brand-images.mjs"
Cohesion: 0.22
Nodes (6): FONT_CSS, markBlack, markWhite, og, SPLASH, splashJobs

### Community 85 - "check-js-budget.mjs"
Cohesion: 0.22
Nodes (8): biggest, css, files, js, problems, totalCss, totalJs, walk()

### Community 87 - "dashboard/error.tsx"
Cohesion: 0.39
Nodes (6): DashboardError(), ErrorIcon(), categorizeError(), ErrorCategory, ErrorDetails, persistErrorLog()

### Community 88 - "receipt/[orderId]/page.tsx"
Cohesion: 0.31
Nodes (7): dynamic, METHOD_LABELS, money(), Payload, ReceiptPage(), TITLES, PrintButton()

### Community 89 - "menu-import.ts"
Cohesion: 0.36
Nodes (7): cleanName(), normalizeDigits(), ParsedMenuItem, ParseError, parseMenuText(), ParseResult, toPrice()

### Community 90 - "a11y.spec.ts"
Cohesion: 0.25
Nodes (6): analyze(), AUTHED_ROUTES, email, PUBLIC_ROUTES, signIn(), VIEWPORTS

### Community 91 - "full-feature-audit.spec.ts"
Cohesion: 0.29
Nodes (6): asOwner(), OWNER_COOKIES(), ownerEmail, SA_COOKIES(), saEmail, strangerEmail

### Community 92 - "steps"
Cohesion: 0.54
Nodes (8): steps, steps, steps, if, name, run, uses, steps

### Community 93 - "product-card.test.tsx"
Cohesion: 0.25
Nodes (4): renderProduct(), MenuProduct, MenuProductRow, baseProps

### Community 94 - "api-route-contract.test.ts"
Cohesion: 0.32
Nodes (7): API_DIR, callSites(), DYNAMIC_CALL_SITES, ROOT, routesOnDisk(), SRC_DIR, walk()

### Community 95 - "with"
Cohesion: 0.29
Nodes (7): with, cache, if-no-files-found, name, node-version, path, retention-days

### Community 96 - "overrides"
Cohesion: 0.29
Nodes (7): postcss, overrides, fast-uri, js-yaml, nanoid, next, sharp

### Community 97 - "check-public-write-gates.mjs"
Cohesion: 0.29
Nodes (5): ALLOW, files, serviceRole, stale, undocumented

### Community 98 - "cwv-report.mjs"
Cohesion: 0.33
Nodes (5): breaches, budget(), days, judged, url

### Community 99 - "product-stock.ts"
Cohesion: 0.57
Nodes (5): LOW_STOCK_THRESHOLD, lowStockLabel(), maxOrderableQty(), remainingStock(), StockedProduct

### Community 100 - "public.rate_limits"
Cohesion: 0.43
Nodes (4): public.rate_limit_check(), public.rate_limits, public.rate_limit_check(), public.rate_limit_check()

### Community 103 - "eslint.config.mjs"
Cohesion: 0.33
Nodes (4): eslint@^9.0.0, eslint-config-next@16.4.6, eslint, eslint-config-next

### Community 105 - "public.guest_push_subscriptions"
Cohesion: 0.47
Nodes (4): guest_push_expiry, guest_push_order, public.guest_push_subscriptions, guest_push_project

### Community 106 - "vercel.json"
Cohesion: 0.33
Nodes (5): buildCommand, framework, installCommand, outputDirectory, regions

### Community 107 - "on"
Cohesion: 0.40
Nodes (5): on, pull_request, push, branches, branches

### Community 108 - "authed-matrix"
Cohesion: 0.40
Nodes (5): if, name, runs-on, timeout-minutes, authed-matrix

### Community 110 - "check-focus-visible.mjs"
Cohesion: 0.50
Nodes (3): check(), offenders, walk()

### Community 111 - "check-migration-approval.mjs"
Cohesion: 0.40
Nodes (4): files, listed, pendingNames, problems

### Community 112 - "check-migration-naming.mjs"
Cohesion: 0.40
Nodes (4): files, LEGACY, presentLegacy, problems

### Community 113 - "check-route-rendering.mjs"
Cohesion: 0.40
Nodes (4): ALLOWED_STATIC, dynamicOffenders, manifest, staticOffenders

### Community 114 - "smoke-test.sh"
Cohesion: 0.70
Nodes (4): fail(), pass(), smoke-test.sh script, skip()

### Community 115 - "lighthouse"
Cohesion: 0.50
Nodes (4): lighthouse, name, runs-on, timeout-minutes

### Community 116 - "responsive"
Cohesion: 0.50
Nodes (4): responsive, name, runs-on, timeout-minutes

### Community 117 - "webkit"
Cohesion: 0.50
Nodes (4): webkit, name, runs-on, timeout-minutes

### Community 118 - "on"
Cohesion: 0.50
Nodes (4): on, schedule, workflow_dispatch, cron

### Community 119 - "pos/page.tsx"
Cohesion: 0.83
Nodes (3): PosClient, PosLoader(), PosPage()

### Community 123 - "phase14_race_conditions.sql"
Cohesion: 0.50
Nodes (3): race_a, race_b, race_env

### Community 124 - "phase1_inventory.sql"
Cohesion: 0.50
Nodes (3): inventory_test_movement_count, inventory_test_order, inventory_test_replay

## Knowledge Gaps
- **8 isolated node(s):** `PGCONNECT_TIMEOUT`, `ADR-0008`, `ADR-0008`, `RFC-4122`, `ADR-0008` (+3 more)
  These have ≤1 connection - possible missing edges. (Counts symbols only; 956 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **82 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `vitest` connect `vitest` to `kitchen-client.tsx`, `getSiteUrl`, `next`, `handler.ts`, `tables-client.tsx`, `createAdminClient`, `menu-client.tsx`, `getCurrentProject`, `inventory-client.tsx`, `ref_node_fs`, `settings-client.tsx`, `Button`, `pos-client.tsx`, `dashboard/page.tsx`, `status-client.tsx`, `menu/product-card.tsx`, `instrumentation-client.ts`, `package.json`, `utils.ts`, `currencyDecimals`, `cash-rounding.ts`, `use-orders-feed.ts`, `pos-offline-queue.ts`, `contrast.ts`, `@playwright/test`, `proxy.ts`, `signup/route.ts`, `project/route.ts`, `impersonation-cookies.test.ts`, `light-toast.tsx`, `service-worker-security.test.ts`, `design-tokens.test.ts`, `service-worker-register.tsx`, `menu-import.ts`, `product-card.test.tsx`, `api-route-contract.test.ts`, `product-stock.ts`, `subscribe/route.test.ts`?**
  _High betweenness centrality (0.151) - this node is a cross-community bridge._
- **What connects `PGCONNECT_TIMEOUT`, `ADR-0008`, `ADR-0008` to the rest of the system?**
  _8 weakly-connected nodes found - possible missing edges._
- **Should `0000_init.sql` be split into smaller, more focused modules?**
  _Cohesion score 0.03252710592160134 - nodes in this community are weakly interconnected._
- **Why does `next` connect `next` to `kitchen-client.tsx`, `getSiteUrl`, `handler.ts`, `tables-client.tsx`, `react`, `createAdminClient`, `menu-client.tsx`, `getCurrentProject`, `inventory-client.tsx`, `settings-client.tsx`, `Button`, `pos-client.tsx`, `public/order/route.ts`, `dashboard/page.tsx`, `status-client.tsx`, `menu/product-card.tsx`, `package.json`, `lib/types.ts`, `super-admin/analytics/page.tsx`, `use-orders-feed.ts`, `Num`, `dashboard/analytics/page.tsx`, `orders-client.tsx`, `app-sidebar.tsx`, `dependencies`, `order-pricing.ts`, `proxy.ts`, `subscriptions/page.tsx`, `signup/route.ts`, `project/route.ts`, `app/page.tsx`, `app/layout.tsx`, `dashboard/layout.tsx`, `privacy/page.tsx`, `receipt/[orderId]/page.tsx`, `subscribe/route.test.ts`, `pos/page.tsx`, `login/layout.tsx`, `reset-password/layout.tsx`?**
  _High betweenness centrality (0.107) - this node is a cross-community bridge._
- **Should `public.orders` be split into smaller, more focused modules?**
  _Cohesion score 0.05225576111652061 - nodes in this community are weakly interconnected._
- **Why does `@supabase/supabase-js` connect `helpers.ts` to `currencyDecimals`, `kitchen-client.tsx`, `getSiteUrl`, `handler.ts`, `createAdminClient`, `ref_node_fs`, `verify-cleanup.ts`, `customer-journey.spec.ts`, `dependencies`, `realtime-probe.ts`, `order-pricing.ts`, `kitchen-ops.spec.ts`, `package.json`?**
  _High betweenness centrality (0.052) - this node is a cross-community bridge._
- **Should `kitchen-client.tsx` be split into smaller, more focused modules?**
  _Cohesion score 0.05365296803652968 - nodes in this community are weakly interconnected._