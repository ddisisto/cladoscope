# Extraction plan

Working doc for the `cladoscope` library: replacing `poc/cladoscope_poc.html` (complete once the axis transforms land), then an MVP of lanes. The showcase demo has its own plan in `DEMO-PLAN.md`. Update this as steps land; delete it once the plan is done. Step numbers may shift as steps are split.

## Decisions so far

**Terms**
- **Spine**: the root-to-leaf path that is pulled straight. (The POC calls it the thread.)
- **Thread**: any path from a node to the root. Hover highlights, neighbour previews and lane placement all work on threads.
- **Comb**: a masked depth window below a fork, drawn as a slab with every lineage kept as a tooth. Acts as a multi-way fork when navigating. The lower-level mechanism behind snap.
- **Snap**: forks snapped up to a grid of depth lines, so each lineage branches at most once per grid cell. Built from combs.
- **Collapse**: hide one node's subtree and show it as a terminal with a hidden count. In the POC, the "Collapse range" slider makes combs; that slider gets renamed (e.g. "Comb depth").

**Tree model**
- Nodes can have any number of children. The POC assumes binary in `build`, `applyOrder`, `hiddenBelow` and `fitFocus` (the `pi+2*count-1` subtree range).
- Data comes through an adapter: `children`, `length` (default 1), `label`, `id`.
- Live growth is required: nodes can be added without a full rebuild. Growing trees should default to a stable sibling order, because ordering by deepest tip reorders siblings as nodes are added.

**Hiding pipeline.** Hiding never moves a tip from its true depth, so the stages give the same result in any order. The stages are:
1. **Prune**: a bottom-up measure (reduce over the subtree) plus a predicate. The POC's cut point is the case where the measure is the longest path to a tip and the predicate is a threshold. A pruned node's descendants are always pruned.
2. **Collapse**: a set of nodes picked by the consumer, unioned with the prune result.
3. **Combs**: data, `{head, bottom}` with `bottom` an absolute distance from the root. The teeth are derived. Combs can come from snap, from the consumer, or both.
   - **Region:** everything strictly below the head, down to and including `bottom`.
   - **Conflict:** two combs share a head, or one's head lies inside the other's region. A head strictly below another comb's bottom is ordinary nesting, not a conflict.
   - **Structural:** a valid comb set stays valid as prune and collapse change. A comb whose head is hidden, or that absorbs nothing, is reported as inactive.
   - **Handling:** by default (`overlap: 'error'`) a conflict throws. With `overlap: 'drop'`, combs are kept in list order, any that conflict with one already kept are dropped, and a warning is raised.
   - **Snap** stops at consumer comb heads, so the two never overlap. A consumer comb that folds nothing is inactive, and snap applies at its head as if it weren't there.

All three feed one effective structure (`effPar` / `effKids` in the POC), so later stages don't care where a hidden node came from. A map that changes branch lengths does move tips, so it runs before the pipeline, alongside depth bands.

**Geometry**
- Orientation is one of four directions: root at top, left, bottom or right.
- Bend is a scalar from 0 to 1 that applies to any orientation. 0 is a straight strip; 1 is a closed circle.
- Zoom and bend are independent. The POC's zoom-linked bend (`bendFromZoom`) is dropped.
- By default the spine is fixed in the viewport as well as straight in the layout (see step 6b).
- Each leaf slot has a width. The fisheye is one source of widths; consumer lanes are another.

**Content lanes.** Not split into left and right instances. Instead:
- the consumer sets the width of any slot (wide for the spine, medium for thumbnails at tips, and so on);
- each frame, a geometry callback reports the screen rectangle or wedge for the nodes and threads the consumer asks about, and the consumer places its own DOM there.

In a bent layout a lane is a wedge, so rectangular content mostly makes sense in strip mode. That is still open.

**Navigation and input**
- Markers on both axes: sideways neighbours, plus the parent and the next node down the spine.
- Wheel scrolls along the depth axis. Ctrl+wheel zooms (trackpad pinch sends Ctrl+wheel). Leaf-axis panning (Shift+wheel, drag) is on in `free` mode, and an opt-in with a fixed spine.
- With the fisheye on, Ctrl+wheel sets the magnification.
- Input is scoped to the instance: no `window` key listeners, theme read from the container element or a theme object, no font loading.

