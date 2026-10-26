# Demo plan

Working doc for the showcase demo: a fully functional page for exploring trees with Cladoscope. The library has its own plan in `PLAN.md`. Update this as decisions land; delete it once the demo is done.

Design work starts after the library's axis transforms and lanes MVP, because the demo's control concept depends on them.

## Decided

- **Built on the public API only.** The bare demo (`demo/`, `npm run dev`) already does this, and the showcase keeps to it.
- **Load your own data**: Newick, JSON hierarchy and CSV rows, by pasting, uploading a file or dropping one on the page. The fixture generators stay available.
- **Not one view with a bank of controls above it.** Page form and layout are to be designed.
- **The controls are Cladoscopes too**: page elements that control other page elements are small Cladoscope views, measured to fit, sharing one look. The user has a working mock-up of the navigation menu (orientation right, slight bend, smooth leaf lens, labels on the tips).
  - **Menu:** an indexed list, optionally nested, each item linked to a place or a function.
  - **Dial:** one range of values swept with the wheel; a dense 2D grid of them is swept with Shift as well, as wheel navigation already does.
  - **Toggle:** a single fork with two leaves; flipping it is a spine change, which animates as a visible flip.
  - **Not trees:** text entry (pasting data, search, exact numbers), the data drop zone, prose, errors and readouts stay ordinary HTML.
  - **Library needs** (to plan after lanes, smallest first):
    - Hide parts of the view: axis and grid, cut line, sideways markers, halo.
    - Per-node label styling, and labels on internal nodes (section headings).
    - An `activate` event (Enter, Space, or a click on the focus), separate from focus moves.
    - Transparent background, and a natural size from the item count and label widths.
    - An accessible DOM mirror (`role="tree"`, `aria-activedescendant` following the focus), done once in the library, so every control works with a screen reader and plain keys.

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
