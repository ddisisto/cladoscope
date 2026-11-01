# Tree model and hiding

How trees are stored, ordered and simplified before anything is laid out. Code: `src/model/`, `src/formats/`.

## Terms

- **Spine**: the root-to-end path that is pulled straight. (The proof of concept calls it the thread.)
- **Thread**: any path from a node to the root. Hover highlights, neighbour previews and lane placement work on threads.
- **Comb**: a masked depth window below a fork, drawn as a slab, every lineage kept as a tooth. Navigates as a multi-way fork. The mechanism under snap.
- **Snap**: forks moved up to a grid of depth lines, so each lineage branches at most once per grid cell. Built from combs.
- **Collapse**: one node's subtree hidden and shown as a terminal with a hidden count.

## The tree

- **Any number of children.** Nodes have consumer keys mapped to dense indices; `tree.key(i)` and `tree.indexOf(key)` convert. A parent's index is always lower than its children's, and code relies on that (a forward pass visits parents first, a backward pass sums subtrees).
- **Live growth.** Nodes can be added without a rebuild; subtree totals (node count, leaf count, deepest tip) are updated by walking up the ancestors after a single add, and by one O(N) pass after a bulk load. Growing trees should use a stable sibling order (`insertion`), since ordering by deepest tip reorders siblings as nodes arrive.
- **Not supported:** several roots (join them under one, or render each tree separately). **Deferred:** removing nodes, reparenting, and changing a length after adding; removal or reparenting would break the index order.
- **Lengths** default to 1, the root's included: the root's length is its **stem**, drawn before it (see `ui.md`), while distances are measured from the root, which sits at 0. Zero-length branches are allowed (real data has them, e.g. unresolved polytomies); see navigation for how they behave.
- **Labels** are a view concern (`label`, `branchLabel` accessors), not stored in the model.

## Building

- `fromHierarchy` (nested objects, `children` by default, keys default to insertion index; rejects an object that appears twice) and `fromRows` (rows in any order, `id` and `parentId`; an empty parent marks the root, as in d3's `stratify`; reports missing parents, root count and cycles). Both iterate rather than recurse.
- **Newick** (`parseNewick`, `parseNewickTrees`, `fromNewick`): lenient about spaces in names, double quotes and a missing `;`; keeps `[...]` comments on their node; errors give line and column. A missing length is 1 in a tree with no lengths at all and 0 otherwise, except the root's, which is 0 unless written; negative lengths become 0 unless `negativeLengths: 'error'`.
- **Stable keys** are needed wherever state outlives a build: shared memory, saved settings. Pass `key` to the builders.

## Sibling order

`orderTree(tree, order, prev?)` gives an `Ordering` snapshot: ordered children, pre-order positions with range ends (`contains(a, b)` is exact for any nodes), leaf order and each node's leaf interval. Presets `deepest-first`, `deepest-last`, `largest-first`, `insertion`, or a comparator; ties keep insertion order. `prev` is reused while the tree version and order match.

## The hiding pipeline

`simplify(ordering, options)` returns a `Simplified`: hidden and collapsed flags plus one **effective structure** (parent, children, depth, terminals in display order, terminal intervals, deepest visible tip, hidden-leaf counts, `navNode`), so later stages don't care why a node is hidden.

**Hiding never moves a tip from its true depth**, so the stages commute:

1. **Prune**: a bottom-up measure plus a predicate (`pruneShort`, or any measure from `reduceSubtrees`). A pruned node's descendants are always pruned. The degree-of-interest cut (see `interest.md`) is a prune predicate.
2. **Collapse**: a set of nodes from the consumer, unioned with the prune result.
3. **Combs**: data `{ head, bottom }`, `bottom` an absolute distance; teeth are derived.
   - **Region:** everything strictly below the head, down to and including `bottom`.
   - **Conflict:** two combs share a head, or one's head lies inside the other's region (a head below another's bottom is ordinary nesting). `overlap: 'error'` (default) throws; `'drop'` keeps combs in list order and drops later conflicting ones with a warning.
   - A comb whose head is hidden, or that absorbs nothing, is reported inactive; a valid set stays valid as prune and collapse change.
4. **Snap** (`snap: spacing`): a fork moves up to the grid line above it (never above a single-child parent in the same cell), and the forks below it down to the next line fold into it; tips stay put. Each comb records its `top`; `Simplified.y` is every node's depth position (true distance except snapped forks), and navigation, drawing and hit-testing all use it. A snapped fork that folds nothing is still a comb and draws its slab. Snap stops at consumer comb heads. A spacing of the full depth makes one comb over the whole tree: every tip hangs from the root at its true depth.
5. **Subtree root** (`root`): everything outside is hidden and maps to the root, and depths are measured from it.

A map that changes branch lengths would move tips, so it would run before this pipeline. None exists yet: the log depth axis (`geometry.md`) changes the axis instead.
