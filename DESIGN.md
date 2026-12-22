---
name: RAHA
description: The psychiatric record that remembers who said what, and when it was written down.
colors:
  loom-ground: "#0A0E0B"
  loom-surface: "#111813"
  loom-surface-raised: "#18211B"
  loom-field: "#0D130F"
  loom-line: "#263229"
  loom-line-strong: "#617464"
  loom-ink: "#E9EEDD"
  loom-ink-muted: "#BAC5B1"
  loom-ink-faint: "#9AA694"
  loom-heading: "#EEF3D8"
  loom-thread: "#B8CF5A"
  loom-thread-hover: "#CCE070"
  loom-thread-ink: "#D3E388"
  loom-thread-soft: "#222B12"
  loom-gold: "#F2C14E"
  loom-red: "#F0715F"
  loom-river: "#74BCD9"
  loom-plum: "#BBA0E3"
  loom-stone: "#B1AF9F"
  loom-bar: "#060907"
  asgard-ground: "#ECEEF1"
  asgard-surface: "#FAFBFC"
  asgard-surface-raised: "#E3E6EA"
  asgard-field: "#FFFFFF"
  asgard-line: "#CDD2D8"
  asgard-line-strong: "#7D8691"
  asgard-ink: "#141A21"
  asgard-ink-muted: "#3B4550"
  asgard-ink-faint: "#525C68"
  asgard-heading: "#10161D"
  asgard-crimson: "#9B1B30"
  asgard-crimson-hover: "#7C1426"
  asgard-crimson-soft: "#F5E1E4"
  asgard-olive: "#4C6A12"
  asgard-olive-ink: "#4C6412"
  asgard-gold: "#B8902A"
  asgard-red: "#B42318"
  asgard-river: "#2A6180"
  asgard-plum: "#6D5290"
  asgard-bar: "#161C23"
  print-ink: "#000000"
  print-paper: "#FFFFFF"
  print-rule: "#E8E8E8"
typography:
  display:
    fontFamily: "Michroma, Eurostile, Segoe UI, system-ui, sans-serif"
    fontSize: "33px"
    fontWeight: 400
    lineHeight: 1.2
    letterSpacing: "0.02em"
  headline:
    fontFamily: "Michroma, Eurostile, Segoe UI, system-ui, sans-serif"
    fontSize: "20px"
    fontWeight: 400
    lineHeight: 1.2
    letterSpacing: "0.02em"
  wordmark:
    fontFamily: "Michroma, Eurostile, Segoe UI, system-ui, sans-serif"
    fontSize: "33px"
    fontWeight: 400
    lineHeight: 1
    letterSpacing: "0.32em"
  title:
    fontFamily: "Atkinson Hyperlegible Next Variable, Segoe UI, system-ui, sans-serif"
    fontSize: "20px"
    fontWeight: 600
    lineHeight: 1.3
  body:
    fontFamily: "Atkinson Hyperlegible Next Variable, Segoe UI, system-ui, sans-serif"
    fontSize: "16px"
    fontWeight: 400
    lineHeight: 1.6
  label:
    fontFamily: "Atkinson Hyperlegible Next Variable, Segoe UI, system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 600
    lineHeight: 1.3
  mono:
    fontFamily: "Atkinson Hyperlegible Mono, ui-monospace, Cascadia Mono, Consolas, monospace"
    fontSize: "0.92em"
    fontWeight: 400
rounded:
  inner: "6px"
  sm: "8px"
  md: "12px"
  pill: "999px"
spacing:
  s0: "4px"
  s1: "8px"
  s2: "16px"
  s3: "24px"
  s4: "32px"
  s5: "48px"
  s6: "64px"
