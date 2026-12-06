/**
 * The outcome of an operation that can fail in an expected way: either a value or a typed error.
 * Callers must check `ok` before they can read `value`, so failures cannot be ignored silently.
 */
export type Result<T, E> = { ok: true; value: T } | { ok: false; error: E };
