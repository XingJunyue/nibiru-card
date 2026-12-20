---
version: alpha
name: Pearl Lagoon
description: "A hushed, literary iOS style: every screen floats on a full-bleed pearl-grey lake surface painted in soft blurred swells, with fine Baskerville lettering in a single slate ink and all controls cut from Liquid Glass. Content sits on frosted white veils with a bright 1pt rim; small labels are tracked SF Pro capitals. There is no chromatic UI accent — emphasis is carried by solid ink alone."
colors:
  primary: "#1A2126"
  accent: "#C3CED2"
  light:
    canvas: "#D6DCDB"
    water-top: "#C3CED2"
    water-warm: "#E9E6DA"
    water-low: "#D3D8D4"
    water-deep: "#B7C2C6"
    sunlight: "#FFF4DA"
    mist: "#DDE3E3"
    swell-light: "#FFFCF2"
    swell-dark: "#5C717B"
    ink: "#1A2126"
    secondary: "#1A21269E"
    tertiary: "#1A212661"
    hairline: "#1A21261F"
    frost: "#FFFFFF57"
    frost-strong: "#FFFFFF75"
    frost-rim: "#FFFFFFB3"
    chip: "#FFFFFFD1"
    tag: "#FFFFFF99"
    selected-well: "#1A212617"
    shadow: "#2F44501A"
    on-ink: "#FFFFFF"
typography:
  wordmark: { fontFamily: Baskerville, fontSize: 46px, fontWeight: 400, lineHeight: 1.1 }
  figure: { fontFamily: Baskerville, fontSize: 52px, fontWeight: 400, lineHeight: 1.0 }
  display: { fontFamily: Baskerville, fontSize: 38px, fontWeight: 400, lineHeight: 1.1 }
  title: { fontFamily: Baskerville, fontSize: 34px, fontWeight: 400, lineHeight: 1.1 }
  stat: { fontFamily: Baskerville, fontSize: 30px, fontWeight: 400, lineHeight: 1.1 }
  card-title: { fontFamily: Baskerville, fontSize: 22px, fontWeight: 400, lineHeight: 1.15 }
  reading: { fontFamily: Baskerville, fontSize: 18px, fontWeight: 400, lineHeight: 1.5 }
  quote: { fontFamily: Baskerville Italic, fontSize: 20px, fontWeight: 400, lineHeight: 1.4 }
  aside: { fontFamily: Baskerville Italic, fontSize: 16px, fontWeight: 400, lineHeight: 1.2 }
  body: { fontFamily: SF Pro, fontSize: 14px, fontWeight: 400, lineHeight: 1.4 }
  input: { fontFamily: SF Pro, fontSize: 16px, fontWeight: 400, lineHeight: 1.2 }
  button: { fontFamily: SF Pro, fontSize: 15px, fontWeight: 600, lineHeight: 1.0 }
  chip: { fontFamily: SF Pro, fontSize: 13px, fontWeight: 500, lineHeight: 1.0 }
  bar-title: { fontFamily: SF Pro, fontSize: 12px, fontWeight: 600, lineHeight: 1.0, letterSpacing: 1.6px }
  eyebrow: { fontFamily: SF Pro, fontSize: 10.5px, fontWeight: 600, lineHeight: 1.0, letterSpacing: 1.4px }
rounded:
  stat-tile: 22px
  note-card: 26px
  panel: 28px
  reading-sheet: 34px
  pill: 9999px
  glass-circle: 9999px
spacing:
  chrome-margin: 16px
  title-margin: 22px
  dock-margin: 22px
  card-padding: 18px
  sheet-padding: 24px
  card-gap: 13px
  panel-gap: 11px
  title-top: 18px
  glass-circle: 44px
  composer-height: 56px
  dock-height: 58px
---

# Design System: Pearl Lagoon (iOS)

All dimensions are iOS points (front matter writes `px`; 1px = 1pt). Reference device: iPhone 17 Pro, 402pt wide. Light mode is the only look. Translucent tokens are written as `#RRGGBBAA`. `lineHeight` values are approximate ratios; the exact source values are the line-spacing figures in §3.

## 1. Visual Theme & Atmosphere

Pearl Lagoon is a page laid on still water. There is no flat background colour anywhere: every screen is a full-bleed lake surface painted procedurally — a vertical pearl gradient, a pool of warm light right of centre, then three layers of blurred ellipses (broad swells, fine ripples, small glints) that grow larger toward the bottom so the water recedes into a mist veil at the top.

