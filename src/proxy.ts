import { clerkMiddleware } from "@clerk/nextjs/server";
import { NextResponse, userAgent, type NextRequest } from "next/server";

/**
 * On a phone the home page is Find mentors (user feedback, 2026-12-05).
 * Search engines and link previews (WhatsApp, iMessage, LinkedIn) still get
 * the landing page, so Google and shared links keep its title and pitch.
 */
export function phoneHome(req: NextRequest) {
  const { device, isBot } = userAgent(req);
  if (req.nextUrl.pathname === "/" && device.type === "mobile" && !isBot) {
    return NextResponse.redirect(
      new URL(`/mentors${req.nextUrl.search}`, req.url),
    );
  }
}

export default clerkMiddleware((_auth, req) => phoneHome(req));

export const config = {
  matcher: [
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    "/(api|trpc)(.*)",
    "/__clerk/:path*",
  ],
};
