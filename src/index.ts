// Public entry point. The API lands here as the core is extracted from poc/; see PLAN.md.
export const VERSION = '0.0.0';

export { Tree } from './model/tree.js';
export type { NodeInit, NodeKey } from './model/tree.js';
export { fromHierarchy, fromRows } from './model/build.js';
export type { HierarchyAccessors, RowAccessors } from './model/build.js';
