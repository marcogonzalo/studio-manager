import { describe, expect, it } from "vitest";
import { parseFunnelResource } from "@/lib/analytics/funnel-resources";

describe("parseFunnelResource", () => {
  it("accepts users, leads, weekly", () => {
    expect(parseFunnelResource("users")).toBe("users");
    expect(parseFunnelResource("leads")).toBe("leads");
    expect(parseFunnelResource("weekly")).toBe("weekly");
  });

  it("rejects null, empty, and unknown values", () => {
    expect(parseFunnelResource(null)).toBeNull();
    expect(parseFunnelResource("")).toBeNull();
    expect(parseFunnelResource("funnel_users")).toBeNull();
    expect(parseFunnelResource("USERS")).toBeNull();
  });
});
