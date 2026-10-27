# Demo plan

Working doc for the showcase demo: a fully functional page for exploring trees with Cladoscope. The library has its own plan in `PLAN.md`. Update this as decisions land; delete it once the demo is done.

Design work starts after the library's axis transforms and lanes MVP, because the demo's control concept depends on them.

## Decided

- **Built on the public API only.** The bare demo (`demo/`, `npm run dev`) already does this, and the showcase keeps to it.
- **Load your own data**: Newick, JSON hierarchy and CSV rows, by pasting, uploading a file or dropping one on the page. The fixture generators stay available.
- **Not one view with a bank of controls above it.** Page form and layout are to be designed.
- **The control surface is one Cladoscope** (from `demo-ideas.md`): every option lives in one tree, the bundle, with one memory. Components are views of its subtrees, cropped, sized and styled to look like ordinary controls, and the bundle can also be explored whole.
  - **A setting's value is its fork's remembered leaf**, so one memory holds every setting, and the thread is just the latest choice. Defaults are seeded into the memory; saving is a snapshot of it, applied over the seed. Settings never forget, so there is no memory length.
  - **Control shapes:** a menu is an indexed list, optionally nested, each item linked to a place or a function. A toggle is one fork with two leaves. A dial or slider is one dense fork of discrete values, swept with the wheel; nesting it (coarse forks of fine leaves) gives coarse steps up and down and fine steps sideways. A 2D grid is swept with Shift as well.
  - **Not trees:** text entry (pasting data, search), the data drop zone, prose, errors and readouts stay ordinary HTML.
  - **Data and controls are separate trees for now:** loading data replaces the data tree, which would otherwise disturb the bundle. The main view can show either. Joining them ("the main view is a component too") can come later.
  - **Built from the API, one element at a time:** the tree that describes one Cladoscope element's options comes from the library (PLAN.md step 13), grouped by the API's own structure, not the demo's terms. The page is built up in units of it: each element is its options tree plus page extras it needs (show/hide, placement, pop-out). Controls are Cladoscope elements too, so each has an options tree of its own, shown wherever the page wants it.
  - **No cut:** pruning short branches is dropped from the demo and from the options tree; anyone who wants it can prune their tree before showing it (the library's `simplify.prune` stays in the lower layer).
  - **Data and code:** the bundle is data: every option, its place, label, order, branch length, default, and a plain value on each leaf, including presentation choices such as pop-out and placement. Code holds what a choice does (one binding from a fork's key to an effect, mostly "set this view option"), generators that expand ranges and lists into leaves, the drawing recipe for each kind of control, and everything that isn't a discrete choice. Controls that move or hide the control surface need an escape that doesn't depend on them (a key, or reset to the seed).
- **Build order:**
  1. ✓ Library: an element's options tree (PLAN.md step 13).
  2. ✓ The main view plus an options view of its tree, sharing a memory and bound generically, replacing the HTML layout and draw controls.
  3. The page as units: each element is its options subtree plus page extras such as show/hide. The options view becomes an element too, with an escape key, since it can configure itself. The main view can switch between the bundle and the data.
  4. One sample of each control type (toggle, radio, dial, slider), split out as a subtree view with `root`.
  5. See from there.
- **Library needs**, smallest first:
  - Hide parts of the view (done: `draw`).
  - Discrete navigation: propose and accept, overflow, reversible runs (PLAN.md step 10).
  - Shared memory and subtree views (PLAN.md step 11).
  - Per-node label styling, and labels on internal nodes (section headings).
  - An `activate` event (Enter, Space, or a click on the focus), separate from focus moves, for components that apply on activate rather than live (page navigation).
  - Transparent background, and a natural size from the item count and label widths.
  - An accessible DOM mirror (`role="tree"`, or the control's own role, with `aria-activedescendant` following the focus), done once in the library. Inside a component, the role's standard keys win.
- **Later ideas** (`demo-ideas.md`): leaf length as meaning (short internal leaves, longer public ones, a cut between); run styling by recency and head ticks; undo as a log of memory changes; leaf-first composition and measuring directness by branch length.

## Current bare demo

What `demo/` has now, as a starting inventory:
- **Data:** generator shape, leaf count, a new seed.
- **Layout:** sibling order, orientation, bend, anchor (spine fixed, spine with pan across, free), spine position.
- **Navigation:** wheel mode (steps or scroll), sideways mode (depth line or effective depth).
- **Simplifying:** cut (prune short branches), grid spacing (up to the full depth), snap forks to grid.
- **Actions and readout:** fit focus, fit all; focus, kind, depth, spine, simplification and hover in the footer.
- **Theming:** the page sets `--cladoscope-background` on the container. The view is on `window.view` for the console.

## To design

- Page form and layout.
- How the controls sit beside the main viewer, and their shared theming.
- Data loading UI: paste, upload, drop, errors with line and column (`NewickError` has them), and which fields become labels.
- Where it's hosted (`npm run build:demo` builds a static site to `dist-demo/`).
