# Vision: interfaces built from cladoscopes

## Purpose and status

> **Status (2026-10-30).** The original design draft, kept for the idea and its open questions. Much has since been built or decided differently; the current design is in [`design/`](design/), what's next in [`ROADMAP.md`](ROADMAP.md). In brief:
> - **Built:** remembered runs (`trace`), one memory shared by many views, subtree views (`root`), the options tree as a bundle of settings, the dial and nav list as views of it (`design/ui.md`).
> - **Decided differently:** settings never forget, so there's no memory length K; the cut point became the degree-of-interest cut (`design/interest.md`); depth bands became the clade lens; "spin to thread" is the `spine` anchor; dwell before a visit counts was dropped; one memory with an entry per fork answers "several active choices"; memory isn't kept mid-branch.
> - **Still open:** the rendering, accessibility and persistence ideas below, and the open questions not marked answered.

> **Directions (2026-11-01).** What the primitives are being shaped for, beyond the demo: a file navigator; a system management console; an IDE or database viewer, with widened spines for columns of text in and out; an incremental game that tracks the flow of a player's attention, individually or at scale, and responds in ways that are meaningful, consistent and clear at each turn. Recorded interaction is a tree too (time as depth, a branch wherever someone went back and chose differently), which is undo as a log of memory changes. Use-case demos along these lines will show what it's for; the foundations come first.

