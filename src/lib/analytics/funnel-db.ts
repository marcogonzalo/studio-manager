import postgres from "postgres";
import type { FunnelResource } from "@/lib/analytics/funnel-resources";

export class AnalyticsConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AnalyticsConfigError";
  }
}

/**
 * Run one allowlisted funnel query as ANALYTICS_DATABASE_URL (analytics_user).
 * Tagged SQL only — never accepts client-supplied SQL.
 */
export async function queryFunnelResource(
  resource: FunnelResource
): Promise<Record<string, unknown>[]> {
  const url = process.env.ANALYTICS_DATABASE_URL?.trim();
  if (!url) {
    throw new AnalyticsConfigError("ANALYTICS_DATABASE_URL is not configured");
  }

  const sql = postgres(url, {
    max: 1,
    idle_timeout: 5,
    connect_timeout: 10,
    // Transaction pooler / PgBouncer: disable prepared statements
    prepare: false,
    // Supabase requires TLS; without this, Vercel often fails at connect
    ssl: "require",
  });

  try {
    switch (resource) {
      case "users":
        return await sql`select * from public.funnel_users_pseudo`;
      case "leads":
        return await sql`select * from public.funnel_leads_pseudo`;
      case "weekly":
        return await sql`select * from public.get_funnel_activation_weekly()`;
      default: {
        const _exhaustive: never = resource;
        throw new Error(`Unhandled resource: ${_exhaustive}`);
      }
    }
  } finally {
    await sql.end({ timeout: 5 });
  }
}
