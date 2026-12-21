import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";

import { db } from "src/lib/supabase";
export function useSession() {
  const [id, set] = useState<string | null | undefined>(db ? undefined : null);
  const cache = useQueryClient();
  useEffect(() => {
    const sub = db?.auth.onAuthStateChange((event, s) => {
      if (event === "SIGNED_OUT") cache.clear();
      set(s?.user.id ?? null);
    });
    return () => sub?.data.subscription.unsubscribe();
  }, [cache]);
  return id;
}
