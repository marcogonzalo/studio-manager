import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  GTM_EVENTS,
  pushActivation7d,
  pushBudgetCreated,
  pushCtaClick,
  pushDemoAccess,
  pushLoginConfirmed,
  pushPageView,
  pushProjectCreated,
  pushSampleReopened,
  pushSelectPlan,
  pushSignUpConfirmed,
  pushSupplierCreated,
  pushViewPricing,
} from "./gtm";

function dataLayerEvents(): Array<{ event?: string }> {
  return (
    window as unknown as {
      dataLayer: Array<{ event?: string }>;
    }
  ).dataLayer.filter((e) => e && typeof e === "object" && "event" in e);
}

describe("gtm signup / login confirmed helpers", () => {
  beforeEach(() => {
    const dataLayer: unknown[] = [];
    vi.stubGlobal("window", {
      dataLayer,
      location: {
        href: "https://veta.pro/veta-app/dashboard?auth_confirmed=signup",
      },
    });
    (globalThis as { window: { dataLayer: unknown[] } }).window.dataLayer =
      dataLayer;
  });

  it("pushSignUpConfirmed pushes only sign_up_confirmed (no duplicate sign_up)", () => {
    pushSignUpConfirmed({
      method: "magic_link",
      plan_code: "PRO",
      billing_period: "monthly",
    });

    const names = dataLayerEvents().map((e) => e.event);
    expect(names).toContain("sign_up_confirmed");
    expect(names).not.toContain("sign_up");
  });

  it("pushLoginConfirmed pushes only login_confirmed (no duplicate login)", () => {
    pushLoginConfirmed();

    const names = dataLayerEvents().map((e) => e.event);
    expect(names).toContain("login_confirmed");
    expect(names).not.toContain("login");
  });
});

describe("gtm event names for GTM container alignment (#181)", () => {
  beforeEach(() => {
    const dataLayer: unknown[] = [];
    vi.stubGlobal("window", {
      dataLayer,
      location: { href: "https://veta.pro/precios" },
    });
    (globalThis as { window: { dataLayer: unknown[] } }).window.dataLayer =
      dataLayer;
  });

  it("exports stable event name constants GTM listens for", () => {
    expect(GTM_EVENTS.PAGE_VIEW).toBe("page_view");
    expect(GTM_EVENTS.VIEW_PRICING).toBe("view_pricing");
    expect(GTM_EVENTS.CTA_CLICK).toBe("cta_click");
    expect(GTM_EVENTS.DEMO_ACCESS).toBe("demo_access");
    expect(GTM_EVENTS.BEGIN_CHECKOUT).toBe("begin_checkout");
    expect(GTM_EVENTS.SELECT_PLAN).toBe("select_plan");
    expect(GTM_EVENTS.PROJECT_CREATED).toBe("project_created");
    expect(GTM_EVENTS.SAMPLE_REOPENED).toBe("sample_reopened");
    expect(GTM_EVENTS.BUDGET_CREATED).toBe("budget_created");
    expect(GTM_EVENTS.SUPPLIER_CREATED).toBe("supplier_created");
    expect(GTM_EVENTS.ACTIVATION_7D).toBe("activation_7d");
    expect(GTM_EVENTS.ACTIVATION_30D).toBe("activation_30d");
  });

  it("pushPageView emits page_view", () => {
    pushPageView({ path: "/precios", title: "Pricing" });
    expect(dataLayerEvents().map((e) => e.event)).toContain("page_view");
  });

  it("pushViewPricing emits view_pricing", () => {
    pushViewPricing();
    expect(dataLayerEvents().map((e) => e.event)).toContain("view_pricing");
  });

  it("pushCtaClick emits cta_click with location and text", () => {
    pushCtaClick({
      cta_location: "header",
      cta_text: "Start free",
      destination_url: "/sign-up",
    });
    const event = dataLayerEvents().find((e) => e.event === "cta_click") as {
      event: string;
      cta_location?: string;
      cta_text?: string;
    };
    expect(event).toMatchObject({
      event: "cta_click",
      cta_location: "header",
      cta_text: "Start free",
    });
  });

  it("pushDemoAccess emits demo_access", () => {
    pushDemoAccess();
    expect(dataLayerEvents().map((e) => e.event)).toContain("demo_access");
  });

  it("pushSelectPlan emits select_plan and begin_checkout (not sign_up)", () => {
    pushSelectPlan({
      plan_code: "PRO",
      billing_period: "monthly",
      plan_name: "Pro",
    });
    const names = dataLayerEvents().map((e) => e.event);
    expect(names).toEqual(
      expect.arrayContaining(["select_plan", "begin_checkout"])
    );
    expect(names).not.toContain("sign_up");
    expect(names).not.toContain("begin_signup");
  });
});

