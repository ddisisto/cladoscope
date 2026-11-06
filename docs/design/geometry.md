# Layout, geometry and drawing

How the simplified tree becomes pixels: slot layout, projection, camera, warps (lenses and axes), lanes and drawing. Code: `src/layout/`, `src/view/camera.ts`, `lens.ts`, `lane.ts`, `hit.ts`, `render.ts`, `theme.ts`; transitions in `tween.ts`.

## Pipeline

order → simplify (with the interest cut) → navigator → `layoutSpine` → warps → `Projection` → camera.

## Slot layout

`layoutSpine(simplified, { spine, proposed, remembered, place })` places every node along the leaf axis in slot units, slots end to end (width 1 by default); fitting is the view's job.

- Spine nodes sit at the spine's slot; with `remembered` (trace) every node sits on its remembered terminal's slot; others midway across their children. Hidden nodes sit at their visible ancestor; absorbed nodes over their children.
- **Not straightened** (`straight: false`): the view lays the tree out plain, with no spine and no remembered runs, so the picture holds still whatever the focus, the spine (and the ghost) drawn in their colours along their own crooked paths; the camera lines up the focus's own branch where a straight spine would sit.
- `place: 'edge'` (gutter) puts each node at the lower edge of its slots (a fork on its first child), so lines run along lane edges and lanes are clear for content.
- Depth is `Simplified.y`. **No edge or bar ever crosses another**: each node stays within its own leaf range. Tested geometrically across fixtures, random spines, slot widths, prune, combs and subtrees.

## Projection

`new Projection({ orientation, bend, slotScale, depthScale, width, depth, centre, origin, seamGap, warpU, warpV, spineGap })` maps (slot, depth) to pixels; `invert` maps back.

- **Orientation:** `down`, `up`, `right`, `left`. **Bend** from 0 (strip) to 1 (closed circle, the tip arc once round plus the seam gap). Zoom and bend are independent; zoom-linked bend was dropped.
- **Guarantees:** the `centre` column stays straight and unmoved at every bend; every column is straight with exact depth scale; arc length is exact at the reference depth. `valid` is false when the depth scale folds the shape over its centre; `circleDepthScale` gives a round circle with a hole.
- **Spine band** (`spineWidth`, pixels): the projection splits along the spine, shifting each side by half the width, so the spine is a true rectangle of constant width at every bend and zoom. Only its fork bars cross it; the whole band hit-tests as the spine. From a depth tip the band runs on to the full depth. Off with the `still` anchor, whose straight column isn't the spine.

## Camera

