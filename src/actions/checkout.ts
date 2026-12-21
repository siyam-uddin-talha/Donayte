import { useQuery } from "@tanstack/react-query";

import { db } from "src/lib/supabase";
import { type Product } from "src/types/product";
export function useCheckout(id: string | undefined, prefill: string) {
  const signed = useQuery({
    queryKey: ["link", id, prefill],
    enabled: !!prefill,
    gcTime: 0,
    queryFn: async () => {
      const result = await db!.functions.invoke("links", {
        body: { item: id, token: prefill },
      });
      if (result.error) throw result.error;
      return result.data;
    },
  });
  const result = useQuery<Product>({
    queryKey: ["checkout", id],
    refetchOnWindowFocus: false,
    queryFn: async () => {
      if (!db) throw Error("Checkout unavailable");
      const { data, error } = await db.rpc("public_item", { target: id });
      if (error || !data) throw Error("Item unavailable");
      return data;
    },
  });
  return { signed, result };
}
export function startCheckout(options: { body: object }) {
  return db!.functions.invoke("checkout", options);
}
export function syncPayment(options: { body: object }) {
  return db!.functions.invoke("payer", options);
}

export function useOwnsItem(
  id: string | undefined,
  user: string | null | undefined
) {
  return (
    useQuery({
      queryKey: ["owns-item", user, id],
      enabled: Boolean(user && id),
      queryFn: async () => {
        const { data, error } = await db!
          .from("items")
          .select("id")
          .eq("id", id!)
          .eq("owner", user!)
          .maybeSingle();
        return !error && data?.id === id;
      },
    }).data === true
  );
}
