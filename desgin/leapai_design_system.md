---
name: "LeapAI — QA & Test Orchestration Design System"
description: "A clean, technical light-first design system anchored by LeapAI's circuit-diamond steel blue and warm amber-gold brand colors for developer and QA test management."
---

## Overview

LeapAI is a collaborative QA and test-scenario orchestration platform where developers publish structured test scenarios and QA testers execute them, record evidence, and submit locked reports. The interface is **Corporate / Modern** with a **Technical Minimalist** discipline: high-clarity data tables, glanceable progress bars, and unmistakable status iconography.

The visual identity pairs LeapAI's signature **Circuit Blue** (`#255891`) with **Amber Gold** (`#DD9529`) from the brand mark, grounded on cool alabaster surfaces (`#F9F9FE`) and crisp white cards (`#FFFFFF`). Every status—Passed, Failed, Blocked, and Untested—is communicated with both a distinct semantic color and a dedicated icon so test results remain unambiguous at a glance.

## Colors

The color system derives from the two brand colors in the LeapAI logo: deep steel blue (`#255891`) for primary navigation, actions, and focus states, and warm amber gold (`#DD9529`) for secondary highlights and brand accents.

- **Primary (`#004077` / `#255891`):** Used for primary actions (`Go to projects`, `Submit results`), active navigation highlights, and focus rings.
- **Secondary (`#845400` / `#DD9529`):** Derived from the inner amber diamond and `AI` wordmark; used sparingly for brand accents and warm highlights.
- **Semantic Test Statuses:** Strictly reserved for scenario execution states (`passed`, `failed`, `blocked`, `untested`) and never used decoratively. Every status pairs color with a distinct icon.

```yaml
colors:
  brand-blue: "#255891"
  brand-amber: "#DD9529"
  passed: "#4EA878"
  passed-text: "#1B6E46"
  passed-container: "#E6F5EC"
  failed: "#BA1A1A"
  failed-container: "#FFDAD6"
  blocked: "#B86E01"
  blocked-text: "#965800"
  blocked-container: "#FFF0D6"
  untested: "#EDEDF7"
  untested-border: "#C2C6D1"
  light:
    primary: "#004077"
    on-primary: "#FFFFFF"
    primary-container: "#255891"
    on-primary-container: "#FFFFFF"
    primary-tint: "#EBF1FF"
    on-primary-tint: "#00315D"
    secondary: "#845400"
    on-secondary: "#FFFFFF"
    secondary-container: "#FFB145"
    on-secondary-container: "#462A00"
    error: "#BA1A1A"
    on-error: "#FFFFFF"
    error-container: "#FFDAD6"
    on-error-container: "#93000A"
    background: "#F9F9FE"
    on-background: "#1A1C20"
    surface: "#F9F9FE"
    surface-container-lowest: "#FFFFFF"
    surface-container-low: "#F3F3F9"
    surface-container: "#EDEDF3"
    surface-container-high: "#E7E8ED"
    surface-container-highest: "#E2E2E7"
    on-surface: "#1A1C20"
    on-surface-variant: "#424750"
    outline: "#727781"
    outline-variant: "#C2C6D1"
  dark:
    primary: "#A4C9FF"
    on-primary: "#00315D"
    primary-container: "#255891"
    on-primary-container: "#FFFFFF"
    primary-tint: "#1C2F5A"
    on-primary-tint: "#D4E3FF"
    secondary: "#FFB95B"
    on-secondary: "#462A00"
    secondary-container: "#C68213"
    on-secondary-container: "#2A2A2A"
    error: "#FFB4AB"
    on-error: "#690005"
    error-container: "#93000A"
    on-error-container: "#FFDAD6"
    background: "#111317"
    on-background: "#E2E2E7"
    surface: "#111317"
    surface-container-lowest: "#0C0E12"
    surface-container-low: "#1A1C20"
    surface-container: "#1E2024"
    surface-container-high: "#282A2E"
    surface-container-highest: "#333539"
    on-surface: "#E2E2E7"
    on-surface-variant: "#C2C6D1"
    outline: "#8C919B"
    outline-variant: "#424750"
```

## Typography

A technical, high-legibility three-family pairing: **Red Hat Display** for page titles and metric figures, **Instrument Sans** for navigation, table cells, and body copy, and **Source Code Pro** for scenario IDs and technical metadata. Numeric counts, ratios, and timestamps use `tabular-nums` so columns align cleanly.

