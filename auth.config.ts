import type { NextAuthConfig } from 'next-auth';
import { sessionToken } from '@/lib/session-password';

export const authConfig = {
  pages: {
    signIn: '/auth/signin',
  },
  callbacks: {
    authorized({ auth, request: { nextUrl } }) {
      const isLoggedIn = !!auth?.user;
      const isAuthPage = nextUrl.pathname.startsWith('/auth');

      if (isAuthPage) {
        if (isLoggedIn) return Response.redirect(new URL('/', nextUrl));
        return true;
      }

      return isLoggedIn;
    },
    // Each session remembers which password it signed in with, so changing
    // AUTH_PASSWORD signs everyone out (see lib/session-password.ts).
    jwt({ token, user }) {
      return sessionToken(token, { signingIn: Boolean(user) });
    },
  },
  providers: [], // Will be added in auth.ts
} satisfies NextAuthConfig;