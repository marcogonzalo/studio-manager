"use server";

import { checkAndPushActivation7d } from "@/lib/activation-tracker";
import { createClient } from "@/lib/supabase/server";

/**
 * Server action: check if user has met 7-day activation criteria
 * and push activation_7d if so.
 * Call from client components after budget_created or supplier_created.
 */
export async function checkActivation7d(): Promise<boolean> {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user?.id || !user.created_at) {
      return false;
    }

    return await checkAndPushActivation7d({
      userId: user.id,
      signupAt: new Date(user.created_at),
    });
  } catch {
    return false;
  }
}
