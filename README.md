# Cladoscope

A navigable tree viewer built around one idea: the path from the root to whatever you are looking at, the **spine**, is always drawn as a straight line, and the rest of the tree rearranges around it without crossing. Moving through the tree is moving that line, and every transition is animated.

The same tree can be drawn in any orientation and bent continuously from a straight strip into a full circle. A lens can magnify around the focus along either axis while keeping the rest in view. Simplification (pruning, collapsing, combs, a snap grid) reduces clutter without moving any tip from its true depth.

Because the spine is undistorted space, it can be widened to hold content: a page, a passage of text, a message. The tree becomes the way you move through the data, or a control surface: a fork's remembered choice is a setting's value.

**Status:** working, but pre-release and not yet on npm; the API may still change. TypeScript, canvas 2D, no runtime dependencies. Run the demo with `npm run dev`. The original proof of concept is in [`poc/`](poc/cladoscope_poc.html).

## Quick start

```ts
import { Cladoscope, fromHierarchy } from 'cladoscope';

const tree = fromHierarchy(
  { name: 'root', children: [{ name: 'a', children: [{ name: 'a1' }, { name: 'a2' }] }, { name: 'b' }] },
  { key: (d) => d.name },
);

const view = new Cladoscope(document.getElementById('stage')!, tree, { orientation: 'down' });
view.on('change', ({ focus, run }) => console.log(tree.key(focus), tree.key(run)));
```

The view fills its container with a canvas and tracks its size. Trees can also come from flat rows (`fromRows`, with parent keys), from Newick text (`fromNewick`), or be grown node by node (`tree.add`, then `view.refresh()` to show the new nodes growing out of their parents). Nodes are addressed by a dense index; `tree.key(i)` and `tree.indexOf(key)` convert. Branch lengths default to 1; the root's is its stem, drawn before it as the line its title sits on (0 for none; Newick's root has one only where written).

## Navigating

The **focus** is always a node: the root, a fork, or a leaf. The spine is the path from the root to the focus. Below it runs the **run**, where down goes: where you were last inside the focus, or at a fork, the child proposed. Every step is chosen by hand, and nothing below a fork is decided until you go there.

- **Up and down** change depth by one level. Up goes to the parent, leaving the run below as it was; down follows the run, to the proposal at a fork.
- **Sideways at a fork** proposes one of its children without moving: the run lines up with it, but nothing is chosen. Down needs a run first. Proposing past the last child moves on to the next fork that way.
- **Sideways at a leaf** goes to its siblings, then on to the next fork.
- **The opposite direction retraces** a run of sideways moves exactly.
- **Clicks** land on the node at or below the click.
- **Dragging the focus** moves it along the spine, or onto another thread with the ghost showing where it will go; release commits, and leaving the view or Esc cancels. A press held still anywhere lifts the focus there, with the ghost, and drags it from there.

Keyboard: arrow keys (following the orientation; with `keys: 'wasd'`, W, A, S and D too), Enter or Space for down, Home for the root, F to fit the focus, 0 to fit everything. The wheel scrolls, with `wheel: 'navigate'` steps through the tree, or with `wheel: 'zoom'` zooms; a touch swipe does what the wheel does, a step per slot of travel. Drag pans, Ctrl+wheel and pinch zoom.