components:
  button-primary:
    backgroundColor: "{colors.loom-thread}"
    textColor: "{colors.loom-ground}"
    rounded: "{rounded.sm}"
    padding: "8px 24px"
    height: "40px"
  button-primary-hover:
    backgroundColor: "{colors.loom-thread-hover}"
  button-primary-asgard:
    backgroundColor: "{colors.asgard-crimson}"
    textColor: "{colors.asgard-field}"
    rounded: "{rounded.sm}"
    padding: "8px 24px"
    height: "40px"
  button-primary-asgard-hover:
    backgroundColor: "{colors.asgard-crimson-hover}"
  button-secondary:
    backgroundColor: "{colors.loom-surface}"
    textColor: "{colors.loom-ink}"
    rounded: "{rounded.sm}"
    padding: "8px 24px"
    height: "40px"
  input:
    backgroundColor: "{colors.loom-field}"
    textColor: "{colors.loom-ink}"
    rounded: "{rounded.sm}"
    padding: "8px 16px"
    height: "44px"
  card:
    backgroundColor: "{colors.loom-surface}"
    textColor: "{colors.loom-ink}"
    rounded: "{rounded.md}"
    padding: "24px"
  nav-item-active:
    backgroundColor: "{colors.loom-thread-soft}"
    textColor: "{colors.loom-ink}"
    rounded: "{rounded.sm}"
    padding: "8px 16px"
  tag:
    rounded: "{rounded.pill}"
    padding: "0 8px"
    height: "24px"
  topbar:
    backgroundColor: "{colors.loom-bar}"
    textColor: "{colors.loom-ink}"
    padding: "8px 32px"
    height: "56px"
---

# Design System: RAHA

## Overview

**Creative North Star: "The Time Loom"**

RAHA is a record that keeps two clocks for every fact, so the interface is built like the loom at the end of time: threads of evidence run up from the roots, pass through one bright knot of "now", and only what has been written down sits below the line. The dark theme, **Time Loom**, is near-black green with a golden-green thread for the brand and a single gold line for the present. The light theme, **Asgard**, is polished silver with steel ink and Thor crimson for the one action that matters on each screen. Both themes keep the same gold line, so "as of" always looks the same.

This is an Operate-mode product: clinicians and examiners read dense records for long stretches. Ambition shows as precision and restraint. Brand lives in a few exact details (the extended Michroma wordmark, the gold thread under the top bar, the Yggdrasil mark, the loom art on the sign-in screen) while every working surface stays flat, legible and quiet. Hyperlegible type, AA contrast in both themes and tabular numerals carry the clinical tone; the mythology is a frame, never decoration on top of patient data.

**Key Characteristics:**
- Two complete themes from one token set: Time Loom (dark, default) and Asgard (light), switched live and remembered per browser.
- One gold "now" line shared by both themes: the as-of marker, the loom knots and the focus ring.
- Extended display type for titles only; a hyperlegible sans for everything you read.
- Flat tonal layers with 1px lines; one pop shadow for floating menus.
- Every value on screen comes from the live database or a cited file; illustrative art is clearly art.

## Colors

A green-black loom lit by a golden thread, mirrored by a silver hall with a crimson banner.

### Primary
- **Golden Loom Thread** (`loom-thread`): the dark theme's brand and primary action fill (buttons, current item marker, selection wash, chart line 1). Hover lifts to `loom-thread-hover`; text-on-dark links use `loom-thread-ink`.
- **Thor Crimson** (`asgard-crimson`): the light theme's primary action, current navigation item and caret. Hover deepens to `asgard-crimson-hover`; the current item sits on `asgard-crimson-soft`.

### Secondary
- **Now Gold** (`loom-gold` dark, `asgard-gold` light): the as-of line, loom knots, the top bar thread and the focus ring. Also the tone for notices that need a second look.
- **Yggdrasil Olive** (`asgard-olive`, light) and the thread green (dark): success, "clinician observed" and every positive status. In Asgard the green semantics stay olive so red never means "fine".

### Tertiary
- **River** (`loom-river`, `asgard-river`): what the patient reported, and the PHQ-9 trend line.
- **Plum** (`loom-plum`, `asgard-plum`): what family reported.
- **Stone** (`loom-stone`): AI-generated summaries.
- **Ember Red** (`loom-red`, `asgard-red`): danger, item 9 flags, contradictions and failed checks.

### Neutral
- **Loom Ground** (`loom-ground`) and **Silver Hall** (`asgard-ground`): the page.
- **Loom Surface / Raised** (`loom-surface`, `loom-surface-raised`) and **Asgard Surface / Raised** (`asgard-surface`, `asgard-surface-raised`): cards, the rail, hovered rows.
- **Field** (`loom-field`, `asgard-field`): inputs, so a writable area always reads as a well, not a card.
- **Lines** (`loom-line`, `asgard-line`) for dividers; **strong lines** (`loom-line-strong`, `asgard-line-strong`) for input and button boundaries, which meet 3:1 against their surfaces.
- **Ink, muted ink, faint ink** for text in three steps; all pass 4.5:1 on every ground and surface in their theme.
- **Night Bar** (`loom-bar`, `asgard-bar`): the top bar stays dark in both themes, like the frame of a loom.
- **Print Ink, Paper and Rule** (`print-ink`, `print-paper`, `print-rule`): the print view only. Exports print black on white, whatever theme is on screen.

