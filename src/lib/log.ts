/**
 * A small structured logger for failures the app handles without telling the user exactly what
 * went wrong (ADR 0014). It writes to the browser console only and sends nothing anywhere.
 *
 * Nothing that identifies the user or their money may reach it: no token, amount, category or
 * income-source name, or other user data (spec §5.11). An allowlist enforces this: each event
 * is listed in {@link EVENTS} with the fields it may carry, and every field has a closed type in
 * {@link LogFieldValues}. In an object literal, a field outside that list does not type-check.
 * A wider object or a cast can still carry one through the type check, so `log` also drops it at
 * run time. Values are closed sets, a boolean, or an error's class name made by
 * {@link errorName} (the {@link ErrorName} brand), never a message. At run time an error name is
 * only checked to be an identifier, so the brand is what keeps a one-word category name out.
 */

declare const errorNameBrand: unique symbol;

/**
 * A thrown value's class name, made only by {@link errorName}. The brand stops a plain string,
 * such as a category or payee name, from passing as one.
 */
export type ErrorName = string & { readonly [errorNameBrand]: true };

/*
 * Each closed set is one tuple, used for both its type and its run-time check, so the two cannot
 * drift apart.
 */
const REASONS = ['not_json', 'invalid'] as const;
const STAGES = ['request', 'body'] as const;
const ENTRIES = ['setup', 'preview'] as const;

/** The fields a log entry may carry, and the values each may hold. */
export interface LogFieldValues {
  /** Why a stored token was discarded. */
  readonly reason: (typeof REASONS)[number];
  /** Where a YNAB request failed: sending it, or reading its body. */
  readonly stage: (typeof STAGES)[number];
  /** Whether the client's own 30-second timeout ended the request. */
  readonly timedOut: boolean;
  /** Which saved entry of a plan failed to save. */
  readonly entry: (typeof ENTRIES)[number];
  /**
   * The thrown value's class name, such as `TypeError` or `QuotaExceededError`; `unknown` when
   * it has none or the name is not a plain identifier.
   */
  readonly errorName: ErrorName;
}

/** A field name a log entry may carry. */
export type LogField = keyof LogFieldValues;

/** Every event the app logs, with the fields it carries. */
const EVENTS = {
  /** A stored token was corrupt and was removed; the user sees "not connected". */
  'auth.stored_token_discarded': ['reason'],
  /** A YNAB request failed in the network or timed out; the user sees a network error. */
  'ynab.request_failed': ['stage', 'errorName', 'timedOut'],
  /** A share link could not be made; the user is pointed to Export file. */
  'share.link_not_made': ['errorName'],
  /** The share sheet refused the link, so the app copies it instead. */
  'share.sheet_failed': ['errorName'],
  /** The clipboard refused the link, so the app shows it to copy by hand. */
  'share.copy_failed': ['errorName'],
  /** A chosen setup file could not be read; the user sees "Could not read that file." */
  'share.file_unreadable': ['errorName'],
  /** A share link could not be held in `sessionStorage`, so it is held in memory only. */
  'share.link_not_held': ['errorName'],
  /**
   * After a link was not held, an earlier link could not be removed from `sessionStorage`, so it
   * may come back after the page is left.
   */
  'share.link_not_dropped': ['errorName'],
  /** The browser refused site storage, so the app shows a message instead of starting. */
  'storage.unavailable': ['errorName'],
  /** The last used plan could not be saved, so the plan picker shows on the next connect. */
  'storage.last_plan_not_saved': ['errorName'],
  /** A plan's setup or preview could not be saved; the user sees it as unsaved. */
  'storage.entry_not_saved': ['entry', 'errorName'],
  /** Storage failed during a step, so the app shows its storage error. */
  'storage.failed': ['errorName'],
  /** One storage refused to delete this app's data; the user is offered the deletion again. */
  'storage.forget_failed': ['errorName'],
} as const satisfies Record<string, readonly LogField[]>;

/** The name of an event the app logs. */
export type LogEvent = keyof typeof EVENTS;

/** The fields `event` carries: every listed field, and no other. */
export type LogFieldsOf<E extends LogEvent> = {
  readonly [F in (typeof EVENTS)[E][number]]: LogFieldValues[F];
};

/** How serious an entry is; each level writes with the console method of the same name. */
export type LogLevel = 'info' | 'warn' | 'error';

const APP = 'budget-balancer';

/** A plain identifier, as error class names are. Anything else could carry text. */
const IDENTIFIER = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;

/** The error name for a value with no usable class name. */
const UNKNOWN = 'unknown' as ErrorName;

/** Checks each field's value at run time, so a cast cannot pass user data through. */
const VALID: { readonly [F in LogField]: (value: unknown) => value is LogFieldValues[F] } = {
  reason: oneOf(REASONS),
  stage: oneOf(STAGES),
  timedOut: (value) => typeof value === 'boolean',
  entry: oneOf(ENTRIES),
  errorName: (value): value is ErrorName => typeof value === 'string',
};

/** A check that passes only the values in `values`. */
function oneOf<T extends string>(values: readonly T[]): (value: unknown) => value is T {
  return (value): value is T => (values as readonly unknown[]).includes(value);
}

/**
 * Writes one entry, `{ app, level, event, fields }`, with `console[level]`. Fields the event does
 * not list, and values outside a field's type, are dropped; an error name that is not a plain
 * identifier becomes `unknown`; an unknown event is not written. It never throws: logging must
 * not turn a handled failure into an unhandled one.
 */
export function log<E extends LogEvent>(level: LogLevel, event: E, fields: LogFieldsOf<E>): void {
  try {
    if (!Object.hasOwn(EVENTS, event)) return;
    const allowed: readonly LogField[] = EVENTS[event];
    const given = fields as Readonly<Record<string, unknown>>;
    const kept: Record<string, unknown> = {};
    for (const field of allowed) {
      const value = given[field];
      if (!VALID[field](value)) continue;
      kept[field] = field === 'errorName' ? identifierOrUnknown(value) : value;
    }
    console[level]({ app: APP, level, event, fields: kept });
  } catch {
    // The console itself failed; there is nowhere left to report it.
  }
}

/**
 * The class name of a thrown value, such as `TypeError` or `QuotaExceededError`, for the
 * `errorName` field. Never its message, which may echo a request, a token or user text. A value
 * with no string `name`, or a name that is not a plain identifier, gives `unknown`. It never
 * throws, even for a value whose `name` cannot be read.
 */
export function errorName(thrown: unknown): ErrorName {
  try {
    if (typeof thrown !== 'object' || thrown === null || !('name' in thrown)) return UNKNOWN;
    return identifierOrUnknown(thrown.name);
  } catch {
    // A revoked Proxy or a throwing `name` getter. The caller evaluates this before `log` runs,
    // so a throw here would escape the failure path that called it.
    return UNKNOWN;
  }
}

function identifierOrUnknown(name: unknown): ErrorName {
  return typeof name === 'string' && IDENTIFIER.test(name) ? (name as ErrorName) : UNKNOWN;
}