From code: `view.move('parent' | 'child' | 'prev' | 'next' | 'root')`, `view.focusOn(node)`, `view.propose(child)`, `view.remember(node)` (lead the run there, remembered as a choice is: a growing tree's newest leaf); `view.run` is the run's end and `view.proposal` the child proposed. Options `wrap` (sideways round the edge of the tree) and `midBranch` (the focus can sit partway up a branch, and sideways walks along a depth line) change the moves.

## Memory, settings and shared views

With `trace` (on by default) each node remembers the last run's end inside it, so going back down returns to where you were, and each node is drawn over the leaf it last led to; without it, a view has no memory, only the run it has just come up. That memory is a `Memory` object, stored by node key:

```ts
import { Memory } from 'cladoscope';

const memory = new Memory();
memory.seed([['theme', 'dark'], ['size', 'medium']]); // defaults: fork key → chosen node key
memory.restore(saved); // a saved snapshot, applied over the defaults
memory.on('change', () => save(memory.snapshot())); // plain [key, end] pairs

const panel = new Cladoscope(el, settingsTree, { memory });
```

Views that share a memory follow each other's choices: a choice below another view's focus moves its run, its focus staying put; one that breaks its spine (beside the focus, or above it) moves its focus up to where the two paths part, so a control always shows its value. A view can show one subtree with `root`; its focus stays inside, and its choices still reach every view above. Sharing a memory needs stable, unique keys (pass `key` to `fromHierarchy` or `fromRows`); the default keys are insertion indices. Keep one memory per tree and pass it with `setTree(tree, { memory })` to switch trees without losing choices.

## Options

All can be changed later with `view.setOptions({...})`. From `cladoscope/ui`, `optionsTree(prefix)` describes them as a tree, so a Cladoscope can configure a Cladoscope: seed a `Memory` with `optionDefaults`, show the tree in a view with that memory (`navList(container, tree, { memory })` sets one up as a menu), and `bindOptions(view, tree, memory)` applies every choice; `optionEntries(tree, options)` turns options back into entries, to load a look or pasted config; `pruneSettings(tree, keys)` shows only some settings (what's changed). `Specs` holds named looks, each a set of settings relative to any element, based on another; `bindSpec(tree, memory, specs)` keeps an element's settings as its local changes over its spec (a `spec` fork in its tree, from `optionsTree(prefix, { specs, spec })`), and saves only the changes. `dial(frame, tree, { root: settingKey, memory })` makes one setting a control that turns under a window, `panes(container, root, { page })` lays a page out as rows and columns of elements (views or plain HTML), sizing each natural-sized view by its `length` and its pane's `volume` (length 1 in full at 0 dB, 0 flex), growing and shrinking it by the wheel over its title (Esc steps back), and folding elements to their titles when a column is short of room, by the interest cut on the page tree (`built.tree`, the description's own objects as a `Tree`), and reporting each fold and growth (`built.on('change', ({ id, state, growth }) => ...)`); `Page` makes the view last engaged active and the rest idle, and draws two views split, between the two, while the keyboard focus is in one and the pointer has engaged another (`view.setSplit`, `page.keyboard`); `grip(element, { open, move, handle, rightClick })` and `floatingFrame(container, make, { page })` are a context menu's parts (a handle on each element and its right-click, either optional, and a frame beside its target that holds it on the page with `Page.hold` and closes as focus leaves both and any frame opened over it); `popOut(slot, make)` puts any view in a slot of the page that opens over its neighbours while in use. Dense settings keep their values in one fork, set apart by length (bend: flat and circle full length, then quarters, 0.05 steps and hundredths, each tier about a third (2^-1.5) the length of the one before), so with `interest` a control shows the coarse steps at a glance and the fine ones near its value.

| Option | |
|---|---|
| `orientation` | `left`, `right`, `up`, `down` (the default): which way depth grows; in the options tree left and up are of no length, rarely wanted over their opposites. |
| `bend` | 0 is a straight strip, 1 a closed circle. |
| `depthAxis` | `linear` (default) or `log`, which gives short branches room beside long ones without changing their lengths. |
| `size` | `container` (default): fill the container. `natural`: set the container's height to what the shown tree needs (20 px a slot, or `slot`'s, 40 px per longest branch along depth), capped by a `max-height`; strips only. |
| `straight` | Pull the spine straight (the default); `false` holds the tree still in its plain layout, the spine drawn in its colour along its own path, the camera lining up the focus's branch. |
| `slot` | Pixels a slot along the leaf axis at the natural scale (20 by default): a natural size's height, and the room an interest fit cuts to, so a larger slot keeps fewer leaves, each with more room. |
| `anchor`, `spineAt`, `spineWidth` | Keep the spine fixed on screen (`spine`, the default), in the middle but moving out near the tree's ends so the view stays full (`fill`), let a strip's content stay put (`free`), or keep the picture `still`; where a fixed spine sits; widen it into a band. |
| `follow`, `pan`, `panAcross` | Pan to keep the focus in view after a move (`fit`: fit it after every move, as F does); let drag, scroll and pinch move the camera; let a fixed spine be panned across. |
| `order` | Sibling order: `deepest-first` (default), `deepest-last`, `largest-first`, `insertion`, or a comparator. |
| `simplify`, `grid`, `snap` | Pruning, collapsing and combs (see `SimplifyOptions`); the depth grid, and snapping forks to it. |
| `root` | Show one subtree, by key (options name nodes by key, calls by index). |
| `lens` | Magnify around the focus: `{ depth, leaf }`. |
| `trace` | Whether the view has memory (on by default): see above. |
| `wrap`, `midBranch`, `sideways` | Navigation behaviour, as above. |
| `title`, `titleSize`, `stemScale` | A title: at the root's stem's start, over a line of its length (where the spine doesn't run across, the stem turned to lie under it at the top-left, a dashed construction line on to the root); with its focus at the root and its spine straight from the root to a value, skewered and rolled up into the value's label (`Bend · circle`): it opens centred on the line; with no stem, in the top-left corner in a row of its own. A press on it, or anywhere on the stem, engages the view without picking anything, and clicks before the first fork land on the root. Its size in pixels (10.5 by default), and how much of the stem shows, as a multiple of its length (1 by default): panes set both by an element's length. A title wider than its stem takes the top-left corner. |
| `interest` | `{ volume }` in dB: fold away detail far from the focus. Each node's level is 6 dB down per halving of its branch length from the longest, 6 dB more per fork from the path, and up or down by the room the lens gives it (`lensGain`, in 6 dB steps). Below the volume it is cut, again as the focus moves. The path through the focus to the spine's end (the current choice) the nearest siblings of the focus and the end, and wherever the next sideways move would go without the cut always stay; folded forks show what they hide as a haze. With `fit: true` the volume is a floor, raised until the shown tree fits the view at 20 px a slot (`slot`); with `leaves: n`, until at most about n tips show (the kept nodes can pass it), wherever the camera or pointer is. Off by default. |
| `ghost` | While hovering, show the spine a click would make: the layout follows the pointer, the live spine dims, and the camera stays put until a click; the label pointed at follows the pointer along its branch, and a skewered title rolls up the value pointed at. Off by default. |
| `trails` | Pointer trails: every node the pointer passes shows its label, room or not, held while pointed at and fading over this many milliseconds after, newest on top. 0 (off) by default. |
| `nearest` | Hover and clicks pick the nearest branch crossing the pointer's depth, wherever the pointer is; with `midBranch`, a click near a branch also sets the depth sideways moves step at. Off by default. |
| `activate` | A move down that can't go deeper runs the node, emitting `activate`: a leaf, or a zero-length leaf (the convention for actions in controls), which becomes the fork's remembered child, so its run, while the focus stays at the fork. `arrive`: any leaf also runs as a click or a move down brings the focus onto it, the focus staying there (a menu's items). Off by default. |
| `label`, `branchLabel`, `labelStyle`, `labelLevel` | Tip and branch labels: a tip label breaks lines at `\n`; a fork's branch shows its own label (a folded fork's tip label names it instead) unless `branchLabel` gives another. `labelStyle` gives a node's labels a `size` (a multiple of the usual, their gaps following), a `weight`, and a `placement`, where in its lane it wants to be (a `Placement`, as the exported `TIP`, `BRANCH`, `ON` and `BESIDE` are). `labelLevel` is a number per node for `draw.labelSize: 'level'`: a field, or one summed down a subtree. |
| `draw` | What to draw and how heavily: lines, lanes, how far tips' lanes reach (`full` runs on past the tips, so each label is in its lane), axis, markers, `weight`. Labels: which show (`labels`: `both`, the default, `tips`, `branches`, `none`); `turn` reads tips' and branches' labels each `along` their branch (the default), `across` it or `level` (level tips: a row opening downwards; a branch label across sits just before its children's bar, centred on it, their heading); `rollUp` (on by default) runs a folded fork's tip label on down the path to its remembered end, `Camera ∘ anchor • still` (a ring before a fork, a dot before a leaf); `fit`, how labels give way and so the room the camera leaves round the tree (`auto`, the default: past the tip with room left for it, back over the branch where the camera leaves none, a branch label on its line where there's no room beside it, wrapped onto up to three lines; `compact`: over the branch first, the tree filling the view; `fixed`); `labelSize` sizes labels by a level per node in tiers against the median of the whole tree's (`off`, the default, `length`, `tips` below, `level`), a size from `labelStyle` winning. |
| `scheme`, `theme`, `colourClades` | Light, dark or system colours, overrides (also CSS custom properties `--cladoscope-*`; a `transparent` background shows the page), clade colouring. |
| `keyboard`, `keys`, `pointer`, `wheel`, `duration` | Input and animation. |

