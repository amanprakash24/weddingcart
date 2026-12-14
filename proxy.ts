import { NextRequest, NextResponse } from 'next/server';
import { getToken } from 'next-auth/jwt';
import { ADMIN_ROLES, Role } from '@/lib/auth/roles';

// Milestone 4 (Authentication Transition): NextAuth JWT replaces the legacy
// HMAC admin_session cookie. getToken() reads/verifies the JWT cookie
// directly, unlike lib/auth/session.ts's getSession(), which needs the full
// NextAuth request context proxy doesn't have.
const PORTALS: { prefix: string; loginPath: string; roles: Role[] }[] = [
  { prefix: '/admin', loginPath: '/admin/login', roles: ADMIN_ROLES },
  { prefix: '/vendor', loginPath: '/vendor/login', roles: [Role.VENDOR] },
  { prefix: '/customer', loginPath: '/customer/login', roles: [Role.CUSTOMER] },
  // My Wedding, the couple's dashboard on Vivah OS (28 Oct 2026) — same login as /customer.
  { prefix: '/my-wedding', loginPath: '/customer/login', roles: [Role.CUSTOMER] },
];

export async function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;

  const portal = PORTALS.find((p) => pathname.startsWith(p.prefix));
  if (!portal) return NextResponse.next();

  // The login page itself must stay reachable while logged out.
  if (pathname.startsWith(portal.loginPath)) return NextResponse.next();

  const token = await getToken({ req, secret: process.env.NEXTAUTH_SECRET });
  const roles = (token?.roles as Role[] | undefined) ?? [];

  if (!token || !roles.some((role) => portal.roles.includes(role))) {
    return NextResponse.redirect(new URL(portal.loginPath, req.url));
  }

  // No database here (8 Dec 2026). This check only reads the signed cookie, so it is instant. Proxy is meant for quick
  // "optimistic" checks and can run away from the app's region (node_modules/next/dist/docs/01-app/01-getting-started/16-proxy.md).
  // It used to look up the user's sessionVersion too: that pulled the whole Prisma client into the proxy, and a cold start
  // took ~10 s before any admin page opened (measured live). The full check — logged out on another device, user deleted —
  // still runs wherever data is read: every API route (lib/auth/session.ts getSession) and every server page that reads data
  // (requireRole / workingVendor). The portal shells send a refused person to the login page (AdminShell, VendorShell).
  return NextResponse.next();
}

export const config = {
  matcher: ['/admin/:path*', '/vendor/:path*', '/customer/:path*', '/my-wedding/:path*'],
};
