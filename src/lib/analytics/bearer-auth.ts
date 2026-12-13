import { timingSafeEqual } from "node:crypto";

/**
 * Compare Authorization Bearer token to ANALYTICS_AGENT_KEY.
 * Missing env or header → false. Length mismatch fails closed without throwing.
 */
export function authorizeAnalyticsAgent(request: Request): boolean {
  const expected = process.env.ANALYTICS_AGENT_KEY?.trim();
  if (!expected) return false;

  const header = request.headers.get("authorization");
  const match = header?.match(/^Bearer\s+(.+)$/i);
  const token = match?.[1]?.trim();
  if (!token) return false;

  const a = Buffer.from(token, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}
