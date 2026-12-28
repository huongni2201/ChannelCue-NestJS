# ChannelCue Design System — Master Source of Truth

> **LOGIC:** Global design rules for the ChannelCue dashboard, Chat Hub, Video Studio, and Chrome Extension.
> Built with `ui-ux-pro-max` Data-Dense SaaS Workspace guidelines, anchored to ChannelCue's forest-emerald brand mark (`#164F34` / `#A7EEB3`).

---

## 1. Visual Direction
- **Style:** Data-Dense Professional SaaS Workspace (Light Mode Primary)
- **Brand Anchor:** Deep Forest Emerald (`#164F34`) + Rich Action Emerald (`#157F3D`) on crisp porcelain-slate surfaces (`#F6F8F7` canvas, `#FFFFFF` cards).
- **Typography:** `Be Vietnam Pro` (full Vietnamese diacritic support, crisp UI legibility) + `JetBrains Mono` (tabular metrics, IDs, logs, cookies).
- **Accessibility:** WCAG AA/AAA contrast (`#0F1B16` ink on `#FFFFFF` = 16.5:1; `#4B5E55` muted text on `#FFFFFF` = 6.6:1; `#FFFFFF` on `#157F3D` = 5.1:1).

---

## 2. Color Tokens (`frontend/src/index.css`)

| Role | Value | CSS Variable | Usage |
|------|-------|--------------|-------|
| Canvas Background | `#f5f7f6` | `--background` | App viewport & scroll area |
| Elevated Card | `#ffffff` | `--card` | Cards, sidebar, dialogs, inputs |
| Primary Ink | `#0f1c16` | `--foreground` | Headings, body text, strong values |
| Subtle Surface | `#edf2ef` | `--muted` | Segmented tracks, table headers, subtle pills |
| Soft Surface | `#f7faf8` | `--muted-soft` | Row hovers, secondary callouts |
| Muted Ink | `#4b5e55` | `--muted-foreground` | Secondary labels, metadata (6.6:1 on white) |
| Primary Action | `#157f3d` | `--primary` | Primary buttons, active borders, badges |
| Primary Hover/Accent | `#116530` | `--accent` | Primary hover, active text on soft tint |
| Primary Soft | `#e7f5ec` | `--primary-soft` | Active nav item, selected chip, ok badge |
| Border | `#dce4df` | `--border` | Card hairlines, dividers |
| Input Border | `#c5d2cb` | `--input` | Form inputs, outline buttons |
| Destructive | `#c02626` | `--destructive` | Errors, danger actions |
| Warning | `#b45309` | `--warning` | Warnings, queued items |
| Success | `#157f3d` | `--success` | Online status, completed states |
| Info | `#0369a1` | `--info` | Informational callouts |

---

### Type scale (headings)
- Page title: `text-[19px] font-bold` (topbar / `PageShell`).
- Panel, dialog, detail title: `text-base font-semibold`.
- Card / section title: `text-sm font-semibold`. No `text-[13px]`–`[15px]` on headings.

---

## 3. Elevation & Radius
- `--radius-sm: 6px`, `--radius-md: 8px`, `--radius-lg: 12px`, `--radius-xl: 16px`
- `--shadow-card`: `0 1px 2px rgb(15 28 22 / 0.04), 0 1px 3px rgb(15 28 22 / 0.03)`
- `--shadow-md`: `0 4px 12px rgb(15 28 22 / 0.06), 0 1px 3px rgb(15 28 22 / 0.04)`
- `--shadow-lg`: `0 12px 32px rgb(15 28 22 / 0.10), 0 2px 6px rgb(15 28 22 / 0.05)`

---

## 4. Interaction & Polish Rules
- **No emoji icons:** Use inline 24×24 Lucide-style SVG icons from `@/shared/ui/icons` for all UI controls, statuses, and roles.
- **Stable hover states:** Use color, border, and shadow transitions (`150ms ease`); never shift layout with `translate-y` on cards/buttons.
- **Cursor:** `cursor-pointer` on all interactive buttons, tabs, switches, chips, and clickable cards.
- **Focus:** High-visibility focus ring (`outline: 2px solid var(--ring)` or subtle `ring-3 ring-primary/15` on form inputs).
- **Motion:** Always respect `prefers-reduced-motion: reduce`.
