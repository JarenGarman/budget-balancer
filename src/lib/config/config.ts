/** Build-time configuration, checked where it enters the app. */

/** The value `.env.example` ships with; a build that still has it is not configured. */
const PLACEHOLDER = 'your-ynab-oauth-client-id';

/**
 * The YNAB OAuth client ID from `VITE_YNAB_CLIENT_ID`, or `null` when the build has none (the
 * Connect screen then says so instead of sending the user to a YNAB error page).
 */
export function readClientId(env: Record<string, unknown>): string | null {
  const raw = env.VITE_YNAB_CLIENT_ID;
  if (typeof raw !== 'string') return null;
  const id = raw.trim();
  return id === '' || id === PLACEHOLDER ? null : id;
}
