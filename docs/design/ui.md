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
  - Turns under a window: the view is `extent` (5) times the window's height, spine anchored so the value stays centred. When the value moves, the clip opens to the whole dial, usable, until the pointer leaves (or `linger`, 700 ms, if it isn't on it).
  - Log depth axis, heavier lines, the value as text centred in the visible band.

## The demo's settings

One settings memory holds every element's settings under its own prefix (`main/`, `panel/`, `dial/`). Defaults: the library's, then `demo/defaults.ts` over them, then what was saved in `localStorage`. Demo tabs share settings live through `storage` events. Each element's tree ends with a Settings group of actions the panel runs (Reset panel, Reset all, Copy defaults), as well as the buttons beside it. Reset panel (also Ctrl+Shift+Backspace) and Reset all are the escapes; Copy defaults puts the settings that differ from the library's on the clipboard as the contents of `demo/defaults.ts`.

## Actions

A control's actions are zero-length leaves with `activate` on: the zero length is the convention that makes a leaf look and act like a button (its label sits at the fork, and a down or a click runs it without moving the focus). The last one used keeps the spine, like a choice. Values and actions don't share a fork, since running an action would replace the fork's remembered value. A flat fork of actions is a button group; an action that needs confirming can be a fork with its confirm below. Truly destructive actions should confirm outside the tree. With no run of their own, actions already read apart from settings; they're drawn as buttons, edged, glowing under the pointer (with or without `ghost`) and pulsing in the spine colour when run. Context menus will be built the same way.

## Option groups

Each group answers one question. **Navigation:** where moves go and what's remembered (`midBranch`, `wrap`, `sideways`, `trace`). **Input:** what the hand does (`keyboard`, `pointer`, `wheel`, `nearest`, `ghost`, `activate`). Input stays apart from "controls", which means the dials and the control panel.

## Control shapes

| Control | Tree shape | Shown as |
| --- | --- | --- |
| Toggle | one fork, two leaves | the run to the active leaf |
| Radio group | one fork, n leaves | the run to the chosen leaf |
| Dial or slider | one dense fork of discrete values, tiered by length | the value in the spine band |
| Menu or nav | an indexed list, optionally nested, items linked to places or functions | the spine as breadcrumb |
| Button group | one fork of zero-length action leaves | the labels at the fork |
| 2D grid | swept with Shift as well | |

## Spec in progress

From the user, 2026-10-29, to finish together:

- **Context menu** on any view: *edit* (the options panel switches to that view, which is highlighted; the main view by default), *copy config*, *paste config*; later *save / save as / load* templates and *store defaults*.
- **Control panel:** the panel column gets two modes, a set of individual dials and controls, or the full options panel, raised by whatever needs it.
- **Data tree** across the top for loading and choosing data: Newick, JSON hierarchy and CSV rows, by paste, upload or drop, errors with line and column, a choice of which fields become labels. The fixture generators stay available.
