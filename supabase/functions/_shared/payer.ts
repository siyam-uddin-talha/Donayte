import type Stripe from "stripe";
import type { Rpc } from "./service.ts";
import { bill, settle } from "./billing.ts";
type RequestData = {
  action: string;
  token: string;
  amount?: number;
  attempt?: string;
  unit?: string;
  value?: number;
  setup?: string;
  intent?: string;
};
export async function payer(input: RequestData, rpc: Rpc, stripe: Stripe) {
  const { action, token, amount, attempt, unit, value, setup, intent } = input;
  const call = (action: string, fields = {}) =>
    rpc("payer_action", { req: { token, action, ...fields } });
  if (action === "view") return call("view");
  if (action === "pay") {
    const r = await call("pay", { amount, attempt });
    const pi = await stripe.paymentIntents.create(
      {
        amount: r.amount,
        currency: "usd",
        application_fee_amount: r.fee,
        payment_method_types: ["card"],
        metadata: { payment: r.payment, plan: r.plan },
      },
      { stripeAccount: r.account, idempotencyKey: "extra-" + r.payment }
    );
    return { secret: pi.client_secret, id: pi.id };
  }
  if (action === "sync" && intent) {
    const view = await call("view");
    const pi = await stripe.paymentIntents.retrieve(
      intent,
      { expand: ["latest_charge"] },
      { stripeAccount: view.account }
    );
    if (
      pi.status !== "succeeded" ||
      pi.livemode ||
      !pi.metadata.payment ||
      (await rpc("checkout_link", { payment: pi.metadata.payment })) !== token
    )
      throw Error("Unconfirmed");
    await settle(pi, view.account, rpc);
    const charge = pi.latest_charge;
    const receiptUrl = charge && typeof charge !== "string"
      ? charge.receipt_url
      : null;
    return { ...(await call("view")), receiptUrl };
  } else if (action === "setup" || action === "replace") {
    const r = await call("setup");
    const options = { stripeAccount: r.account };
    if (action === "setup") {
      const si = await stripe.setupIntents.create(
        {
          customer: r.customer,
          usage: "off_session",
          payment_method_types: ["card"],
          metadata: { plan: r.plan },
        },
        options
      );
      return { secret: si.client_secret, id: si.id };
    }
    if (!setup) throw Error("Missing card");
    const si = await stripe.setupIntents.retrieve(setup, {}, options);
    if (
      si.status !== "succeeded" ||
      si.livemode ||
      si.metadata?.plan !== r.plan ||
      si.customer !== r.customer ||
      typeof si.payment_method !== "string"
    )
      throw Error("Invalid setup");
    const result = await call("replace", {
      card: si.payment_method,
      setup,
      customer: si.customer,
    });
    if (result.retry) await bill(rpc, stripe, r.plan);
  } else if (["pause", "resume", "cancel", "change"].includes(action))
    await call(action, { unit, value });
  else throw Error("Invalid action");
  return call("view");
}
