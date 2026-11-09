# Roadmap

What's next, in order. One line per item, linking to the design docs for detail. Finished items are deleted (the commit message is the record); decisions go into [`design/`](design/).

## Now

Small items, smallest first, before planning the next major piece (Labels, the likely one):

1. **A sizing map:** one section in the design docs naming every input to an element's size and how much of its tree shows (`size`, `slot`, the interest volume, `fit` and `leaves`, `max-height`, `min`; a pane's length, volume, flex, folding and growth), who owns each and the order they resolve in, to find what overlaps; then choose how a control that changes size in use gets its room: reserved for its open state, growing over its neighbours while in use (as a pop-out does), or the page reflowing (item 3's event, held until then).
2. **The spine is root to focus** (agreed 2026-11-09; a model change across navigator, layout, view, docs and API, so plan it before building): the spine is always the path from the root to the focus, where you are; memory is the path below it, where you were and where down goes; `trace` only decides whether memory shapes the layout (remembered runs straight), and needs no change, nor any new option. Decided: the remembered child is the proposal, so down follows it and depth-scrolling runs continuously from the root to the furthest node reached (the tree still with trace on; without it each step down pulls the next node into line); sideways steps from the proposal, as now, so a control's wheel steps from its value; drawn red from root to focus, the remembered run below in its own colour, heavier and glowing where trace lays it straight; the ghost is the path to the node pointed at, nothing below it drawn as spine. Locks and idle modes go, replaced by one rule (decided 2026-11-09): any view may change the shared memory, and any other view whose path from root to focus that change breaks (an ancestor's remembered end no longer inside the focus) moves its focus up to the node above the break, a single fork's control to its own root; a change below a view's focus only changes its proposal (the dial's indicator), and nothing jumps sideways. With that go `idle` (`follow`, `stay`, `lock`), `Memory.lock` and `restore`'s `force`, and the demo's locking defaults. Open: whether `trace` off means a view writes nothing to the shared memory (a view of its own, which would also be a read-only tree, the other use locks had) or only that memory doesn't shape its layout, as now; a run action, which becomes the remembered child rather than the spine's end, its drawing seen in the UI; `view.spine`, `setSpine`, `spinechange` and the title's roll-up, which assume a spine running past the focus. Built in one design pass, on a branch, the spine first and the break rule straight after.
3. **A natural height the page doesn't see:** panes lay out only as the page resizes, so a natural view that grows past its cap (a larger `slot`, a bigger dataset, Lab's groups opened) stays capped until a reload or a resize, its fitted cut hazing what doesn't fit; the view could say when its natural height changes (an event), and the page lay out again.
4. **Folded titles that don't settle:** a folded element sometimes doesn't come to rest with its spine under its camera, its title out of the folded row; seen in a pop-out folded at the page's first layout in a short window (the column's old dataset, its label missing entirely): to reproduce afresh, the sample page first ([ui](design/ui.md#minimum-size-and-folding)).

## Next

- **Labels:** branch labels on by default, in lanes; Draw's *Tip labels* becomes *Labels*, for both, with placement and the like as options nested under it, and upright labels for glyphs (a strip's tip labels turn with depth, so arrows would point wrong). The demo's *branch labels in lanes* checkbox has gone ahead of it.
- **The editor's tools:** save into a spec (saying how many use it) and save as a new one; reset to defaults; go to parent, spec and page tree; setting a pane's volume and spec. Built once in the `context-menu` branch's history.
- **Prune here:** main shows the focus's subtree, the focus a temporary root with a stem, and steps back out to the whole ([ui](design/ui.md#the-toolbox)).
- **A shared ghost:** the pointer on a node in any view shows the ghost in every view of the same memory that has `ghost` on, wherever that node's key is in it, as if pointed at there; read-only, as echoes are.
- **The data view's context menu:** a right-click for its data and axes, keeping the browser's image items (save as, copy) that a canvas's own menu gives.
- **Diff view:** an element's settings against its spec or the defaults, side by side or inline, colour-marked; after per-node label styling ([ui](design/ui.md#the-context-menu)).
- **Text on a stem:** a single-branch tree's length against its text's: a title, or notes wrapped in the branch's room; whichever binds is attended, a long title pushing the tree along rather than leaving for the top-left ([ui](design/ui.md#lengths-in-the-page-tree)).
- **Room a fold frees:** today only flex elements take it, and a column without one leaves it empty; a spike and brainstorm first: sharing it by length, capped at natural height (the favourite), against the active or grown element taking it, maybe as a panes option ([ui](design/ui.md#minimum-size-and-folding)).
- **Roots on one vertical:** the page gives each strip a root x, its camera fitting round it at its own scale, so forks line up across elements ([ui](design/ui.md#lengths-in-the-page-tree)).
- **Growth past a pane:** the last step filling the pane; growth pushing up the stack, panes folding as elements do, to one element at full volume with the rest muted; main growing in place of the column's show-or-hide ([ui](design/ui.md#growth)).
- **Library needs for controls:** labels on internal nodes and per-node label styling (a title-sized label first); an accessible DOM mirror (`role="tree"` or the control's role, `aria-activedescendant` following the focus; the role's standard keys win).
- **Feature groups in the options tree:** if the Lab's trial sticks (on, holding a feature's settings, or off: [ui](design/ui.md#the-toolbox)), groups the options tree and `readOptions` know, for the editor too.
- **Options tidy:** regroup as options grow (Navigation and Input split, [ui](design/ui.md#option-groups)); reach for each drawn thing, not only lanes (branches, the spine's line, lanes, labels), with labels their own thing: at the tip, or aligned at the full depth; store defaults; paste config (with `optionEntries`, from Now).

## Later

- **View chrome:** main's "?" for help, an optional hover box, the status bar gone; each when something wants its room, not as a goal.
- **A zoom dial:** the camera's zoom as a setting (it isn't one yet), shown as the page's dial, the one to show off; whether View or Lab need splitting into panes is for then too.
- **Specs across the page:** every spec side by side, and the page tree showing which elements use each; until then, looks are tuned in chat.
- **This page as data:** the page's own description as a dataset shape, a snapshot in main with its own memory ([ui](design/ui.md#the-page)).
- **Detail against expand-to-depth:** the interest volume beside the usual way of opening a tree level by level, on the same data.
- **Use-case demos** in the [vision](vision.md)'s directions: low priority; each step widens what they can be.
- **Echoes:** another view's spine on the same tree drawn in this one, as the past is (a locked main's spine in a minimap, or in a view of This page), read-only. Waits for a second view of one tree to want it.
- **Ghost as a full diff:** preview everything a click would change except the camera, old positions in dim red, new in ink; gains substance with the lens and the interest cut ([navigation](design/navigation.md#ghost-spine)).
- **Size constraints:** text size and similar as options the layout and camera respect (as `slot` is, for pixels per slot), rather than everything scaling to fit; zoom snapping to the natural scale; natural size for bent views, and under the lens, so the item pointed at is larger than those at the edge.
- **A depth lens centred on the focus** lurches the picture when a click lands deep along a branch; the log axis sidesteps it for dials.
- **Volume controls:** volume that rises slowly while an element is active and decays when idle; zoom as dials for text size, structural scale and volume, independent or linked. Simple to operate by default, and a mixer for whoever wants one.
- **Construction lines in bent views:** the title's line on to the root where the view is bent, for completeness ([ui](design/ui.md#the-label-at-the-root)).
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

- **Context menus off for controls:** a page option for a finished page, leaving a simple tool's controls plain, the data view's grip staying ([ui](design/ui.md#the-context-menu)); here unless something else wants the right-click first.
- Decide the public API (internals such as `composeWarps` are exported today).
- Versioning and a changelog.
- Publish to npm; host the demo (`npm run build:demo` builds `dist-demo/`).