**Performance.** Sideways neighbour lists and hit-testing scan every node on each keypress and each `pointermove`. That's fast enough at 10k nodes; index them if profiling asks for it.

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
- [x] **4. Linear layout and projection.** Everything is linear in both axes for now; lenses come in step 7.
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
- [x] **6. View**
  - [x] **6a. Instance, renderer and bare demo**:
    - **`Cladoscope`** (`src/view/cladoscope.ts`): `new Cladoscope(container, tree, options)` runs order → simplify → navigate → layout. It animates node positions, the spine column, width, depth, bend and camera; nodes added to a live tree grow out of their parent. Methods: `move`, `focusOn`, `setSpine`, `setOptions`, `setTree`, `refresh` (after growth), `fitAll`, `fitFocus`, `on('change')`, `destroy`.
    - **Camera** (`src/view/camera.ts`): stores the strip position of slot 0 and blends the projection origin by `1 − bend`, so a strip stays still and a circle turns to put the spine on a fixed spoke. `fitRegion` fits any bend exactly, including arc extremes. Its depth-to-slot ratio blends from the strip's fill ratio at bend 0 to the deepest non-folding ratio at bend 1.
    - **Behaviour:** changing orientation re-fits; changing bend while zoomed keeps the focus where it is on screen.
    - **Renderer** (`src/view/render.ts`): edges by clade, comb slabs, cut line, spine with halo, focus and neighbour markers, depth ticks (margin for strips, rings for bends), and leaf labels where there is room.
    - **Demo** (`demo/`, `npm run dev`): uses the fixtures and handles arrow keys itself for now.
    - **Checked in Chrome:** strip, bends, orientations and fit focus. Cut and combs work, and 10k leaves animate at 60 fps.
  - [x] **6b. Fixed spine, then input**
    - [x] **Fixed spine, the new default** (`anchor: 'spine'`, `spineAt`; `fitAll` and `fitRegion` take `{ spineAt }`, `projectionFor` takes the anchor): the spine is fixed on screen as well as straight in the layout. The projection origin (the spine's root point) stays at a fixed screen position for every bend, and the tree slides or turns under it. This is what a bend-1 circle already does, and it drops the camera's `1 − bend` anchor blend.
      - **Position:** a fraction of the frame along the leaf axis, defaulting to 0.5 (centred). Apps with a content lane may want, say, 0.3.
      - **Fit all:** fits the spine's depth range along the depth axis exactly. The slot scale fits the whole tree width W to the frame width, and anything past the frame on one side is cropped. The scale never changes on sideways moves, so nothing jumps. At bend 1, the whole circle fits.
      - **Partial bends** fit the same way: the scale is the one that fits the tree with its spine in the middle, so it doesn't change on sideways moves, and the far side is cropped. Fit focus holds the spine in place and scales until the region's far side fits.
      - **`anchor: 'free'`** keeps the current behaviour (camera pans freely; strip content stays still when the spine moves) for plain overviews of static trees.
    - [x] **Input**: keys scoped to the canvas (moved out of the demo), wheel scrolls along the depth axis, Ctrl/pinch zooms, drag pans, click to focus, hover, hit-testing. Options `keyboard`, `pointer` and `panAcross`; methods `panBy` and `zoomBy`.
      - **Hit-testing** (`src/view/hit.ts`) inverts the projection (`Projection.invert`, `slotPixels`) and checks each branch and fork bar in layout space. It's a linear scan, about 10k cheap checks per pointer move, so no index yet. Clicking a branch focuses it mid-branch where clicked, snapping to the node near its end; clicking a fork bar focuses the fork.
      - **Hover** highlights the thread to the root and shows a pointer cursor. The `hover` event comes in 6c.
      - **Zoom** pivots on the pointer, except along the leaf axis with a fixed spine, where it pivots on the spine. Ctrl+wheel deltas are capped so a mouse wheel and a trackpad pinch both feel right.
      - **Wheel navigation** (`wheel: 'navigate'`, the demo's default): each wheel step moves in the wheel's screen direction (down or up, or right or left with Shift), as whichever move goes that way in the orientation. Wheel travel is gathered into steps of about one mouse notch, so a trackpad swipe moves a few steps; a pause or a reversal starts afresh.
      - **Not done:** two-finger touch pinch (one-finger drag works); add it if a touch consumer needs it.
      - With a fixed spine, leaf-axis panning (drag or Shift+wheel) is off by default but can be enabled by option. When enabled, the spine stays wherever the user drags it, and navigation keeps it there; fit all puts it back at the set fraction. Keyboard and click navigation are unchanged.
      - In `free` mode, Shift+wheel and drag pan along the leaf axis as planned.
  - [x] **6c. Events, theming, markers on both axes**:
    - **Events:** `on(type, fn)` is typed per event: `focuschange` (`focus`, `at`, `previous`; fires on moves along a branch too), `spinechange` (`spine`, `previous`), `hover` (`node`, `at`; -1 on leaving), and `change` for either of the first two.
    - **Theme** (`resolveTheme`, `cssTheme`): the light or dark default for `scheme` (`auto` follows the page and changes with it), then `--cladoscope-*` custom properties on the container (one per field, `--cladoscope-clade-1..8`), then the `theme` object. `refreshTheme()` re-reads after page CSS changes. The halo defaults to the spine colour, faint, so setting the spine is enough.
    - **Markers:** parent and child (where up and down go) as rings in the spine colour; sideways neighbours stay in the cut colour. On very short branches the child marker sits under the focus ring.
  - **Decided:** zoom and bend stay independent; zoom-linked bend ("zoom unrolls the circle") is dropped. Zooming in near an edge approaches the flat view anyway. Fitting in-between bends is low priority: flat and round are the main shapes. The fixed spine should make the in-between fit simpler.
- [x] **6d. Snap replaces automatic combs** (`simplify: { snap: spacing }`): a hard snap. A fork moves up to the grid line above it (never above a single-child parent in the same cell) and the forks below it down to the next line fold into it; tips stay at their true distance. Anchored windows and `autoCombs` are gone. Each comb records its `top`, and `Simplified.y` gives every node's depth position (true distance except snapped forks); navigation, drawing and hit-testing all use it. A snapped fork that folds nothing is still a comb, so it moves too, and draws its slab like any other (see the extras before step 8). In the view, `grid` sets the spacing of the depth grid lines and axis labels (thinned by pixels, labels on a subset; automatic round-number ticks when unset), and `snap: true` snaps forks to that grid. The demo has a "Grid spacing" slider up to the full depth and a snap checkbox. A spacing of the full depth makes one comb over the whole tree: every tip hangs from the root at its true depth, each with its own path, and sideways moves cross every leaf.
  - **Dropped:** grid navigation (moving over the snap grid rather than the tree). The input options are complex enough, and there's no use case for it yet.
- [x] **7. Lenses**. This completes the POC replacement, apart from the length map (open, below). Spec agreed in chat:
  - **One mechanism:** a lens is a monotone stretch of one axis that keeps both ends fixed, so the total extent (and so the fit and scale) never changes. Depth and leaf axes are stretched separately, which keeps branches straight along the depth axis and fork bars perpendicular to them. The stretch sits between layout space (slot position, `Simplified.y`) and the projection, and is invertible, so hit-testing keeps working.
  - **Strength** is one number per axis, a magnification: 1 (or unset) is off, about 2–6 is normal use, and very large is the natural extreme (the focus fills the axis and the rest shrinks to hairlines, still there as context).
  - **Two shapes:**
    - `clade` (the default): magnification steps down by the strength at each level out from the focus. A level is the smallest clade on the focus's path to the root that contains a point: its depth span runs from its parent's depth to its deepest tip, and its leaf span covers its slots. So cuts always fall on real forks and slot edges, never at arbitrary points. This extends the POC's leaf fisheye (0.6 per level) to depth, replacing the POC's 62% depth bands.
    - `smooth`: a Sarkar–Brown fisheye, with the strength as the magnification at its centre and no cuts at all. The centre is the focus point or, as a hover magnifier, the pointer (the point under the pointer stays under it).
  - **Animation:** the lens blends from the old stretch to the new one when the focus moves.
  - **Axis labels and leaf labels** follow the local magnification: ticks thin locally, so a magnified band gets finer labels, and leaf labels appear where their slot is wide enough.
  - **Still frame:** the lens's natural home is a fitted tree that doesn't move while the lens slides to the focus. Check how `anchor: 'free'` serves this in bent views, and add a mode if needed. A fixed spine with a lens stays allowed.
  - **Parked:** tilt and cone projections (perspective, the "tunnel"), and hyperbolic layouts.
  - **Open:** the length map (log, square root or unit branch lengths), as a view option or a consumer-side helper.
  - [x] **7a. Stretch maps** (`src/layout/warp.ts`): piecewise-linear `Warp` with `map`, `unmap`, `slope` and blending; builders for the clade steps and the smooth fisheye.
  - [x] **7b. Projection, camera and hit-testing** take the stretch: `warpU` and `warpV` on `ProjectionParams` and `Shape`; `...Warped` methods work in stretched coordinates; fitting works in stretched coordinates, so fit all is unchanged by a lens.
  - [x] **7c. Ticks** thin by local magnification: `depthTicks` and `gridTicks` take an optional stretch and pick a round step for each linear piece of it; where pieces meet, a crowded tick gives way to the rounder one. Unchanged without a lens.
  - [x] **7d. View option `lens`** (`{ depth, leaf, shape }`, `src/view/lens.ts` with `cladeSpans` and `lensWarps`): the lens is retargeted on every move and blends over the animation time. Arcs are sampled in stretched space; leaf labels show wherever their slot is wide enough; the cut-line nudge uses the local scale. Demo: lens shape, depth and leaf sliders (off, then ×1.0 to ×1000). Checked in Chrome: clade steps (normal and extreme), smooth, strip and bent.
  - [x] **7e. Pointer-centred smooth lens** (`lens.centre: 'pointer'`): follows the pointer at once, with the layout point under it staying put; on leaving, the lens blends back to the focus. Demo: "Smooth on pointer". Checked in Chrome, a few ms per move at 120 leaves.
  - [x] **7f. Still frame** (`anchor: 'still'`): `free` keeps a strip still but turns a bent tree to put the spine on a fixed spoke. `still` keeps the bend's straight column in the middle of the stretched axis instead, so the camera, fit and picture stay put at every bend and only the lens and highlights move. Checked in Chrome at bend 0.6 with a leaf lens: the camera is unchanged across sideways moves.
- [x] **Extras before 8**, small items the user raised after using the lenses:
  - [x] **Trace** (`trace`, default on; `layoutSpine` `remembered`, from `Navigator.remembered`): every node sits on the slot of its remembered terminal, the last spine that passed through it, and a node with none sits midway. Every visited terminal keeps a straight run from its tip up to where a later visit takes over, and the drawing agrees with where navigation returns. The memory is the navigator's, so it survives every change but a new tree. (Replaced the first version, which kept the previous layout's positions and moved an abandoned spine towards the new one, so forks slid off the leaf they were left on.)
  - [x] **Spine ends at forks**: moving to a node no longer chooses anything below it. The spine (navigator, layout and view) ends at the focus, a fork not yet chosen past, unless the node remembers a deeper end; down chooses one child (the biggest), one level at a time. A fork where the spine or a run stops sits in the middle gap between its children (between children ⌊k/2⌋−1 and ⌊k/2⌋), so no child lies straight below it, and sideways moves from it go to the children either side of that gap. The view starts at the root with nothing chosen. Gutter placement keeps its forks on their first child.
  - [x] **Propose, then accept** (`Navigator.proposal`; `layoutSpine` `proposed`): step-wise navigation is all by hand, and the directions stay cardinal. At a fork, sideways moves propose a child without moving: the spine stops at the fork and lines up with the proposal, and the sideways markers sit on the children either side. Down accepts it (or follows the spine where it already runs below) and is unavailable with neither; leaving the fork any other way drops the proposal, unremembered. At a terminal or partway up a branch, sideways moves walk the level as before, and a fork reached on the walk is treated as a point on its branch: the walk continues, and down lands on the fork itself. Clicks jump anywhere.
  - [x] **Slabs on every comb**: a snapped fork that folds nothing now draws its slab too, so snap looks the same on every fork. The slab reads as the range where the fork's true depth lies, with the navigation point at its head. The demo's "snapped" readout follows.
- [x] **8. Lanes MVP**. Spec agreed in chat:
  - **A lane is a node's own rectangle**: its slots across the leaf axis, and its branch along depth (from its parent's depth to its own). Lanes tile the plane (the icicle partition; sunburst sectors when bent), and the branch line sits inside its lane. Widths come from slot widths (data) and the leaf lens (view).
  - **Spine band** (`spineWidth`, pixels): the projection splits the picture along the spine, shifting each side by half the width, so the spine becomes a true rectangle of constant width from the root stub to the tip, at every bend and zoom. Only the spine's fork bars cross it. The whole band hit-tests as the spine. Static: content doesn't resize it.
  - **Branch labels** (`branchLabel(i, tree)`): text along each branch from its fork, beside the line, where the lane has room across; otherwise only the line. Internal branches clip at their fork with an ellipsis (past the fork lie the fork bar and the children's lanes). The spine's segments draw their labels centred in the band, sized to it.
  - **Demo:** directory-like labels on a tree, and a dial: five branches of length 1 from the root, the band showing the selected number.
  - [x] **8a. Spine band** (`spineWidth`; `ProjectionParams.spineGap`, `Shape.spineGap`): projection, fitting beside the band, hit-testing across it, drawn as a filled rectangle edged in the spine colour from the root stub to the tip. Fork bars crossing it pass through the spine, so they cross straight. Off with the `still` anchor, whose straight column isn't the spine. Demo: "Spine width" slider. Checked in Chrome, strip and bent.
  - [x] **8b. Branch labels** (`branchLabel(i, tree)`): beside the line on the side of lower slots, from the fork, shown where the lane has room across (font size plus a margin), clipped with an ellipsis at the branch's end. Spine segments show theirs centred in an open band, bold, sized to the band (up to 0.6 of its width) and shrunk to fit short segments. Demo: "labels in lanes" checkbox. Checked in Chrome.
  - [x] **8c. Lane geometry** (`laneOf`, `view.lane(i)`): a lane's slots and depth span, the line's position, its start and end on screen, and pixels along it and across it on each side (the spine band adds half its width each side). Tested to tile the plane. Branch labels use it. Demo: a "Bend dial", a second Cladoscope with five branches of length 1 (0, 0.25, 0.5, 0.75, 1), the value in the spine band; the wheel over it steps the value and bends the main view. Checked in Chrome.
  - **Seen on the dial:** at 150×120 px, the view's margins, axis labels and markers crowd it. That's the "hide parts of the view" control need in `DEMO-PLAN.md`, now clearly next.

- [x] **9. Drawing modes**. Spec agreed in chat. Lanes tile the plane, so the tree can be drawn by its lines, by its lanes, or both; content and structure stay under the same lenses.
  - **`draw` option**, one place for what gets drawn: `lines` (`'branches'`, later `'gutter'`, or `'none'`), `lanes` (none, outline or fill), `axis` (ticks, labels and grid), `cut` (the dashed level line), `markers` (sideways and parent/child marks), `tipLabels`, and `margins`.
  - **Band interior is for content**: with `spineWidth`, every line and mark stops at the band's near edge (fork bars, grid and cut lines, the spine's own branches); the focus is marked on the band's edges.
  - **Boxes**: lanes drawn edge to edge (an icicle in a strip, a sunburst when bent), lines optional. Tip lanes reach the full depth by default in this mode. Hit-testing finds the lane holding the point (slot, then up the ancestors). Zero-length branches have no box.
  - **Gutter**: each line at its lane's edge rather than the middle of its children (a layout placement option), content filling the rest of the lane, as in a file explorer.
  - [x] **9a. Lines stop at the band; `draw` switches** (`DrawOptions`: `axis`, `cut`, `markers`, `tipLabels`, `margins` as true, false for an 8 px inset, or pixels). With an open band, fork bars, rings, the cut line and strip grid lines stop at its near edge; the spine's own branches aren't drawn inside it; the focus and up/down targets are marked on both edges; bent axis labels sit outside it. The dial now turns everything off and fills its box. The demo keeps the dial and the bend slider in step. Checked in Chrome.
  - [x] **9b. Boxes** (`draw.lines: 'none'`, `draw.lanes: 'outline' | 'fill'`, `draw.reach`): lanes drawn edge to edge, an icicle in a strip and a sunburst when bent, tinted by clade, the spine's lanes in the spine colour and the focus lane strongest, edged in the background colour; boxes cross an open band. Tip lanes reach the deepest tip by default when lanes are drawn (`laneOf` takes `reach`). With lanes drawn, hover and clicks use `laneAt` (slot by binary search, then up the ancestors), so the whole lane is the target. Demo: "Draw" select. At 10k leaves: about 10 ms per frame in a strip, 20 ms bent.
    - **Found:** in Chrome, `Path2D.closePath` slows down as a path grows (10k closed boxes took 367 ms to build, against 2 ms closed by a line). Boxes are closed with a line instead.
  - [x] **9c. Gutter** (`draw.lines: 'gutter'`; `layoutSpine` `place: 'edge'`): every node sits at the lower edge of its slots (a fork on its first child), so each line runs along its lane's edge and the lane is clear for content, like a file explorer. Crossing-free on every fixture. Branch labels take the higher side when only it has room. Demo: "Gutter lines and lanes". Checked in Chrome on the Directory shape with a smooth leaf lens.

