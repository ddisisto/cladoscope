# A self-similar interface

Cladoscopes configuring cladoscopes: every option is a choice in a tree, so the controls are views of the same kind as the data view, with the same rendering, navigation and memory. Code: `src/ui/` (`options.ts`, `templates.ts`; the `cladoscope/ui` entry point), the demo (`demo/main.ts`, `demo/index.html`, `demo/defaults.ts`). The wider idea is in [`../vision.md`](../vision.md).

## Model

- **A setting is a fork; its value is the fork's remembered leaf.** One `Memory` holds every setting, defaults seeded into it, saved state a snapshot applied over the seed. Settings never forget.
- **Data and code:** the tree is data (every option, its place, label, order, branch length, default, a plain value on each leaf). Code holds what a choice does (one generic binding, mostly "set this view option"), generators that expand ranges into leaves, and everything that isn't a discrete choice.
- **Not trees:** text entry (pasting data, search), drop zones, prose, errors and readouts stay ordinary HTML.
- **Data and controls are separate trees for now:** loading data replaces the data tree, which would otherwise disturb the settings. Joining them ("the main view is a component too") can come later.
- **Escapes:** anything that can hide or break the control surface needs a way back that doesn't depend on it (a key, or reset to the seed).

## The options tree

`optionsHierarchy(prefix)` / `optionsTree(prefix)` describe one element's options as a tree, grouped by the API's own structure (nested objects such as `draw`, `lens` and `interest` are groups; flat options get groups chosen in `options.ts`). Keys are paths, `prefix/group/setting/value`, stable and unique.

- **Exhaustive:** a record over every option key, described or explicitly excluded (`null`), so a new option nobody described fails the typecheck. Excluded: functions, `memory`, `root`, `simplify`, `theme`, `duration`, `spineAt`, `falloff`.
- **Discrete values:** continuous options get discrete sets. Options in tree distance (`grid`) are fractions of the tree's depth, scaled when applied.
- **Salience by length:** dense settings keep their values in one fork, set apart by branch length (`Setting.tier`, via `byStep` or `byList`): the coarsest tier full length, each finer one 2^-1.5 as long. Bend: flat and circle, then quarters, 0.05 steps, hundredths. With the interest cut a control shows coarse steps at a glance and fine ones near its value; with a log depth axis the short ones have room.
- `optionDefaults(tree)` gives seed entries; `readOptions(tree, memory)` reads a `setOptions` object back; `bindOptions(view, tree, memory)` keeps a view's options in step, passing only what changed.

## Templates

Three views worth keeping as starting points. Their settings live in the demo's defaults for now; their behaviour is in `src/ui/templates.ts`.

- **Main view:** the data. Any options.
- **Nav list** (the options panel, `navList`): a strip, orientation right, insertion order, fork names as branch labels, nearest-pick, interest cut and a mild lens. It can show any element's options tree, itself included.
- **Dial** (`dial`: a single setting, a subtree view with `root`):
  - Parks its focus at the setting's fork while idle, so it follows choices made elsewhere; engages on pointer or keyboard focus, just past the fork (where every value crosses), so nothing moves.
  - Click to set, with `nearest` and `midBranch`: a click near any branch lands on it and sets the depth the wheel steps at, so ticks stay coarse after a click on a long limb and fine after one further in. Scanning the pointer along the fork's edge reveals every increment as a ghost.
  - Turns under a window: a revealing pop-out (below) that opens only when the value moves, not on hover or on a click that sets the depth. The view is `extent` (5) times the window's height, spine anchored so the value stays centred; the clip opens to the whole dial, usable, until the pointer leaves (or `linger`, 700 ms, if it isn't on it).
  - Log depth axis, heavier lines, the value as text centred in the visible band.
