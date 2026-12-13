import { afterEach, describe, expect, it } from "vitest";
import { authorizeAnalyticsAgent } from "@/lib/analytics/bearer-auth";

describe("authorizeAnalyticsAgent", () => {
  const original = process.env.ANALYTICS_AGENT_KEY;

  afterEach(() => {
    if (original === undefined) {
      delete process.env.ANALYTICS_AGENT_KEY;
    } else {
      process.env.ANALYTICS_AGENT_KEY = original;
    }
  });

  it("returns false when ANALYTICS_AGENT_KEY is missing", () => {
    delete process.env.ANALYTICS_AGENT_KEY;
    const req = new Request("http://localhost/api/analytics/funnel", {
      headers: { Authorization: "Bearer secret" },
    });
    expect(authorizeAnalyticsAgent(req)).toBe(false);
  });

  it("returns false when Authorization header is missing", () => {
    process.env.ANALYTICS_AGENT_KEY = "correct-key";
    const req = new Request("http://localhost/api/analytics/funnel");
    expect(authorizeAnalyticsAgent(req)).toBe(false);
  });

  it("returns false when Bearer token does not match", () => {
    process.env.ANALYTICS_AGENT_KEY = "correct-key";
    const req = new Request("http://localhost/api/analytics/funnel", {
      headers: { Authorization: "Bearer wrong-key" },
    });
    expect(authorizeAnalyticsAgent(req)).toBe(false);
  });

  it("returns false when token length differs (no throw)", () => {
    process.env.ANALYTICS_AGENT_KEY = "short";
    const req = new Request("http://localhost/api/analytics/funnel", {
      headers: { Authorization: "Bearer much-longer-token" },
    });
    expect(authorizeAnalyticsAgent(req)).toBe(false);
  });

  it("returns true when Bearer token matches", () => {
    process.env.ANALYTICS_AGENT_KEY = "correct-key";
    const req = new Request("http://localhost/api/analytics/funnel", {
      headers: { Authorization: "Bearer correct-key" },
    });
    expect(authorizeAnalyticsAgent(req)).toBe(true);
  });

  it("accepts case-insensitive Bearer prefix", () => {
    process.env.ANALYTICS_AGENT_KEY = "correct-key";
    const req = new Request("http://localhost/api/analytics/funnel", {
      headers: { Authorization: "bearer correct-key" },
    });
    expect(authorizeAnalyticsAgent(req)).toBe(true);
  });
});
