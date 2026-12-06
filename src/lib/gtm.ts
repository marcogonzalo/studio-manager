/**
 * Google Tag Manager (GTM) + GA4 dataLayer helpers for marketing funnel tracking.
 * Event names and parameters follow GA4 recommended events where applicable:
 * https://developers.google.com/analytics/devguides/collection/ga4/reference/events
 * Use with GTM container; configure GA4 tags in GTM to consume these events.
 */

export const GTM_ID = process.env.NEXT_PUBLIC_GTM_ID ?? "";

export function isGtmEnabled(): boolean {
  return typeof window !== "undefined" && Boolean(GTM_ID);
}

/** Generate a unique event_id for GA4 deduplication. Same event_id = GA4 counts once. */
function generateEventId(): string {
  if (typeof window === "undefined") return "";
  if (typeof crypto !== "undefined" && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 11)}`;
}

/** GA4 recommended + custom event names for funnel and engagement */
export const GTM_EVENTS = {
  PAGE_VIEW: "page_view",
  VIEW_ITEM_LIST: "view_item_list",
  SELECT_ITEM: "select_item",
  BEGIN_CHECKOUT: "begin_checkout",
  SIGN_UP: "sign_up",
  /** When user completes registration by using the confirmation link (custom, use with sign_up) */
  SIGN_UP_CONFIRMED: "sign_up_confirmed",
  LOGIN: "login",
  /** When user completes login by using the magic link */
  LOGIN_CONFIRMED: "login_confirmed",
  CONTACT: "contact",
  /** GA4 recommended: lead generation (e.g. contact form submit) */
  GENERATE_LEAD: "generate_lead",
  /** Custom: CTA click (header, hero, etc.) */
  CTA_CLICK: "cta_click",
  /** Custom: plan selected on pricing (plan code + billing) */
  SELECT_PLAN: "select_plan",
  /** Custom: pricing page viewed */
  VIEW_PRICING: "view_pricing",
  /** Custom: scroll / section view (engagement) */
  VIEW_SECTION: "view_section",
  /** Custom: usuario accedió a la demo (entró tras magic link demo) */
  DEMO_ACCESS: "demo_access",
  /** Custom: activation funnel events (no PII) */
  PROJECT_CREATED: "project_created",
  SAMPLE_REOPENED: "sample_reopened",
  BUDGET_CREATED: "budget_created",
  SUPPLIER_CREATED: "supplier_created",
  /** Primary activation (7-day window) */
  ACTIVATION_7D: "activation_7d",
  /** Fallback activation (30-day window, separate from primary) */
  ACTIVATION_30D: "activation_30d",
} as const;

export type PlanCode = "BASE" | "PRO" | "STUDIO";
export type BillingPeriod = "monthly" | "annual";

/** DataLayer event payloads for GA4 and custom dimensions */
export interface DataLayerPageView {
  event: typeof GTM_EVENTS.PAGE_VIEW;
  page_path?: string;
  page_title?: string;
  page_location?: string;
}

export interface DataLayerViewItemList {
  event: typeof GTM_EVENTS.VIEW_ITEM_LIST;
  item_list_id?: string;
  item_list_name?: string;
  items?: Array<{
    item_id: string;
    item_name: string;
    price?: number;
    index?: number;
  }>;
}

export interface DataLayerSelectPlan {
  event: typeof GTM_EVENTS.SELECT_PLAN;
  plan_code: PlanCode;
  billing_period: BillingPeriod;
  plan_name: string;
  cta_text?: string;
}

/** GA4 recommended: begin_checkout with items array (item_id/item_name, quantity, optional price). */
export interface DataLayerBeginCheckout {
  event: typeof GTM_EVENTS.BEGIN_CHECKOUT;
  currency: string;
  items: Array<{
    item_id: string;
    item_name: string;
    quantity: number;
    price?: number;
  }>;
  value?: number;
  plan_code?: PlanCode;
  billing_period?: BillingPeriod;
}

export interface DataLayerCtaClick {
  event: typeof GTM_EVENTS.CTA_CLICK;
  cta_location: string;
  cta_text: string;
  destination_url?: string;
}

export interface DataLayerViewPricing {
  event: typeof GTM_EVENTS.VIEW_PRICING;
  page_location?: string;
}

/** GA4 recommended: contact event (e.g. form submit). Params: currency/value for key events, lead_status. */
export interface DataLayerContact {
  event: typeof GTM_EVENTS.CONTACT;
  page_location?: string;
  currency?: string;
  value?: number;
  lead_status?: string;
}

/** GA4 recommended: generate_lead. Params: currency, value (recommended for key events), lead_source. */
export interface DataLayerGenerateLead {
  event: typeof GTM_EVENTS.GENERATE_LEAD;
  page_location?: string;
  currency?: string;
  value?: number;
  lead_source?: string;
}

export interface DataLayerViewSection {
  event: typeof GTM_EVENTS.VIEW_SECTION;
  section_name: string;
  section_id?: string;
}

export interface DataLayerSignUp {
  event: typeof GTM_EVENTS.SIGN_UP;
  method?: string;
  plan_code?: PlanCode;
  billing_period?: BillingPeriod;
}

export interface DataLayerLogin {
  event: typeof GTM_EVENTS.LOGIN;
  method?: string;
}

/** Activation funnel events (no PII / resource ids) */
export interface DataLayerProjectCreated {
  event: typeof GTM_EVENTS.PROJECT_CREATED;
  is_first: boolean;
  plan_code?: PlanCode;
}

export interface DataLayerSampleReopened {
  event: typeof GTM_EVENTS.SAMPLE_REOPENED;
  plan_code?: PlanCode;
}

export interface DataLayerBudgetCreated {
  event: typeof GTM_EVENTS.BUDGET_CREATED;
  source?: "manual" | "catalog";
  origin?: "form" | "repeat" | "space_add" | "duplicate";
}

export interface DataLayerSupplierCreated {
  event: typeof GTM_EVENTS.SUPPLIER_CREATED;
  plan_code?: PlanCode;
}

export interface DataLayerActivation7d {
  event: typeof GTM_EVENTS.ACTIVATION_7D;
  activation_window_days: 7;
  first_project_path: "created" | "sample_reopened";
  trigger: "budget" | "supplier";
  days_since_signup: number;
  plan_code?: PlanCode;
}

export interface DataLayerActivation30d {
  event: typeof GTM_EVENTS.ACTIVATION_30D;
  activation_window_days: 30;
}

export type DataLayerEvent =
  | DataLayerPageView
  | DataLayerViewItemList
  | DataLayerSelectPlan
  | DataLayerBeginCheckout
  | DataLayerCtaClick
  | DataLayerViewPricing
  | DataLayerContact
  | DataLayerGenerateLead
  | DataLayerViewSection
  | DataLayerSignUp
  | DataLayerLogin
  | DataLayerProjectCreated
  | DataLayerSampleReopened
  | DataLayerBudgetCreated
  | DataLayerSupplierCreated
  | DataLayerActivation7d
  | DataLayerActivation30d
  | { event: string; [key: string]: unknown };

declare global {
  interface Window {
    dataLayer: DataLayerEvent[];
  }
}

/** Push an event to the GTM dataLayer. Safe to call in SSR (no-op). Adds event_id for GA4 deduplication when not provided. */
export function pushToDataLayer(event: DataLayerEvent): void {
  if (typeof window === "undefined") return;
  window.dataLayer = window.dataLayer ?? [];
  const payload = event as Record<string, unknown>;
  const withEventId =
    payload.event_id !== undefined
      ? event
      : { ...payload, event_id: generateEventId() };
  window.dataLayer.push(withEventId as DataLayerEvent);
}

/** Push page_view (path, title, location). Call on client when route changes. */
export function pushPageView(params: {
  path: string;
  title?: string;
  location?: string;
}): void {
  const location =
    params.location ??
    (typeof window !== "undefined" ? window.location.href : undefined);
  pushToDataLayer({
    event: GTM_EVENTS.PAGE_VIEW,
    page_path: params.path,
    page_title: params.title ?? undefined,
    page_location: location,
  });
}

/** Push select_plan (custom) + begin_checkout (GA4) when user clicks a plan CTA on pricing. */
export function pushSelectPlan(params: {
  plan_code: PlanCode;
  billing_period: BillingPeriod;
  plan_name: string;
  cta_text?: string;
  value?: number;
}): void {
  pushToDataLayer({
    event: GTM_EVENTS.SELECT_PLAN,
    ...params,
  });
  const items = [
    {
      item_id: params.plan_code,
      item_name: params.plan_name,
      quantity: 1,
      ...(params.value != null && { price: params.value }),
    },
  ];
  pushToDataLayer({
    event: GTM_EVENTS.BEGIN_CHECKOUT,
    currency: "EUR",
    items,
    ...(params.value != null && { value: params.value }),
    plan_code: params.plan_code,
    billing_period: params.billing_period,
  });
}

/** Push CTA click for header/hero CTAs. */
export function pushCtaClick(params: {
  cta_location: string;
  cta_text: string;
  destination_url?: string;
}): void {
  pushToDataLayer({
    event: GTM_EVENTS.CTA_CLICK,
    ...params,
  });
}

/** Push view_pricing when pricing page is viewed. */
export function pushViewPricing(): void {
  pushToDataLayer({
    event: GTM_EVENTS.VIEW_PRICING,
    page_location:
      typeof window !== "undefined" ? window.location.href : undefined,
  });
}

/** Push contact + generate_lead (GA4 recommended) when contact form is submitted successfully. */
export function pushContact(params?: {
  lead_source?: string;
  lead_status?: string;
  value?: number;
  currency?: string;
}): void {
  const location =
    typeof window !== "undefined" ? window.location.href : undefined;
  const currency = params?.currency ?? "EUR";
  const value = params?.value ?? 0;
  pushToDataLayer({
    event: GTM_EVENTS.CONTACT,
    page_location: location,
    currency,
    value,
    lead_status: params?.lead_status ?? "Form submitted",
  });
  pushToDataLayer({
    event: GTM_EVENTS.GENERATE_LEAD,
    page_location: location,
    currency,
    value,
    lead_source: params?.lead_source ?? "contact_form",
  });
}

/**
 * Push sign_up (email-sent funnel step). Prefer {@link pushSignUpConfirmed} for
 * conversion — forms no longer call this on submit.
 */
export function pushSignUp(params?: {
  method?: string;
  plan_code?: PlanCode;
  billing_period?: BillingPeriod;
}): void {
  pushToDataLayer({
    event: GTM_EVENTS.SIGN_UP,
    method: params?.method ?? "magic_link",
    ...(params?.plan_code && { plan_code: params.plan_code }),
    ...(params?.billing_period && { billing_period: params.billing_period }),
  });
}

/**
 * Push login (email-sent funnel step). Prefer {@link pushLoginConfirmed} for
 * conversion — forms no longer call this on submit.
 */
export function pushLogin(params?: { method?: string }): void {
  pushToDataLayer({
    event: GTM_EVENTS.LOGIN,
    method: params?.method ?? "magic_link",
  });
}

/** Push when user completes registration by using the confirmation link (account effective in DB). */
export function pushSignUpConfirmed(params?: {
  method?: string;
  plan_code?: PlanCode;
  billing_period?: BillingPeriod;
}): void {
  const method = params?.method ?? "magic_link";
  const location =
    typeof window !== "undefined" ? window.location.href : undefined;
  // Only sign_up_confirmed — do not also push sign_up (avoids double-count if GTM maps sign_up → GA4).
  pushToDataLayer({
    event: GTM_EVENTS.SIGN_UP_CONFIRMED,
    method,
    page_location: location,
    ...(params?.plan_code && { plan_code: params.plan_code }),
    ...(params?.billing_period && { billing_period: params.billing_period }),
  });
}

/** Push when user completes login by using the magic link. */
export function pushLoginConfirmed(): void {
  pushToDataLayer({
    event: GTM_EVENTS.LOGIN_CONFIRMED,
    method: "magic_link",
    page_location:
      typeof window !== "undefined" ? window.location.href : undefined,
  });
}

/** Push generate_lead when user successfully submits the demo request form (solicitud de enlace). */
export function pushDemoRequest(): void {
  const location =
    typeof window !== "undefined" ? window.location.href : undefined;
  pushToDataLayer({
    event: GTM_EVENTS.GENERATE_LEAD,
    page_location: location,
    lead_source: "demo_request",
  });
}

/** Push when user completes demo access (landed on auth/complete with ?demo=1 and session set). */
export function pushDemoAccess(): void {
  pushToDataLayer({
    event: GTM_EVENTS.DEMO_ACCESS,
    page_location:
      typeof window !== "undefined" ? window.location.href : undefined,
  });
}

/**
 * Activation funnel helpers (no PII / resource ids).
 * Check consent before pushing — load from consent module to avoid circular import.
 */

function hasAnalyticsConsent(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const stored = localStorage.getItem("veta_cookie_consent");
    if (!stored) return false;
    const parsed = JSON.parse(stored) as { analytics?: boolean };
    return Boolean(parsed.analytics);
  } catch {
    return false;
  }
}

/** Push project_created when user creates their first or subsequent project. No project_id. */
export function pushProjectCreated(params: {
  is_first: boolean;
  plan_code?: PlanCode;
}): void {
  if (!hasAnalyticsConsent()) return;
  pushToDataLayer({
    event: GTM_EVENTS.PROJECT_CREATED,
    is_first: params.is_first,
    ...(params.plan_code && { plan_code: params.plan_code }),
  });
}

/** Push sample_reopened when user reopens the sample project to active. No project_id. */
export function pushSampleReopened(params?: { plan_code?: PlanCode }): void {
  if (!hasAnalyticsConsent()) return;
  pushToDataLayer({
    event: GTM_EVENTS.SAMPLE_REOPENED,
    ...(params?.plan_code && { plan_code: params.plan_code }),
  });
}

/** Push budget_created when user adds a budget line or catalog item. No project_id. */
export function pushBudgetCreated(params?: {
  source?: "manual" | "catalog";
  origin?: "form" | "repeat" | "space_add" | "duplicate";
}): void {
  if (!hasAnalyticsConsent()) return;
  pushToDataLayer({
    event: GTM_EVENTS.BUDGET_CREATED,
    ...(params?.source && { source: params.source }),
    ...(params?.origin && { origin: params.origin }),
  });
}

/** Push supplier_created when user creates a supplier. No supplier_id. */
export function pushSupplierCreated(params?: { plan_code?: PlanCode }): void {
  if (!hasAnalyticsConsent()) return;
  pushToDataLayer({
    event: GTM_EVENTS.SUPPLIER_CREATED,
    ...(params?.plan_code && { plan_code: params.plan_code }),
  });
}

/**
 * Push activation_7d once when primary criterion is met:
 * project_created (or sample_reopened) + budget_created/supplier_created, both within 7 days of signup.
 * No user_id, no resource ids.
 */
export function pushActivation7d(params: {
  first_project_path: "created" | "sample_reopened";
  trigger: "budget" | "supplier";
  days_since_signup: number;
  plan_code?: PlanCode;
}): void {
  if (!hasAnalyticsConsent()) return;
  pushToDataLayer({
    event: GTM_EVENTS.ACTIVATION_7D,
    activation_window_days: 7,
    first_project_path: params.first_project_path,
    trigger: params.trigger,
    days_since_signup: params.days_since_signup,
    ...(params.plan_code && { plan_code: params.plan_code }),
  });
}

/**
 * Push activation_30d (fallback) once when secondary criterion is met:
 * 2+ sessions + 1+ project_updated within 30 days. Separate from primary.
 */
export function pushActivation30d(): void {
  if (!hasAnalyticsConsent()) return;
  pushToDataLayer({
    event: GTM_EVENTS.ACTIVATION_30D,
    activation_window_days: 30,
  });
}
