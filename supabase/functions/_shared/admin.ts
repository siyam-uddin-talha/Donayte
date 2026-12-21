import type Stripe from "stripe";
import type { Rpc } from "./service.ts";
export async function manage(
  actor: string,
  req: Record<string, unknown>,
  rpc: Rpc,
  stripe: Stripe
) {
  if (
    ![
      "pause",
      "resume",
      "cancel",
      "change",
      "offline",
      "forgive",
      "refund",
      "all",
    ].includes(String(req.action))
  )
    throw Error("Invalid action");
  const rows = await rpc("manage_plan", { actor, req });
  if (!Array.isArray(rows)) return rows;
  for (const row of rows) {
    const refund = await stripe.refunds.create(
      { payment_intent: row.intent, refund_application_fee: true },
      { stripeAccount: row.account, idempotencyKey: "refund-" + row.payment }
    );
    if (refund.status !== "succeeded" || refund.amount !== row.amount)
      throw Error("Refund pending");
    await rpc("manage_plan", {
      actor,
      req: {
        action: "finish",
        id: req.id,
        payment: row.payment,
        refund: refund.id,
      },
    });
  }
  return {};
}
