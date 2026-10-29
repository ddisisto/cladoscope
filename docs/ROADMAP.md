# Roadmap

What's next, in order. One line per item, linking to the design docs for detail. Finished items are deleted (the commit message is the record); decisions go into [`design/`](design/).

## Now

1. **View tests.** Done for hover, clicks, nearest-pick, ghost, events, the cut, shared memory, bound options and the dial engaging (`test/view/view.test.ts`, on a fake DOM in `test/view/dom.ts`); add to them as the refactor finds gaps.
2. **Refactor `src/view/cladoscope.ts`** (1,200 lines) along its seams: input, transitions, cut and interest, ghost.
3. **A `cladoscope/ui` entry point** for the self-hosting interface: `options.ts`, `bindOptions`, and the template behaviour now in `demo/main.ts` (dial engage and park, window and open-out; nav list). Same package; split later only if it grows ([ui](design/ui.md#templates)).

## Next

- **Context menu** on any view: edit (point the options panel at it), copy config, paste config ([ui](design/ui.md#spec-in-progress)).
- **Control panel** with two modes: individual dials and controls, or the full options panel.
- **Data tree** across the top: loading and choosing data (Newick, JSON, CSV; paste, upload, drop; errors with line and column).
- **Nearest-pick range:** past some distance from any branch, pick nothing, so the pointer can rest on empty canvas and see the spine as it is without leaving the view.
- **Controls rework:**
  - a WASD key option;
  - a wheel mode that zooms, to the pointer or to the focus, beside `scroll` and `navigate`;
  - return to the parent fork after choosing a value, so a choice can't turn into scanning across the values, while simple keyboard and mouse navigation still works. This replaces the `activate` event idea. Perhaps a zero-length branch has a part to play. It should never sit beside dense sets of values: the semantic zoom always shows at least a few stacked.
- **Library needs for controls:** labels on internal nodes and per-node label styling; transparent background and a natural size from item count and label widths; an accessible DOM mirror (`role="tree"` or the control's role, `aria-activedescendant` following the focus; the role's standard keys win).
- **Options tidy:** regroup as options grow; templates saved, saved as and loaded from the context menu; store defaults.

## Later

- **Ghost as a full diff:** preview everything a click would change except the camera, old positions in dim red, new in ink; gains substance with the lens and the interest cut ([navigation](design/navigation.md#ghost-spine)).
- **Size constraints:** text size, pixels per slot and similar as options the layout and camera respect, rather than everything scaling to fit.
- **A depth lens centred on the focus** lurches the picture when a click lands deep along a branch; the log axis sidesteps it for dials.
- **Tuning by eye:** the haze's look; volumes.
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
