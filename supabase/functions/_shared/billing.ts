import type Stripe from "stripe";
import type { Rpc } from "./service.ts";

export async function bill(
  rpc: Rpc,
  stripe: Stripe,
  only_plan: string | null = null,
) {
  const row = await rpc("take_bill", { only_plan });
  if (!row) return false;
  const options = { stripeAccount: row.account };
  let intent: Stripe.PaymentIntent;
  try {
    intent = await stripe.paymentIntents.create(
      {
        currency: "usd",
        amount: row.amount,
        application_fee_amount: row.fee,
        metadata: { payment: row.payment },
        customer: row.customer,
        payment_method: row.card,
        payment_method_types: ["card"],
        off_session: true,
        confirm: true,
      },
      { ...options, idempotencyKey: "bill-" + row.payment },
    );
  } catch (error) {
    const failed = (error as Stripe.errors.StripeError).payment_intent;
    if (!failed || typeof failed === "string") throw error;
    intent = failed;
  }
  // Only a terminal cancellation frees the reserved amount for another attempt.
  if (["requires_action", "requires_payment_method"].includes(intent.status)) {
    try {
      intent = await stripe.paymentIntents.cancel(
        intent.id,
        {},
        { ...options, idempotencyKey: "cancel-" + row.payment },
      );
    } catch {
      // A previous worker might have cancelled it just before losing its connection.
      intent = await stripe.paymentIntents.retrieve(intent.id, {}, options);
    }
  }
  if (intent.livemode || !["succeeded", "canceled"].includes(intent.status))
    throw Error("Awaiting settlement");
  return settle(intent, row.account, rpc);
}
export async function settle(
  pi: Stripe.PaymentIntent,
  account: string,
  rpc: Rpc,
) {
  return rpc("apply_event", {
    evt: {
      id: "sync-" + pi.id + "-" + pi.status,
      kind: "payment_intent." + pi.status,
      account,
      payment: pi.metadata.payment,
      intent: pi.id,
      amount: pi.status === "succeeded" ? pi.amount_received : pi.amount,
      fee: pi.application_fee_amount,
      currency: pi.currency,
      customer: pi.customer,
      card: pi.payment_method,
    },
  });
}

// Reconcile only existing test intents. A timeout or a processing charge
// never authorizes releasing the reservation or creating a replacement.
export async function recover(rpc: Rpc, stripe: Stripe) {
  const rows = await rpc("stale_payments", {});
  let unresolved = 0;
  for (const row of rows) {
    try {
      const options = { stripeAccount: row.account };
      let pi = await stripe.paymentIntents.retrieve(row.intent, {}, options);
      if (
        pi.livemode ||
        pi.id !== row.intent ||
        pi.metadata.payment !== row.payment ||
        pi.currency !== "usd" ||
        pi.amount !== row.amount ||
        pi.application_fee_amount !== row.fee
      )
        throw Error("Payment mismatch");
      if (
        [
          "requires_action",
          "requires_confirmation",
          "requires_payment_method",
        ].includes(pi.status)
      ) {
        pi = await stripe.paymentIntents.cancel(
          row.intent,
          { cancellation_reason: "abandoned" },
          { ...options, idempotencyKey: "expire-" + row.payment },
        );
      }
      if (
        pi.livemode ||
        pi.id !== row.intent ||
        pi.metadata.payment !== row.payment ||
        !["succeeded", "canceled"].includes(pi.status)
      )
        throw Error("Awaiting settlement");
      await settle(pi, row.account, rpc);
    } catch {
      unresolved++;
    }
  }
  return unresolved;
}
