import { z } from "zod";

export const funnelResourceSchema = z.enum(["users", "leads", "weekly"]);

export type FunnelResource = z.infer<typeof funnelResourceSchema>;

export function parseFunnelResource(
  value: string | null
): FunnelResource | null {
  const parsed = funnelResourceSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}