- [x] **10. Discrete navigation**, for controls: unit lengths on a grid, where only nodes mean anything. Spec agreed in chat.
  - **Model:** the focus always holds the spine's end, so landing on a node decides every fork above it. Forks whose children are forks (groupings) are navigation memory, harmless to decide on the way past. Forks whose children are leaves hold values, and change only by an explicit accept, or by a sideways move from a leaf already chosen (a dial or radio group, as ARIA expects).
  - **Directions:** up and down always change depth by one level. Left and right always do something visible, except against the tree's edge, and the opposite direction reverses them exactly.
  - [x] **10a. Discrete focus** (`midBranch`, off by default, on the navigator and the view; the demo's "Focus: along branches" turns it on): every move lands on the root, a fork or a leaf. A click on a branch focuses the node at its lower end; on a fork bar, the fork; on a lane, the lane's node. Sideways at a leaf goes to its siblings either side (a fork among them is a sibling like any other). Sideways levels (`cut`, `depth`) and the special case for forks reached on a walk only apply with mid-branch focus. Random walks on every fixture run in all three modes.
  - [x] **10b. Overflow to the next fork:** pressing past the last proposed child moves the focus to the next fork that way: the fork's next sibling, going up as far as needed, skipping leaves, and landing on decided forks too, showing their remembered path. Arriving moving right, the proposal starts before the first child, so the next press proposes child 0; arriving moving left, after the last child. Sideways from a leaf past its last sibling overflows the same way. **Wrap** around the tree's edge: an option, off for strips and natural for a full circle. Done: `wrap` on the navigator and the view (the demo's "Sideways: wrap round"; the bend dial wraps), wrapping among the root's children. Random walks check every overflow target is a fork outside the focus, that way in display order.
  - [x] **10c. Reversing a run:** each sideways move records the focus and proposal it replaced; the opposite direction pops the record and restores that state exactly. Any other move clears it. Transient, never saved. Done: the markers show the way back, so they always mark where a press goes (an unproposed fork marks itself). Random walks retrace every move at random and check the state comes back exactly; in the demo, seven moves right and seven left return to the start.
  - **Events:** `proposalchange` (done), for live previews; `activate` (Enter, Space, or a click on the focus) stays with the control needs in `DEMO-PLAN.md`.
  - **Later:** leaf length as a second axis of meaning, e.g. short leaves for internal settings and longer ones for what's exposed, navigable from the fork, by tip, or at a common length, with a cut hiding the short ones.

- [ ] **11. Shared memory and subtree views**, for the demo's bundle model (`DEMO-PLAN.md`). Spec agreed in chat:
  - **Model:** a setting's value is its fork's remembered node, so one memory holds every setting, and the latest choice is the thread. The memory is the whole saved state of a tree's choices; defaults are seeded into it, and a saved snapshot is applied over the seed. Settings never forget.
  - **Decided:** shared memory requires stable, unique node keys (`fromHierarchy` with a key accessor); a view's own memory keeps working without them. A choice made in one view updates the others' spines and remembered runs, but never moves their focus (revisit after trying it).
  - [x] **11a. `Memory` object:** the navigator's per-node memory moves out into an exported object, keyed by node key: read and write a node's remembered end, `snapshot()` and `restore()` (plain data, for saving later), seeding defaults, and a change event. Navigators take it as an option and own a private one otherwise. A view given a memory keeps it across new trees and rebuilds, so a page can keep one memory per tree and switch a view between trees without losing choices. Done: `Memory` (`get`, `set`, `delete`, `clear`, `seed` sets only what is unset, `restore` applies pairs over the memory, `snapshot()` gives `[key, end]` pairs, `on('change')` with the changed keys, one event per spine move). `NavigatorOptions.memory`, `Navigator.memory`, and `update(simplified, { memory })` to swap it (the spine then follows the new memory down from the focus); `CladoscopeOptions.memory` and `setTree(tree, { memory })`. Keys missing from the tree are ignored. The demo keeps one memory per generated tree, so going back to a shape finds the spine where it was left.
  - [x] **11b. Several views, one memory:** each view keeps its own focus, proposal and camera. When another view changes the memory, a view re-lays out (its spine end follows the memory where its focus allows) without moving its focus. Done: change events carry a `source` (a navigator passes itself; `restore(entries, source)`), and `Navigator.sync(keys?)` moves the spine's end to where the memory leads inside the focus, only when the focus's own entry changed; it ends any sideways run. A view watches its memory, ignores its own writes, and applies other changes once in a microtask (sync, re-layout, events), so it never re-lays out mid-move. A view keeps its own spine when it later moves up: only changes made while the focus contains them move it. The demo's "Twin" checkbox opens a second view on the same memory.
  - [ ] **11c. `root` option:** a view shows one subtree of the tree, with node ids still global: its focus can't leave the subtree, and choices inside it still write the memory above it.
  - [ ] **11d. Dwell** (optional): a spine change writes memory only once it has settled for a set time.
  - **Not planned:** memory length K and mid-branch memory. Sliders are dense discrete forks.

- [ ] **12. README refresh**: the README still describes sideways moves before proposals; rewrite it, with a short API tour, once step 11 settles the API.

The showcase demo (data loading, page design, control concept) follows in `DEMO-PLAN.md`.

Steps 2–5 are pure logic with no DOM.

## Open questions

- **Zero-length branches** are allowed in the model; real data has them, e.g. unresolved polytomies. In the POC, generated lengths are clamped to at least 1e-4, and the sideways neighbour test `parentY < c <= y` never includes a node at the same depth as its parent. Handled in step 5 (navigation).
- **Deferred:** removing nodes and changing a node's length after it is added. Neither is needed yet. Removal or reparenting would break the parent-before-child index order.
- **Never supported:** several roots. Consumers either join them under one root or render each tree separately.
- **Formats:** NEXUS (which wraps Newick, with taxon translation tables) and a Newick writer are not done yet. Add them if the demo or a consumer needs them.
- **Labels** are a view concern: a `label(datum, key)` accessor in the view options, not stored in the model.

- How lanes behave in bent layouts.
- Whether a React (or other framework) wrapper ships in this package or a separate one. Probably separate and later.
