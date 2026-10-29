# Roadmap

What's next, in order. One line per item, linking to the design docs for detail. Finished items are deleted (the commit message is the record); decisions go into [`design/`](design/).

## Now

1. **View tests.** Pin down `Cladoscope`'s current behaviour before refactoring it: hover and ghost, clicks and nearest-pick, focus and spine events, recut, options round-trip, shared memory between views, the dial's engage and park.
2. **Refactor `src/view/cladoscope.ts`** (1,200 lines) along its seams: input, transitions, cut and interest, ghost.
3. **A `cladoscope/ui` entry point** for the self-hosting interface: `options.ts`, `bindOptions`, and the template behaviour now in `demo/main.ts` (dial engage and park, window and open-out; nav list). Same package; split later only if it grows ([ui](design/ui.md#templates)).

## Next

- **Context menu** on any view: edit (point the options panel at it), copy config, paste config ([ui](design/ui.md#spec-in-progress)).
- **Control panel** with two modes: individual dials and controls, or the full options panel.
- **Data tree** across the top: loading and choosing data (Newick, JSON, CSV; paste, upload, drop; errors with line and column).
- **Pointer-depth wheel** for the nav list: the pointer's depth sets the level the wheel steps at, so scrolling over sections moves between sections and only over values changes them.
- **Library needs for controls:** an `activate` event (Enter, Space, a click on the focus) separate from focus moves; labels on internal nodes and per-node label styling; transparent background and a natural size from item count and label widths; an accessible DOM mirror (`role="tree"` or the control's role, `aria-activedescendant` following the focus; the role's standard keys win).
- **Options tidy:** regroup as options grow; templates saved, saved as and loaded from the context menu; store defaults.

## Later

- **Ghost as a full diff:** preview everything a click would change except the camera, old positions in dim red, new in ink; gains substance with the lens and the interest cut ([navigation](design/navigation.md#ghost-spine)).
- **Size constraints:** text size, pixels per slot and similar as options the layout and camera respect, rather than everything scaling to fit.
- **A depth lens centred on the focus** lurches the picture when a click lands deep along a branch; the log axis sidesteps it for dials.
- **Tuning by eye:** the haze's look; volumes.
- **Camera:** geometric blending of fit-scale changes; two-finger touch pinch.
- **Benchmarks** beyond 10k nodes; index neighbour lists and hit-tests if profiling asks.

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
