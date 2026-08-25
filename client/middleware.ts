import { clerkMiddleware, createRouteMatcher } from "@clerk/nextjs/server";

// Everything is public by default (the dashboard has no accounts yet) —
// only /admin/* (the scheduler monitor) requires a signed-in session.
const isAdminRoute = createRouteMatcher(["/admin(.*)"]);

export default clerkMiddleware(async (auth, req) => {
  if (isAdminRoute(req)) {
    await auth.protect({ unauthenticatedUrl: new URL("/sign-in", req.url).toString() });
  }
});

export const config = {
  matcher: ["/((?!_next|.*\\..*).*)", "/(api|trpc)(.*)"],
};
