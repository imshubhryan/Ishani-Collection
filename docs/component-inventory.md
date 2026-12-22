# Ishani Collection — Frontend Component & Hook Inventory

## Shared UI Components (`Frontend/src/features/shared/components/`)
- `AppIcon.tsx` — Remix Icon wrapper
- `Avatar.tsx` — User/Admin profile avatar with fallback asset
- `Badge.tsx` — Status & discount badges
- `BottomNav.tsx` — 5-tab mobile bottom navigation
- `Button.tsx` — Primary, secondary, text, danger buttons + loading spinner
- `Chip.tsx` — Filter & removable chips (`44px` mobile touch target)
- `ConfirmDialog.tsx` — Destructive action confirmation modal
- `EmptyState.tsx` / `ErrorState.tsx` — Standard empty and retryable error states
- `ErrorBoundary.tsx` — React error boundary with safe recovery
- `Footer.tsx` / `Header.tsx` / `Layout.tsx` — Storefront chrome (dynamic categories & collections)
- `Input.tsx` / `Select.tsx` — Accessible form controls
- `MediaImage.tsx` — Image wrapper with fixed aspect-ratio support
- `NavigationProgress.tsx` — Route transition progress bar
- `PriceBlock.tsx` / `ProductCard.tsx` / `QuantityStepper.tsx` — Fabric commerce primitives
- `ProfileAvatarManager.tsx` — Cloudinary avatar upload/remove
- `Skeleton.tsx` — Content skeletons (`card`, `detail`, `table`, `dashboard`, `profile`, `cart`, `line`)
- `Toast.tsx` — Global notification toast queue

## Shared Hooks & Utilities (`Frontend/src/features/shared/`)
- `hooks/useDebounce.ts` — `useDebouncedValue`
- `hooks/useThrottle.ts` — `createThrottle`, `useThrottledCallback`
- `hooks/useAutosaveDraft.ts` — `useAutosaveDraft`
- `hooks/useDocumentTitle.ts` — Route SEO metadata
- `utils/formatCurrency.ts` — INR & unit formatting
- `utils/shipping.ts` — Shared Cart/Checkout shipping calculation
- `utils/formFocus.ts` — `focusFirstInvalidField`

## Admin Components (`Frontend/src/features/admin/components/`)
- `AdminLayout.tsx` — Persistent collapsible sidebar, mobile drawer, topbar, shortcuts
- `AdminCommandPalette.tsx` — Global `Ctrl/Cmd + K` navigation + live product/order search
- `AdminDataTable.tsx` — Reusable typed data table
- `AdminProfileDrawer.tsx` — Profile & store settings drawer
- `SalesTrendChart.tsx` / `OrderStatusDonutChart.tsx` — SVG analytics charts
