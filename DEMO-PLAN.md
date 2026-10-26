# Demo plan

Working doc for the showcase demo: a fully functional page for exploring trees with Cladoscope. The library has its own plan in `PLAN.md`. Update this as decisions land; delete it once the demo is done.

Design work starts after the library's axis transforms and lanes MVP, because the demo's control concept depends on them.

## Decided

- **Built on the public API only.** The bare demo (`demo/`, `npm run dev`) already does this, and the showcase keeps to it.
- **Load your own data**: Newick, JSON hierarchy and CSV rows, by pasting, uploading a file or dropping one on the page. The fixture generators stay available.
- **Not one view with a bank of controls above it.** Page form and layout are to be designed.
- **A single concept for how the controls work and are themed together.** The user has one in mind, and it works best once transforms and lanes exist. To be discussed.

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
- The control concept and its theming.
- Data loading UI: paste, upload, drop, errors with line and column (`NewickError` has them), and which fields become labels.
- Where it's hosted (`npm run build:demo` builds a static site to `dist-demo/`).
