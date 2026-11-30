// Public entry point: the tree, layout, navigation and the view. Options as a tree and control templates are in
// cladoscope/ui (src/ui/index.ts). What's next is in docs/ROADMAP.md.
export const VERSION = '0.0.0';

export { Tree } from './model/tree.js';
export type { NodeInit, NodeKey } from './model/tree.js';
export { fromHierarchy, fromRows } from './model/build.js';
export type { HierarchyAccessors, RowAccessors } from './model/build.js';
export { Ordering, orderTree } from './model/order.js';
export type { SiblingComparator, SiblingOrder } from './model/order.js';
export { Simplified, pruneShort, reduceSubtrees, simplify } from './model/simplify.js';
export type { Comb, CombSpec, DroppedComb, SimplifyOptions } from './model/simplify.js';
export { hiddenLevels, interestLevels, interestPrune } from './model/interest.js';
export type { InterestOptions } from './model/interest.js';
export { NewickError, fromNewick, parseNewick, parseNewickTrees } from './formats/newick.js';
export type { FromNewickOptions, NewickNode, NewickParseOptions } from './formats/newick.js';
export { Layout, layoutSpine } from './layout/spine.js';
export type { LayoutOptions } from './layout/spine.js';
export { Projection, circleDepthScale } from './layout/projection.js';
export type { Orientation, ProjectionParams } from './layout/projection.js';
export { IDENTITY, PiecewiseWarp, blendWarps, cladeWarp, composeWarps, fisheyeWarp, logWarp, ringFisheyeWarp, stepWarp } from './layout/warp.js';
export type { Warp } from './layout/warp.js';
export { Navigator } from './nav/navigator.js';
export type { FocusOptions, NavigatorOptions, SidewaysMode } from './nav/navigator.js';
export { Memory } from './nav/memory.js';
export type { MemoryChangeEvent } from './nav/memory.js';
export { Cladoscope } from './view/cladoscope.js';
export type { ActivateEvent, ActiveChangeEvent, ChangeEvent, CladoscopeEvents, CladoscopeOptions, Direction, FocusChangeEvent, LabelStyle, HoverEvent, NaturalHeightEvent, ProposalChangeEvent, TitlePressEvent, TitleWheelEvent } from './view/types.js';
export { laneOf } from './view/lane.js';
export type { Lane } from './view/lane.js';
export { BESIDE, BRANCH, ON, TIP } from './view/place.js';
export type { Placement } from './view/place.js';
export { cladeSpans, lensGain, lensWarps } from './view/lens.js';
export type { Lens, LensWarps } from './view/lens.js';
export { fitAll, fitRegion, projectionFor } from './view/camera.js';
export type { Anchor, Camera, FitOptions, Frame, Region, Shape } from './view/camera.js';
export { DARK, LIGHT, cssTheme, resolveTheme, systemTheme } from './view/theme.js';
export type { Scheme, Theme } from './view/theme.js';
