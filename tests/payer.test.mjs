import assert from "node:assert/strict";
import test from "node:test";
import { fixture } from "./billing-fixture.mjs";
import { payer } from "../supabase/functions/_shared/payer.ts";
async function session(t) {
  const f = await fixture(t);
  const token = await f.rpc("checkout_link", { payment: f.token });
  const call = (action, args = {}) =>
    payer({ action, token, ...args }, f.rpc, f.stripe);
  return { ...f, call, token };
}
test("Private access, term edits, pause and resume, shorter schedule, payoff", async (t) => {
  const f = await session(t);
  await assert.rejects(f.call("view", { token: crypto.randomUUID() }));
  await assert.rejects(f.api(null, "select payer_action('{}')"));
  const p = await f.call("view");
  assert.equal(p.history.length, 1);
  assert.equal(p.paid, 60000);
  await assert.rejects(f.call("change", { unit: "months", value: 121 }));
  assert.equal(
    (await f.call("change", { unit: "months", value: 12 })).rate,
    5000,
  );
  assert.equal(
    (await f.call("change", { unit: "rate", value: 10000 })).months,
    6,
  );
  await f.call("pause");
  await f.day("2027-03-01");
  assert.equal(await f.run(), false);
  assert.equal((await f.call("resume")).next, "2027-04-01");
  const extra = async (amount) => {
    const attempt = crypto.randomUUID();
    await f.rpc("payer_action", {
      req: { action: "pay", amount, attempt, token: f.token },
    });
    await f.settle(attempt, amount);
    return f.call("view");
  };
  await assert.rejects(extra(60001));
  const shorter = await extra(20000);
  assert.equal(shorter.months, 4);
  assert.equal(shorter.rate, 10000);
  assert.equal((await extra(40000)).status, "paid");
});
test("Cancel after failure, skip retries and billing, manually pay $100 on the same link", async (t) => {
  const f = await session(t);
  await f.day("2027-02-28");
  f.mode.decline = true;
  await f.run();
  assert.equal((await f.call("cancel")).paid, 60000);
  for (const d of ["03", "07", "14", "31"]) {
    await f.day("2027-03-" + d);
    assert.equal(await f.run(), false);
  }
  const attempt = crypto.randomUUID();
  const pi = {
    id: "pi_extra",
    latest_charge: { receipt_url: "https://pay.stripe.com/receipts/fixture" },
    status: "succeeded",
    amount_received: 10000,
    metadata: { payment: attempt },
    application_fee_amount: 300,
    currency: "usd",
  };
  f.stripe.paymentIntents.create = async (data) => {
    assert.equal(data.amount, 10000);
    return pi;
  };
  f.stripe.paymentIntents.retrieve = async (id, params, options) => {
    assert.equal(id, pi.id);
    assert.deepEqual(params.expand, ["latest_charge"]);
    assert.equal(options.stripeAccount, "acct_test1");
    return pi;
  };
  await f.call("pay", { amount: 10000, attempt });
  const p = await f.call("sync", { intent: pi.id });
  assert.equal(p.receiptUrl, pi.latest_charge.receipt_url);
  pi.latest_charge = null;
  assert.equal((await f.call("sync", { intent: pi.id })).receiptUrl, null);
  pi.metadata.payment = crypto.randomUUID();
  await assert.rejects(f.call("sync", { intent: pi.id }), /Unconfirmed/);
  assert.equal(p.price - p.paid, 50000);
  assert.equal(p.status, "cancelled");
  assert.equal(p.next, null);
  await assert.rejects(f.call("resume"));
  await f.day("2027-05-01");
  assert.equal(await f.run(), false);
});
test("Verified replacement immediately retries a missed installment once", async (t) => {
  const f = await session(t);
  await f.day("2027-02-28");
  f.mode.decline = true;
  await f.run();
  const plan = (await f.state()).id;
  f.stripe.setupIntents = {
    retrieve: async (setup) => ({
      status: "succeeded",
      customer: "cus",
      payment_method: "pm_new",
      metadata: { plan: setup === "correct" ? plan : "other" },
    }),
  };
  await assert.rejects(f.call("replace", { setup: "wrong" }));
  f.mode.decline = false;
  const p = await f.call("replace", { setup: "correct" });
  assert.equal(p.paid, 70000);
  assert.equal(p.next, "2027-03-31");
  assert.equal([...f.intents.values()].at(-1).payment_method, "pm_new");
  await f.call("replace", { setup: "correct" });
  assert.equal(f.intents.size, 2);
});
