import test from "node:test";
import assert from "node:assert/strict";
import Stripe from "stripe";
import { database, a, b, example } from "./database.mjs";
import { quote } from "../supabase/functions/_shared/quote.ts";
import { checkout, receive } from "../supabase/functions/_shared/service.ts";
const choice = { method: "full", down: 0, months: 0, monthly: 0 };
test("four methods, rounding and validation", () => {
  const calc = (c) => quote(example, { ...choice, ...c });
  assert.equal(calc({}).today, 120000);
  assert.deepEqual(calc({ method: "split", down: 10000, monthly: 5000 }), {
    today: 10000,
    left: 110000,
    count: 22,
    rate: 5000,
    last: 5000,
    remaining: 22,
  });
  assert.equal(calc({ method: "monthly", months: 12 }).today, 10000);
  assert.equal(calc({ method: "later", down: 10000 }).left, 110000);
  assert.deepEqual(calc({ method: "monthly", months: 7 }), {
    today: 17143,
    left: 102857,
    rate: 17143,
    count: 7,
    last: 17142,
    remaining: 6,
  });
  for (const c of [
    { method: "later", down: 499 },
    { method: "monthly", monthly: 999 },
    { method: "monthly", months: 121 },
    { method: "monthly", months: 1 },
    { method: "split", down: 119999, months: 2 },
    { method: "invalid" },
  ])
    assert.throws(() => calc(c));
  assert.throws(() => quote({ ...example, methods: ["later"] }, choice));
});
test("PostgreSQL, signed events, simulated Connect transport and 50 concurrent attempts", async (t) => {
  const { sql, api, items } = await database(t);
  const item = (await items(a, "create", null, example)).id;
  const rpc = async (name, args) =>
    (await sql("select " + name + "($1) as data", [Object.values(args)[0]]))[0]
      .data;
  const stripe = new Stripe("fixture");
  const intents = new Map();
  stripe.paymentIntents.create = async (data, options) => {
    assert.equal(options.stripeAccount, "acct_test1");
    intents.set(options.idempotencyKey, data);
    return { client_secret: "fixture", livemode: false };
  };
  const token = crypto.randomUUID();
  const input = {
    ...choice,
    method: "later",
    down: 110000,
    item,
    token,
    email: "payer@example.test",
    name: "Example",
    price: 120000,
    expected: 110000,
  };
  await assert.rejects(checkout({ ...input, expected: 1 }, rpc, stripe));
  await Promise.all([
    checkout(input, rpc, stripe),
    checkout(input, rpc, stripe),
  ]);
  assert.equal(intents.size, 1);
  assert.equal([...intents.values()][0].application_fee_amount, 3300);
  await assert.rejects(
    checkout({ ...input, token: crypto.randomUUID() }, rpc, stripe),
  );
  const event = {
    id: "evt_1",
    account: "acct_test1",
    type: "payment_intent.succeeded",
    livemode: false,
    data: {
      object: {
        id: "pi_1",
        metadata: { payment: token },
        currency: "usd",
        amount: 110000,
        amount_received: 110000,
        application_fee_amount: 3300,
      },
    },
  };
  const secret = crypto.randomUUID();
  const send = (e) => {
    const payload = JSON.stringify(e);
    return receive(
      payload,
      stripe.webhooks.generateTestHeaderString({ payload, secret }),
      secret,
      rpc,
      stripe,
    );
  };
  await assert.rejects(
    receive(JSON.stringify(event), "bad", secret, rpc, stripe),
  );
  await send({...event,id:"evt_bind",type:"payment_intent.created"});
  assert.equal((await sql("select intent from payments"))[0].intent,"pi_1");
  const decline={...event,id:"evt_decline",type:"payment_intent.payment_failed"};
  await Promise.all([send(decline),send(decline)]);
  assert.equal((await sql("select state from payments"))[0].state,"pending");
  assert.equal((await sql("select paid from plans"))[0].paid,0);
  await Promise.all(Array.from({ length: 10 }, () => send(event)));
  await send({ ...event, id: "evt_2", type: "payment_intent.payment_failed" });
  await send({ ...event, id: "evt_3" });
  assert.equal((await sql("select id from reports where payload->>'event'='failed'")).length,1);
  for (const user of [b, null]) {
    for (const table of ["payments", "plans"]) {
      if (user)
        assert.equal((await api(user, "select * from " + table)).length, 0);
      else await assert.rejects(api(user, "select * from " + table));
      await assert.rejects(api(user, "delete from " + table));
    }
    await assert.rejects(api(user, "select apply_event('{}')"));
  }
  await assert.rejects(
    items(a, "edit", item, { ...example, price: 130000 }),
    /repriced/,
  );
  await items(a, "archive", item);
  const [plan] = await api(a, "select * from plans");
  assert.equal(plan.price, 120000);
  assert.equal(plan.paid, 110000);
  const amounts = await Promise.all(
    Array.from({ length: 50 }, async () => {
      const id = crypto.randomUUID();
      const [{ due }] = await sql(
        "select reserve_balance($1,$2,10000) as due",
        [plan.id, id],
      );
      if (due)
        await rpc("apply_event", {
          evt: {
            id,
            account: "acct_test1",
            payment: id,
            intent: "pi_" + id,
            amount: due,
            currency: "usd",
            fee: 300,
            kind: "payment_intent.succeeded",
          },
        });
      return due;
    }),
  );
  assert.equal(
    amounts.reduce((a, b) => a + b, 0),
    10000,
  );
  assert.equal((await sql("select paid from plans"))[0].paid, 120000);
  assert.equal(
    (
      await sql(
        "select sum(amount)::int as paid from payments where state='paid'",
      )
    )[0].paid,
    120000,
  );
});
test("Monthly customer and card setup, amount and account checks, draft cancellation", async (t) => {
  const { sql, items } = await database(t);
  const item = (await items(a, "create", null, example)).id;
  const rpc = async (name, args) =>
    (await sql("select " + name + "($1) as data", [Object.values(args)[0]]))[0]
      .data;
  const stripe = new Stripe("fixture");
  stripe.customers.create = async () => ({ id: "cus_test" });
  stripe.paymentIntents.create = async (data) => {
    assert.equal(data.customer, "cus_test");
    assert.equal(data.setup_future_usage, "off_session");
    assert.equal(data.application_fee_amount, 514);
    return { client_secret: "fixture", livemode: false };
  };
  const token = crypto.randomUUID();
  await checkout(
    {
      ...choice,
      item,
      token,
      email: "test@example.test",
      name: "Test",
      method: "monthly",
      months: 7,
      price: 120000,
      expected: 17143,
    },
    rpc,
    stripe,
  );
  const evt = {
    id: "evt_cancel",
    intent: "pi_cancel",
    kind: "payment_intent.canceled",
    amount: 17143,
    fee: 514,
    currency: "usd",
    payment: token,
    account: "acct_test1",
  };
  await assert.rejects(
    rpc("apply_event", { evt: { ...evt, account: "acct_test2" } }),
  );
  await assert.rejects(rpc("apply_event", { evt: { ...evt, amount: 1 } }));
  await assert.rejects(items(a, "delete", item));
  await rpc("apply_event", { evt });
  await items(a, "delete", item);
});

test("paid $400 plan blocks another four-month checkout before Stripe", async (t) => {
  const { sql, items } = await database(t);
  const item = (await items(a, "create", null, { ...example, price: 40000 }))
    .id;
  await sql(
    "insert into plans(owner,item,email,payer,price,paid,method,installment,installments_left,status) values($1,$2,'buyer@example.test','Buyer',40000,40000,'monthly',10000,0,'paid')",
    [a, item],
  );
  const rpc = async (name, args) =>
    (await sql("select " + name + "($1) as data", [Object.values(args)[0]]))[0]
      .data;
  const input = {
    ...choice,
    method: "monthly",
    months: 4,
    item,
    name: "Buyer",
    email: "BUYER@example.test",
    token: crypto.randomUUID(),
    price: 40000,
    expected: 10000,
  };
  await assert.rejects(checkout(input, rpc, {}), {
    code: "P0001",
    message: "Checkout already started",
  });
  assert.deepEqual(await sql("select paid,status from plans"), [
    { paid: 40000, status: "paid" },
  ]);
  assert.deepEqual(await sql("select id from payments"), []);
});