```yaml
typography:
  display-lg:
    fontFamily: "Red Hat Display"
    fontSize: 36px
    fontWeight: 700
    lineHeight: 44px
    letterSpacing: -0.5px
  display-lg-mobile:
    fontFamily: "Red Hat Display"
    fontSize: 28px
    fontWeight: 700
    lineHeight: 36px
    letterSpacing: -0.25px
  headline-lg:
    fontFamily: "Red Hat Display"
    fontSize: 24px
    fontWeight: 700
    lineHeight: 32px
    letterSpacing: -0.25px
  headline-md:
    fontFamily: "Red Hat Display"
    fontSize: 20px
    fontWeight: 600
    lineHeight: 28px
    letterSpacing: -0.15px
  title-md:
    fontFamily: "Instrument Sans"
    fontSize: 16px
    fontWeight: 600
    lineHeight: 24px
    letterSpacing: 0px
  body-lg:
    fontFamily: "Instrument Sans"
    fontSize: 15px
    fontWeight: 400
    lineHeight: 22px
    letterSpacing: 0px
  body-md:
    fontFamily: "Instrument Sans"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 20px
    letterSpacing: 0px
  label-lg:
    fontFamily: "Instrument Sans"
    fontSize: 14px
    fontWeight: 600
    lineHeight: 20px
    letterSpacing: 0px
  label-md:
    fontFamily: "Instrument Sans"
    fontSize: 12px
    fontWeight: 600
    lineHeight: 16px
    letterSpacing: 0.2px
  label-sm:
    fontFamily: "Instrument Sans"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 16px
    letterSpacing: 0.25px
  mono-sm:
    fontFamily: "Source Code Pro"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 16px
    letterSpacing: 0px
```

## Layout & Spacing

Desktop screens use a persistent `240px` left navigation rail paired with a fluid main workspace (capped at `1280px` content width) with `24px`–`32px` page padding. Tables give generous width to the primary entity column (`Project`, minimum `280px`–`340px` or `minmax(280px, 2.2fr)`) so project titles never wrap word-by-word across narrow tracks. All spacing follows a strict `4px` / `8px` grid.

```yaml
spacing:
  gutter-xs: 4px
  gutter-sm: 8px
  gutter-md: 16px
  gutter-lg: 24px
  gutter-xl: 32px
  section: 24px
  page-margin: 32px
```

## Elevation & Depth

Hierarchy relies on **Tonal Layering** and **Low-contrast Outlines** (`1px` `outline-variant` borders on `#FFFFFF` cards over `#F9F9FE` canvas), avoiding heavy drop shadows. Interactive rows and segmented controls use subtle surface shifts (`surface-container-low` on hover, `primary-tint` on active selection).

## Shapes

Crisp, modern geometry: `8px` (`DEFAULT`) for buttons, segmented tabs, and inputs; `12px` (`md`) for summary cards and data tables; `4px` (`sm`) for scenario result blocks; and `full` (`9999px`) for status pills and user avatars.

```yaml
rounded:
  sm: 4px
  DEFAULT: 8px
  md: 12px
  lg: 16px
  full: 9999px
```

## Motion & Micro-interaction

Motion is crisp and functional. Button hovers, tab switches, and table row highlights respond within `120ms` using `ease-out` on color and opacity only. Nothing bounces or loops.

```yaml
motion:
  state-change:
    duration: 120ms
    delay: 0ms
    timingFunction: ease-out
  surface-enter:
    duration: 200ms
    delay: 0ms
    timingFunction: cubic-bezier(0.2, 0, 0, 1)
```

## Voice & Content Strategy

- **Tone:** Direct, factual, and operational. No marketing fluff.
- **Capitalisation:** Sentence case for headings, labels, navigation items, and buttons (`Go to projects`, `Needs testing`, `Scenarios tested`).
- **Terminology:** Consistent terms across roles: *Project*, *Use case*, *Scenario*, *Passed*, *Failed*, *Blocked*, *Untested*, *Ready*, *In progress*, *Submitted*.
- **Numbers & Dates:** Use `tabular-nums` for all counts (`7 of 14`) and `DD MMM YYYY` for dates (`29 Dec 2026`).

## Components

Component implementations live as individual HTML sticker sheet files in
`components/`. Each file contains the canonical, styled HTML components with
`<!-- COMPONENT: name -->` comment markers. Read each file before use.

- **Badge** → `@components/badge.html` — `badge-numeric`, `badge-dot`
- **Button** → `@components/button.html` — `button-primary`, `button-icon`, `button-with-icon`
- **Card** → `@components/card.html` — `card-elevated`, `card-action`, `card-interactive`, `card-interactive-2`
- **Table** → `@components/table.html` — `table-standard`, `table-interactive`, `table-selectable`
- **Tabs** → `@components/tabs.html` — `tabs-horizontal`, `tabs-with-icon`
