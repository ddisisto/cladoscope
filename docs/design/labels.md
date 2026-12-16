# Labels: text in lanes

The design for the Labels bundle (Labels, Buttons dissolve, and the label halves of Library needs for controls and Options tidy on the [roadmap](../ROADMAP.md)), from the inventory of 2026-11-21. Parts are decided, parts open. What's drawn today is in [geometry](geometry.md#drawing); once built, this replaces its label bullets.

## The idea

Every node owns a lane (see [geometry](geometry.md#lanes)), and every piece of text drawn for a node is placed in its lane by a few parameters: what text, where in the lane, which way it reads, how big, what edges it, and what happens when it doesn't fit. No text is special-cased by what it's for: a button is a look, not a kind. The title is already the most developed case, text in the root's stem lane with a fallback when it doesn't fit, and stays its own placement (see [ui](ui.md#the-label-at-the-root)).

## What's drawn

Eleven kinds of text, each with its own code: tip labels, the run's end label, roll-ups, branch labels, band labels, trails, the title on the stem, at the top-left, skewered and folded, and the axis; with the ghost, the label pointed at follows the pointer along its branch (see [navigation](navigation.md#ghost-spine)). Between them:

- **Five anchors** (past the tip, the lane's start, the lane's middle, the branch's midpoint, the stem), **three directions** (along depth, across, level, for tips and branches each, with `draw.turn`), **four sizes fixed in code** and one from an option (the title's, from length), **no per-node style**.
- **Five ways of not fitting:** hiding by clear slots (tips), hiding by lane room with an ellipsis (branches), squashing back over the branch, truncating from the end (roll-ups), falling back to another place (titles).
- **Lines broken at `\n`** in tip labels only; elsewhere a newline reads as a space.
- **Forks have no label at the fork:** an internal node's text shows only beside its branch, from the `branchLabel` callback (no option turns it on), or in a trail.
- **The axis is the interface's,** not the data's, and stays out of this.

Until step 2, buttons were the exception in every column (the only level text, the only text on more than one line, the only boxed text, with their own hit list); they're gone.

## Decided

- **Actions are navigation** (tried 2026-11-21 with Orientation's left and up of no length, a mixed fork): a zero-length leaf is a place the focus can't land. A move into it (Enter on it proposed, a click) runs it (`activate`), the focus staying at the fork; a value leaf is landed on, which chooses it. Sideways from a leaf passes zero-length siblings by, since they don't cross its depth; `midBranch` and `sideways` give other behaviours if they're wanted. So nothing about the drawing decides behaviour: `activate` is the switch for running, zero length what can't be landed on, and "button" only a look.
- **A button's look is lanes outlined at full reach** (built): in a strip a tip's lane at full reach runs on past the deepest tip through the label margin, so every label is in its own lane, its outline beside the fork rather than over it, and the whole lane is the target, by the lanes' own hit-testing. Squashed labels aren't needed for it, as first thought: a row of actions has no depth to squash back over, and roll-ups aren't squashed, so margins stay on. In the demo only the Page row has the look; the other controls draw no lanes, their labels their targets (every drawn label is its node's target, over `nearest`). A click within 9 px of a fork lands on the fork, though its children's lanes start under its ring. Later, maybe: the reach pulled back to the label's end, the label centred in its lane; a colour rule for lane outlines of their own, apart from lines (as the spine's follows `colourClades`).
- **Turned text is per view, per kind** (built, `draw.turn`, Draw's *Labels* › *Turn*): tips and branches each read along their branch (the default), across it, or level. A tip label turned is centred on its line past the tip: level, for a view whose labels are glyphs or rows meant to read across (the page's buttons opening downwards). A branch label turned across sits at its node's end of the branch, just before its children's bar, centred on the bar (held inside its lane), so it runs along the bar over the children it names, read as their heading; wrapped onto the lines the branch has room along for, shortened to the lane's room across, and back along its branch where the lane has no room across. Level, a branch label does that where its branch runs up or down the screen, and reads along it where it runs across. The label pointed at with the ghost still reads along, beside the pointer.
- **The button path is gone** (built): `drawButton`, `buttonSize`, the views' button hit list and the margins' button measure. What it alone did has a general home: level tip labels (above), lines broken at `\n` (every tip label; fitting may wrap later), the edge (the lane's outline), the hover glow (the hovered lane, outlined already), the pulse on running (round the lane, where lanes are drawn), the run's end marked (its label, bold already). Only one thing still knows an action: no hover ring where a click runs rather than lands.

## Open

### Per-node style

Agreed 2026-11-30. Controls want a fork's label at a title's size (a group's name in the toolbox), data may want labels sized by what they carry, and the diff view per-node colour. The number a size comes from may be the branch length, an aggregate of what's downstream, or a field of its own in the source data, so where it comes from is kept apart from how it becomes a size. Two layers:

- **A callback,** `labelStyle(i)` returning `{ size, weight, placement }`, each optional: explicit, any data, over everything else. Size is a multiple of the label kind's usual size (1 as now), never pixels; gaps are in em, so they follow it. Every place that assumes a fixed size reads the node's: room checks, the room past the tips, clear slots, line height, hit boxes.
- **A level per node, mapped to size:** a source gives each node a number, read as a level in dB (6 dB per halving) against the median of the whole tree's numbers (the data's, not what the cut shows, so a label keeps its size as the cut moves), so ordinary labels stay at the usual size and only the outliers change; the level maps to size in tiers, each 2^1.5 apart (9 dB), within limits, as the title's size follows an element's length (`titleSize`): a few distinct sizes read as hierarchy where continuous ones read as noise (continuous may be tried later). Sources: `length` (the branch length: controls), `tips` (how many tips below: the first aggregate), or `labelLevel(i)` for anything else (a field in the data, or a field summed down a subtree; a helper for such sums when a dataset wants one). The option `draw.labelSize` (`off`, the default, `length` or `tips`), under Labels, so it can be tried from the editor on data as on controls.
- **The reference, to revisit:** against the whole tree, a controls tree dominated by dense values (the options tree's tiers) makes ordinary settings loud with `length`, as a loud label needs more room across and may hide (seen 2026-11-30 on Lab). A median per fork (siblings against each other), or of the root's children, may suit controls better.
- **The same scale as the interest cut,** whose levels are 6 dB per halving of length too: text loudness and the cut stay comparable, and a source might one day feed the cut as well as the size. Not wired together now.

Colour per node waits on the diff view.

### Placement and fitting

Agreed 2026-11-24. Squash was the first case of a general idea: a label has a place it wants in its lane, and gives way when what the camera shows leaves no room there (squash slides a tip label from past the tip back onto its own branch). So placement comes in two sets, and the five ways of not fitting become one order of falling back.

**The tree set: where a label wants to be,** in its node's lane, in layout terms, stable as the camera moves:

- **Along:** an anchor, the lane's start (the fork), its end (the node), or the full depth, and an offset from it: a gap outside the line, or a fraction of the branch for a point partway along it.
- **Across:** on the line, beside it (which side, and the gap), or a fraction of the lane's width.
- **Units by what's measured:** gaps in em (the label's font size: they're typographic, so a title-sized label from per-node style gets proportionate gaps; today's 7, 4 and 3 px are about 0.65, 0.4 and 0.3 em), points along or across in fractions of the branch or lane (they belong to the structure, so they move and scale with zoom, where a gap shouldn't), and places the layout defines as anchors (aligning at the full depth is that anchor, wherever it falls). Never bare pixels.
- **Today's kinds are settings of these:** a tip label is the end and 0.65 em past it, on the line; a branch label the start and 0.4 em on, beside the line; a band label halfway along, on the line.
- **One set for leaves and branches:** what differs is whether the lane is open past the node's end. A terminal's is, so its label has room outward; a fork's closes where its children's lanes begin. The defaults follow that, not separate settings; a node that wants otherwise is per-node style (its callback may return a placement too).

**The camera set: how it gives way,** where the wanted place has no room on screen. Inside a node's own lane the only structure is its own line (its children's lanes start where its own ends), so dodging the structure is a choice among a few places, each with its room known from the lane (along to the fork, the canvas's edge or the next mark; across, its sides, and past a tip the clear slots either side, which must survive as how a tip's room across is measured, so a dial's coarse values still show at rest):

- **auto** (the default): past the end, then back along its branch (squash: just far enough to end inside the canvas, no further than the fork, stepping over the focus ring), then beside the line on either side, then on the line over its halo; then wrap where there's room across for lines (explicit `\n` always breaks), shorten with an ellipsis from the end (a roll-up cut the same way), and hide where fewer than two letters would show.
- **compact:** on the line first, over the branch, ending just short of the tip, where it fits between the fork and the tip; else as auto. Saves room: the fit leaves none past the tips.
- **fixed:** the wanted place only, then shorten and hide.

**There are no margins of their own:** what was a margin is the room the camera's fit leaves round the tree, and it follows from what's drawn. With auto and fixed the fit leaves room past the tips for the widest shown tip label (in a strip, capped at half the view; a bent view a fixed room all round), so at rest every label is where it wants to be and auto only gives way as the camera moves in; with compact it leaves a small inset. The axis's side has room for its ticks where it's drawn. A natural-sized view's height and how far lanes reach at full reach are measured from the same room.

The title keeps its fallback to another place, as a placement, not a fit.

**Collisions between labels are accepted** (seen 2026-11-24 with level tip labels round a circle, and level branch labels beside rotated ones): the pointer brings whichever is wanted to the front, and zooming in or turning the circle gives a clear view of any cluster. So no collision avoidance between labels beyond the clear slots past tips. **Upright in a bent view** works as it is: a level label measures its extent along the outward direction at its own tip.

### Labels on forks

With branch labels on by default (built: the node's own label unless `branchLabel` gives another), every fork is named beside its branch, in its lane; a title-sized one is per-node style. A fork's name as its children's heading is a branch label turned across (`draw.turn.branches`, above): no label at the fork itself, no fork-specific drawing.

- **The ring is the fork's own mark** (open, with hiding revisited on the roadmap): it spans the fork, its children's lanes, rather than sitting in any one lane, so what a fork shows differently belongs there, not to a new kind of label. Maybe its size or weight from its level, as labels have (`draw.labelSize`), so a fork's mass shows, as folded structure goes into its parent and the parent gains mass.

## Options

Draw's *Labels* (built), a fork in the options tree for tips and branches: *Show* (`draw.labels`: both, the default, tips, branches, none), *Turn* (`draw.turn`, a fork of its own: *Tips* and *Branches*, each along, across or level) and *Roll-up*, the options themselves under `draw`. *Fit* (`draw.fit`: auto, compact, fixed; built), the camera set; Margins went, since the room round the tree follows from it. *Size* (`draw.labelSize`: off, length, tips; built; `level` is code's, with `labelLevel`). The callbacks (`labelStyle`, `labelLevel`) are the API's.

## Build order

1. **Pin today's buttons by tests** (done), behaviour only: Enter and a click run a zero-length leaf, the focus staying at its fork; the whole target hit; the wheel stepping through.
2. **Upright per view, and explicit line breaks in tip labels** (done)**;** give the page's buttons the button look (lanes outlined, full reach, upright); remove the button path. Every drawn label a click target (done).
3. **Branch labels on by default,** and the *Labels* group (done: a fork's branch label is its own label unless `branchLabel` gives another; `navList` and the sample page no longer pass that themselves).
4. **The tree set** (done): `Placement` and `placeAt` (`src/view/place.ts`): along as a fraction of the branch in depth and a gap in em, across on the line, beside it (lower, higher, roomier) with an off in em to the text's middle, or a fraction of the lane's width. Tip labels, roll-ups and the run's end (`TIP`), branch labels (`BRANCH`) and a fork's trail label beside its branch (`BESIDE`) are drawn through it, today's positions its defaults (pinned in `placement.test.ts` within half a pixel); the margins measure the tip's gap from it. A band label still centres in the part of the band on the canvas, which is the camera set's; the full-depth anchor waits for aligned placement.
5. **The camera set** (done): `draw.fit` (auto, compact, fixed) as one fallback order over the tree set, in commits: the option (done), with the fit's room past the tips following from it and `draw.margins` gone (the demo's margins-off and squash elements compact); the band's centring in what shows as auto's and compact's, fixed halfway along the whole (done); auto's further places, shortening and hiding (done: a branch label on its line where neither side has room, compact's first choice; branch labels, and tip labels clipped at the fork, wrapped onto up to three lines where the lane has room across; fixed tips cut short at the canvas's edge; a tip's beside left out, as it gains no room along); the dial's values still showing at rest by clear slots (kept as it was).
6. **Per-node style,** in three: (a) `labelStyle` with size and weight, plumbed through everything that assumes a size, pinned unchanged at 1 (done: the font per node, line height, gaps in em, clear slots, the room past the tips measured per label, branch label room and wrapping, hit boxes); (b) levels: the `length` and `tips` sources, `labelLevel`, `draw.labelSize`, tried on the controls and main's data (done: `labelsize.ts`; tried 2026-11-30, `tips` on main makes the big clades' forks loud, most forks being above the median of 1 that the many tips set; `length` on the controls makes the fine tiers' values small); (c) a placement from the callback (done: over a tip label's `TIP` or a branch label's `BRANCH`; the fit gives way only for a tip label past its tip on its line, elsewhere it stays put; the room past the tips counts no gap for one placed back along its branch; `Placement` and the four kinds exported).
7. **Turned text** (done): `draw.turn`, tips and branches each along, across or level, taking in `upright` (level tips); a branch label across as its children's heading, centred on their bar, back along its branch where the lane has no room across.
