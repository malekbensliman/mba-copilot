/**
 * The sign-in page's message for an Auth.js error code. A wrong password and a site
 * that isn't set up yet need different fixes, so they get different messages.
 * Free of React and Next.js imports so `node --test` runs it directly.
 */
export function signInErrorMessage(error: string | null | undefined): string | null {
  if (!error) return null;
  if (error === 'CredentialsSignin') return 'Invalid password. Please try again.';
  return (
    "This site isn't fully set up yet, so nobody can sign in. " +
    "If it's your site, ask your coding agent to run npm run doctor."
  );
}
