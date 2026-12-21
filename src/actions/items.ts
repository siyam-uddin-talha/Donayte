import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { db } from "src/lib/supabase";
import { type Edit, type Item } from "src/types/item";
async function request(action: string, target?: string, fields?: object) {
  const { data, error } = await db!.rpc("item_api", { action, target, fields });
  if (error) throw new Error(error.message);
  return data;
}
export function useItems(edit: Edit | undefined, onSaved: () => void) {
  const cache = useQueryClient();
  const query = useQuery<{ organization: string; items: Item[] }>({
    queryKey: ["items"],
    queryFn: () => request("list"),
  });
  const save = useMutation({
    mutationFn: (fields: object) =>
      request(edit!.action, edit?.item?.id, fields),
    onSuccess: async () => {
      await cache.invalidateQueries({ queryKey: ["items"] });
      onSaved();
    },
  });
  return { query, save };
}
