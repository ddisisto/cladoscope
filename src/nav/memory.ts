/**
 * Navigation memory: for each node, the last run's end inside it, stored by
 * node key so it outlives any one tree object.
 *
 * Navigators write it as the focus moves, and read it to send the run back
 * down where it last went. A fork's remembered end is also its choice: a
 * settings tree keeps every setting here. Seed defaults first, then restore
 * a saved snapshot over them.
 *
 * Sharing a memory between trees, or between views of one tree, needs keys
 * that are stable and unique (`fromHierarchy` or `fromRows` with a key
 * accessor); the default keys are insertion indices.
 */

import type { NodeKey } from '../model/tree.js';

export interface MemoryChangeEvent {
  /** Keys of the nodes whose remembered end changed. */
  keys: NodeKey[];
  /** Whatever made the change, as passed to `restore`: a navigator passes itself. */
  source?: unknown;
}

export class Memory {
  private readonly m = new Map<NodeKey, NodeKey>();
  private readonly listeners = new Set<(e: MemoryChangeEvent) => void>();

  constructor(entries: Iterable<readonly [NodeKey, NodeKey]> = []) {
    for (const [k, v] of entries) this.m.set(k, v);
  }

  get size(): number {
    return this.m.size;
  }

  /** The remembered end inside the node with this key, if any. */
  get(key: NodeKey): NodeKey | undefined {
    return this.m.get(key);
  }

  /** Remember `end` as the last run's end inside the node with this key. */
  set(key: NodeKey, end: NodeKey): boolean {
    return this.restore([[key, end]]);
  }

  delete(key: NodeKey, source?: unknown): boolean {
    if (!this.m.delete(key)) return false;
    this.emit([key], source);
    return true;
  }

  /** Forget every entry. */
  clear(source?: unknown): boolean {
    const keys = [...this.m.keys()];
    if (!keys.length) return false;
    this.m.clear();
    this.emit(keys, source);
    return true;
  }

  /** Every entry as `[node key, end key]` pairs: plain data, ready to save. */
  snapshot(): [NodeKey, NodeKey][] {
    return [...this.m];
  }

  /**
   * Apply entries (a snapshot, or any list of pairs) over the memory, with
   * one change event naming `source`. Returns whether anything changed.
   */
  restore(entries: Iterable<readonly [NodeKey, NodeKey]>, source?: unknown): boolean {
    const keys: NodeKey[] = [];
    for (const [k, v] of entries) {
      if (this.m.get(k) === v) continue;
      this.m.set(k, v);
      keys.push(k);
    }
    if (keys.length) this.emit(keys, source);
    return keys.length > 0;
  }

  /** Apply entries only where the memory has none yet: defaults that never override a choice. */
  seed(entries: Iterable<readonly [NodeKey, NodeKey]>): boolean {
    return this.restore([...entries].filter(([k]) => !this.m.has(k)));
  }

  /** Listen for changes; returns a function that stops listening. */
  on(type: 'change', fn: (e: MemoryChangeEvent) => void): () => void {
    void type;
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(keys: NodeKey[], source?: unknown): void {
    const e: MemoryChangeEvent = source === undefined ? { keys } : { keys, source };
    for (const fn of this.listeners) fn(e);
  }
}