Over that surface the interface is almost weightless. Lettering is **Baskerville**, always regular weight, in one slate ink (`#1A2126`); italics carry asides, counts and quotations. Small labels switch to SF Pro semibold capitals with wide tracking. Chrome — round buttons, the composer, the tab capsule, the editing toolbar — is real **Liquid Glass**. Content panels are a second, quieter material: a white veil over thin blur with a bright rim and a long soft shadow.

Colour is deliberately absent from the controls. The only solid object on any screen is a slate-ink capsule or disc, used once: the `Done` button, today's date, the end point of the chart.

**Key Characteristics:**
- Full-bleed pearl-grey water on every screen, never a flat fill; warm light pooled at 62% width / 42% height
- Baskerville regular for wordmark, titles, figures and reading text; Baskerville Italic for asides and quotes
- SF Pro 10.5–12pt semibold capitals, +1.4 to +1.6 tracking, for dates, bar titles and captions
- Liquid Glass (`.glassEffect(.regular)`) for all chrome: 44pt circles, 56–58pt capsules
- Frosted panels: 34% white over ultra-thin blur, 1pt white-70% rim, shadow `#2F4450` 10% / r18 / y8
- Monochrome emphasis: solid ink is the only "accent"; white veils (60–82%) mark chips and tags
- Large continuous corner radii, 22–34pt, plus full capsules

## 2. Color Palette & Roles

### Ink
- **Ink** `#1A2126`: all titles, figures, icons, the chart line, written-day discs, the `Done` capsule.
- **Secondary** — ink at 62%: excerpts, italic asides, tracked captions, tile labels.
- **Tertiary** — ink at 38%: unselected tabs, weekday letters, axis labels, future dates.
- **Hairline** — ink at 12%: the 1pt rule under a title and the toolbar divider.

### Water (backdrop only)
- Vertical gradient `#C3CED2` → `#D6DCDB` → `#E9E6DA` → `#D3D8D4` → `#B7C2C6`.
- **Sunlight** `#FFF4DA` at 55%, radial, fading to clear over 0.95 × width.
- Swells `#FFFCF2` 62% / `#5C717B` 36% (blur 11); ripples `#FFFFFA` 55% / `#4F6570` 26% (blur 2.6); glints `#FFFDF0` 75% (blur 1.6).
- **Mist** `#DDE3E3` at 75% fading out over the top 30%, then a whole-screen wash of `#E9EBE6` at 8%.

### Surfaces
- **Frost** — white 34% + `.ultraThinMaterial` + 1pt white-70% rim. The reading sheet raises the veil to 46%.
- **Chip** — white 82% (cover prompts). **Tag** — white 60–65% (tags inside panels, the trend pill).
- **Send well** — white 55% disc inside the glass composer. **Selected tab** — ink at 9% capsule.
- **Shadow** `#2F4450` at 10%, radius 18, y 8 — the only shadow in the system.

The `accent` token `#C3CED2` names the lagoon's cool pearl; it lives only in the water. Do not use it for controls.

Contrast (against the gradient stops, before swells): Ink on water 9.0–13.0:1; Ink on a frosted panel about 11–14:1; white on Ink 16.3:1. Secondary lands near 3.6–4.4:1, so it is reserved for supporting lines, never the main reading text. Tertiary is about 2.1–2.3:1 and is label-only.

## 3. Typography & Hierarchy

| Role | Font | Size | Weight | Tracking | Use |
|---|---|---|---|---|---|
| Figure | Baskerville | 52pt | 400 | 0 | The one hero number on the review screen |
| Wordmark | Baskerville | 46pt | 400 | 0 | Cover name under the emblem |
| Display | Baskerville | 38pt | 400 | 0 | Screen titles |
| Title | Baskerville | 34pt | 400 | 0 | Entry title on the reading sheet, line spacing −2 |
| Stat | Baskerville | 30pt | 400 | 0 | Numbers in the three small tiles |
| Card title | Baskerville | 22pt / 20pt | 400 | 0 | Note titles; panel headings at 20pt |
| Reading | Baskerville | 18pt | 400 | 0 | Entry paragraphs, line spacing 6, ink 88% |
| Quote | Baskerville Italic | 20–21pt | 400 | 0 | Pull quote (line spacing 5), cover tagline |
| Aside | Baskerville Italic | 15–17pt | 400 | 0 | Counts, word totals, footer motto |
| Body | SF Pro | 14pt | 400 | 0 | Card excerpts, line spacing 3 |
| Input | SF Pro | 16pt | 400 | 0 | Composer placeholder |
| Button / pill | SF Pro | 15pt / 14pt | 600 / 500 | 0 | `Done`; glass text pill |
| Chip / tag | SF Pro | 13pt / 11–12pt | 500 | 0 | Prompt chips; tag pills |
| Bar title | SF Pro | 12pt | 600 | +1.6 | Centred uppercase title between glass circles |
| Eyebrow | SF Pro | 10–10.5pt | 600 | +1.2 – +1.4 | Dates, privacy line, axis ends |