### Named Rules
**The Two Clocks Rule.** Gold means time and attention: the as-of line, the knots, the focus ring and notices to look at twice. It is never a brand fill or a decorative accent.

**The One Banner Rule.** Each screen has at most one primary-filled control. In Asgard that fill is crimson, so crimson must never mark an error; errors use Ember Red on its soft wash.

**The Speaker Hue Rule.** Who said a statement is always the same hue: clinician green, patient river, family plum, AI stone. A speaker tag never borrows another speaker's colour.

## Typography

**Display Font:** Michroma (with Eurostile, Segoe UI)
**Body Font:** Atkinson Hyperlegible Next Variable (with Segoe UI, system-ui)
**Label/Mono Font:** Atkinson Hyperlegible Mono (hashes, identifiers, formulas)

**Character:** An extended, engraved-steel display face for titles, against a typeface drawn for low-vision readers for everything clinical. Wide and ceremonial at the top of the page, plain and unmistakable in the record.

### Hierarchy
- **Display** (400, 33px, 1.2, +0.02em): page titles. Steps down to 26px under 900px wide.
- **Headline** (400, 20px, 1.2): section titles. Long reference pages (Calculations, System) step section titles up to 26px.
- **Wordmark** (400, 33px, 1.0, +0.32em): "RAHA" on the sign-in screen; 16px with +0.24em in the top bar.
- **Title** (600, 20px, 1.3): sub-section titles; card titles use 16px at the same weight.
- **Body** (400, 16px, 1.6): all reading text, capped at 68–75ch.
- **Label** (600, 13px, 1.3): field labels, rail group names, table headers.
- **Mono** (400, 0.92em): hashes, encounter ids, SQL and formulas.

The scale steps by the square root of phi: 13, 16, 20, 26, 33, 42.

### Named Rules
**The Wide Voice Rule.** Michroma is used at weight 400 for titles and the wordmark only. Body text, buttons, labels and numbers are never set in it.

**The Counted Numbers Rule.** Every number that can be compared (counts, scores, AUROC, latency) uses the text face with tabular numerals, so columns line up and digits never jump.

## Layout

An app shell: a sticky 56px top bar, a 240px left rail and a main column up to 1440px wide with fluid side padding (16px to 48px). Spacing is one scale on the 8px grid with 4px as the only half step: 8px inside a group, 16px between items, 24px around cards and between groups, 48px between page sections. Two-column views use a golden split (1.618 to 1). Reading text never runs past 75ch.

Under 900px the rail becomes a horizontal strip under the top bar and the database status is hidden. Under 960px the sign-in screen stacks: a 200px band of loom art above the form. Every screen works at 390px.

**The Eight-Point Rule.** Every margin, padding and gap is one of 4, 8, 16, 24, 32, 48 or 64px; `npm run check:spacing` enforces it.

## Elevation & Depth

Depth is tonal, not shadowed. The page sits on the ground colour, cards and the rail one step up, hovered rows and code blocks one more step, each separated by a 1px line. Only layers that float above content (the export menu, chart tooltips) cast a shadow.

### Shadow Vocabulary
- **Pop** (`box-shadow: 0 12px 32px rgb(0 0 0 / 0.45)` in Time Loom, `0 12px 32px rgb(20 26 33 / 0.16)` in Asgard): the export menu and any other floating menu. Chart tooltips keep the chart kit's own soft layered shadow.

**The Flat-At-Rest Rule.** Cards are flat with a 1px line. A shadow means "this is floating above the record", nothing else.

## Shapes

Gently rounded controls (8px) and containers (12px); fully round pills for tags, filter chips, progress bars and slider tracks; true circles for status dots, legend swatches and slider thumbs. A control nested inside an 8px field or chip (the show-password button, Sign out) uses the inner radius (6px) so the curves stay concentric. Borders are 1px. The one ornamental line in the system is the gold thread under the top bar, fading out at both ends.

