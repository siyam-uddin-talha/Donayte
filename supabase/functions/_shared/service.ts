import { resolveLink } from "./links.ts";
import Stripe from "stripe";
import { quote, type Choice, type Terms } from "./quote.ts";
export type Rpc = (name: string, args: Record<string, unknown>) => Promise<any>;
type Input = Choice & {
  prefill?: string;
  name: string;
  email: string;
  item: string;
  token: string;
  expected: number;
  price: number;
};
export async function checkout(body: Input, rpc: Rpc, stripe: Stripe) {
  const { name, email, item, token, method, monthly, months, down } = body;
  if (
    !name?.trim() ||
    name.length > 100 ||
    email.length > 254 ||
    !/^\S+@\S+\.\S+$/.test(email) ||
    !/^([a-f0-9-]{36})$/.test(token)
  )
    throw Error("Invalid checkout");
  const snapshot: Terms = await rpc("public_item", { target: item });
  const schedule = quote(snapshot, { method, monthly, months, down });
  if (body.expected !== schedule.today || body.price !== snapshot.price)
    throw Error("Price changed");
  const link = body.prefill ? await resolveLink(item, body.prefill, rpc) : null;
  if (link?.access) throw Error("Already started");
  const r = await rpc(link ? "link_job" : "reserve_checkout", {
    req: {
      ...(link ? { op: "reserve", id: link.id } : {}),
      name: name.trim(),
      email: email.trim(),
      item,
      token,
      method,
      snapshot,
      ...schedule,
    },
  });
  const options = { stripeAccount: r.account };
  const customer = r.scheduled
    ? await stripe.customers.create(
        { email: r.email },
        { ...options, idempotencyKey: "customer-" + r.id }
      )
    : null;
  const intent = await stripe.paymentIntents.create(
    {
      amount: r.amount,
      application_fee_amount: r.fee,
      currency: "usd",
      payment_method_types: ["card"],
      receipt_email: r.email,
      metadata: { payment: r.id },
      ...(customer
        ? { customer: customer.id, setup_future_usage: "off_session" as const }
        : {}),
    },
    { ...options, idempotencyKey: "payment-" + r.id }
  );
  if (intent.livemode || !intent.client_secret)
    throw Error("Test payment unavailable");
  return {
    account: r.account,
    secret: intent.client_secret,
    link: await rpc("checkout_link", { payment: r.id }),
  };
}
export async function receive(
  raw: string,
  signature: string,
  secret: string,
  rpc: Rpc,
  stripe: Stripe
) {
  const event = await stripe.webhooks.constructEventAsync(
    raw,
    signature,
    secret,
    300,
    Stripe.createSubtleCryptoProvider()
  );
  if (event.livemode || !event.account)
    throw Error("Expected connected test account");
  if (
    event.type !== "payment_intent.created" &&
    event.type !== "payment_intent.succeeded" &&
    event.type !== "payment_intent.payment_failed" &&
    event.type !== "payment_intent.canceled"
  )
    return;
  const pi = event.data.object;
  if (!pi.metadata.payment) return;
  await rpc("apply_event", {
    evt: {
      id: event.id,
      kind: event.type,
      account: event.account,
      payment: pi.metadata.payment,
      intent: pi.id,
      amount:
        event.type === "payment_intent.succeeded"
          ? pi.amount_received
          : pi.amount,
      fee: pi.application_fee_amount,
      currency: pi.currency,
      customer: pi.customer,
      card: pi.payment_method,
    },
  });
}
