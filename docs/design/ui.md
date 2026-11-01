# A self-similar interface

Cladoscopes configuring cladoscopes: every option is a choice in a tree, so the controls are views of the same kind as the data view, with the same rendering, navigation and memory. Code: `src/ui/` (`options.ts`, `templates.ts`, `specs.ts`, `page.ts`; the `cladoscope/ui` entry point), the demo (`demo/main.ts`, `demo/index.html`, `demo/defaults.ts`, `demo/specs.ts`). The wider idea is in [`../vision.md`](../vision.md).

## Model

- **A setting is a fork; its value is the fork's remembered leaf.** One `Memory` holds every setting: an element's defaults and spec written into it, its saved local changes over them (see [Specs](#specs)). Settings never forget.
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

One settings memory holds every element's settings under its own prefix: `main/`, `panel/`, `dial/`, the recipe under `dataset/`, and the page's controls under `buttons/`, `title/` and `datasetView/` (the dataset's view, its look apart from its recipe). Each look is a spec over the library's defaults (see [Specs](#specs)); the recipe has `demo/defaults.ts`'s entries as defaults instead. Only local changes are saved in `localStorage`, so a changed spec or default reaches every element that hasn't changed that setting itself; a saved snapshot from before specs reads as changes, the entries matching the defaults dropping out. Demo tabs share settings live through `storage` events. The page's button group runs Reset panel, Reset all and Copy defaults. Reset panel (also Ctrl+Shift+Backspace) and Reset all are the escapes; Copy defaults puts the main view's, the panel's, the dial's and the recipe's settings that differ from the library's on the clipboard as the contents of `demo/defaults.ts`, whose entries for the three views are their specs.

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

## One focus

Agreed 2026-11-01; built. The page has one focus, wherever the person is working, so colour goes only where attention is.

- **The active element** is the one last engaged by any input: the pointer arriving, a click or a touch, a press on its title, or keyboard focus (Tab) reaching it. Only it draws its spine in the spine colour, the **present**.
- **Past, present and future.** Every other element draws its spine as the **past**: like the ghost, but dimmer. The ghost (`ghost`, a preview of where a click would go) is the **future**, and only the active element shows one. An element is never drawn with both a past and a future.
- **Idle behaviour** (`idle`), what an element does when it stops being active:
  - `park`: its focus returns to its root or fork (as the dial does now), and its spine follows choices made elsewhere live. Simple controls park: dials, the panel, the dataset.
  - `stay`: its focus stays where it was, and its spine holds its path even when the shared memory changes under it; a brief glow round its edge shows that something changed. Engaged again, it keeps its own path, and its next choice writes the memory as usual.
  - `lock`: as `stay`, and its path in the shared memory is locked: other views can navigate there freely, but their choices on it don't reach the memory, and the locking element glows when one is refused. Main locks. A click on the element (its title or anywhere in it) engages it and releases the lock. See [navigation](navigation.md#shared-memory-and-subtree-views).
- **`Page`** (`cladoscope/ui`) holds the one focus: `page.add(view)` (the first added starts active), and each view emits `engage` on any input (pointer arriving, press, wheel, key, keyboard focus), on which the page makes it active (`view.setActive`, `activechange`) and every other idle. It never lays anything out. A dial takes the page as an option; on its own, it's active while the pointer or keyboard focus is on it, as before. The demo puts every view on one page: main locks (`demo/defaults.ts`), the rest park.
- **Titles:** every element has a title drawn on its canvas, a target of its own standing for its tree's root. A press on it engages the element with its focus on the existing spine (so a lost pointer track costs nothing); on an element already engaged there, it grows it (see Growth). It gives touch and the keyboard a target that means "this element".

## Specs

A **spec** is a named set of settings: a reference to another spec it's based on, and the settings it changes over that. The name came from a friend who saw a circle of random data and thought of character specs in video games. Code: `Specs`, `bindSpec` (`src/ui/specs.ts`).

- **What it covers:** anything that conforms to the options API, a whole element's options or any part of them. A spec's settings are `[setting, value]` pairs relative to an element's prefix (`['lens/depth', '2']`), so a "subtle lens" spec applies to any element's lens. Settings an element's tree doesn't have are skipped.
- **Cascade:** an element's settings are its own local changes, over its spec (its bases first, then its own), over its defaults (the tree's, then any given to `bindSpec`). The pane level (over its pane's spec, over the panes above) arrives with [panes](#panes).
- **The memory holds the result.** `bindSpec(tree, memory, specs)` writes the cascade into the shared memory, so views, bindings and nav lists read settings as before. A local change is any setting whose value differs from what the cascade below gives; a setting changed back to the spec's value is no change. `changes()` is what to save, `load(changes)` applies saved ones (none resets the element, spec choice included).
- **Choosing a spec keeps local changes:** the settings that came from the old spec are replaced by the new one's, and the element's own changes stay on top. A spec redefined (`specs.define`) reaches every element using it, or a spec based on it, the same way.
- **Edits stay local** until saved: *save* writes them into the spec, changing every element that uses it; *save as* makes a new spec. Save, save as and load arrive with the context menu.
- **Self-hosting:** an element's spec is itself a setting, a `spec` fork first in its options tree (`optionsTree(prefix, { specs, spec })`), a leaf per spec, the element's own the default; *save as* will add a leaf. The demo's first specs are the looks it had, each named for its most general form: Data view (the main view), Menu (the options panel and the dataset), Dial (from `demo/defaults.ts`), Button row (the page's buttons) and Button column (the title, based on Button row, opening rightwards), in `demo/specs.ts`.
- Not to be confused with the control templates above (`navList`, `dial`, `popOut`), which are code.

## Panes

The window divides into **panes**: boxes of elements, described as data, drawn by the page however it likes (the demo: CSS flex). `panes(container, root, { page })` (`src/ui/panes.ts`) builds the boxes (`[data-pane]` with `data-layout`, `[data-element]` with `data-state`: `open`, `folded`, or `peek` while popped up; each element's content in a `[data-host]`) and decides which elements fold; it never decides sizes beyond that. The page keeps the one focus (`Page`) and binds specs, with `paneSpecs(root, id)` giving `bindSpec` an element's pane specs as `under`. The demo's column is a pane: the buttons, the dataset, a row of the dial and the toolbox (HTML), the panel's "Options for" select (HTML), and the panel.

```
pane    = { layout: 'row' | 'column', spec?, children: [element | pane] }
element = { id, title, spec?, size?, make(host) → view } | { id, title, html }
```

- **Rows and columns only:** grids are nested panes. Things inside respond to the room they get, and may jostle, with care: nothing changes shape under the pointer except as below.
- **`make(host)`** builds the element's view (a menu, a dial, a pop-out, a plain view) in the box the library gives it; the page binds its spec and options and adds it to the page's one focus. The description stays part code until "This page as data" needs it whole (perhaps as an action that calls the same `make` into its own subtree, with its own memory).
- **A pane's settings** are its spec, which its elements inherit (between an element's spec and its defaults in the cascade), and a size hint per child (`natural`, `fill` or a fixed size). Nothing chooses a pane's spec from the interface until the context menu.
- **Not everything is a tree:** an element can be plain HTML (text entry, pasted data, prose, errors; for now the toolbox's buttons), with a title but no focus or spine. Later the same might go inside lanes or a widened spine.

### Minimum size and folding

- **An element's label is its root,** structurally. Each element shows its focus ring exactly once: inside the tree, or at the label when the focus is at the root or the tree is folded away. The active element draws it live, the others as the past, so only one is ever lit.
- **Minimum size:** a height, by default the root's children plus three lanes at 20 px each, the title's row and margins; or the element's `min`. A natural-sized view rests at its share by length and volume, never below it (its host's max-height, which a pop-out takes as its resting cap; see [Lengths in the page tree](#lengths-in-the-page-tree)). The dial's minimum is its window.
- **Below its minimum, an element folds:** the title holds its place and size, the tree folds away, and the focus ring sits at the label, staying there for as long as it's folded, popped up or not, so it's always clear what a click toggles. A folded element still holds its spine: the ring's dot is filled if there's a thread to follow (the spine runs past the root), hollow if not.
- **Design constraint:** the smallest screen that shows a pane has room for every element in it at its minimum. Bigger screens show more; switching layouts by size comes later. When room runs short, elements larger than their minimum shrink to it first (CSS, with flex); then they fold, by the interest cut on the page tree (see [Lengths in the page tree](#lengths-in-the-page-tree)), and unfold as room returns. Only columns fold, and only their own elements: room is short in height. A row's elements fold too, to come (agreed 2026-11-02): each to one rolled-up lane, its label as its text over a line of whatever length, working as the full element does once engaged though it starts smaller (the dial in its row: its shape now only lets more of its visual language through at once; it's the full dial whenever it's needed). Folding is decided again on a resize of the pane and on a press on a label (`layout()` too, as after an element's tree changes), never as the active element changes.
- **Dwelling on a folded element** pops it up at its minimum size, floating over its neighbours so nothing else moves, the tree drawn and usable below its label but the ring still at the label, held still where it was: if the preview is what's wanted and nothing above needs to resize, the element is already where it will be, and the click can come before the change is even seen. **A click on the label** toggles it folded or unfolded, only if the focus is already there (at the root); folding moves the ring to the label and the pane reflows, but the floating pop-up stays until the focus leaves it entirely. The pointer shows how it could change things, minimally; the click commits.
- **A folded label rolls up its spine** (popped up, it's the title alone: the tree below shows the path): after the title, the path to the spine's end, as `draw.rollUp` does for a folded fork (`Main view · Layout · Bend · 0.70`), so a folded element shows what was last done in it. When it's too long for the box, middle steps drop first; the title and the end stay.

### The label at the root

Agreed 2026-11-02. An element's label is its root, structurally, and it sits on the root's **stem**: the stretch of spine before the first fork, its length the root's own branch length. The stem is the label's room, and an underline tying the label to what it heads.

- **The stem is real, positive length:** the root keeps its own branch length (a subtree view's root, its branch), and the root sits that far in from where the stem starts: the camera's fit leaves room for it, and the spine runs on along it in place of the old stub. Distances, the axis and readouts still measure from the root, and the interest cut's longest branch already skips the root, so neither changes. The builders default every length to 1, the root's included, so trees we author have stems by default; data has none unless it says so: Newick's root has a stem only where one is written, and the demo's generated data sets 0. Built where the spine runs across (the dataset, the panel, the dial); otherwise it's turned to lie under the label (see [The label at the root](#the-label-at-the-root)), and a bent view keeps its root at the centre.
- **Where the spine is upright,** the stem turns to lie under the label at the top-left, so the label has its length under it as a label on a stem that runs across does: solid for the stem's length from the label's start, then on round a bend and down into the root, dashed and dimmer, since that stretch connects but isn't length (the page's buttons). Built for strips growing downwards; there the stem is drawn, not laid out.
- **Two kinds of element:** a **simple fork**, one setting's values (a dial), enters at the centre: its label is skewered on the spine and rolls up from the right into the value's label at the tip, the title prepended leftwards (`Bend · circle`), from what the view itself shows (nothing above its root). **A tree** that grows down or across its pane enters at the top or the edge: its label heads it and its roll-up runs from the left, collecting steps into the label (`Dataset · New tree`). Seeing which kind an element is says what its data is and what it's for.

- **Lengths are placements:** a designer makes room for a long label by lengthening the stem, as anywhere else in the tree. A designer is a user who navigates decisions and sets placements and lengths along the way; a user then just sets volumes.
- **Where it goes:** one rule whichever way the spine runs: the label at its stem's start, just above a line the stem's length, in the title's face. Where the spine runs across, that line is the stem itself (the dataset's), the label on it; otherwise the label sits at the top-left over the stem turned to lie under it (the page's buttons), solid for its length, and a construction line (a faint dashed hairline) runs on to the root, turning once to arrive along the depth axis: across and down into an upright spine's root, down and in to one that opens sideways (`underline` in the scene; not where the root is at the bottom, or in a bent view). Open or folded, live or past, it's the same line in the spine's colour for the moment, the construction only while the tree shows. Neither has the spine's glow. With the spine running straight from the root to a value at its tip, as a setting's does (parked, or always for a simple fork), the label is instead skewered by the line and rolled up into the value's label, one label ending where the value's would. **An unstemmed root** (length 0) takes its context from its container: its label sits at the top-left, its stem turned is no length at all, and the construction line runs straight from under the label to the root (the panel's: down, then in). The options trees are unstemmed, as most things that exist as a spec are: they're the means to an element's look, given context by the element that holds them, while the dial, a subtree, keeps its setting's own branch as its stem. A root hovered (a click before the first fork) shows no label of its own at the spine's end: its label is the title. A view whose title comes from its pane element (the dial's) shows it only on the spine, or while folded, and keeps no row for it.
- **Clicks before the first fork land on the root,** not the nearest finest step: on the spine there, or with nearest-pick anywhere before the fork's depth. The root is the label, which is the fold toggle (a second click, as above).
- **Folded,** the label lies over the stem, not above or below it: the focus ring at the stem's start, the title rolled up after it, the line running on under it to the first fork (a skewered label keeps its face, the ring at the root). The box shrinks to it where it sits, the tree folding away on either side: panes lift the view's content (`view.titleY`, the line's height in the view) so the stem's line sits in the folded row where a top-left title would, and a pop-up keeps it there. Labels at the top-left (upright or unstemmed) fold where they are.
- **Unfolding is a transition like any other in the tree:** the line precedes the text, on point, already where the stem will be, so the label is aimed at before it moves; on the click the text rises from the line to its place above it as the box opens round it and its content settles, over the view's own transition time (`view.transitionTime`), the ring fading as it goes. Folding is the same movement reversed. No separate pop-up phase and no jump: neighbours folding or unfolding to make the room move in the same transition (see [vision](../vision.md), Motion).
- **A simple fork's label stays skewered,** engaged or parked, its roll-up always from the right: it exists for what it sets, rather than what it holds. Parked, the dial reads `Bend · circle`; engaged, its focus ring takes the separator's place where both sides fit (`Bend ◉ circle`), and otherwise the label keeps clear of the ring, the title dropping to `…` first. Folded, it rolls up from the right too, the value staying. The pointer's trail doesn't repeat the value.

### Lengths in the page tree

Agreed 2026-11-02. The page description is a tree, so its branches have lengths: each element and pane has a `length` (1 by default).

- **Folding is the interest cut on the page tree** (see [interest](interest.md)): an element's level is 6 dB down per halving of its length and of each pane's above it, and 6 dB more per fork from the active element's path (a sibling of the active element is one fork off); when a column is short of room, the lowest level folds first, and on a tie the furthest from the active element, then the later. A page's author says what matters by length: the demo's panel is long (2^1.5), its row of tools short (2^-1.5).
- **Title sizes follow length tiers,** as the options tree's dense values do (`titleSize(length)`): 10.5 px at length 1, 2.5 px more or less a tier of 2^1.5, within 8 to 18, the length being the element's own times its panes'. Panes set a view's `titleSize`, an HTML title's font size, and a folded row's height to match.
- **Size from length and volume** (agreed 2026-11-02): in a column, a view's height is its natural height times its length (its own times its panes') times 2^((growth − volume)/6), between its minimum and its natural height. Length is linear and volume logarithmic: at the default volume of 0 dB, length 1 shows an element in full, 1/2 half of it, and each 6 dB of volume (lower shows more, as the interest cut's does) or step of growth doubles that. A view's natural height is what it would take uncapped; a fitted view's (`interest.fit`) at its volume floor. HTML elements show in full: their length orders folding and sizes their title.
- **Length 0 is flex:** the element takes whatever room the column leaves (between its minimum and natural height), shrinks to its minimum before anything folds, and folds first (its level is −∞). It holds the room it has: it never shrinks as its own tree does, only when others need the room, so a menu that fits doesn't change size under the pointer. The demo's options panel is flex.
- **A pane's volume** (`volume` on a pane, 0 by default) scales every element in it: lowering it shows more of each, until room runs short and the lowest levels fold; raising it shrinks each towards its minimum. Nothing in the interface sets a pane's volume until the context menu; the sample page (`demo/panes.html`) has a slider for each.
- **Title sizes keep following length;** a flex element's title is the smallest readable, the floor of 8 px.
- **The demo's lengths:** the buttons 1; the dataset 1 (its natural height is under its minimum, so it rests there and grows in use, as a control, with the buttons' title size); the row of tools 2^-1.5; the panel 0. The sample page lays out combinations of lengths and volumes at any size, to browse and adjust one value at a time.
- **Text on a stem** (later): a single-branch tree is a label, and its length against its text's says what it is: short text on a long stem is a title; long text on a short stem is notes, data relevant only here, wrapped in the room the branch gives.

### Controls that grow

- **The dataset is a control, like the dial:** at rest it's its minimum size and doesn't change shape until something in it changes; then it opens to twice that over its neighbours, the spine fixed and the growth peripheral, until dismissed.
- **The options panel takes the room it's left** (length 0, flex): its natural size by its volume, capped by what the column leaves it, so on a big screen it shows more by volume alone, and it shrinks to its minimum before anything else folds. It moves into each element's context menu, and is muted, then removed, from the column once that's in.
- **Leaving changes nothing,** except what's already transitory: a dial or a pop-out closing after its linger.

## Growth

Agreed 2026-11-01; steps settled 2026-11-02, with size from length and volume.

- **Down grows, up shrinks:** the wheel (or a swipe) down over an element's title grows it, into whatever space it has or can take; up shrinks it back towards its own root. Its title is wherever it's drawn: a view's (on the stem, parked, or top-left), an HTML element's, or a folded label.
- **A step is 6 dB** on the element's level, doubling its height (see [Lengths in the page tree](#lengths-in-the-page-tree)), between its minimum and its natural height; steps past either end are ignored. A grown element holds its room: in a column short of room the others fold first, by the cut order, and it folds only after them, as the active element never does. A fitted view shows more as its room grows, by itself.
- **The last step fills the pane** (to build, with the fade it needs: the spine has to move); today a step past what fits folds the neighbours and stops at the pane's room.
- **Panes grow too** (to build, to discuss): past its pane's edge, an element pushes up the stack: its pane grows within its parent, and panes fold as elements inside them do, by the cut on the page tree, until at the extreme the window is one element at full volume and everything else muted to its title. The element that wants the room asks for it; main growing replaces the title's show-or-hide of the column.
- **The way back:** Esc steps back the page's last growth step, wherever it was, as shrinking does; the page title will restore the whole layout. The pointer's back button and back gesture are left alone for now: what back should mean needs more thought.

## The page

Agreed 2026-10-30, and being reshaped by the sections above: the title, Page and Dataset are built, and the column is a pane; the Toolbox's buttons and the Options select are still HTML. Everything on the page is a tree, and everything exists to serve the main view, so nothing takes room from it.

```
title   |  main
--------|
column  |
 section|
 ...    |
```

- **Title:** top-left, the project's name (a logo later): a view of one zero-length action, on a transparent background. Running it shows or hides the column for now (later: restores the layout, see Growth), so there is always a way back to it; with the column hidden it sits over main's corner, and a narrow window starts that way. It reads as a button until per-node label styling gives it a title's size.
- **Main:** all the remaining width and height. Everything about it lives on it, quietly (see view chrome).
- **Column:** a maximum width, split into sections, each a heading and one or more elements; hidden on a narrow viewport or by the title. To become a column pane of elements, each at least its minimum, so it never scrolls.
  - **Page:** a row of page-level actions, a view of zero-length leaves with `activate` opening downward at its natural height, two-line labels, on the page's own background with no border: page controls, not data (Reset panel, Reset all, Copy defaults; later store defaults). Its title shows what they did for a moment ("Page · all reset").
  - **Dataset:** the recipe as a tree, `dataset/` in the settings memory (so it's saved, reset and copied with the rest): **Shape** (a radio: Birth–death, Uneven rates, Bursts, Comb, Wide forks, Directory, and later **This page**; the tests keep every generator), **Leaves** (a log slider of 19 values from 10 to 10k, tiered like the options tree: 10, 100, 1k, 10k full length; 20, 50, 200, 500, 2k, 5k a tier shorter; 15, 30, 70, 150, 300, 700, 1.5k, 3k, 7k shorter again; free input later), and **New tree** (an action, a new seed); 100 leaves of Birth–death by default. One view in a growing pop-out (see Templates) with the Menu spec, the panel's look (`midBranch` included, as in every control: see [navigation](navigation.md#moves)): its minimum at rest, growing to twice that over the sections below while in use. Later loading (Newick, JSON hierarchy and CSV rows, by paste, upload or drop, errors with line and column, a choice of which fields become labels). The data the recipe makes is always a distinct tree, shown in main; pasted text stays HTML.
    - **This page** as data: the page's own description (panes, elements, specs, settings) as a tree in main, a snapshot taken when chosen. Safe because main shows it with its own private memory and no way to write it back: it must never share the settings memory, or navigating it would change what it shows.
  - **Toolbox:** tools for the main view: the bend dial, and for now Fit focus, Fit all and branch labels as HTML; the rest to be decided.
  - **Options** (until the context menu): which element's options, and the nav list at its natural height, capped.
- **Context menu** on any element: a pop-up beside its target, dimming everything else until dismissed (Esc or a click outside), built from zero-length buttons: *edit* (the options panel for that element, in the pop-up), *reset this*, *copy config*, *paste config*; *save*, *save as* and *load* specs. Fit focus and fit all go in main's.
- **Titles and labels:** section headings are plain HTML for now; elements have titles on their canvases (see One focus): main is titled for the data it shows ("Birth–death · 100 leaves"), which scales to tabs later; the panel for the element it edits; the dataset's title replaces its heading. Not yet the dial (its 60 px window has no room beside the value) nor the page controls (the title and the Page row, which are headings themselves).
- **View chrome** on main: a dim "?" holding the help text, and optionally the hover info in a small box in a corner; the status bar goes.
- **Margins follow what the labels are:** simple, small controls whose labels are short values (the dial) don't need margins, and squash their labels back over their branches to fit (`margins: 'squash'`); text-oriented ones, where the labels are the content (the panel, the dataset), keep them.
- **Natural size:** each small view takes the height its shown tree needs (item count and label widths; see [geometry](geometry.md#camera)), so sections stack without clipping; the column sets the width.
- **Pop-outs:** anything that opens out over the base layer (the dial, a section that grows on interaction, a pop-up) is boxed while it's out, so it's clear where it ends, and blends into the page at rest.
- **Escapes:** Esc and a click outside dismiss a pop-up; Esc steps back a growth level; Ctrl+Shift+Backspace resets the panel; the title brings the column back.
