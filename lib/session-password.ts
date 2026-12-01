import { createHmac } from 'node:crypto';

/**
 * A stamp of the site's password, or null when the password or AUTH_SECRET is
 * missing. It is keyed with AUTH_SECRET, so a session never holds the password,
 * and the stamp can't be checked against guesses without the secret.
 */
export function passwordStamp(password: string | undefined, secret: string | undefined): string | null {
  if (!password || !secret) return null;
  return createHmac('sha256', secret).update(`mba-copilot site password\0${password}`).digest('hex');
}

/**
 * The Auth.js `jwt` callback's rule. Signing in stamps the session with the
 * current password; afterwards the session lasts only while that stamp still
 * matches. So a new AUTH_PASSWORD signs everyone out on their next request.
 * Returning null tells Auth.js to delete the session cookie.
 */
export function sessionToken<T extends Record<string, unknown>>(
  token: T,
  { signingIn }: { signingIn: boolean },
  env: Record<string, string | undefined> = process.env,
): (T & { passwordStamp: string }) | null {
  const current = passwordStamp(env.AUTH_PASSWORD, env.AUTH_SECRET);
  if (!current) return null;
  if (signingIn) return { ...token, passwordStamp: current };
  return token.passwordStamp === current ? (token as T & { passwordStamp: string }) : null;
}
