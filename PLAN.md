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
3. **Combs**: data, `{head, bottom}` with `bottom` an absolute distance from the root. The teeth are derived. Combs can come from the automatic generator (the POC slider), from the consumer, or both.
   - **Region:** everything strictly below the head, down to and including `bottom`.
   - **Conflict:** two combs share a head, or one's head lies inside the other's region. A head strictly below another comb's bottom is ordinary nesting, not a conflict.
   - **Structural:** a valid comb set stays valid as prune and collapse change. A comb whose head is hidden, or that absorbs nothing, is reported as inactive.
   - **Handling:** by default (`overlap: 'error'`) a conflict throws. With `overlap: 'drop'`, combs are kept in list order, any that conflict with one already kept are dropped, and a warning is raised.
   - **Automatic combs** stop at consumer comb heads, so the two never overlap.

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
- [x] **2. Tree model**
  - [x] **2a. Node store** (`src/model/tree.ts`): any number of children, consumer keys mapped to dense indices, distance and depth, subtree totals (node count, leaf count, deepest tip). After a single add, the totals are updated by walking up the ancestors; after a bulk load, by one O(N) pass. A parent's index is always lower than its children's, and later steps can rely on that.
  - [x] **2b. Builders** (`src/model/build.ts`): `fromHierarchy` builds from nested objects (`children` by default, keys default to insertion index) and rejects a node object that appears twice. `fromRows` builds from rows in any order (`id` and `parentId` by default; an empty parent marks the root, as in d3's `stratify`) and reports missing parents, root count and cycles. Both iterate rather than recurse, and lengths default to 1.
  - [x] **2c. Fixtures** (`test/fixtures/`): the seven POC generators as seeded builders, plus three new shapes: `nary` (2–6 children, single-child nodes, zero-length branches), `chains` (token-trie-like single-child runs) and `flat` (directory-like wide forks). Every shape returns exactly the requested leaf count. Tests check that a tree grown node by node equals the bulk build.
  - [x] **2d. Sibling order** (`src/model/order.ts`): `orderTree(tree, order, prev?)` returns an `Ordering` snapshot with ordered children, pre-order with each node's position and range end (`contains(a, b)` is exact for any nodes, replacing the POC's binary-only `pi+2*count-1`), leaf order, and each node's leaf interval. The presets are `deepest-first`, `deepest-last`, `largest-first` and `insertion`; a custom comparator also works. Ties keep insertion order. `prev` is reused while the tree version and order match.
  - [x] **2e. Newick parser** (`src/formats/newick.ts`): `parseNewick`, `parseNewickTrees` (files with many trees) and `fromNewick` (straight to a Tree; datum is the `NewickNode`, keys are indices). Lenient about spaces in names, double quotes and a missing `;`. Keeps `[...]` comments on their node. Iterative. Errors give line and column. A missing length is 1 in a tree with no lengths at all and 0 otherwise; negative lengths become 0 unless `negativeLengths: 'error'` is set. Tested by round-tripping every fixture shape.
- [x] **3. Hiding pipeline**
  - [x] **3a. Prune and collapse** (`src/model/simplify.ts`): `simplify(ordering, { prune, collapsed })` returns a `Simplified` with hidden and collapsed flags, and the effective structure: parent, children, depth, terminals in display order, terminal intervals, deepest visible tip, hidden-leaf counts and `navNode`. `pruneShort(tree, minLength)` is the POC cut point; `reduceSubtrees` builds any bottom-up measure for custom predicates.
  - [x] **3b. Combs**: consumer combs `{head, bottom}` with overlap checking (`overlap: 'error' | 'drop'`, `warn`), the automatic generator (`autoCombs: { window, mode: 'anchored' | 'grid' }`), and absorbed nodes in the effective structure. Results include `combs`, `combAt`, `combOf`, `droppedCombs` and `inactiveCombs`. Tests show that combs never change the set of terminals, and that automatic combs fed back as consumer combs are valid and reproduce themselves.
- [x] **4. Linear layout and projection.** Everything is linear in both axes for now; the other axis transforms come in step 8.
  - [x] **4a. Spine layout** (`src/layout/spine.ts`): `layoutSpine(simplified, { spine, slotWidth })` places every node along the leaf axis in slot units. Slots are laid end to end (width 1 by default) and the total width is returned; fitting to the screen is the view's job. Nodes on the spine sit at the spine's slot, other nodes midway across their children, hidden nodes at their visible ancestor's position, and absorbed nodes over their own children (for ghost drawing). Depth is the true distance. A geometric test checks that no edge or bar crosses another, across fixtures with random spines, slot widths, prune and combs.
  - [x] **4b. Projection** (`src/layout/projection.ts`): `new Projection({ orientation, bend, slotScale, depthScale, width, depth, centre, originX, originY, seamGap })` maps (slot, distance) to screen pixels, with `point`, `outward` (for labels) and `steps` (sampling for arcs).
    - **Orientations:** `down`, `up`, `right` and `left`.
    - **Bend:** at 0 a strip, at 1 a closed circle with the tip arc going exactly once round plus the seam gap.
    - **Guarantees:** the `centre` column (the spine) stays straight and unmoved at every bend; every column is a straight line with exact depth scale; arc length is exact at the reference `depth`.
    - **Validity:** `valid` is false when the depth scale folds the shape over its centre. `circleDepthScale` gives the scale for a round circle with a hole, like the POC.
    - **Left to the view:** the POC's `anch` is now just the view's choice of origin, and bend is a plain parameter, so tying it to zoom is the view's job.
