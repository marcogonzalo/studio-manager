/**
 * Activation 7d tracker: checks when primary activation criteria are met
 * and pushes activation_7d to dataLayer once per user.
 * Primary: project_created (or sample_reopened) + budget_created/supplier_created
 * within 7 days of signup.
 */

import { createClient } from "@/lib/supabase/server";
import { pushActivation7d } from "@/lib/gtm";
import { trackEvent } from "@/lib/track-event";

interface ActivationCheckParams {
  userId: string;
  signupAt: Date;
  planCode?: "BASE" | "PRO" | "STUDIO";
}

/**
 * Check if user has met 7-day activation criteria and push activation_7d if so.
 * Call after budget_created or supplier_created events.
 * Returns true if activation event was pushed, false otherwise.
 */
export async function checkAndPushActivation7d(
  params: ActivationCheckParams
): Promise<boolean> {
  try {
    const supabase = await createClient();
    const sevenDaysLater = new Date(params.signupAt);
    sevenDaysLater.setDate(sevenDaysLater.getDate() + 7);

    const { data: events, error } = await supabase
      .from("user_events")
      .select("event, created_at")
      .eq("user_id", params.userId)
      .in("event", [
        "project_created",
        "sample_reopened",
        "budget_created",
        "supplier_created",
        "activation_7d",
      ])
      .gte("created_at", params.signupAt.toISOString())
      .lte("created_at", sevenDaysLater.toISOString())
      .order("created_at", { ascending: true });

    if (error || !events) return false;

    const hasActivation7d = events.some((e) => e.event === "activation_7d");
    if (hasActivation7d) return false;

    const hasProject =
      events.some((e) => e.event === "project_created") ||
      events.some((e) => e.event === "sample_reopened");
    const hasBudget = events.some((e) => e.event === "budget_created");
    const hasSupplier = events.some((e) => e.event === "supplier_created");

    if (!hasProject || (!hasBudget && !hasSupplier)) {
      return false;
    }

    const firstProjectPath = events.find(
      (e) => e.event === "project_created" || e.event === "sample_reopened"
    );
    const trigger = hasBudget ? "budget" : "supplier";
    const daysSinceSignup = Math.floor(
      (Date.now() - params.signupAt.getTime()) / (1000 * 60 * 60 * 24)
    );

    await trackEvent(
      "activation_7d",
      {
        first_project_path:
          firstProjectPath?.event === "sample_reopened"
            ? "sample_reopened"
            : "created",
        trigger,
        days_since_signup: daysSinceSignup,
      },
      { userId: params.userId }
    );

    if (typeof window !== "undefined") {
      pushActivation7d({
        first_project_path:
          firstProjectPath?.event === "sample_reopened"
            ? "sample_reopened"
            : "created",
        trigger,
        days_since_signup: daysSinceSignup,
        plan_code: params.planCode,
      });
    }

    return true;
  } catch {
    return false;
  }
}
