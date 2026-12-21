import { payer } from "../_shared/payer.ts";
import { rpc, provider } from "../_shared/runtime.ts";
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
    return Response.json(await payer(await req.json(), rpc, provider()), {
      headers,
    });
  } catch {
    return Response.json(
      { error: "Unable to update this plan." },
      { headers, status: 400 },
    );
  }
});