- **Anchors:** `spine` (default): the spine's root point is fixed on screen (`spineAt`, a fraction across, default 0.5) and the tree slides or turns under it. `fill`: like `spine`, but near the tree's ends the spine moves out so a strip keeps filling the view, and a tree that fits stays still. `free`: a strip's content stays still; a bent tree turns the spine to a fixed spoke. `still`: the straight column stays in the middle of the stretched axis, so camera, fit and picture stay put at every bend; only the lens and highlights move.
- **Fit all** fits the spine's depth range exactly and the tree's width to the frame, cropping the far side; the scale never changes on sideways moves, so nothing jumps. **Fit focus** holds the spine and scales until the region's far side fits. `fitRegion` fits any bend exactly, including arc extremes.
- `follow` pans to keep the focus in view after a move, or with `fit` fits the focus and its subtree after every move, as F does, from a fitted whole tree too (Fit focus keeps the camera's aspect, so each fit starts from the last); `pan` lets drag, scroll and pinch move the camera; `panAcross` lets a fixed spine be dragged across (it then stays where dragged until fit all). Zoom pivots on the pointer, except across the leaf axis with a fixed spine, where it pivots on the spine.
- **Zoom-pan for long moves:** before a move, `zoomOutFor` decides how far to zoom out to bring the target into the frame; the view zooms out and back about the frame's centre, deepest mid-move, and the move's animations stretch to match (up to 3×). Not done: geometric blending of the camera's own fit-scale changes.
- Changing orientation refits; changing bend while zoomed keeps the focus where it is on screen.
- **Margins** leave room for the axis and the tip labels. On the labels' side a strip's margin is the widest shown tip label, measured, capped at half the view, so labels stop clipping; the other sides are fixed. A bent view keeps fixed margins all round.
- **Natural size** (`size: 'natural'`): the view sets its container's height to what its shown tree needs at a natural scale: 20 px a slot along the leaf axis (`slot`, which an interest fit's room shares), 40 px per longest branch along depth, plus the spine band and margins. The width is left to the page. The camera fits a frame of that natural height, so the scale holds steady while the box changes size, and zoom and pan, being camera, never change the box. The box eases to its new size with the layout; while the pointer is over the view it only grows, so nothing slides away under the pointer, and it shrinks to fit when the pointer leaves. A CSS `max-height` caps it (in pixels, or a percentage of the parent's height; read on resize and when the pointer leaves, or on `view.resize()`), and past the cap the view fits its box as usual; a cap from the page's layout alone isn't seen, since a fitted volume would chase it. It suits the `still` and `fill` anchors; with `spine`, fit all crops past the spine's far side as usual. Strips only: a bent view keeps its container's size.

## Warps: lenses and axes

A **warp** is a monotone, invertible stretch of one axis (`map`, `unmap`, `slope`), sitting between layout space and the projection, so hit-testing keeps working. Depth and leaf axes are stretched separately, which keeps branches straight and fork bars perpendicular. Outside its range a warp moves nothing.

- **Lens** (`lens: { depth, leaf, shape, centre }`): strength is a magnification per axis (1 is off; 2–6 normal; very large means the focus fills the axis and the rest shrinks to hairlines). Ends stay fixed, so fit and scale never change.
  - `clade` (default): magnification steps down by the strength at each clade level out from the focus, so cuts fall on real forks and slot edges.
  - `smooth`: a Sarkar–Brown fisheye centred on the focus, or with `centre: 'pointer'` on the pointer (the point under it stays put; on leaving it blends back). Across the leaf axis it's measured round the ring (`ringFisheyeWarp`, period `width + seamGap`, blended in by the bend), so at bend 1 it's periodic and the seam moves round.
  - The lens retargets on every move and blends over the animation.
- **Depth axis** (`depthAxis: 'log'`): `logWarp` composed over the lens (`composeWarps`); the shortest branch shown gets as much room as each doubling after it. Lengths don't change, only the axis.
- **Ticks** thin by local magnification: a magnified band gets finer labels; leaf labels show wherever their slot is wide enough.
- **Parked:** tilt and cone projections (the "tunnel"), hyperbolic layouts, a length map that changes branch lengths.

## Lanes

A **lane** is a node's own rectangle: its slots across, its branch along depth (parent's depth to its own). Lanes tile the plane: an icicle in a strip, sunburst sectors when bent. `laneOf` and `view.lane(i)` give a lane's slots, depth span, line position, screen start and end, and room in pixels along and either side, for drawing content of your own. `draw.reach` decides whether tip lanes stop at the tip or run on to the deepest tip. In a bent layout a lane is a wedge, so rectangular content mostly makes sense in a strip.

`laneAt` finds the lane under a point (slot by binary search, then up the ancestors), wrapping round a circle in stretched space, only where that lands on the tree.

## Drawing

