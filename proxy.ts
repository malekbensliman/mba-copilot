export { auth as proxy } from '@/auth';

export const config = {
  matcher: [
    /*
     * Match all request paths except:
     * - /api/* (all API routes - Next.js and Python)
     * - /backend/* (Python backend routes)
     * - _next/static, _next/image, favicon.ico (Next.js internals)
     * - icon.svg (the app icon, so the sign-in page shows it too)
     */
    '/((?!api|backend|_next/static|_next/image|favicon.ico|icon.svg).*)',
  ],
};
