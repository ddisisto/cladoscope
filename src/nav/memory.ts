/**
 * Navigation memory: for each node, the last spine end inside it, stored by
 * node key so it outlives any one tree object.
 *
 * Navigators write it as the spine moves, and read it to send the spine back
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

export interface MemoryRefusedEvent {
  /** Keys whose writes were refused, all locked by `owner`. */
  keys: NodeKey[];
  /** Whoever holds the lock (see `Memory.lock`). */
  owner: unknown;
  /** Whoever tried to write, as passed to `restore`. */
  source?: unknown;
}

export class Memory {
  private readonly m = new Map<NodeKey, NodeKey>();
  private readonly listeners = new Set<(e: MemoryChangeEvent) => void>();
  private readonly refusals = new Set<(e: MemoryRefusedEvent) => void>();
  // Locked keys and who holds each, and the keys each owner holds.
  private readonly locks = new Map<NodeKey, unknown>();
  private readonly held = new Map<unknown, Set<NodeKey>>();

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

  /** Remember `end` as the last spine end inside the node with this key. */
  set(key: NodeKey, end: NodeKey): boolean {
    return this.restore([[key, end]]);
  }

  delete(key: NodeKey, source?: unknown): boolean {
    if (this.refuse([key], source).length || !this.m.delete(key)) return false;
    this.emit([key]);
    return true;
  }

  /** Forget every entry, except locked ones. */
  clear(source?: unknown): boolean {
    const keys = [...this.m.keys()].filter((k) => !this.lockedAgainst(k, source));
    if (!keys.length) return false;
    for (const k of keys) this.m.delete(k);
    this.emit(keys, source);
    return true;
  }

  /**
   * Lock entries: from now on only `owner` can change them (writing with itself as the source);
   * everyone else's writes to them are refused, with a `refused` event. Replaces whatever `owner`
   * locked before. Keys locked by someone else stay theirs. A view on a page locks its spine's
   * path while idle (see `idle: 'lock'`); locking every key of a tree makes it read-only.
   */
  lock(keys: Iterable<NodeKey>, owner: unknown): void {
    this.unlock(owner);
    const mine = new Set<NodeKey>();
    for (const k of keys) {
      if (this.locks.has(k)) continue;
      this.locks.set(k, owner);
      mine.add(k);
    }
    if (mine.size) this.held.set(owner, mine);
  }

  /** Release everything `owner` locked. */
  unlock(owner: unknown): void {
    const mine = this.held.get(owner);
    if (!mine) return;
    for (const k of mine) this.locks.delete(k);
    this.held.delete(owner);
  }

  /** Who holds the lock on this key, or undefined if it's unlocked. */
  lockedBy(key: NodeKey): unknown {
    return this.locks.get(key);
  }

  /** Every entry as `[node key, end key]` pairs: plain data, ready to save. */
  snapshot(): [NodeKey, NodeKey][] {
    return [...this.m];
  }

  /**
   * Apply entries (a snapshot, or any list of pairs) over the memory, with
   * one change event naming `source`. Returns whether anything changed. With `force`, it passes
   * every lock: a load or a reset, not a view's choice (a locking view follows it).
   */
  restore(entries: Iterable<readonly [NodeKey, NodeKey]>, source?: unknown, options: { force?: boolean } = {}): boolean {
    const keys: NodeKey[] = [], refused: NodeKey[] = [];
    for (const [k, v] of entries) {
      if (this.m.get(k) === v) continue;
      if (!options.force && this.lockedAgainst(k, source)) {
        refused.push(k);
        continue;
      }
      this.m.set(k, v);
      keys.push(k);
    }
    if (keys.length) this.emit(keys, source);
    this.refuse(refused, source);
    return keys.length > 0;
  }

  /** Apply entries only where the memory has none yet: defaults that never override a choice. */
  seed(entries: Iterable<readonly [NodeKey, NodeKey]>): boolean {
    return this.restore([...entries].filter(([k]) => !this.m.has(k)));
  }

  /**
   * Listen for changes, or for writes refused by a lock (`refused`); returns a function that
   * stops listening.
   */
  on(type: 'change', fn: (e: MemoryChangeEvent) => void): () => void;
  on(type: 'refused', fn: (e: MemoryRefusedEvent) => void): () => void;
  on(type: 'change' | 'refused', fn: ((e: MemoryChangeEvent) => void) | ((e: MemoryRefusedEvent) => void)): () => void {
    const set = (type === 'change' ? this.listeners : this.refusals) as Set<typeof fn>;
    set.add(fn);
    return () => set.delete(fn);
  }

  private lockedAgainst(key: NodeKey, source: unknown): boolean {
    return this.locks.has(key) && this.locks.get(key) !== source;
  }

  // Report the keys locked against `source`, one event per owner; returns them.
  private refuse(keys: NodeKey[], source: unknown): NodeKey[] {
    const locked = keys.filter((k) => this.lockedAgainst(k, source));
    const byOwner = new Map<unknown, NodeKey[]>();
    for (const k of locked) {
      const o = this.locks.get(k);
      byOwner.set(o, [...(byOwner.get(o) ?? []), k]);
    }
    for (const [owner, ks] of byOwner) {
      const e: MemoryRefusedEvent = source === undefined ? { keys: ks, owner } : { keys: ks, owner, source };
      for (const fn of this.refusals) fn(e);
    }
    return locked;
  }

  private emit(keys: NodeKey[], source?: unknown): void {
    const e: MemoryChangeEvent = source === undefined ? { keys } : { keys, source };
    for (const fn of this.listeners) fn(e);
  }
}