- **Pop-out** (`popOut(slot, make, options)`): a view in a slot of the page, opening over its neighbours when its spine or proposal moves across threads (`opens: 'change'`, the default), so a click that only sets the depth along the spine, or looking around, leaves it shut, and the first step across opens it; or with `opens: 'use'` also on a click or the wheel in it, or keyboard focus arriving. A change made elsewhere opens it for `linger`; it's held open while the pointer or keyboard focus is in it. Never on the pointer arriving: it may be aiming at something already shown, which mustn't move under it. A click opens it (in either way) once it has landed, on the tree as it was. It closes when the pointer leaves, on Esc, and on a press outside it (touch has no pointer leave, so a touch leaving is ignored). The host's `data-popout` attribute (`open` or `closed`) is for the page to style: boxed while out (the panel's background and a shadow for an edge, since a border would change the box), transparent at rest; each switch refreshes the view's theme. Two ways to open:
  - **reveal:** the view is always its full size, `extent` times the slot's height and centred on it, and the slot clips it, opening the clip (the dial: resizing would refit the camera and lurch the value). It isn't clamped to the viewport, since moving it would move the value.
  - **grow** (the default): the view's natural height is capped by the slot's `max-height` at rest and raised while open (`cap`; by default `growth`, 2, times the resting cap, within the room down to the viewport's bottom edge or a scrolling ancestor's, which would clip it), so a fitted volume shows more: a bigger window on the tree, not all of it. The slot keeps the resting height, so the page doesn't move. A raised cap reaches the view through `view.resize()`, since a box below the old cap doesn't resize. Closing as the pointer leaves lowers the cap first (the template listens capturing, before the view's own leave), and the view re-reads it in its leave, so it refits once. A grown view needs a fitted volume with no floor to show more: a floor that folds values away folds them at any size.

## The demo's settings

One settings memory holds every element's settings under its own prefix (`main/`, `panel/`, `dial/`, and the recipe under `dataset/`). Defaults: the library's, then `demo/defaults.ts` over them, then what was saved in `localStorage`. Demo tabs share settings live through `storage` events. The page's button group runs Reset panel, Reset all and Copy defaults. Reset panel (also Ctrl+Shift+Backspace) and Reset all are the escapes; Copy defaults puts the settings that differ from the library's on the clipboard as the contents of `demo/defaults.ts`.

## Actions

A control's actions are zero-length leaves with `activate` on: the zero length is the convention that makes a leaf look and act like a button (its label sits at the fork, and a down or a click runs it without moving the focus). The last one used keeps the spine, like a choice. Values and actions don't share a fork, since running an action would replace the fork's remembered value. A flat fork of actions is a button group; an action that needs confirming can be a fork with its confirm below. Truly destructive actions should confirm outside the tree. With no run of their own, actions already read apart from settings; they're drawn as buttons, edged, glowing under the pointer (with or without `ghost`) and pulsing in the spine colour when run. Context menus will be built the same way.

## Option groups

Each group answers one question. **Navigation:** where moves go and what's remembered (`midBranch`, `wrap`, `sideways`, `trace`). **Input:** what the hand does (`keyboard`, `keys`, `pointer`, `wheel`, `nearest`, `ghost`, `activate`). Input stays apart from "controls", which means the dials and the control panel.

## Control shapes

| Control | Tree shape | Shown as |
| --- | --- | --- |
| Toggle | one fork, two leaves | the run to the active leaf |
| Radio group | one fork, n leaves | the run to the chosen leaf |
| Dial or slider | one dense fork of discrete values, tiered by length | the value in the spine band |
| Menu or nav | an indexed list, optionally nested, items linked to places or functions | the spine as breadcrumb |
| Button group | one fork of zero-length action leaves | the labels at the fork |
| 2D grid | swept with Shift as well | |

## The page

Agreed 2026-10-30 and being built (see the roadmap): the title, Page and Dataset are built; the Toolbox and Options are still HTML. Everything on the page is a tree, and everything exists to serve the main view, so nothing takes room from it.

```
title   |  main
--------|
column  |
 section|
 ...    |
```

- **Title:** top-left, the project's name (a logo later): a view of one zero-length action, on a transparent background. Running it shows or hides the column, so there is always a way back to it; with the column hidden it sits over main's corner, and a narrow window starts that way. It reads as a button until per-node label styling gives it a title's size.
- **Main:** all the remaining width and height. Everything about it lives on it, quietly (see view chrome).
- **Column:** a maximum width; split into sections, each a heading and one or more elements; hidden on a narrow viewport or by the title.
  - **Page:** a row of page-level actions, a view of zero-length leaves with `activate` opening downward at its natural height, two-line labels, on the page's own background with no border: page controls, not data (Reset panel, Reset all, Copy defaults; later templates and store defaults).
  - **Dataset:** the recipe as a tree, `dataset/` in the settings memory (so it's saved, reset and copied with the rest): **Shape** (a radio: Birth–death, Uneven rates, Bursts, Comb, Wide forks, Directory; the tests keep every generator), **Leaves** (a log slider of 19 values from 10 to 10k, tiered like the options tree: 10, 100, 1k, 10k full length; 20, 50, 200, 500, 2k, 5k a tier shorter; 15, 30, 70, 150, 300, 700, 1.5k, 3k, 7k shorter again; free input later), and **New tree** (an action, a new seed); 100 leaves of Birth–death by default. One view in a growing pop-out (see Templates), the panel's look (`midBranch` included, as in every control: see [navigation](navigation.md#moves)) with a fitted volume and no floor: about four lanes at rest (a 90 px cap), growing to twice that over the sections below while in use. Later loading (Newick, JSON hierarchy and CSV rows, by paste, upload or drop, errors with line and column, a choice of which fields become labels). The data the recipe makes is always a distinct tree, shown in main; pasted text stays HTML.
  - **Toolbox:** tools for the main view: the bend dial, and for now Fit focus, Fit all and branch labels as HTML; the rest to be decided.
  - **Options** (until the context menu): which element's options, and the nav list at its natural height, capped.
- **Context menu** on any element: a pop-up beside its target, dimming everything else until dismissed (Esc or a click outside), built from zero-length buttons: *edit* (the options panel for that element, in the pop-up), *reset this*, *copy config*, *paste config*; later *save / save as / load* templates. Fit focus and fit all go in main's.
- **Titles and labels:** section headings and control labels are plain HTML for now. Main is titled for the data it shows, which scales to tabs later.
- **View chrome** on main: its title in a corner, a dim "?" holding the help text, and optionally the hover info in a small box in a corner; the status bar goes.
- **Natural size:** each small view takes the height its shown tree needs (item count and label widths; see [geometry](geometry.md#camera)), so sections stack without clipping; the column sets the width, and scrolls when the sections overflow it.
- **Pop-outs:** anything that opens out over the base layer (the dial, a section that grows on interaction, a pop-up) is boxed while it's out, so it's clear where it ends, and blends into the page at rest.
- **No scrollbars where avoidable:** semantic zoom is better. Sequential sections, like the column's, compress into an accordion or tab group: each section's view at a volume that shows only its heading, expanding on use, collapsing others only when room runs out. To design with or after templates.
- **Escapes:** Esc and a click outside dismiss a pop-up; Ctrl+Shift+Backspace resets the panel; the title brings the column back.
