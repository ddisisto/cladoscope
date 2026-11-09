# Navigation and memory

What the focus and spine are, how moves work, and how choices are remembered and shared. Code: `src/nav/`, input handling in `src/view/input.ts`.

## Focus, spine and run

- The **focus** is where you are: the root, a fork or a leaf; with `midBranch`, also a point partway up a branch (`focusDistance`).
- The **spine** is the path from the root to the focus, always: nothing past the focus is spine. It's drawn in the spine's colour and, with `straight` (the default), laid out as one straight line.
- The **run** is the path below the focus that down follows: where you were, or where you're proposing to go. At a fork it starts at the **proposal**, the child down goes to; a leaf has none. With `trace`, the run is the memory's: the remembered child, then on down each remembered child to where the memory stops, so going back down returns to where you were. It's drawn in its own colour, heavier and glowing as the spine is, and laid out straight on from it, so depth-scrolling from the root to the furthest node reached moves the focus and not the tree.
- **Without `trace`** a view has no memory: it neither writes nor reads one (a view of its own, sharing nothing, seeing no defaults). Its run is only the path it has just come up, left in its shape, until a sideways move or a jump elsewhere replaces it; nothing else lies straight below the focus, so a step down off the run pulls the next node into line.
- A fork the run stops at, or with nothing below the focus, sits where any fork does, midway across its children (so a ghost ending there leaves the branch pointed at under the pointer). Sideways moves start from the proposal; with none, at the fork's middle children, ⌊k/2⌋−1 and ⌊k/2⌋. The view starts at the root, its run the memory's.
- How much moves, least first: `straight` off (the tree holds still in its plain layout, the spine drawn in colour along its own path), then `straight` with `trace` (only a choice off the run moves anything), then `straight` without `trace` (each step down off the run pulls it into line).

## Moves

All step-wise navigation is by hand, in cardinal directions; arrow keys follow the orientation.