`draw` holds what's drawn: `lines` (`branches`, `gutter`, `none`), `lanes` (`none`, `outline`, `fill`), `reach`, `axis`, `cut` (the dashed level line), `markers`, `tipLabels`, `margins`, `weight` (line widths ×).
- **Which tip labels show:** a tip label needs 11 px across for its text. Its own slot counts, and so do the slots either side whose tips stop short of its depth, since nothing else is drawn there at the label's depth: counting out to the nearest tip that reaches as deep (the tree's edge leaves room), up to 32 slots (`clearSlots`). So on a dial the long, coarse values show their labels at rest while the short, fine ones between them stay hidden until pointed at. The spine's label always shows.
- **Halos:** every label (tip, roll-up, branch, trail, title) is stroked 3 px round in the backdrop colour before it's filled, so it reads over whatever it's drawn on, and the drawing order decides what it covers. The backdrop is never see-through (`backdropColour`): the background, or behind a `transparent` one, the nearest ancestor's background colour (the page behind a pop-out at rest), else the scheme's default; read again with the theme.
- **Squashed labels** (`margins: 'squash'`): no margin, as with `false`, and a tip label that would run off the canvas is pulled back over its own branch, over the spine with a 5 px halo, thick enough to read on its line and glow, just far enough to end 4 px inside the edge (measured along its outward direction, so a bent view's too), never further. It stops at the fork above, cut short with an ellipsis there, or dropped if not two letters fit (never the case on a dial, whose values all hang from one fork). A focus ring in the way is stepped over if that takes at most 20 px; otherwise it draws over the label, since the focus ring is always drawn last, over every label. For controls whose labels are short values (the dial); where text is the content (the panel), margins stay on. Roll-ups and buttons are placed as usual.

- **Band interior is for content:** with an open band, every line and mark stops at its near edge; the focus is marked on both edges.
- **What's in play stands out:** lanes and edges are strongest below the focus, or, from a depth tip, across its fork out to the focus's depth (where sideways steps go), and below the node under the pointer; the rest is dimmer.
- **Hover:** the node under the pointer has its thread to the root highlighted from where a click would put the focus (partway up its branch with `midBranch`, else at the node), and a ring there in ink, the focus ring's size, dimmed (it sits under the pointer, where the eye already is), so a click only turns it the spine's colour. A button (see `activate`) glows instead.
- **Branch labels** (`branchLabel`): beside the line where the lane has room, clipped with an ellipsis at the fork. Spine segments draw theirs centred in the visible part of the band, bold, sized to it.
- **Buttons:** with `activate`, zero-length leaves' labels are drawn as buttons: upright in every orientation, in an edged box just outward from the tip (so a downward row reads across), lines broken at `\n`, glowing under the pointer and pulsing in the spine colour when run; the last one run is edged in the spine colour. The whole box is a click target, and margins make room for it. A natural height for a tree of only zero-length branches has no depth to show, just the buttons.
- **Markers:** parent and child as rings in the spine colour, sideways neighbours in the cut colour.
- **Haze:** folded forks show what the interest cut hides (see `interest.md`): beyond the tip, or as a glow on the fork's name where its label is shown.
- **Roll-up** (`draw.rollUp`, on by default): a folded fork with a remembered end inside it (any terminal the cut or simplification made of a fork) extends its tip label with the path down to that end: `Camera ∘ anchor • still`. With no remembered end (data never visited) it shows its own name, as before.
  - **Separators** are drawn marks, not text, so they can't be read as part of a label: a small hollow ring before a fork, a filled dot before a leaf, each softly glowing in the clade colour of the element after it.
  - **Shading:** the fork's own name and the leaf in the label colour; the names between, a little dimmer.
  - **Truncation** from the end, with an ellipsis: the last mark says whether the last name shown is the end (dot) or on the way (ring). In a strip it's cut only at the canvas's edge, since labels run along depth with nothing past them; a bent view cuts at the margin's width. The measured margin counts the roll-up's width, still capped at half the view: that's the room the camera keeps clear, not a limit on the text. The path is read from the whole tree (`Navigator.memoryPath`), hidden nodes included; if the end is a fork, the last name is drawn in the label colour like a leaf.
- **Pointer trails** (`trails`, a fade time in ms; off by default): every node the pointer passes shows its label even where there's no room for it (a terminal's tip label, or its roll-up if folded, over the label already drawn there, whole rather than cut short, so only the canvas's edge clips it; a fork's branch label over where it's drawn, whatever the room; a fork with none, its label beside its branch halfway along): pointing at a label brings it to the front, held while pointed at, then fading over the trail's time. Newest on top, older ones overlapping beneath, each haloed like every label, so the top one reads, in the ink colour (the spine's own label keeps its look). Buttons are left out, being always shown. Frames keep running while any label fades. Labels only for now; it can become an object (`{ labels, … }`) when more joins the trail. Values: off, 250 ms, 1 s and 5 s full length; 25, 50, 125, 500 ms, 2 and 3 s a tier shorter.
- **Past, present and future** (see [ui](ui.md#one-focus)): the spine of the page's active element in the spine colour; every other element's spine as the past: everything drawn in the spine colour (spine, band, focus ring, the spine's labels) is drawn in ink at 40% instead, without the halo, so dimmer than the ghost. `presence` eases between the two over 0.4 of the duration, the colours blended through the canvas (`mixColours`, which reads any CSS colour back from the context). The ghost, the future, only in the active element.
- **Edge glow:** a stayed or locked element glows round its edge in the spine colour, fading over 900 ms, when the memory changes under it (an entry of a node on its spine now leads elsewhere), or when a write to its lock is refused.
- **Title** (`title`): drawn in the canvas's top-left corner (8 px in, 600 10.5px, haloed, muted when idle and ink when active), with a 16 px row of its own added to the top margin so it never sits over the tree. A press on it engages the view and picks nothing; hovering it shows no ghost. Later it's the target for growing the element (see [ui](ui.md#one-focus)).
- **Theme** (`resolveTheme`, `cssTheme`): the canvas is cleared each frame, so a `transparent` background shows the page behind; the light or dark default for `scheme` (`auto` follows the page), then `--cladoscope-*` custom properties on the container, then the `theme` object; `refreshTheme()` re-reads.
- **Input is scoped to the instance:** no window listeners, no font loading.
- **Performance:** 10k leaves animate at 60 fps; boxes cost about 10 ms a frame in a strip, 20 ms bent. In Chrome `Path2D.closePath` slows as a path grows (10k boxes: 367 ms against 2 ms), so boxes close with a line.