**The Thread Not Stripe Rule.** Accents run as thin threads (1px lines, 2px knots), never as thick coloured side stripes on cards or alerts.

## Components

### Buttons
- **Shape:** gently rounded (8px), at least 40px tall; the large size is 48px.
- **Primary:** thread green on Loom ground in Time Loom; crimson on white in Asgard. 13px, weight 600, 8px by 24px padding.
- **Hover / Focus:** a lighter fill on hover, 1px press on active, and the gold 2px focus ring with 2px offset.
- **Secondary:** surface fill, strong-line border, ink text. **Danger:** red text and a red-tinted border that fills with the red wash on hover. Disabled drops to 45% opacity.

### Chips (if used)
- **Style:** filter chips are 32px pills with a strong-line border on the surface colour.
- **State:** the pressed chip inverts to ink on surface. Tags are 24px pills on a soft wash of their tone (green, gold, red, river, plum, stone) or outlined in the strong line.

### Cards / Containers
- **Corner Style:** 12px.
- **Background:** the surface colour on the ground.
- **Shadow Strategy:** none at rest (see Elevation & Depth).
- **Border:** 1px line.
- **Internal Padding:** 24px; card titles sit 16px above their content.

### Inputs / Fields
- **Style:** the field colour (darker than the card in Time Loom, white in Asgard), 1px strong-line border, 8px corners, 44px tall, 16px text.
- **Focus:** the gold focus ring; hover darkens the border to faint ink.
- **Error / Disabled:** errors appear in a reserved line under the form in Ember Red with `role="alert"`, so nothing shifts when one appears.

### Navigation
- **Top bar:** always dark (Night Bar) with the mark and the Michroma wordmark, the live database status, the theme switch and the signed-in chip with Sign out. A gold thread runs along its lower edge.
- **Rail:** 240px on the surface colour. Group names in 13px faint labels; items are 16px, weight 500, with a 16px icon. Hover adds a faint wash; the current page sits on the primary soft fill with the icon in the primary colour.
- **RAHA review:** overview, research/evidence, system/diagrams and demo views use keyboard-operable disclosure groups; the active group opens with the current route.
- **Collapsed desktop rail:** all disclosure groups remain open so every destination stays available as an icon.
- **Mobile:** the rail becomes a disclosure menu under the top bar; labels remain visible and touch targets are at least 44px.

### Loom slider (signature)
The time control on a record: a 6px track filled with the thread green up to the chosen moment, gold knots for every moment something was written down, and a gold pin with the time above the thumb. It is the record's "as of" control and the only slider in the product.

The doctor record keeps that control, its event/recorded-time summary and section jumps sticky beneath the top bar. Jump controls scroll to and focus their destination; reduced-motion preferences disable smooth scrolling. When both timestamps exist, the interface labels them **Event time** and **Recorded time**.

### Sign-in loom (signature)
An original canvas of warm gold, amber and bronze threads, with occasional teal and green. They begin to gather almost at once, turning the brass timing dial once as they meet and build one gently flowing braid. Medical note cards stay pinned to their source threads as the cables sway and light travels toward the knot and along the joined record. Asgard uses a more saturated brass, amber, teal and olive palette, a brighter core and stronger cable passes for vivid definition on silver; Time Loom keeps its existing soft luminous palette. It pauses off screen or in a hidden tab, draws one still woven frame under reduced motion and stays hidden from assistive technology.

## Do's and Don'ts

### Do:
- **Do** take every colour from the theme tokens so one rule works in Time Loom and Asgard.
- **Do** keep text at 4.5:1 and control boundaries at 3:1 against their surface in both themes.
- **Do** reserve space for loading, errors and late data (skeletons of the final height, a fixed error line) so the layout never jumps.
- **Do** show crisis lines (Tele-MANAS 14416, 112) as plain, readable text wherever item 9 or the sign-in screen appears.
- **Do** honour reduced motion: transitions drop to zero and the loom art stands still.

### Don't:
- **Don't** put a kicker or eyebrow label above a heading; context goes in a quiet line under the title.
- **Don't** hard-code hex colours in components. The print view (black on white) is the only exception.
- **Don't** use gold as a fill or decoration; it belongs to time and focus.
- **Don't** set body text, labels or numbers in Michroma.
- **Don't** add thick coloured side stripes to cards, alerts or list items.