> **Attention (2026-11-01).** The principle behind every visual choice. Interfaces built to capture attention spend colour and motion everywhere, so the eye is pulled by whatever pays for it; quiet ones keep the page monotone and leave the full spectrum to the content. Here, anything that pulls at attention, by colour, motion or otherwise, must do so for what it is, what it encodes or what it contains. Colour goes only where attention is (the active element's spine, the clades, a value), everything else stays quiet until reached for, and the interface reveals itself around exactly what the pointer, the keys or the wheel reach towards. It makes the person acutely aware of where every intent will land, and teaches what each gesture does as it's used. Attention is all there is in here: this is an instrument built for an attention economy, on the side of the person paying it.

> **Motion (2026-11-02).** Resting points are quiet: a move changes no global structure, so each settled picture is unremarkable. The transitions between them carry it, pixel-perfect: in a large tree dozens of branches slide past each other without crossing as the threads self-align, and at small scale the same movement is so minimal and discreet that it isn't noticed, only felt as responsiveness. Every new piece of the interface (folding, growth, a label finding its stem) should move the same way: along a plane, threads self-aligning, never a jump.

Every UI interaction is a decision, and Cladoscope navigates decision trees, so a whole interface can be built from cladoscopes. This spec covers the design work since the library was named: remembered runs, leaf-first composition, and the bundle of decisions that becomes an app's UI. It is a draft for the pilot session, not a final design.

It assumes the existing library: the taut thread, sideways navigation at a cut, mid-branch focus, cut point, comb collapse, depth bands, fisheye, neighbour framing, and the bend family from strip to circle. The library's API differs in detail from the original prototype, but everything maps cleanly, so this spec uses concepts, not function names.

The core claim: one tree of decisions, one visit history, and many views of it. Some views are full cladoscopes for exploring data. Others are cropped, sized and styled so they look like ordinary controls.

## Vocabulary

| Term | Meaning |
| --- | --- |
| Thread | The path from the root to the current leaf, always drawn straight. |
| Focus | The node, or the point partway along a branch, that the person is on now. |
| Fork | An internal node: a decision with two or more options below it. |
| Run | A maximal straight chain of nodes that share one remembered leaf. The thread is the most recent run. |
| Head | The top node of a run: the highest fork where that leaf is still the most recent visit. |
| History | The ordered list of visited leaves. It is the whole navigational state. |
| Memory length (K) | How many history entries are kept. Older runs relax back to their resting shape. |
| Cut | The cut point: removes branches whose longest path from their fork to a tip is shorter than the cut length. |
| Comb | A masked depth window: a head bar, one tooth per surviving child, the forks inside hidden. |
| Bands | Depth compression: the focus band at true scale, the zones above and below compressed. |
| Bend | The curvature parameter: 0 is a straight strip, 1 the full circle. |
| Bundle | The single tree holding every decision in an app. |
| Component | One view of a subtree of the bundle, with its own layout, crop, size and style. |

## Visit history and remembered runs

Every internal node is placed at the slot of its remembered leaf: the most recently visited leaf in its subtree. A node with no remembered leaf rests at the midpoint of its children. The thread is just the case where the root's remembered leaf is the current one.

The result: every visited leaf keeps a straight run from its tip up to its head, where a later visit takes over. Your exploration stays visible as nested straight runs, and the rest of the tree keeps its familiar centred shape.

### Why it stays crossing-free

Each node sits at a leaf slot inside its own subtree, so it stays within its own leaf range. That is the same condition the original layout relied on, so no edges can cross.

### History is the whole state

- The navigational state is an ordered list of visited leaf ids, plus the current focus.
- A node's remembered leaf is derived as the most recent history entry inside its subtree. Nothing else is stored.
- The layout is a pure function of the tree and the history.
- Memory length K bounds the history. K = 1 is the original behaviour, with only the thread straight. When an entry is evicted, its run eases back to the resting shape, so forgetting is visible.

### Motion

Switching between two remembered siblings moves only the forks from their common ancestor up to the root. Both subtrees keep their shape. The "pulled thread" becomes literal: only the shared part of the path moves.

### Visual encoding

- The thread keeps its strong accent colour.
- Remembered runs use a slightly heavier stroke in their own edge colour, with weight or opacity by recency.
- A small tick marks each run's head, where a more recent path branched away.
- Because ↓ always continues straight, the person can see where it will go before pressing it.

## Leaf-first composition

Build the bundle from the leaves up, not from the root down. Define each atomic choice first, then group upward, always asking which relevant branch gives a leaf the most direct path to the root.

1. **Define leaves.** Each leaf is one atomic choice: a zoom level, a theme, a unit, a page, an action. A leaf declares its label, what selecting it does (set a value, go to a page, run an action) and, optionally, the content it shows when widened.
2. **Group into forks.** Leaves that answer the same question share a fork: the themes under Theme, the units under Units. A fork is a decision.
3. **Group forks upward.** Related decisions join under a parent, and so on until a single root holds everything. That root is the bundle.
4. **Attach by the most direct path.** When a leaf or fork could sit in more than one place, attach it where its path to the root is most direct for the people who need it.

### What "direct" can mean

The engine already supports branch lengths, so directness can be measured, not just counted.

- **Decision count:** fewest forks between the root and the leaf. This is the default.
- **Cost:** branch length as effort, such as time or attention to reach it, so the depth axis reads as how far away a choice is.
- **Frequency:** branch length as the inverse of use, so common decisions sit near the root.

Built this way, the bundle behaves like a dendrogram of the UI. Agglomerative clustering of options by co-use could propose the grouping automatically, with a designer adjusting it.

### What existing features become

- **Cut point becomes progressive disclosure.** Rarely needed, deep options are trimmed at overview and return as you look closer. "Advanced settings" is whatever the cut hides.
- **Comb collapse becomes grouping.** A burst of closely related options is masked as one comb whose teeth stay individually selectable.

## The bundle and its components

An app's UI is one bundle: a single tree holding every decision, with one visit history. Components are views of its subtrees, split out and placed where people expect to find them.

&#91;embedded content: bundle to components · 3 subtrees, 1 history\]

Each colour is one subtree. The side nav, the layout toggle and the theme dial are cropped views of those subtrees, and each one's straight run is read from the shared history.

- **Two ways to use it.** Explore the bundle whole, as one cladoscope of the app, or split it into components that look like a regular modern UI. Both are views of the same tree and history.
- **A component is a subtree plus presentation:** the root of the subtree it shows, a layout and bend, a crop, a size, a style, and a place on the page.
- **One history, many views.** Changing the theme in the dial or in the full view is the same act: a new history entry. Every view of that subtree updates.
- **Focus is per view.** Each component tracks where the person is within it, while all of them read the same history for what is set.
- **The main view is a component too.** A data cladoscope sits in the same bundle as the controls around it, so one model covers the whole screen.

## Control vocabulary

Each familiar control is a tree shape plus a layout, a crop and a style. The selected value is the remembered run in that subtree, so no separate "selected" mark is needed.

| Control | Tree shape | Layout and crop | Selected value shown as | ARIA role |
| --- | --- | --- | --- | --- |
| Toggle | One fork, two unit-length leaves | Strip, cropped to the fork | The straight run to the active leaf | `switch` |
| Segmented control or radio group | One fork, n leaves (a star) | Strip, leaves side by side | The straight run to the chosen leaf | `radiogroup` |
| Dial | One fork, n leaves | Circular, with "spin to thread" | The spoke at the fixed heading | `radiogroup` or `slider` |
| Page nav | The site hierarchy | V layout, cropped to a side column | The thread as the breadcrumb | `tree` or `navigation` |
| Slider | One long branch | Strip, mid-branch focus as the thumb | The focus depth on the branch | `slider` |
| Settings panel | A subtree of forks | Several components, or one cladoscope | One remembered run per setting | `group` of the above |

The dial reuses what already exists: a star in the circular layout, with the thread held at a fixed heading while the options turn under it. The slider reuses mid-branch focus: the cursor partway along a strand is the thumb, and its depth is the value.

## Familiarity, rendering and accessibility

A component must look no less familiar than the control it replaces. People recognise a toggle on sight, so a two-branch toggle has to read as a toggle at small sizes before it reads as a tree.

### Familiarity

- Styles per control type set stroke weight, end caps, labels and fill so each looks like the control people expect.
- Components sit where people expect them: navigation at the side, theme in a corner or menu, toggles inline with their labels.
- The tree nature shows through motion and on demand, not as clutter at rest.

### Rendering

- Large views keep the canvas renderer.
- Small controls use a lightweight SVG or DOM renderer driven by the same headless layout engine, so dozens of controls on a page stay cheap.
- Hit targets follow platform minimums whatever the drawn size, roughly 44 by 44 px on touch.

### Accessibility

- Every component exposes real semantics underneath: the ARIA roles in the control vocabulary, names, values and states.
- A canvas or SVG drawing is never the only representation. A screen reader reads the role and value, not the geometry.
- One keyboard model everywhere: ↑ to the parent, ↓ along the thread, ← → across the options, swapped for horizontal layouts. It must not fight the standard keys each ARIA role expects; where they differ, the role's convention wins.
- Reduced motion turns animation into instant layout changes, as the prototype already does.

## Interactions with existing features

Remembered runs and components sit on top of the existing engine. They need no change to its guarantees: tip order is preserved, nothing crosses, and every tip keeps its true depth.

| Feature | With remembered runs | Inside UI components |
| --- | --- | --- |
| Cut point | History keeps the true leaf. At layout it resolves to the nearest visible node, and the run reappears intact when the cut is lowered. | Progressive disclosure: deep, rarely used options hide at overview. |
| Comb collapse | A comb head sits on its remembered tooth. | Groups a burst of related options; each tooth stays selectable. |
| Fisheye | Weights stay by distance from the thread. Remembered runs in compressed regions become narrow. | Long lists, such as nav, magnify around the current item. |
| Depth bands | Unchanged; bands follow the focus. | Rarely needed. |
| Bend | Runs bend with the shape and stay straight within it. | Selects the control form: strip for toggles and lists, circle for dials. |
| Spin to thread | Follows only the thread, not other runs. | Makes a dial: the chosen value at a fixed heading. |
| Sibling order | Memory is keyed by node identity, so it survives reordering. | Option order comes from the designer or the sort key. |
| Neighbour framing | Unchanged. | Keeps the next options in view in cropped components. |

## Persistence, sharing and undo

Because history is the whole state, saving, sharing and undoing a view are all operations on one list.

- **Serialise:** the history as a list of stable leaf ids, plus the focus node and its depth. View settings such as layout, cut, collapse and fisheye are saved alongside.
- **Stable ids:** the tree adapter must supply ids that survive reloads and data updates. Anything keyed by array position breaks restore.
- **Share:** the serialised state restores the exact view on another machine, given the same data.
- **Undo:** popping the most recent entry restores the earlier runs, so each undo visibly re-straightens the previous path. Redo keeps the popped entries until a new visit replaces them.
- **The app's own history:** if every settings change is a history entry, the app's state over time is itself a tree. Branching undo can be shown as a cladoscope.
- **Missing nodes:** an entry whose node no longer exists, or is hidden by the cut, resolves to its nearest surviving ancestor and keeps its id for when it returns.

## Open questions for the pilot

- [x] **Resting shape:** *(answered: centred; the view starts at the root with nothing chosen)* should unvisited subtrees be centred, as now, or straight to a default leaf? The second makes the whole tree a ladder before any visit.
- [x] **Memory scope:** *(answered: no K, settings never forget)* a global K, per level (for example only top-level clades hold shape), or decay over time?
- [x] **What counts as a visit:** *(answered: every move writes at once; proposals at a fork don't)* does every sideways flick write history, or only a dwell or a ↓? Without a threshold, browsing twenty clades straightens all twenty.
- [x] **Mid-branch memory:** *(answered: leaves only; dense values are discrete leaves)* does history remember a cursor depth per run, or only leaves? Sliders need the depth.
- [x] **Several active choices at once:** *(answered: one memory, an entry per fork)* settings hold many selections, but the bundle has one thread. Is one shared history enough, with each setting's run read from it, or does each component need its own?
- [ ] **Measuring directness:** decision count, cost or frequency, and who sets branch lengths: the designer, usage data or clustering?
- [ ] **Decisions with two homes:** when a choice belongs in two places, attach it once and add an alias leaf elsewhere, or let the tree become a graph?
- [ ] **Keyboard conflicts:** where the Cladoscope arrow model differs from an ARIA role's standard keys, which wins in each component?
- [ ] **Recognisability at small sizes:** how small can a two-branch toggle get and still read as a toggle?

## Related work

These are named from memory and have not yet been checked against sources; a proper prior-art sweep belongs before any write-up.

- **Marking menus** (Kurtenbach and Buxton): hierarchical radial menus navigated by direction. Experts stop looking and make the gesture, which may happen here with arrow sequences.
- **Degree-of-interest trees** (Card and Nation) and Furnas's generalised fisheye: focus+context sizing by tree distance, the basis of the fisheye weights.
- **Loom-style branching text tools:** the current path as linear text with alternatives beside it, the closest relative of the reading lane.
- **TreeCluster** and height cuts in hierarchical clustering: the cut point as an operation, though not as live semantic zoom.
- **Dendroscope:** an established phylogenetic tree viewer, and the reason the name was avoided.
