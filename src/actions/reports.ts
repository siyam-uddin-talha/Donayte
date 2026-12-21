import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { db } from "src/lib/supabase";
type ReportAction =
  | { op: "run" }
  | { op: "settings"; url: string }
  | { op: "resend"; id: string };

export function useReports(receiver: boolean) {
  const cache = useQueryClient();
  const settings = useQuery({
    queryKey: ["destination"],
    queryFn: async () => {
      const { data, error } = await db!
        .from("report_settings")
        .select("destination,secret")
        .maybeSingle();
      if (error) throw error;
      return data ?? { destination: "demo", secret: "" };
    },
  });
  const log = useQuery({
    queryKey: ["messages", receiver],
    refetchInterval: 5000,
    queryFn: async () => {
      const { data, error } = await db!
        .from(receiver ? "receipts" : "reports")
        .select("*")
        .order(receiver ? "received" : "created_at", { ascending: false });
      if (error) throw error;
      return data;
    },
  });
  const send = useMutation({
    mutationFn: async (body: ReportAction) => {
      const { error } = await db!.functions.invoke("reports", { body });
      if (error) throw error;
    },
    onSuccess: async () => {
      await cache.invalidateQueries({ queryKey: ["destination"] });
      await cache.invalidateQueries({ queryKey: ["messages"] });
    },
  });
  return { settings, log, send };
}
