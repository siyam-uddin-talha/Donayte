import { useQuery } from "@tanstack/react-query";

import { db } from "src/lib/supabase";
import { type Method } from "src/types/product";
export function useLinkItems() {
  return useQuery<
    { id: string; name: string; price: number; methods: Method[] }[]
  >({
    queryKey: ["link-options"],
    queryFn: async () => {
      const { data, error } = await db!.rpc("item_api", { action: "list" });
      if (error) throw error;
      return data.items.filter((i: { archived: boolean }) => !i.archived);
    },
  });
}
export function signLink(options: { body: object }) {
  return db!.functions.invoke("links", options);
}
