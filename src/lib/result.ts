/**
 * The outcome of an operation that can fail in an expected way: either a value or a typed error.
 * Callers must check `ok` before the type lets them read `value`, so a failure cannot be mistaken
 * for a value. (A caller can still discard the whole result; that is for review to catch.)
 */
export type Result<T, E> = { ok: true; value: T } | { ok: false; error: E };
