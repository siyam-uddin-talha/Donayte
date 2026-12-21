import { bill, recover } from "../_shared/billing.ts";
import { env, provider, rpc } from "../_shared/runtime.ts";
Deno.serve(async (req) => {
  if (
    req.method !== "POST" ||
    req.headers.get("authorization") !== "Bearer " + env("BILLING_SECRET")
  )
    return new Response(null, { status: 403 });
  const stripe = provider();
  let processed = 0,
    pending = await recover(rpc, stripe);
  for (let i = 0; i < 10; i++) {
    try {
      if (!(await bill(rpc, stripe))) break;
      processed++;
    } catch {
      pending++;
    }
  }
  return Response.json({ processed, pending }, { status: pending ? 503 : 200 });
});
