/**
 * @typedef {readonly [string, (e: any) => void] | readonly [string, (e: any) => void, boolean | AddEventListenerOptions]} PointerBinding
 */

/**
 * Идемпотентный биндер DOM-слушателей с точным совпадением options при снятии.
 * @param {EventTarget | null | undefined} target
 * @param {readonly PointerBinding[]} bindings
 */
export function createViewportPointerBinder(target, bindings) {
  let bound = false;

  /** @param {boolean} next */
  function setBound(next) {
    const resolved = Boolean(next);
    if (resolved === bound) return;
    bound = resolved;
    for (const [ev, fn, opts] of bindings) {
      if (resolved) {
        if (opts !== undefined) target?.addEventListener?.(ev, fn, opts);
        else target?.addEventListener?.(ev, fn);
      } else if (opts !== undefined) {
        target?.removeEventListener?.(ev, fn, opts);
      } else {
        target?.removeEventListener?.(ev, fn);
      }
    }
  }

  return {
    setBound,
    isBound: () => bound
  };
}
