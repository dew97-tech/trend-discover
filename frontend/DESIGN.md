# Trend Discover: Open Ground design system

This document is the source of truth for the interface. Read it before adding UI and update it
when the system changes.

## The idea

Trend Discover answers one question: **which good topics are not crowded yet?** The interface
shows that answer as a map. Score runs up, crowding runs across, and the open zone sits top
left. Everything else is a calm, familiar tool.

The palette comes from survey maps: pine for the tool and its actions, marigold for ground
nobody has claimed.

## Principles

1. **The highlight colour means open ground, or where you are.** In the default theme it is marigold. It marks the map zone, the "Open" tag and
   the current page. Never use it for buttons, warnings or decoration.
2. **The main colour acts.** Primary buttons, links, selection and focus. Pine in the default theme.
3. **Evidence sits beside the finding.** Details dock next to the list they came from. Dialogs
   are for short, separate tasks such as confirming a delete.
4. **Work stays on screen.** Lists keep their rows while refreshing. Unsaved text survives a
   reload or an expired session.
5. **Plain words.** Name what the user controls. No eyebrows above headings, no uppercase
   labels, no filler.

## Type

| Role | Family | Token |
|---|---|---|
| Everything | Schibsted Grotesk Variable | `font-sans` |
| Code and logs only | JetBrains Mono | `font-mono` |

- Page title `text-2xl font-bold`, section title `text-base font-semibold`, body `text-sm`,
  meta `text-xs`. Nothing smaller than 12px.
- Use `tabular-nums` only on columns of numbers (tables and `dd` get it by default). This face
  also widens periods and commas in tabular mode, so never set it on prose.

## Color

Use semantic tokens. The default theme defines them for light and dark in `src/index.css`.

| Token | Use |
|---|---|
| `background`, `surface`, `surface-muted`, `surface-sunken` | Page, panels, hover and wells, logs |
| `rail`, `rail-foreground`, `rail-muted`, `rail-hover` | Navigation rail and sign-in panel |
| `highlight` | Marigold: open ground and current page |
| `primary`, `signal`, `signal-soft` | Actions, links, selected rows |
| `map-open`, `map-rest`, `map-zone` | Map marks and zone |
| `success`, `warning`, `danger`, `info` + `-soft` | Status, always as a soft/strong pair with a label |

### Themes

`src/themes.css` sets the same tokens for five more themes, chosen by `data-palette` on `<html>` (or on
any element, which is how Settings shows previews). Names are in `src/lib/palettes.ts`.

- A theme changes the ground, rail, main colour, highlight and map. Status colours stay the same, except in
  High contrast.
- Set every colour again for dark mode.
- `npm test` fails when a pair is hard to read (4.5:1 for text, 3:1 for shapes, 7:1 in High contrast) or
  when open ground cannot be told from the rest.

- Scores use one hue from light to dark. A low score is not an error, so it is never red.
- Color never carries meaning alone. Statuses have words, ranked map marks have numbers.

## Crowding

The API's `saturation` score is shown as **crowding**. Cut-offs live in `src/lib/scores.ts`:

| Label | Crowding |
|---|---|
| Open | under 25 |
| Filling up | 25 to 44 |
| Crowded | 45 and up |

They look low because the scorer rarely exceeds 60: a story in one of six sources lands near
13. **Open ground** is a score of 55 or more with crowding under 25.

## Layout

- Desktop (`lg` and up): 224px rail plus content, `max-w-[1280px]`.
- Phones: top bar and five bottom tabs. Calendar and Settings live in the account menu.
- The calendar is a month table on desktop and a list of days on phones. Dragging is a shortcut: the same
  move always works from the post's dialog or a day's add button.
- Trends docks a 420px inspector. Below `lg` it opens as a full-height dialog. The selected
  trend is in the URL (`/trends?trend=12`).
- The editor puts writing on the left and Preview, Quality or Visuals on the right. On phones
  "Write" becomes a fourth tab.
- Always give grids `grid-cols-1` at the base size, or long content widens the page on phones.
- Filters, tabs and search live in the URL.

## Shape and layers

- Radius: 6px chips, 8px controls, 10px panels, 14px dialogs.
- Panels have a border and no shadow. `shadow-overlay` is for overlays only.
- Stacking order: `--z-sticky` 30, `--z-overlay` 40, `--z-modal` 50, `--z-popover` 60,
  `--z-toast` 70. Popovers must stay above dialogs.

## Motion

- Buttons press to `scale(0.97)` in 150ms.
- Overlays use `overlay-motion`: 180ms in from their trigger, 120ms out.
- The command palette and page changes do not animate. They are used too often.
- Animate `scale`, `opacity` and color. Never `transition: all`, never layout properties.
- Reduced motion keeps fades and drops movement.

## Icons

Hugeicons, through `src/lib/icons.tsx`. Never import the package directly: the wrapper sets
stroke, size and `aria-hidden`. Icon-only buttons need an `aria-label`.

## Accessibility

- One main-coloured button per area. Everything beside it is `outline` or `ghost`.
- Tabs switch panels and must own one (`TabsContent`). For list filters and settings use
  `FilterGroup`.
- One `h1` per page and a skip link to `#main-content`.
- Rows are real buttons or links, with no controls nested inside them.
- Dialogs focus themselves on open and return focus on close. `ui/dialog.tsx` handles both.
- The map has a table view with the same data and links.

## Untrusted content

Feed and AI links go through `safeUrl()` before they become an `href`. Never use
`dangerouslySetInnerHTML`. The built app's Content Security Policy is in `vite.config.ts`.

## Export cards

Snippet cards are standalone images, not app surfaces. They keep a flat canvas, a `#0d1117`
code window and fixed token colors, so an export looks the same in both themes.

## Provenance

Guidance applied: `impeccable` (operate mode, craft floor, detector), `taste-skill` (workspace
and operations), `emilkowalski/skills` (design engineering and animation review).
