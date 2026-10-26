// Public entry point. The API lands here as the core is extracted from poc/; see PLAN.md.
export const VERSION = '0.0.0';

export { Tree } from './model/tree.js';
export type { NodeInit, NodeKey } from './model/tree.js';
export { fromHierarchy, fromRows } from './model/build.js';
export type { HierarchyAccessors, RowAccessors } from './model/build.js';
export { Ordering, orderTree } from './model/order.js';
export type { SiblingComparator, SiblingOrder } from './model/order.js';
export { Simplified, pruneShort, reduceSubtrees, simplify } from './model/simplify.js';
export type { Comb, CombSpec, DroppedComb, SimplifyOptions } from './model/simplify.js';
export { NewickError, fromNewick, parseNewick, parseNewickTrees } from './formats/newick.js';
export type { FromNewickOptions, NewickNode, NewickParseOptions } from './formats/newick.js';
export { Layout, layoutSpine } from './layout/spine.js';
export type { LayoutOptions } from './layout/spine.js';
export { Projection, circleDepthScale } from './layout/projection.js';
export type { Orientation, ProjectionParams } from './layout/projection.js';
export { IDENTITY, PiecewiseWarp, blendWarps, cladeWarp, fisheyeWarp, stepWarp } from './layout/warp.js';
export type { Warp } from './layout/warp.js';
export { Navigator } from './nav/navigator.js';
export type { FocusOptions, NavigatorOptions, SidewaysMode } from './nav/navigator.js';
export { Cladoscope } from './view/cladoscope.js';
export type { ChangeEvent, CladoscopeEvents, CladoscopeOptions, Direction, FocusChangeEvent, HoverEvent, SpineChangeEvent } from './view/cladoscope.js';
export { cladeSpans, lensWarps } from './view/lens.js';
export type { Lens, LensWarps } from './view/lens.js';
export { fitAll, fitRegion, projectionFor } from './view/camera.js';
export type { Anchor, Camera, FitOptions, Frame, Region, Shape } from './view/camera.js';
export { DARK, LIGHT, cssTheme, resolveTheme, systemTheme } from './view/theme.js';
export type { Scheme, Theme } from './view/theme.js';
