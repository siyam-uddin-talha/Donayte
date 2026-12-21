import { useQuery } from "@tanstack/react-query";

import { db } from "src/lib/supabase";
import { type Plan } from "src/types/plan";
export function usePlans() {
  return useQuery<Plan[]>({
    queryKey: ["plans"],
    queryFn: async () => {
      const { data, error } = await db!
        .from("plans")
        .select("*,items(name),payments(*)")
        .neq("status", "draft")
        .order("payer");
      if (error) throw error;
      return data;
    },
  });
}
export function adjustPlan(options: { body: object }) {
  return db!.functions.invoke("admin", options);
}
