import { checkout } from "../_shared/service.ts";
import { CheckoutConflict, rpc, provider } from "../_shared/runtime.ts";
const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Cache-Control": "no-store",
};
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers });
  if (req.method !== "POST")
    return new Response(null, { status: 405, headers });
  try {
    return Response.json(await checkout(await req.json(), rpc, provider()), {
      headers,
    });
  } catch (error) {
    if (error instanceof CheckoutConflict)
      return Response.json(
        { error: "checkout_conflict" },
        { headers, status: 409 }
      );
    return Response.json(
      { error: "Unable to prepare this payment." },
      { headers, status: 400 }
    );
  }
});
