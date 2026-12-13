import { afterEach, describe, expect, it, vi } from "vitest";

const end = vi.fn(async () => undefined);
const sqlMock = Object.assign(
  vi.fn(async (): Promise<Record<string, unknown>[]> => [{ ok: true }]),
  {
    end,
  }
);

vi.mock("postgres", () => ({
  default: vi.fn(() => sqlMock),
}));

import postgres from "postgres";
import {
  AnalyticsConfigError,
  queryFunnelResource,
} from "@/lib/analytics/funnel-db";

describe("queryFunnelResource", () => {
  const originalUrl = process.env.ANALYTICS_DATABASE_URL;

  afterEach(() => {
    if (originalUrl === undefined) {
      delete process.env.ANALYTICS_DATABASE_URL;
    } else {
      process.env.ANALYTICS_DATABASE_URL = originalUrl;
    }
    vi.clearAllMocks();
  });

  it("throws AnalyticsConfigError when URL is missing", async () => {
    delete process.env.ANALYTICS_DATABASE_URL;
    await expect(queryFunnelResource("users")).rejects.toBeInstanceOf(
      AnalyticsConfigError
    );
    expect(postgres).not.toHaveBeenCalled();
  });

  it("opens a short-lived client with prepare:false and ends it", async () => {
    process.env.ANALYTICS_DATABASE_URL =
      "postgresql://analytics_user:x@localhost:5432/postgres";
    sqlMock.mockResolvedValueOnce([{ pseudo_id: "1" }]);

    const rows = await queryFunnelResource("users");
    expect(rows).toEqual([{ pseudo_id: "1" }]);
    expect(postgres).toHaveBeenCalledWith(
      process.env.ANALYTICS_DATABASE_URL,
      expect.objectContaining({ max: 1, prepare: false, ssl: "require" })
    );
    expect(end).toHaveBeenCalled();
  });
});
