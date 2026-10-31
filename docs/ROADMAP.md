# Roadmap

What's next, in order. One line per item, linking to the design docs for detail. Finished items are deleted (the commit message is the record); decisions go into [`design/`](design/).

## Now

Controls ([navigation](design/navigation.md#moves)):

1. **Drag the focus:** press on the focus ring and drag, along the spine in depth, onto another thread with the ghost; release commits, leaving the box or Esc cancels. Mouse, pen and touch alike.
2. **Hold:** a still press anywhere lifts the focus there, with the ghost, then drags as in 1.
3. **Swipe as the wheel:** a touch drag off the focus steps (`navigate`) or pans (`scroll`).
4. **Keys:** a `keys: 'wasd'` option; Enter and Space as down.
5. **Wheel zoom:** `wheel: 'zoom'`, zooming as Ctrl+wheel does.

The page as a tree ([ui](design/ui.md#the-page)):

6. **Templates:** save, save as and load an element's settings as a named template; the good looks we have now become the first ones (design coming from the user, all at once).
7. **Toolbox:** the rest of the tools as views (fits and branch labels are HTML for now).
8. **Context menu:** a dimmed pop-up beside its target, with the options panel as *edit*; the Options section goes.
9. **View chrome:** main's title, a "?" for help, an optional hover box; the status bar goes.
10. **Accordion column:** sections collapse to their headings and expand on use, so the column never scrolls ([ui](design/ui.md#the-page)); with or after templates.

## Next

- **Library needs for controls:** labels on internal nodes and per-node label styling (a title-sized label first); an accessible DOM mirror (`role="tree"` or the control's role, `aria-activedescendant` following the focus; the role's standard keys win).
- **Options tidy:** regroup as options grow (Navigation and Input split, [ui](design/ui.md#option-groups)); templates saved, saved as and loaded from the context menu; store defaults; paste config needs the reverse of `readOptions` (options to memory entries).

## Later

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
