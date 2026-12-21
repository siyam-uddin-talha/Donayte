import test from "node:test";
import assert from "node:assert/strict";
import { fixture } from "./billing-fixture.mjs";
import { quote } from "../supabase/functions/_shared/quote.ts";
import { recover } from "../supabase/functions/_shared/billing.ts";

test("reject tiny final installments and preserve the 50-cent boundary", () => {
  const item = { price: 120001, minimum: 1000, methods: ["monthly", "later"] };
  const choice = { method: "monthly", monthly: 10000, down: 0, months: 0 };
  assert.throws(() => quote(item, choice), /0.50/);
  assert.throws(
    () => quote(item, { ...choice, method: "later", down: 120000 }),
    /0.50/,
  );
  assert.equal(quote({ ...item, price: 120050 }, choice).last, 50);
});

test("extra payments leave a collectible final charge without increasing the rate", async (t) => {
  const f = await fixture(t);
  const pay = (amount) =>
    f.rpc("payer_action", {
      req: {
        token: f.access,
        action: "pay",
        amount,
        attempt: crypto.randomUUID(),
      },
    });
  f.access = (await f.state()).access_token;
  await assert.rejects(pay(59999), /50 cents/);
  const extra = await pay(49999);
  await f.settle(extra.payment, 49999);
  await f.day("2027-02-28");
  const charge = await f.rpc("take_bill", { only_plan: f.id });
  assert.equal(charge.amount, 9951);
  await f.settle(charge.payment, charge.amount);
  await f.day("2027-03-31");
  const last = await f.rpc("take_bill", { only_plan: f.id });
  assert.equal(last.amount, 50);
  await f.settle(last.payment, 50);
  assert.equal((await f.state()).paid, 120000);
});

test("abandoned manual reservation requires verified terminal provider state", async (t) => {
  const f = await fixture(t);
  const pay = await f.rpc("payer_action", {
    req: {
      token: (await f.state()).access_token,
      action: "pay",
      amount: 1000,
      attempt: crypto.randomUUID(),
    },
  });
  const rpc = async (name, args) =>
    name === "stale_payments"
      ? (await f.sql("select stale_payments() as rows"))[0].rows
      : f.rpc(name, args);
  const pi = {
    id: "pi_old",
    metadata: { payment: pay.payment },
    currency: "usd",
    amount: 1000,
    application_fee_amount: 30,
    status: "processing",
    livemode: false,
  };
  let canceled = 0;
  const stripe = {
    paymentIntents: {
      retrieve: async (id, _, o) => {
        assert.equal(o.stripeAccount, "acct_test1");
        return pi;
      },
      cancel: async () => {
        canceled++;
        return { ...pi, status: "canceled" };
      },
    },
  };
  await f.sql("update payments set intent='pi_old' where id=$1", [pay.payment]);
  assert.equal(await recover(rpc, stripe), 0);
  await f.sql(
    "update payments set created_at=now()-interval '23 hours' where id=$1",
    [pay.payment],
  );
  assert.equal(await recover(rpc, stripe), 1);
  assert.equal(canceled, 0);
  await f.sql("update payments set lease_until=null where id=$1", [
    pay.payment,
  ]);
  pi.status = "requires_payment_method";
  assert.equal(await recover(rpc, stripe), 0);
  assert.equal(canceled, 1);
  assert.equal(
    (await f.sql("select state from payments where id=$1", [pay.payment]))[0]
      .state,
    "cancelled",
  );
  assert.equal((await f.state()).paid, 60000);
});

test("billing decline and duplicate cancellation schedule just one retry and report", async (t) => {
  const f = await fixture(t);
  await f.day("2027-02-28");
  const r = await f.rpc("take_bill", { only_plan: f.id });
  const send = (id, kind) =>
    f.rpc("apply_event", {
      evt: {
        id,
        kind: "payment_intent." + kind,
        account: r.account,
        payment: r.payment,
        intent: "pi_retry",
        currency: "usd",
        amount: r.amount,
        fee: r.fee,
      },
    });
  await send("evt_failed", "payment_failed");
  await send("evt_created", "created");
  assert.equal((await f.state()).failures, 0);
  await send("evt_cancel", "canceled");
  await send("evt_cancel", "canceled");
  await send("evt_late", "payment_failed");
  assert.equal((await f.state()).failures, 1);
  assert.equal((await f.state()).due, "2027-03-03");
  assert.equal(
    (await f.sql("select id from reports where payload->>'event'='failed'"))
      .length,
    1,
  );
  await assert.rejects(f.api(null, "select stale_payments()"));
});
