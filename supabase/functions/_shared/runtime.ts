import Stripe from "stripe";
import type { Rpc } from "./service.ts";
export function env(key: string) {
  const value = Deno.env.get(key);
  if (!value) throw Error("Missing environment setting");
  return value;
}
export function provider() {
  const key = env("STRIPE_SECRET_KEY");
  if (!key.startsWith("sk_test_")) throw Error("Test mode required");
  return new Stripe(key, { httpClient: Stripe.createFetchHttpClient() });
}
export class CheckoutConflict extends Error {}

export const rpc: Rpc = async (name, args) => {
  const key = env("SUPABASE_SERVICE_ROLE_KEY");
  const response = await fetch(env("SUPABASE_URL") + "/rest/v1/rpc/" + name, {
    method: "POST",
    headers: {
      apikey: key,
      Authorization: "Bearer " + key,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(args),
  });
  if (!response.ok) {
    if (name === "reserve_checkout" || name === "link_job") {
      const failure = await response.json().catch(() => null);
      if (failure?.code === "P0001" && failure.message === "Checkout already started")
        throw new CheckoutConflict();
    }
    throw Error("Database request failed");
  }
  return response.json();
};
export const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Cache-Control": "no-store",
};
export async function owner(req: Request) {
  const res = await fetch(env("SUPABASE_URL") + "/auth/v1/user", {
    headers: {
      Authorization: req.headers.get("authorization") ?? "",
      apikey: env("SUPABASE_ANON_KEY"),
    },
  });
  if (!res.ok) throw Error("Unauthorized");
  const user = await res.json();
  if (!user.id) throw Error("Unauthorized");
  return user.id as string;
}