Events (`view.on(type, fn)`, returning an unsubscribe function): `change` (focus or the run's end), `focuschange`, `proposalchange`, `hover`, `activate`, `engage` (input reached the view), `activechange`, `titlepress` (with `view.setFolded`, what panes fold by), `titlewheel` (with a listener, the wheel over the title is the page's: panes grow by it), `naturalheight` (with `size: 'natural'`, its natural height changed: panes lay out again). `view.naturalHeight` is the height a strip would take uncapped; `view.titleY` where its title's line runs (a folded element shows that row), `view.titleBounds` the title's box as last drawn, and `view.transitionTime` how long its transitions take.

## Lower layers

Each stage of the pipeline is exported and usable without the view, with no DOM: `Tree` and the builders; `orderTree`; `simplify` (prune, collapse, combs, snap, subtree root); `Navigator` (focus, spine, moves, memory); `layoutSpine` (no-crossing slot layout with a straight spine); `Projection` (orientation and bend), warps and lenses; `fitAll` and `fitRegion` for camera framing.

## Docs

- [`docs/ROADMAP.md`](docs/ROADMAP.md): what's next.
- [`docs/design/`](docs/design/): how it works and why: the tree model and hiding, navigation and memory, geometry and drawing, the degree-of-interest cut, and the self-hosting interface.
- [`docs/vision.md`](docs/vision.md): the idea of whole interfaces built from cladoscopes.

## Development

```sh
npm install
npm run dev        # demo at localhost:5173
npm test
npm run typecheck
npm run build
```

## Licence

Apache License 2.0. See [LICENSE](LICENSE) and [NOTICE](NOTICE).
