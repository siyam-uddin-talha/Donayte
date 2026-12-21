import test from "node:test";
import assert from "node:assert/strict";
import { fixture } from "./billing-fixture.mjs";
import { a, b } from "./database.mjs";
import { manage } from "../supabase/functions/_shared/admin.ts";
async function setup(t, ...args) {
  const f = await fixture(t, ...args);
  const rpc = async (name, args) =>
    (
      await f.sql("select manage_plan($1,$2) as data", [args.actor, args.req])
    )[0].data;
  const stripe = {
    refunds: {
      create: async (data, opt) => {
        assert.equal(data.refund_application_fee, true);
        assert.equal(opt.stripeAccount, "acct_test1");
        const [r] = await f.sql("select * from payments where intent=$1", [
          data.payment_intent,
        ]);
        return { id: "re_" + r.id, status: "succeeded", amount: r.amount };
      },
    },
  };
  const act = (action, more = {}, actor = a) =>
    manage(actor, { action, id: f.id, ...more }, rpc, stripe);
  return { ...f, act };
}
test("Test 3 refund, offline payments, full cancel and tenant boundary", async (t) => {
  const f = await setup(t);
  await f.day("2027-02-28");
  await f.run();
  assert.equal((await f.state()).paid, 70000);
  const [r] = await f.sql("select * from payments where kind='billing'");
  await assert.rejects(f.act("refund", { payment: r.id }, b));
  await f.act("refund", { payment: r.id });
  assert.equal((await f.state()).paid, 60000);
  for (const kind of ["cash", "check", "transfer"]) {
    const req = { amount: 10000, kind, attempt: crypto.randomUUID() };
    await f.act("offline", req);
    await assert.rejects(f.act("offline", req));
  }
  assert.equal((await f.state()).paid, 90000);
  assert.equal(
    (
      await f.sql(
        "select sum(fee)::int total from payments where intent is null",
      )
    )[0].total,
    0,
  );
  await f.act("all");
  const p = await f.state();
  assert.equal(p.status, "refunded");
  assert.equal(p.paid, 30000);
  assert.equal(
    (await f.sql("select * from payments where state='refunded'")).length,
    2,
  );
  await assert.rejects(
    f.rpc("payer_action", {
      req: {
        action: "pay",
        amount: 500,
        token: p.access_token,
        attempt: crypto.randomUUID(),
      },
    }),
  );
});
test("Failed last payment, pause and sponsor", async (t) => {
  const f = await setup(t, 110000, 10000, 1);
  await f.act("pause");
  await f.act("resume");
  f.mode.decline = true;
  await f.day("2027-02-28");
  await f.run();
  assert.equal((await f.state()).paid, 110000);
  await f.act("forgive");
  const p = await f.state();
  assert.equal(p.sponsored, 10000);
  assert.equal(p.paid, 110000);
  await f.day("2027-04-01");
  assert.equal(await f.run(), false);
});

test("offline cents are recorded exactly and cannot trigger an invalid card charge", async (t) => {
  const f = await setup(t);
  const record = (amount) =>
    f.act("offline", { amount, kind: "cash", attempt: crypto.randomUUID() });
  await record(59999);
  const plan = await f.state();
  assert.equal(plan.paid, 119999);
  assert.equal(plan.next_due, null);
  assert.equal(plan.status, "manual");
  await f.day("2027-03-01");
  assert.equal(await f.rpc("take_bill", { only_plan: f.id }), null);
  await record(1);
  assert.equal((await f.state()).status, "paid");
});
