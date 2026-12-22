# Ishani Collection — Design System ("Karigar Atelier")

Implemented in [tokens.css](../Frontend/src/styles/tokens.css), [index.css](../Frontend/src/index.css), [notifications.css](../Frontend/src/styles/notifications.css), and [index.html](../Frontend/index.html).

---

## 1. Colour System (Derived from `ishani-logo.png` & UI UX Pro Max)

### Storefront Palette (Warm Alabaster, Obsidian & Zari Ochre)
| Role | Token | Value | Usage |
|---|---|---|---|
| **Canvas** | `--color-bg` | `#FAF7F2` | Warm Alabaster storefront background; harmonizes with `ishani-logo.png` and lets fabric hues lead |
| **Surface** | `--color-surface` | `#FFFFFF` | Crisp product cards, forms, modals, summary panels |
| **Subtle Surface** | `--color-surface-subtle` | `#F2ECE1` | Media frames, logo plate, subtle list backgrounds |
| **Primary** | `--color-primary` | `#1C1917` | Obsidian Charcoal — primary CTAs, active navigation, footer canvas (`17.6:1` with white) |
| **Primary Hover** | `--color-primary-hover` | `#0C0A09` | Deepest Obsidian hover/active state |
| **Zari Accent** | `--color-accent` / `--color-royal` | `#A16207` | Zari Ochre — thin rules, borders, and small brand highlights |
| **Zari Text / Sale** | `--color-royal-text` / `--color-sale` | `#854D0E` | Deep Zari Ochre text & sale badges (`6.1:1` on white) |
| **Primary Ink** | `--color-text` | `#1C1917` | Obsidian Charcoal primary text |
| **Muted Ink** | `--color-text-muted` | `#57534E` | Metadata, struck MRP, helper text (`7.4:1` on white, `6.8:1` on `#FAF7F2`) |
| **Borders** | `--color-border` | `#E4DDD3` | Crisp `1px` architectural hairlines |
| **Semantic** | `--color-success` / `--color-error` / `--color-warning` | `#1F6B4E` / `#B42318` / `#9A5B13` | Stock, validation, order status, and alert states |

### Admin Operational Surface Overrides (`.ic-admin-shell`)
Operational clarity without warm editorial tinting:
- `--color-bg: #F6F7F9`
- `--color-surface-subtle: #EEF1F5`
- `--color-border: #E1E5EB`
- `--color-royal: #1C1917`, `--color-royal-text: #44403C`

---

## 2. Typography

- **Display & Section Headings (`--font-serif`):** `"Cormorant", Georgia, "Times New Roman", serif` (`500`/`600`)
- **Body & UI (`--font-sans`):** `"Montserrat", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif` (`400`/`500`/`600`)
- **Numeric Discipline:** All INR prices, per-metre quantities, stock counts, and KPI figures use `font-variant-numeric: tabular-nums`.

---

## 3. Shape, Elevation, Touch & Accessibility

- **Spacing:** `4px` base scale (`--space-1` through `--space-20`).
- **Radii:** `2px` (`--radius-sm`), `4px` (`--radius-md`), `9999px` (`--radius-pill` for chips).
- **Chrome:** Solid high-contrast architectural surfaces with `1px` hairlines (`--shadow-subtle` on sticky bars, `--shadow-drawer` on slide-over drawers). Zero frosted glassmorphism.
- **Touch & A11y:** `44×44px` minimum mobile touch targets (`.ic-wishlist-toggle`, `.ic-chip`, `.ic-bottom-nav`), `12px` minimum bottom nav labels, visible focus rings (`--shadow-focus`), `prefers-reduced-motion` support.
