import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/lib/analytics/funnel-db", () => ({
  AnalyticsConfigError: class AnalyticsConfigError extends Error {
    constructor(message: string) {
      super(message);
      this.name = "AnalyticsConfigError";
    }
  },
  queryFunnelResource: vi.fn(),
}));

vi.mock("@/lib/rate-limit", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/rate-limit")>();
  return {
    ...actual,
    checkRateLimit: vi.fn(() => ({
      allowed: true,
      remaining: 29,
      resetAt: Date.now() + 60_000,
    })),
    getClientIp: vi.fn(() => "127.0.0.1"),
  };
});

vi.mock("@/lib/utils", () => ({
  reportError: vi.fn(),
}));

import { GET } from "@/app/api/analytics/funnel/route";
import {
  AnalyticsConfigError,
  queryFunnelResource,
} from "@/lib/analytics/funnel-db";
import { checkRateLimit } from "@/lib/rate-limit";

describe("GET /api/analytics/funnel", () => {
  const originalKey = process.env.ANALYTICS_AGENT_KEY;

  beforeEach(() => {
    process.env.ANALYTICS_AGENT_KEY = "test-agent-key";
    vi.mocked(checkRateLimit).mockReturnValue({
      allowed: true,
      remaining: 29,
      resetAt: Date.now() + 60_000,
    });
    vi.mocked(queryFunnelResource).mockResolvedValue([{ n: 1 }]);
  });

  afterEach(() => {
    if (originalKey === undefined) {
      delete process.env.ANALYTICS_AGENT_KEY;
    } else {
      process.env.ANALYTICS_AGENT_KEY = originalKey;
    }
    vi.clearAllMocks();
  });

  function req(url: string, headers?: HeadersInit) {
    return new NextRequest(url, { headers });
  }

  it("returns 401 without Bearer token", async () => {
    const res = await GET(
      req("http://localhost/api/analytics/funnel?resource=users")
    );
    expect(res.status).toBe(401);
    expect(queryFunnelResource).not.toHaveBeenCalled();
  });

  it("returns 401 with wrong Bearer token", async () => {
    const res = await GET(
      req("http://localhost/api/analytics/funnel?resource=users", {
        Authorization: "Bearer wrong",
      })
    );
    expect(res.status).toBe(401);
  });

  it("returns 400 when resource is missing or invalid", async () => {
    const missing = await GET(
      req("http://localhost/api/analytics/funnel", {
        Authorization: "Bearer test-agent-key",
      })
    );
    expect(missing.status).toBe(400);

    const bad = await GET(
      req("http://localhost/api/analytics/funnel?resource=funnel_users", {
        Authorization: "Bearer test-agent-key",
      })
    );
    expect(bad.status).toBe(400);
    expect(queryFunnelResource).not.toHaveBeenCalled();
  });

  it("returns 429 when rate limited", async () => {
    vi.mocked(checkRateLimit).mockReturnValue({
      allowed: false,
      remaining: 0,
      resetAt: Date.now() + 30_000,
    });
    const res = await GET(
      req("http://localhost/api/analytics/funnel?resource=weekly", {
        Authorization: "Bearer test-agent-key",
      })
    );
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBeTruthy();
    expect(queryFunnelResource).not.toHaveBeenCalled();
  });

  it("returns rows for resource=users", async () => {
    const rows = [{ pseudo_id: "a", stuck_on: null }];
    vi.mocked(queryFunnelResource).mockResolvedValue(rows);

    const res = await GET(
      req("http://localhost/api/analytics/funnel?resource=users", {
        Authorization: "Bearer test-agent-key",
      })
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ resource: "users", rows });
    expect(queryFunnelResource).toHaveBeenCalledWith("users");
  });

  it("returns rows for resource=leads and weekly", async () => {
    for (const resource of ["leads", "weekly"] as const) {
      vi.mocked(queryFunnelResource).mockResolvedValue([{ ok: resource }]);
      const res = await GET(
        req(`http://localhost/api/analytics/funnel?resource=${resource}`, {
          Authorization: "Bearer test-agent-key",
        })
      );
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({
        resource,
        rows: [{ ok: resource }],
      });
    }
  });

  it("returns 503 when database URL is not configured", async () => {
    vi.mocked(queryFunnelResource).mockRejectedValue(
      new AnalyticsConfigError("ANALYTICS_DATABASE_URL is not configured")
    );
    const res = await GET(
      req("http://localhost/api/analytics/funnel?resource=users", {
        Authorization: "Bearer test-agent-key",
      })
    );
    expect(res.status).toBe(503);
  });

  it("returns 500 on unexpected query errors", async () => {
    vi.mocked(queryFunnelResource).mockRejectedValue(new Error("db down"));
    const res = await GET(
      req("http://localhost/api/analytics/funnel?resource=users", {
        Authorization: "Bearer test-agent-key",
      })
    );
    expect(res.status).toBe(500);
  });
});