- **Up and down** change depth by one level. Up goes to the parent. Down follows the run: to the proposal at a fork, or on down the branch the focus is partway up; with no run, it does nothing. Up writes nothing, so the run stays below as it was, and down retraces it.
- **Propose, then accept.** At a fork, sideways moves propose a child without moving: the run lines up with it (and on down the child's remembered run, with `trace`), unremembered until down accepts it. Leaving any other way drops the proposal, and the run is the memory's again. `proposalchange` fires for previews.
- **Sideways at a leaf** (or partway up a branch) walks the level. A fork met on the walk counts as a point on its branch; down lands on it.
- **Overflow:** proposing past the last child moves the focus to the next fork that way (the fork's next sibling, going up as needed, skipping leaves). Arriving moving right, the proposal starts before the first child; moving left, after the last. **Wrap** (`wrap`) goes round the root's children; natural for a circle, off for strips.
- **Reversal:** each sideways move records the state it replaced, and the opposite direction restores it exactly (a run without `trace` included); any other move clears the record, and so does up or down with nowhere to go (at the root, a leaf, or a fork with nothing proposed), which also sets the sideways level from where the focus is now. The markers show the way back, so they always mark where a press goes.
- **Sideways levels** (with `midBranch`): `cut` (a depth line, just below a fork; the default) or `depth` (effective depth). The level is kept across sideways moves.
- **Activate** (`activate`, off by default): a move down that can't go deeper runs the node instead of doing nothing. From a leaf, down activates the leaf. At a fork whose proposal is a zero-length leaf, down remembers that leaf (the fork's remembered child from then on, so its run) and activates it, and the focus stays at the fork, since there's no depth to move into. A click on a zero-length leaf does the same. The view emits `activate` with the node; what it runs is up to the consumer. Focusing a node never activates it.
- **Zero-length branches** never cross a depth line, so sideways moves treat them as part of the parent's polytomy. A fork whose spine path is all zero-length falls back to its own depth.
- **Clicks** jump anywhere: a branch focuses the node at its lower end (mid-branch with `midBranch`, where clicked); a fork bar, the fork; with lanes drawn, the lane's node.
- **`nearest`**: hover and clicks pick the nearest branch crossing the pointer's depth, wherever the pointer is (clamped to the tree; past an open arc's end, that end). With `midBranch` a click near a branch also sets the depth sideways moves step at, so a control remembers the granularity of the last click.
- **The depth line is a control found without being told:** the first time the wheel steps past something wanted, the natural thing is to click it, which sets the depth, and after that the wheel steps only through what crosses that depth (towards the tips is finer, towards the root coarser). The focus ring, and the cut line where drawn, always show where it is. It works the same in a dial, a nav list or a data tree, and the more consistently it applies the quicker it's learned, so every control in the demo has `midBranch` and `nearest` on, except plain rows of actions, which have no depth to set. The cut line is drawn only in bent controls (the dial), where depth isn't a straight column. Forks crossing the line are stops too, which is how a deeper fork is reached.
- **Wheel:** `scroll` pans along depth (Shift across); `navigate` moves one step per notch in the wheel's screen direction, travel gathered into steps so a trackpad swipe moves a few; `zoom` zooms as Ctrl+wheel does (about the pointer; across a fixed spine, about the spine). Ctrl+wheel and pinch zoom in every mode.
- **Keys:** arrows follow the orientation; `keys: 'wasd'` adds W, A, S and D the same way. Enter and Space go down (and so run actions with `activate`).
- **Gestures:** one model for mouse, pen and touch.
  - **Drag the focus:** a press on the focus ring and a drag moves the focus with the pointer. Along the spine it moves in depth (freely with `midBranch`, else between forks); onto another thread it shows the ghost there, as `ghost` does on hover, whether or not `ghost` is on. Release commits, as a click there would (so with `midBranch` it sets the depth line); leaving the view's box, or Esc, cancels and nothing changes.
  - **Hold:** a press held still (about 400 ms, within 8 px) anywhere lifts the focus to that point, with the ghost where it lands, and from there it's the same drag. A hold where nothing would be picked does nothing.
  - **Swipe:** a drag that starts off the focus does what the wheel does in that view: steps with `wheel: 'navigate'`, one per slot's worth of travel along the leaf axis (and per depth step along depth), so the value tracks the finger; pans with `scroll`. A mouse drag off the focus pans, as before, since the mouse has a wheel.
  - A press and release without moving is a click, as before. The canvas takes every touch (`touch-action: none`): the page avoids scrolling over controls instead (see [ui](ui.md#the-page)).
- From code: `move`, `focusOn(node, { at })`, `propose(child)` (a proposal at the focus, as a sideways move makes), `remember(node)` (the run below the focus leads to `node`, written to the memory as a choice is: e.g. to follow a growing tree's newest leaf). Each returns whether anything changed. `focus`, `proposal` and `run` (the run's end) read them; `change`, `focuschange` and `proposalchange` report them, the spine being the focus's path.
- Neighbour lists and hit-tests are O(N) scans, comfortable at 10k nodes; index them only if profiling asks.

## Memory

- Each node remembers the last end of a run through it, in a `Memory` keyed by node key: its **remembered child** leads there. A move of the focus to a node writes that node, or its own remembered end below it, to each ancestor whose remembered end isn't already inside it; so up and down along the run write nothing, and only choosing off the run changes the memory. The entries are in the ancestors, not the node itself, so collapsing and expanding, or pruning and unpruning, returns to the earlier path.
- **A setting's value is its fork's remembered child,** and so the fork's proposal: a control parked on its value, or at its fork with the value proposed, shows the same thing. One memory holds every choice. Defaults are seeded (`seed` sets only what's unset); a saved `snapshot()` is applied over them with `restore`. Settings never forget: there's no memory length, and memory isn't kept mid-branch.
- **Trace** (`trace`, default on) is whether a view has memory: with it, every node sits on the slot of its remembered end, so each visited end keeps a straight run up to where a later visit takes over, and the drawing agrees with where down goes. Without it, nothing is written or read (see above). Reading a memory without writing it (a read-only view) would be a separate switch, not yet wanted.
- `update(simplified)` keeps the focus on a visible node after any pipeline change (a hidden focus moves up to its nearest shown ancestor). The memory isn't touched, so a run that was hidden and comes back is followed again.

## Shared memory and subtree views

- Views sharing a memory each keep their own focus, proposal and camera, and every view with `trace` writes its choices there. Changes carry a `source`; a view ignores its own writes and applies others once, in a microtask, by one rule, active or idle:
  - **A change that breaks the view's spine** (an ancestor of the focus now remembers an end outside the focus) moves the focus up to the highest such ancestor, the node above the break, its run now the memory's from there. A control of a single fork, parked on its value, goes to its own root, with the new value proposed.
  - **A change anywhere else** moves no focus. Below the focus it changes the run, and so the proposal (a dial's indicator); elsewhere it changes only what `trace` lays out. Either way the view draws the memory as it now is, at once: a control always shows its state.
- A load or a reset (a spec binding's `load`, another tab's save arriving) is a change like any other: there's nothing to get past.
- Nothing jumps sideways: a view's focus moves only by its own input, or up to where its spine still holds. Controls keep their focus where it was left, at the depth a click set, so the wheel (or a swipe) keeps the last click's granularity; this is why controls don't return to the fork after their own choice.
- **Idle views** (see [ui](ui.md#one-focus)) differ from the active one only in drawing: dimmed, as the past. The active view is the one choosing, but takes others' changes by the same rule (another tab's load can arrive while it's in use).
- **`root`** shows one subtree: the focus can't leave it, and its choices still write the memory above it. Only entries from its root down can break its spine; the nodes above may be another tree's (a toolbox's are main's settings), their entries never written.
- Shared memory needs stable, unique keys; a view without `trace` needs none.
- **Dropped:** dwell before writing memory (writing at once feels right); grid navigation over the snap grid; locks and idle modes (`follow`, `stay`, `lock`), which held one view's path against another's choices: with the spine only root to focus, a view either shares the memory or, without `trace`, keeps to itself.

## Ghost spine

`ghost`: hovering shows the spine a click would make, the path from the root to the node pointed at, read from the memory without writing it; with `trace`, the node's remembered run goes on below it, drawn as a run; without, nothing below it. The tree is laid out for that spine and run, so it stays where it rests.

- The straight column and the lens stay where the live layout put them, even with the spine at the root, so slots and depths hold still and only forks slide within their spans: the hover can't chase itself.
- The live spine and its run stay, dimmed, straight from where they part from the ghost, so the two fork in one place only; the ghost is drawn in ink. A click makes it real (colours change, then the camera follows); after any spine change the old spine fades.
- It vanishes as soon as the pointer leaves what it shows, and on any other change (options, camera, outside memory changes, a move). While a transition lands no ghost is drawn; once it lands, the pointer is looked under again.
- The interest cut and the lens are not previewed. The ghost as a full diff is on the roadmap.
