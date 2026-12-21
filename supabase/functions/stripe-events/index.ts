import { receive } from "../_shared/service.ts";
import { env, rpc, provider } from "../_shared/runtime.ts";
Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response(null, { status: 405 });
  try {
    await receive(
      await req.text(),
      req.headers.get("stripe-signature") ?? "",
      env("STRIPE_WEBHOOK_SECRET"),
      rpc,
      provider(),
    );
    return new Response("Received");
  } catch {
    return new Response("Unable to verify or record payment", { status: 400 });
  }
});