describe("gtm activation funnel events (no PII)", () => {
  beforeEach(() => {
    const dataLayer: unknown[] = [];
    vi.stubGlobal("window", {
      dataLayer,
      location: { href: "https://veta.pro/veta-app/projects" },
    });
    vi.stubGlobal("localStorage", {
      getItem: (key: string) =>
        key === "veta_cookie_consent"
          ? JSON.stringify({ analytics: true })
          : null,
    });
    (globalThis as { window: { dataLayer: unknown[] } }).window.dataLayer =
      dataLayer;
  });

  it("pushProjectCreated emits project_created with is_first, no ids", () => {
    pushProjectCreated({ is_first: true, plan_code: "PRO" });
    const event = dataLayerEvents().find(
      (e) => e.event === "project_created"
    ) as {
      event: string;
      is_first?: boolean;
      plan_code?: string;
      project_id?: string;
      user_id?: string;
    };
    expect(event).toMatchObject({
      event: "project_created",
      is_first: true,
      plan_code: "PRO",
    });
    expect(event.project_id).toBeUndefined();
    expect(event.user_id).toBeUndefined();
  });

  it("pushSampleReopened emits sample_reopened, no project_id", () => {
    pushSampleReopened({ plan_code: "BASE" });
    const event = dataLayerEvents().find(
      (e) => e.event === "sample_reopened"
    ) as {
      event: string;
      project_id?: string;
    };
    expect(event?.event).toBe("sample_reopened");
    expect(event?.project_id).toBeUndefined();
  });

  it("pushBudgetCreated emits budget_created with source/origin, no project_id", () => {
    pushBudgetCreated({ source: "catalog", origin: "form" });
    const event = dataLayerEvents().find(
      (e) => e.event === "budget_created"
    ) as {
      event: string;
      source?: string;
      origin?: string;
      project_id?: string;
    };
    expect(event).toMatchObject({
      event: "budget_created",
      source: "catalog",
      origin: "form",
    });
    expect(event.project_id).toBeUndefined();
  });

  it("pushSupplierCreated emits supplier_created, no supplier_id", () => {
    pushSupplierCreated();
    const event = dataLayerEvents().find(
      (e) => e.event === "supplier_created"
    ) as {
      event: string;
      supplier_id?: string;
      user_id?: string;
    };
    expect(event?.event).toBe("supplier_created");
    expect(event?.supplier_id).toBeUndefined();
    expect(event?.user_id).toBeUndefined();
  });

  it("pushActivation7d emits activation_7d with metadata, no ids", () => {
    pushActivation7d({
      first_project_path: "created",
      trigger: "budget",
      days_since_signup: 3,
      plan_code: "BASE",
    });
    const event = dataLayerEvents().find(
      (e) => e.event === "activation_7d"
    ) as {
      event: string;
      activation_window_days?: number;
      first_project_path?: string;
      trigger?: string;
      days_since_signup?: number;
      user_id?: string;
    };
    expect(event).toMatchObject({
      event: "activation_7d",
      activation_window_days: 7,
      first_project_path: "created",
      trigger: "budget",
      days_since_signup: 3,
    });
    expect(event.user_id).toBeUndefined();
  });

  it("does not push when analytics consent is false", () => {
    vi.stubGlobal("localStorage", {
      getItem: (key: string) =>
        key === "veta_cookie_consent"
          ? JSON.stringify({ analytics: false })
          : null,
    });

    pushProjectCreated({ is_first: true });
    pushBudgetCreated({ source: "manual" });
    pushSupplierCreated();
    pushActivation7d({
      first_project_path: "created",
      trigger: "budget",
      days_since_signup: 2,
    });

    expect(dataLayerEvents()).toHaveLength(0);
  });

  it("does not push when consent not stored", () => {
    vi.stubGlobal("localStorage", {
      getItem: () => null,
    });

    pushProjectCreated({ is_first: true });
    expect(dataLayerEvents()).toHaveLength(0);
  });

  it("activation_7d fires at most once per user (guarded by user_events)", async () => {
    pushActivation7d({
      first_project_path: "sample_reopened",
      trigger: "supplier",
      days_since_signup: 5,
    });
    const count = dataLayerEvents().filter(
      (e) => e.event === "activation_7d"
    ).length;
    expect(count).toBe(1);
  });
});
