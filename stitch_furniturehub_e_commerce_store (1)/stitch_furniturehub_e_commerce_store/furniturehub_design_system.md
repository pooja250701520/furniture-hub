---
name: "FurnitureHub Design System"
description: "Warm, modern, minimal e-commerce design system for FurnitureHub featuring Playfair Display editorial serif headings, Inter body copy, walnut brown, soft sage green, and warm off-white surfaces."
---

## Overview

FurnitureHub is a premium online furniture store designed to feel warm, modern, and minimal. The interface pairs generous warm off-white breathing room with tactile beige product surfaces, deep walnut brown focal actions, and soft sage green accents. Editorial serif headings bring craft and heritage to living and dining essentials, while clean sans-serif body typography keeps pricing, dimensions, and checkout flows effortless to scan.

## Colors

The palette anchors on the brand's warm off-white canvas (`#FAF7F2`) and charcoal ink (`#2B2B2B`), paired with deep walnut brown (`#5A3E2B`) for primary actions and headings, light beige (`#EDE3D6`) for cards and dividers, and soft sage green (`#8A9A7B`) for subtle accents and availability cues.

```yaml
colors:
  walnut-brown: "#5A3E2B"
  sage-green: "#8A9A7B"
  warm-off-white: "#FAF7F2"
  light-beige: "#EDE3D6"
  charcoal: "#2B2B2B"
  primary: "#5A3E2B"
  on-primary: "#FFFFFF"
  primary-container: "#FFEDE4"
  on-primary-container: "#2C1607"
  secondary: "#3D4B31"
  on-secondary: "#FFFFFF"
  accent: "#8A9A7B"
  on-accent: "#121F09"
  accent-tint: "#E5F6D3"
  on-accent-tint: "#121F09"
  surface: "#FAF7F2"
  on-surface: "#2B2B2B"
  surface-container-low: "#F3F0EB"
  surface-container: "#EDE3D6"
  surface-container-high: "#E5E2DD"
  surface-elevated: "#FFFFFF"
  on-surface-variant: "#50453E"
  outline: "#82746D"
  outline-variant: "#D3C3BB"
  error: "#BA1A1A"
  on-error: "#FFFFFF"
  success: "#3D4B31"
  on-success: "#FFFFFF"
```

## Typography

Headings use **Playfair Display** for editorial warmth and craft authority. All interface copy, navigation, search inputs, and Indian Rupee (`₹`) pricing use **Inter** with tabular numerals on prices and quantities for clean vertical alignment.

```yaml
typography:
  display-lg:
    fontFamily: "Playfair Display"
    fontSize: 48px
    fontWeight: 600
    lineHeight: 56px
    letterSpacing: -0.5px
  display-lg-mobile:
    fontFamily: "Playfair Display"
    fontSize: 32px
    fontWeight: 600
    lineHeight: 40px
    letterSpacing: -0.25px
  headline-lg:
    fontFamily: "Playfair Display"
    fontSize: 36px
    fontWeight: 600
    lineHeight: 44px
    letterSpacing: -0.25px
  headline-lg-mobile:
    fontFamily: "Playfair Display"
    fontSize: 28px
    fontWeight: 600
    lineHeight: 36px
    letterSpacing: -0.15px
  headline-md:
    fontFamily: "Playfair Display"
    fontSize: 28px
    fontWeight: 600
    lineHeight: 36px
    letterSpacing: 0px
  headline-sm:
    fontFamily: "Playfair Display"
    fontSize: 22px
    fontWeight: 600
    lineHeight: 30px
    letterSpacing: 0px
  title-lg:
    fontFamily: "Inter"
    fontSize: 18px
    fontWeight: 600
    lineHeight: 26px
    letterSpacing: 0px
  title-md:
    fontFamily: "Inter"
    fontSize: 16px
    fontWeight: 600
    lineHeight: 24px
    letterSpacing: 0px
  body-lg:
    fontFamily: "Inter"
    fontSize: 16px
    fontWeight: 400
    lineHeight: 24px
    letterSpacing: 0px
  body-md:
    fontFamily: "Inter"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 22px
    letterSpacing: 0px
  body-sm:
    fontFamily: "Inter"
    fontSize: 12px
    fontWeight: 400
    lineHeight: 18px
    letterSpacing: 0.1px
  label-lg:
    fontFamily: "Inter"
    fontSize: 14px
    fontWeight: 500
    lineHeight: 20px
    letterSpacing: 0.1px
  label-md:
    fontFamily: "Inter"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 16px
    letterSpacing: 0.2px
  label-sm:
    fontFamily: "Inter"
    fontSize: 11px
    fontWeight: 500
    lineHeight: 14px
    letterSpacing: 0.3px
```

## Layout & Spacing

Desktop layouts use a centered max-width container (`1280px`) with generous horizontal page margins (`32px` on desktop, `16px` on mobile) and a 12-column CSS Grid for product catalogs (`grid-cols-1 sm:grid-cols-2 lg:grid-cols-3` or `4` columns). White space separates sections before borders are introduced.

```yaml
spacing:
  xs: 4px
  sm: 8px
  md: 16px
  lg: 24px
  xl: 32px
  2xl: 48px
  section: 64px
```

## Elevation & Depth

Depth relies on warm tonal layering (`surface` `#FAF7F2` -> `surface-container` `#EDE3D6` -> `surface-elevated` `#FFFFFF`) paired with soft, diffused ambient shadows (`0 8px 24px rgba(43, 43, 43, 0.06)`). Avoid heavy drop shadows or harsh hairline borders; use `outline-variant` (`#D3C3BB`) sparingly for dividers and input edges.

## Shapes

Cards, imagery frames, primary buttons, and search inputs share a friendly `12px` (`rounded-md`) corner radius. Nested badges and small tags step down to `8px` (`rounded`) or `9999px` (`rounded-full`) for pills.

```yaml
rounded:
  sm: 4px
  DEFAULT: 8px
  md: 12px
  lg: 16px
  xl: 24px
  full: 9999px
```

## Motion & Micro-interaction

Transitions are calm, tactile, and understated. Interactive hover states and color shifts settle in `150ms`, while drawers or filter panels decelerate smoothly over `250ms`.

```yaml
motion:
  state-change:
    duration: 150ms
    delay: 0ms
    timingFunction: ease-out
  surface-enter:
    duration: 250ms
    delay: 0ms
    timingFunction: cubic-bezier(0.2, 0, 0, 1)
  surface-exit:
    duration: 150ms
    delay: 0ms
    timingFunction: cubic-bezier(0.3, 0, 1, 1)
```

## Voice & Content Strategy

Copy is warm, grounded, and practical—focused on material craft (solid Sheesham wood, Belgian linen, hand-woven cane, matte brass) and clear Indian Rupee (`₹`) pricing with comma grouping (e.g., `₹42,990`). Buttons use specific action verbs ("Add to Cart", "Explore Living Room", "Filter Products").

## Components

Component implementations live as individual HTML sticker sheet files in
`components/`. Each file contains the canonical, styled HTML components with
`<!-- COMPONENT: name -->` comment markers. Read each file before use.

- **Button** → `@components/button.html` — `button-primary`, `button-icon`, `button-with-icon`
- **Card** → `@components/card.html` — `card-elevated`, `card-action`, `card-interactive`, `card-interactive-2`
- **Chip** → `@components/chip.html` — `chip-action`, `chip-input`, `chip-with-icon`
- **Searchbar** → `@components/searchbar.html` — `searchbar-standard`, `searchbar-with-suggestions`
- **Typography** → `@components/typography.html` — `typography-display`, `typography-body`, `typography-label`
