# Cladoscope

A navigable tree viewer built around one idea: the path from the root to whatever you are looking at, the **spine**, is always drawn as a straight line, and the rest of the tree rearranges around it without crossing. Moving through the tree is moving that line. Up and down travel along it, sideways steps to the branches crossing the same depth, and every transition is animated.

The same tree can be drawn in any orientation and bent continuously from a straight strip into a full circle. View transforms follow where you are rather than manual zoom: a fisheye that gives the focus most of the room, depth bands that keep the focus at true scale, and framing that keeps your next moves in view. Simplification (pruning, collapsing, combs) reduces clutter without moving any tip from its true depth.

Because the spine is undistorted space, it can be widened to hold content: a page, a passage of text, a file, a message. The tree becomes the way you move through the data.

**Status:** early extraction from a proof of concept. The original single-file demo is in [`poc/`](poc/cladoscope_poc.html); open it in a browser to try the interaction. The library API is not usable yet.

## Development

```sh
npm install
npm test
npm run typecheck
npm run build
```

## Licence

Apache License 2.0. See [LICENSE](LICENSE) and [NOTICE](NOTICE).
