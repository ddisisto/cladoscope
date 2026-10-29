/** The view's transitions: a value easing from where it is to a target over a span of time. */

/** Ease in and out (cubic). */
export const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

export class Tween<V> {
  /** The value now. */
  value: V;
  private from: V;
  /** Where it's heading, or has landed. */
  target: V;
  private start = -1;
  private span = 0;

  /**
   * `mix` gives the value a fraction of the way from `a` to `b`; it may
   * write into `into` (the current value) and return it, to save
   * allocating. `copy` then makes a value of its own from one that may be
   * shared, so mixing never writes into a start or a target.
   */
  constructor(
    value: V,
    private readonly mix: (a: V, b: V, t: number, into: V) => V,
    private readonly copy: (v: V) => V = (v) => v,
  ) {
    this.value = this.from = this.target = value;
  }

  /** Head for `to` from wherever it is now: over `span` milliseconds from `now`, or at once. */
  to(to: V, now: number, span: number): void {
    this.from = this.copy(this.value);
    this.target = to;
    if (span > 0) {
      this.start = now;
      this.span = span;
    } else this.land();
  }

  get running(): boolean {
    return this.start >= 0;
  }

  /** Move on to time `now`. True while still on the way. */
  tick(now: number): boolean {
    if (this.start < 0) return false;
    const t = Math.min(1, (now - this.start) / this.span);
    if (t >= 1) {
      this.land();
      return false;
    }
    this.value = this.mix(this.from, this.target, ease(t), this.value);
    return true;
  }

  /** Jump to the target. */
  land(): void {
    this.start = -1;
    this.value = this.copy(this.target);
  }
}
