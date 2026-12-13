import { NextRequest, NextResponse } from "next/server";
import { authorizeAnalyticsAgent } from "@/lib/analytics/bearer-auth";
import {
  AnalyticsConfigError,
  queryFunnelResource,
} from "@/lib/analytics/funnel-db";
import { parseFunnelResource } from "@/lib/analytics/funnel-resources";
import {
  checkRateLimit,
  getClientIp,
  getRateLimitMessage,
} from "@/lib/rate-limit";
import { localeFromRequest } from "@/lib/app-ui-copy";
import { reportError } from "@/lib/utils";

/**
 * HTTPS gate for activation agents.
 * Auth: Bearer ANALYTICS_AGENT_KEY. DB: ANALYTICS_DATABASE_URL (analytics_user).
 * Allowlisted resources only — no client SQL.
 *
 * GET /api/analytics/funnel?resource=users|leads|weekly
 */
export async function GET(request: NextRequest) {
  try {
    const ip = getClientIp(request);
    const { allowed, resetAt } = checkRateLimit(ip, "analytics");
    if (!allowed) {
      const retryAfter = Math.ceil((resetAt - Date.now()) / 1000);
      return NextResponse.json(
        { error: getRateLimitMessage(localeFromRequest(request)) },
        {
          status: 429,
          headers: { "Retry-After": String(Math.max(1, retryAfter)) },
        }
      );
    }

    if (!authorizeAnalyticsAgent(request)) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const resource = parseFunnelResource(
      request.nextUrl.searchParams.get("resource")
    );
    if (!resource) {
      return NextResponse.json(
        {
          error: "Invalid or missing resource. Use resource=users|leads|weekly",
        },
        { status: 400 }
      );
    }

    const rows = await queryFunnelResource(resource);
    return NextResponse.json(
      { resource, rows },
      { headers: { "Cache-Control": "private, no-store" } }
    );
  } catch (error) {
    if (error instanceof AnalyticsConfigError) {
      reportError(error);
      return NextResponse.json(
        { error: "Analytics is not configured" },
        { status: 503, headers: { "Cache-Control": "private, no-store" } }
      );
    }
    // Logs go to Vercel function output (code + message). Never echo URL/password to client.
    reportError(error, "api/analytics/funnel");
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500, headers: { "Cache-Control": "private, no-store" } }
    );
  }
}
