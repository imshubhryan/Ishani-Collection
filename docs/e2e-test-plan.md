# Ishani Collection — End-to-End Browser QA Test Plan

## 1. Environment & Tooling

- **OS:** Windows (`v24.12.0` Node.js, `11.6.2` npm)
- **Browser Automation:** `@playwright/test` (`devDependency` in `Frontend/package.json`) with Playwright bundled Chromium (`v1259` / Chrome for Testing `160.0.8195.19`)
- **Configuration:** [playwright.config.ts](../Frontend/playwright.config.ts)
- **Test Script:** `npm run test:e2e` in `Frontend/`
- **QA Artifacts Directory:** `qa-artifacts/` (`qa-artifacts/screenshots/`, `qa-artifacts/playwright-report/`, `qa-artifacts/playwright-results.json`, `qa-artifacts/test-results/`)

## 2. Test Suites

| Suite File | Scope | Backend / Data Mode |
|---|---|---|
| [01-public-storefront.spec.ts](../Frontend/e2e/01-public-storefront.spec.ts) | Homepage, `/shop`, `/products/:slug`, `/search` debouncing, `/wishlist`, `/cart`, `/checkout` guest draft redirect, 7 CMS pages, custom 404 | Live Backend (`localhost:5000`) + MongoDB |
| [02-responsive-visual.spec.ts](../Frontend/e2e/02-responsive-visual.spec.ts) | 5 viewports (`375x812`, `390x844`, `768x1024`, `1440x900`, `1920x1080`) × 5 routes + mobile/tablet filter drawer, overflow, broken-image & bottom-nav checks | Live Backend (`localhost:5000`) + MongoDB |
| [03-ux-regression-and-admin.spec.ts](../Frontend/e2e/03-ux-regression-and-admin.spec.ts) | Auth route guards, Admin Sidebar collapse persistence & mobile Escape, Command Palette (`Ctrl+K`, arrows, `Tab`/`Shift+Tab` trap, focus restore), `AdminDataTable` sorting, `AdminProductsPage` optimistic visibility + concurrent rows, `AdminContentPage` autosave + `useBlocker`, Checkout invalid PIN `aria-invalid`/`aria-describedby`/focus | Live Backend for unauth guards; isolated Playwright `page.route` mocks for authenticated Admin/Customer sessions |
| [04-performance-reliability.spec.ts](../Frontend/e2e/04-performance-reliability.spec.ts) | Navigation timing (`domContentLoaded`, `loadEvent`), CLS (`PerformanceObserver`), console errors, failed network requests, duplicate product API calls | Live Backend (`localhost:5000`) |

## 3. Out-of-Scope / Isolation Rules

- No production customer records or live Razorpay payments were used.
- Authenticated Admin and Customer UI regression tests used isolated Playwright network mocks so no mutations were written to the connected MongoDB Atlas instance.
