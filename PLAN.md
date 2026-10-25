# Extraction plan

Working doc for turning `poc/cladoscope_poc.html` into the `cladoscope` library. Update it as steps land; delete it once the plan is done. Step numbers may shift as steps are split.

## Decisions so far

**Terms**
- **Spine**: the root-to-leaf path that is pulled straight. (The POC calls it the thread.)
- **Thread**: any path from a node to the root. Hover highlights, neighbour previews and lane placement all work on threads.
- **Comb**: a masked depth window below a fork, drawn as a slab with every lineage kept as a tooth. Acts as a multi-way fork when navigating.
- **Collapse**: hide one node's subtree and show it as a terminal with a hidden count. In the POC, the "Collapse range" slider makes combs; that slider gets renamed (e.g. "Comb depth").

**Tree model**
- Nodes can have any number of children. The POC assumes binary in `build`, `applyOrder`, `hiddenBelow` and `fitFocus` (the `pi+2*count-1` subtree range).
- Data comes through an adapter: `children`, `length` (default 1), `label`, `id`.
- Live growth is required: nodes can be added without a full rebuild. Growing trees should default to a stable sibling order, because ordering by deepest tip reorders siblings as nodes are added.

**Hiding pipeline.** Hiding never moves a tip from its true depth, so the stages give the same result in any order. The stages are:
1. **Prune**: a bottom-up measure (reduce over the subtree) plus a predicate. The POC's cut point is the case where the measure is the longest path to a tip and the predicate is a threshold. A pruned node's descendants are always pruned.
2. **Collapse**: a set of nodes picked by the consumer, unioned with the prune result.
3. **Combs**: data, `{head, bottom}`. The teeth are derived. Combs can come from the automatic generator (the POC slider), from the consumer, or both. Overlapping or nested combs merge.

All three feed one effective structure (`effPar` / `effKids` in the POC), so later stages don't care where a hidden node came from. A map that changes branch lengths does move tips, so it runs before the pipeline, alongside depth bands.

**Geometry**
- Orientation is one of four directions: root at top, left, bottom or right.
- Bend is a scalar from 0 to 1 that applies to any orientation. 0 is a straight strip; 1 is a closed circle.
- "Zoom unrolls the circle" (`bendFromZoom` in the POC) is an optional linkage, not built in.
- Each leaf slot has a width. The fisheye is one source of widths; consumer lanes are another.

**Content lanes.** Not split into left and right instances. Instead:
- the consumer sets the width of any slot (wide for the spine, medium for thumbnails at tips, and so on);
- each frame, a geometry callback reports the screen rectangle or wedge for the nodes and threads the consumer asks about, and the consumer places its own DOM there.

In a bent layout a lane is a wedge, so rectangular content mostly makes sense in strip mode. That is still open.

**Navigation and input**
- Markers on both axes: sideways neighbours, plus the parent and the next node down the spine.
- Wheel pans along one axis, and Shift+wheel along the other. Ctrl+wheel zooms (trackpad pinch sends Ctrl+wheel).
- In bent mode, wheel along the leaf axis may rotate.
- With the fisheye on, Ctrl+wheel sets the magnification.
- Input is scoped to the instance: no `window` key listeners, theme read from the container element or a theme object, no font loading.

**Performance.** Index the sideways neighbour lists and hit-testing, which today scan every node on each keypress and each `pointermove`.

**Tooling.** TypeScript, ESM, no runtime dependencies, npm, Vitest. Apache-2.0.

## Steps

- [x] **0. Initial commit**: the POC as-is.
- [x] **1. Scaffold**: package, TypeScript, Vitest, licence, README, this plan, POC moved to `poc/`.
- [ ] **2. Tree model**: n-ary nodes, data adapter, ids and labels, adding nodes to a live tree, sibling ordering. The random generators move to `test/fixtures`.
- [ ] **3. Hiding pipeline**: prune (measure plus predicate), collapse set, combs as data with the automatic generator. Tests that tips keep their depth and that the stages commute.
- [ ] **4. Layout and projection**: spine layout, orientation × bend, per-slot widths (the fisheye becomes a width source), depth bands. Test that nothing crosses.
- [ ] **5. Navigation**: rename thread to spine, focus state machine, both sideways modes, memory of the last spine through each node, markers on both axes.
- [ ] **6. View**: canvas renderer, per-instance state, scoped input with the new wheel mapping, theming, events (`focuschange`, `spinechange`, `hover`), indexed hit-testing.
- [ ] **7. Demo**: the POC controls rebuilt on the public API.
- [ ] **8. Lanes**: slot widths plus the geometry callback, with a demo of text along the spine.

Steps 2–5 are pure logic with no DOM.

## Open questions

- How lanes behave in bent layouts.
- Whether a React (or other framework) wrapper ships in this package or a separate one. Probably separate and later.
