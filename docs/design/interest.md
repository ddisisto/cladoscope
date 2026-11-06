# Degree of interest

The cut that folds away detail far from the focus, with one control: a volume in decibels. Code: `src/model/interest.ts`, `lensGain` in `src/view/lens.ts`, `src/view/cut.ts` (the view's cut state), the view's `recut`.

## Levels

`interestLevels(ordering, focus, { spine, falloff, gain })` gives every node a level in dB:

- **Length:** 6 dB down per halving of its branch length from the longest branch (`6·log2(len/unit)`), so lengths in powers of two land on whole 6 dB steps. A zero-length branch adds nothing past its fork, so it takes its fork's level and shows wherever the fork does: a group of actions (see `ui.md`) shows with its group.
- **Distance:** `falloff` dB (6) down per fork between the node and the path.
- **Room:** plus `gain`, normally `lensGain`: the view's lens laid over the whole uncut tree, 6 dB per doubling of the room it gives a node, rounded to whole 6 dB steps, so the cut follows the lens in steps. A smooth lens centres across on the spine's end and along on the focus's depth (partway up its branch if it's there).
- **Always kept** (level Infinity): the path from the root through the focus to the spine's remembered end, so the current choice shows at a glance, and the nearest siblings of the focus and of the end. Also wherever the next sideways move or retrace would go without the cut (found by the navigator on the uncut tree, `stepsIn`, including round the edge with `wrap`), with the proposal, and for a fork moved on to, the child its proposals start from; so every step goes exactly where it would without the cut, and the cut only decides what else is drawn. The end is read from memory, so a choice made elsewhere, or hidden by an earlier cut, still shows.
- A new cut after a move keeps the navigator's run of sideways moves and its level (`Navigator.recut`); where it uncovers memory below the spine's end (a setting whose value was folded away), the spine follows it down. Only a cut that hid the focus, spine or proposal starts afresh, as any other change does.

## The cut

`interest: { volume }` on the view. Nodes below the volume are pruned (`interestPrune`); `-Infinity` or unset turns it off. The view recuts when the focus (or its depth along a branch), the spine's remembered end, or the memory changes; `focusOn` a folded node cuts around it first, so the focus can land on it.

## Fitting the volume

`interest: { volume, fit: true }`: the volume is a floor, the most detail allowed, and the view raises it until the shown tree fits its box at the readable scale (20 px a slot, natural size's, or the view's `slot`, so a larger slot keeps fewer leaves, each with more room; see [geometry](geometry.md#camera)).

- For each cut, the slots a volume would leave only grow as it falls, so a search over the distinct levels finds the lowest volume that fits: one sort per recut, O(N log N). Counted without the lens, which shares out the same room rather than adding to it.
- The kept nodes always show; if they alone don't fit, the view fits its box as usual.
- The room is the box the page gives: a natural size's `max-height`, or the container. With natural size and no cap everything fits, so the volume is as set. A new room (a resize) fits again.
- While the pointer is over the view, the fitted volume only falls (more detail) where it still fits, and never rises, so nothing folds away under the pointer. Leaving changes nothing (the pointer may only have gone to another screen): the cut stays as it was until a move, a new room or new options cut again.
- `fittedVolume` reports the volume in use.
- **A count of leaves** (`leaves: n`): the same search, the room n tips rather than the box's slots, so it's the same wherever the camera is; with `fit` too, whichever leaves fewer. It doesn't hold while pointed at: the pointer is where navigating happens, and a held volume would let the count creep past n. The kept nodes can pass a small count.
- Strips only; a bent view uses its volume as set.

## Haze

`hiddenLevels` sums what a cut hides below each shown node as power (10^(level/10)), so many faint nodes add up to a loud one. Folded forks draw it as a soft haze in the clade colour, faint 30 dB below the volume and solid at it. Where the fork's tip label is shown, the haze is a glow on its name instead, as strong, so it says there's more without covering the text.

## Roll-up

A folded fork's label rolls up the path down to its remembered end, so a cut panel still reads as its settings (`Camera ∘ anchor • still`); see [geometry](geometry.md#drawing).

## Salience in the options tree

The options tree uses lengths as salience: dense settings keep their values in one fork, each finer tier of steps 2^-1.5 the length of the one before (9 dB). With the cut, a control shows the coarse steps at a glance and the fine ones near its value; a log depth axis gives the short ones room to read and aim at. See `ui.md`.