- [x] **5. Navigation** (`src/nav/navigator.ts`): `Navigator` holds the focus (optionally partway up its branch), the spine and the sideways level, on a `Simplified`.
  - **Moves:** `toParent`, `toChild`, `toPrev`, `toNext`, `toRoot`, `focusOn(node, { at, spine })` and `setSpine` (e.g. to follow the newest leaf of a growing tree). Each returns whether anything changed.
  - **Sideways modes:** `cut` (a depth line, just below a fork) and `depth` (effective depth). The level is kept across sideways moves. Combs act as multi-way forks.
  - **Targets for markers:** `prev`, `next`, `parentTarget`, `childTarget` and `sidewaysDistance`.
  - **Spine memory:** a spine is recorded in its ancestors but not itself, so collapsing and expanding a node, or pruning and unpruning, returns to the earlier path.
  - **`update(simplified)`** keeps focus and spine on visible nodes after prune, collapse, comb, order or tree changes.
  - **Zero-length branches** never cross a depth line, so sideways moves treat them as part of the parent's polytomy. A fork whose spine path is all zero-length falls back to its own depth.
  - Neighbour lists are an O(N) scan per move, which is fine at 10k nodes. Indexing waits for the view if profiling asks for it.
- [ ] **6. View**
  - [x] **6a. Instance, renderer and bare demo**:
    - **`Cladoscope`** (`src/view/cladoscope.ts`): `new Cladoscope(container, tree, options)` runs order → simplify → navigate → layout. It animates node positions, the spine column, width, depth, bend and camera; nodes added to a live tree grow out of their parent. Methods: `move`, `focusOn`, `setSpine`, `setOptions`, `setTree`, `refresh` (after growth), `fitAll`, `fitFocus`, `on('change')`, `destroy`.
    - **Camera** (`src/view/camera.ts`): stores the strip position of slot 0 and blends the projection origin by `1 − bend`, so a strip stays still and a circle turns to put the spine on a fixed spoke. `fitRegion` fits any bend exactly, including arc extremes. Its depth-to-slot ratio blends from the strip's fill ratio at bend 0 to the deepest non-folding ratio at bend 1.
    - **Behaviour:** changing orientation re-fits; changing bend while zoomed keeps the focus where it is on screen.
    - **Renderer** (`src/view/render.ts`): edges by clade, comb slabs, cut line, spine with halo, focus and neighbour markers, depth ticks (margin for strips, rings for bends), and leaf labels where there is room.
    - **Demo** (`demo/`, `npm run dev`): uses the fixtures and handles arrow keys itself for now.
    - **Checked in Chrome:** strip, bends, orientations and fit focus. Cut and combs work, and 10k leaves animate at 60 fps.
  - [ ] **6b. Input**: keys scoped to the canvas, wheel pans (Shift for the other axis, Ctrl/pinch zooms), drag to pan, click to focus, hover, hit-testing.
  - [ ] **6c. Events, theming, markers on both axes**: `focuschange`, `spinechange`, `hover`; theme from the container's CSS variables or an object; parent and child markers.
  - **Later tuning:** fits at partial bends leave more empty space than needed. Zoom-linked bend ("zoom unrolls the circle") is not built yet.
- [ ] **7. Demo**: the POC controls rebuilt on the public API. Visitors can load their own data (Newick, JSON hierarchy, CSV rows) by pasting, uploading a file or dropping one on the page, as well as using the generators.
- [ ] **8. Axis transforms** (spec still to be written, after seeing the demo): fisheye as a source of slot widths, depth bands, and the length map. Decide how they compose with the linear layout and projection before building.
- [ ] **9. Lanes**: slot widths plus the geometry callback, with a demo of text along the spine.

Steps 2–5 are pure logic with no DOM.

## Open questions

- **Zero-length branches** are allowed in the model; real data has them, e.g. unresolved polytomies. In the POC, generated lengths are clamped to at least 1e-4, and the sideways neighbour test `parentY < c <= y` never includes a node at the same depth as its parent. Handled in step 5 (navigation).
- **Deferred:** removing nodes and changing a node's length after it is added. Neither is needed yet. Removal or reparenting would break the parent-before-child index order.
- **Never supported:** several roots. Consumers either join them under one root or render each tree separately.
- **Formats:** NEXUS (which wraps Newick, with taxon translation tables) and a Newick writer are not done yet. Add them if the demo or a consumer needs them.
- **Labels** are a view concern: a `label(datum, key)` accessor in the view options, not stored in the model.

- How lanes behave in bent layouts.
- Whether a React (or other framework) wrapper ships in this package or a separate one. Probably separate and later.
