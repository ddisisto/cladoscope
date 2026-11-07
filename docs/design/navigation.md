# Navigation and memory

What the focus and spine are, how moves work, and how choices are remembered and shared. Code: `src/nav/`, input handling in `src/view/input.ts`.

## Focus and spine

- The **focus** is the root, a fork or a leaf; with `midBranch`, also a point partway up a branch (`focusDistance`).
- The **spine** runs from the root to its end, which lies inside the focus: a leaf, or a fork not yet chosen past. Moving to a node chooses nothing below it unless the node remembers a deeper end. The view starts at the root with nothing chosen.
- A fork where the spine or a remembered run stops sits where any fork does, midway across its children (so a ghost ending there leaves the branch pointed at under the pointer); sideways moves from it start at its middle children, ⌊k/2⌋−1 and ⌊k/2⌋.

## Moves

All step-wise navigation is by hand, in cardinal directions; arrow keys follow the orientation.

- **Up and down** change depth by one level. Up goes to the parent. Down accepts the proposal at a fork, or follows the spine where it already runs below; with neither, it does nothing.
- **Propose, then accept.** At a fork, sideways moves propose a child without moving: the spine lines up with it, unremembered. Leaving any other way drops the proposal. `proposalchange` fires for previews.
- **Sideways at a leaf** (or partway up a branch) walks the level. A fork met on the walk counts as a point on its branch; down lands on it.
- **Overflow:** proposing past the last child moves the focus to the next fork that way (the fork's next sibling, going up as needed, skipping leaves). Arriving moving right, the proposal starts before the first child; moving left, after the last. **Wrap** (`wrap`) goes round the root's children; natural for a circle, off for strips.
- **Reversal:** each sideways move records the state it replaced, and the opposite direction restores it exactly; any other move clears the record, and so does up or down with nowhere to go (at the root, a leaf, or a fork with nothing proposed), which also sets the sideways level from where the focus is now. The markers show the way back, so they always mark where a press goes.
- **Sideways levels** (with `midBranch`): `cut` (a depth line, just below a fork; the default) or `depth` (effective depth). The level is kept across sideways moves.
- **Activate** (`activate`, off by default): a move down that can't go deeper runs the node instead of doing nothing. From a leaf, down activates the leaf. At a fork whose down target is a zero-length leaf, down makes that leaf the spine's end (remembered, like any choice) and activates it, and the focus stays at the fork, since there's no depth to move into. A click on a zero-length leaf does the same. The view emits `activate` with the node; what it runs is up to the consumer. Focusing a node never activates it.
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
- From code: `move`, `focusOn(node, { at, spine })`, `setSpine` (e.g. to follow a growing tree's newest leaf). Each returns whether anything changed.
- Neighbour lists and hit-tests are O(N) scans, comfortable at 10k nodes; index them only if profiling asks.

## Memory

- Each node remembers the last spine end inside it, in a `Memory` keyed by node key. A spine is recorded in its ancestors, not itself, so collapsing and expanding, or pruning and unpruning, returns to the earlier path.
- **A setting's value is its fork's remembered node.** One memory holds every choice; the latest choice is the spine. Defaults are seeded (`seed` sets only what's unset); a saved `snapshot()` is applied over them with `restore`. Settings never forget: there's no memory length, and memory isn't kept mid-branch.
- **Trace** (`trace`, default on): every node sits on the slot of its remembered terminal, so each visited terminal keeps a straight run up to where a later visit takes over, and the drawing agrees with where navigation returns.
- `update(simplified)` keeps focus and spine on visible nodes after any pipeline change. If the remembered path below the spine's end was hidden and comes back, the spine follows memory back down.

## Shared memory and subtree views

- Views sharing a memory each keep their own focus, proposal and camera. A choice made in one updates the others' spines and runs **without moving their focus**: changes carry a `source`, a view ignores its own writes and applies others once, in a microtask, via `Navigator.sync`, which moves the spine's end only where the focus's own entry changed.
- A choice made outside a view's focus shows on its next move; then the memory wins, so a stale view can't write its old choice back.
- Controls keep their focus where it was left, at the depth a click set, and follow choices made elsewhere to the same depth on the new spine, so the wheel (or a swipe) keeps the last click's granularity. This is why controls don't return to the fork after a choice: scanning across neighbouring values from the depth a click set is the point.
- **Idle views** (`idle`, see [ui](ui.md#one-focus)): a view that isn't the page's active element keeps its focus where it was left, and either follows (`follow`, the default: a change that moves the spine away above the focus takes the spine where the memory now leads from the highest node on it whose entry moved (the nodes above may be another tree's, as a toolbox's are main's settings, their entries never written), and the focus to the same depth along it, cut afresh first so it can land on what the old cut hid; one inside the focus is `sync`'s), stays (`stay`: holds its own focus and spine whatever the memory does, skipping `sync` and glowing at its edge when the memory changes under it, and keeps that spine when engaged again), or locks (`lock`: `stay`, and its spine's path is locked in the memory while it's on screen, until it's engaged again). The active view follows only choices inside its focus (`sync`): it's the one choosing, and a change of its own refused by a lock must not be overtaken by an older one arriving after it. A view on its own is always active.
- **Locks:** a locking view holds its spine's path (the entries of every ancestor of its end, the entries that record it) in the memory: writes to those entries from anyone else are refused (the locking view glows), while other views still navigate freely there, their choices simply not remembered or shared. Their spines stay their own: an entry someone else has locked isn't a newer choice, so it doesn't win on their next move as a shared choice would. Engaging the locking view releases its lock, as does hiding it (a size of 0, as a closed frame's contents: the resize observer tells it); idle and shown again, it locks its path anew, and if its spine moves while idle the lock follows. The same mechanism makes a tree read-only: a referenced tree can still update live while all its paths are locked by something else, seen or not. Locks belong to the memory, so every view sharing it obeys them: `Memory.lock(keys, owner)` (replacing whatever that owner held; keys someone else holds stay theirs), `unlock(owner)`, `lockedBy(key)`. Only writes naming the owner as their source go through; others, `set`, `delete` and `clear` included, are refused with a `refused` event naming the keys, the owner and the source. A forced write (`restore(entries, source, { force: true })`) passes every lock: a load or a reset (a spec binding's `load`, and so another tab's save arriving) is the user's own, from wherever, and a locking view follows it, as `follow` would, its lock moving to the new path.
- **`root`** shows one subtree: the focus can't leave it, and its choices still write the memory above it.
- Shared memory needs stable, unique keys; a view's private memory works without them.
- **Dropped:** dwell before writing memory (writing at once feels right); grid navigation over the snap grid.

## Ghost spine

`ghost`: hovering shows `Navigator.spineFor(node)`, the spine a click would make, read from memory without writing it. The tree is laid out for a spine ending at the node pointed at, so it stays where it rests: below it the ghost runs on to its end along the remembered run, straight where `trace` lays it so, crooked without.

- The straight column and the lens stay where the live layout put them, even with the spine at the root, so slots and depths hold still and only forks slide within their spans: the hover can't chase itself.
- The live spine keeps its run, dimmed, straight from where the two part down to its end (laid out as remembered, with `trace` or without), so they fork in one place only; the ghost is drawn in ink. A click makes it real (colours change, then the camera follows); after any spine change the old spine fades.
- It vanishes as soon as the pointer leaves what it shows, and on any other change (options, camera, outside memory changes, a move). While a transition lands no ghost is drawn; once it lands, the pointer is looked under again.
- The interest cut and the lens are not previewed. The ghost as a full diff is on the roadmap.