Principles: Baskerville is never bolded — hierarchy comes from size and from roman versus italic. A serif number is always followed by an italic unit or a sans label, never a serif caption. Uppercase belongs only to tracked SF Pro labels.

## 4. Component & Surface Craft

- **Emblem**: a filled teardrop above three concentric elliptical ripples, 1.5-unit round-capped strokes on a 60-unit grid, the outer ring broken into arcs. Drawn in ink at 62pt on the cover.
- **Glass circle**: 44pt Liquid Glass disc, icon at 0.36 × diameter, medium weight, ink. Used in pairs at the top corners.
- **Glass pill**: 44pt capsule, 16pt horizontal padding, 14pt medium label.
- **Composer**: 56pt glass capsule; `plus` (17pt, ink 75%), 16pt placeholder in Secondary, then a 36pt white-55% disc holding a 14pt semibold up-arrow. Leading inset 18pt, trailing 10pt.
- **Prompt chip**: 36pt capsule, white 82%, 12pt icon + 13pt medium label, 13pt side padding, 8pt between chips.
- **Note card**: frosted, 26pt radius, 18pt padding. Row one: tracked date left, tag pill right (22pt high, white 60%, 11pt medium). Then a 22pt serif title and a two-line 14pt excerpt.
- **Reading sheet**: frosted at 46%, 34pt radius, padding 24 / 26 top / 24 bottom. Tracked timestamp, 34pt title, 1pt hairline, 18pt paragraphs, an italic pull quote beside a 1.5pt ink-50% rule, tags (26pt high, white 65%) at the foot.
- **Dock**: a glass capsule holding three tabs (17pt icon over 10.5pt semibold label, 50pt high, 4pt inset) plus a separate 58pt glass compose disc, 12pt apart. The selected tab gets an ink-9% capsule and full ink; others drop to Tertiary.
- **Editing toolbar**: 58pt glass capsule with four 17pt icons, a 1 × 22pt hairline, an italic word count; beside it the solid ink `Done` capsule (58pt high, 20pt padding, white 15pt semibold).

## 5. Layout, Spacing & Rhythm

- Chrome and panels use a 16pt side margin; screen titles indent to 22pt so the serif optically aligns with panel text; the dock sits at 22pt.
- Top bar is a fixed 44pt row, 4pt under the safe area: glass circle · tracked title · glass circle.
- Title block 18pt below the bar; first panel 14pt below the title; note cards 13pt apart; stat panels 11pt apart.
- The cover is centred and sparse: emblem → wordmark → italic tagline → composer (28pt gap) → chips (12pt gap), with the motto and lock caption pinned 18pt above the bottom edge.
- Nothing is opaque edge to edge. Water must stay visible in the margins, between panels and behind the dock.

## 6. Data, Media & Interactive States

- **Trend line**: 120pt tall, one 1.6pt ink curve with smooth cubic joins and round caps; area beneath filled ink 16% → 0%; three dashed guides (ink 7%, dash 2/5). The last point is an 8pt ink disc on a 16pt white-80% halo. Axis ends are tracked 10pt Tertiary labels.
- **Trend pill**: 24pt capsule, white 60%, 10pt arrow + 12pt semibold percentage in ink 80%.
- **Stat tiles**: three equal frosted tiles, 84pt high, 22pt radius — 30pt serif number over a 12pt sans label.
- **Writing calendar**: 7 columns of 24pt cells, 8pt row gap. Written day = ink-78% disc, white 10.5pt semibold numeral. Today = full ink disc. Missed day = 1pt ink-30% ring with a Secondary numeral. Future days = bare Tertiary numerals.
- **Imagery**: the water is the only image. It is seeded per screen so each view shows a different stretch of the same lake.
- **Selection**: a faint ink well or a solid ink disc. Never a colour change.

## 7. Do's & Don'ts

**Do**
- Keep the water full-bleed behind every screen and let it show between panels.
- Set all titles, figures and long-form text in Baskerville regular; use italic for asides.
- Use Liquid Glass for chrome and the white-veil frost for content — two materials, two jobs.
- Limit solid ink fills to one object per screen.
- Keep corners generous (22–34pt) and rims at 1pt white.

**Don't**
- Don't introduce a hue for buttons, links, charts or selection.
- Don't bold the serif, and don't set captions in serif capitals.
- Don't place panels on a flat or opaque background, or stack frost on frost.
- Don't add hard borders, dark dividers or heavy drop shadows.
- Don't put Secondary or Tertiary ink on long reading text.
