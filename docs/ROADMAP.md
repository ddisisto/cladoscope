# Roadmap

What's next, in order. One line per item, linking to the design docs for detail. Finished items are deleted (the commit message is the record); decisions go into [`design/`](design/).

## Now

The page as a tree ([ui](design/ui.md#one-focus)):

1. **One focus:** the active element follows the last input; other elements' spines drawn as the past; `idle: 'park' | 'stay' | 'lock'` (controls park, main locks), with the edge glow; titles on every element's canvas as targets that engage it.
2. **Locks in the memory:** `Memory.lock(keys, owner)`, writes from other views refused, so stay and lock hold their paths and trees can be read-only ([navigation](design/navigation.md#shared-memory-and-subtree-views)).
3. **Specs:** named settings, a reference plus changes, cascading element, pane, library; the current looks as the first specs; the spec choice as a setting ([ui](design/ui.md#specs)).
4. **Panes:** the page as boxes of elements (row, column, accordion), drawn by the demo with CSS; the column becomes an accordion pane, so it never scrolls ([ui](design/ui.md#panes)).
5. **Growth:** wheel down over a title grows, up shrinks; a press on an engaged title grows; panes grow by folding neighbours; Esc and back step back ([ui](design/ui.md#growth)).
6. **Context menu:** a dimmed pop-up beside its target, with the options panel as *edit*, and *save*, *save as* and *load* specs; the Options section goes.
7. **Toolbox:** the rest of the tools as views (fits and branch labels are HTML for now).
8. **View chrome:** main's "?" for help, an optional hover box; the status bar goes.

## Next

- **Library needs for controls:** labels on internal nodes and per-node label styling (a title-sized label first); an accessible DOM mirror (`role="tree"` or the control's role, `aria-activedescendant` following the focus; the role's standard keys win).
- **Options tidy:** regroup as options grow (Navigation and Input split, [ui](design/ui.md#option-groups)); store defaults; paste config needs the reverse of `readOptions` (options to memory entries).

## Later

- **This page as data:** the page's own description as a dataset shape, a snapshot in main with its own memory ([ui](design/ui.md#the-page)).
- **Use-case demos** in the [vision](vision.md)'s directions: low priority; each step widens what they can be.
- **Ghost as a full diff:** preview everything a click would change except the camera, old positions in dim red, new in ink; gains substance with the lens and the interest cut ([navigation](design/navigation.md#ghost-spine)).
- **Size constraints:** text size, pixels per slot and similar as options the layout and camera respect, rather than everything scaling to fit; zoom snapping to the natural scale; natural size for bent views, and under the lens, so the item pointed at is larger than those at the edge.
- **A depth lens centred on the focus** lurches the picture when a click lands deep along a branch; the log axis sidesteps it for dials.
- **Tuning by eye:** the haze's look; volumes.
- **Volume following the pointer:** a fitted volume that tracks the pointer live rather than settling when it leaves; likely disorienting, but worth trying, and a benchmark for large trees.
- **Camera:** geometric blending of fit-scale changes; two-finger touch pinch.
- **Benchmarks** beyond 10k nodes; index neighbour lists and hit-tests if profiling asks.
- **Pointer-depth wheel:** the pointer's depth sets the level the wheel steps at, so scrolling over a list's sections moves between them and only over values changes them. Easy, but not wanted yet: nearest-pick covers most of it.

## Deferred

- NEXUS import and a Newick writer, when the demo or a consumer needs them.
- A React (or other framework) wrapper, probably a separate package.
- Removing nodes, reparenting and changing lengths after adding.
- Tilt, cone and hyperbolic projections; a length map that changes branch lengths.
- Ideas from [vision](vision.md): run styling by recency and head ticks, undo as a log of memory changes, leaf-first composition and measuring directness, SVG or DOM renderers for small controls.

## Before release

- Decide the public API (internals such as `composeWarps` are exported today).
- Versioning and a changelog.
- Publish to npm; host the demo (`npm run build:demo` builds `dist-demo/`).
