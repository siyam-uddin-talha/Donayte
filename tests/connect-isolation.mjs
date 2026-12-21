// Explicit test-mode integration. Two $5 direct charges per run.
import test from "node:test";
import assert from "node:assert/strict";
import Stripe from "stripe";
import { database, a, b, example } from "./database.mjs";
import { checkout, receive } from "../supabase/functions/_shared/service.ts";

test("Bidirectional nonprofit isolation with the same payer email", async (t) => {
  const key = process.env.STRIPE_SECRET_KEY;
  assert.ok(key?.startsWith("sk_test_"));
  const stripe = new Stripe(key);
  const { data } = await stripe.accounts.list({ limit: 100 });
  const suffixes = process.argv.slice(2);
  assert.equal(new Set(suffixes).size, 2);
  assert.equal(suffixes.length, 2);
  const orgs = suffixes.map((suffix, i) => {
    const matches = data.filter((x) => x.id.endsWith(suffix));
    assert.equal(matches.length, 1);
    const [account] = matches;
    assert.ok(
      account.charges_enabled &&
        account.capabilities.card_payments === "active",
    );
    return {
      user: [a, b][i],
      account: account.id,
      options: { stripeAccount: account.id },
      name: account.business_profile.name,
    };
  });
  assert.notEqual(orgs[0].account, orgs[1].account);
  const { sql, api, items } = await database(t);
  const rpc = async (name, args) =>
    (await sql("select " + name + "($1) as data", [Object.values(args)[0]]))[0]
      .data;
  for (const org of orgs) {
    await sql(
      "update organizations set stripe_account=$1,name=$2 where id=$3",
      [org.account, org.name, org.user],
    );
    org.item = await items(org.user, "create", null, example);
  }
  const secret = crypto.randomUUID();
  for (const org of orgs) {
    const other = orgs.find((x) => x !== org);
    const token = crypto.randomUUID();
    const result = await checkout(
      {
        token,
        item: org.item.id,
        email: "buyer@example.test",
        name: "Test Buyer",
        method: "later",
        down: 500,
        expected: 500,
        price: 120000,
        monthly: 0,
        months: 0,
        account: other.account,
      },
      rpc,
      stripe,
    );
    assert.equal(result.account, org.account);
    const id = result.secret.split("_secret_")[0];
    const pi = await stripe.paymentIntents.confirm(
      id,
      { payment_method: "pm_card_visa" },
      org.options,
    );
    assert.equal(pi.status, "succeeded");
    assert.equal(pi.livemode, false);
    assert.equal(pi.amount_received, 500);
    assert.equal(pi.application_fee_amount, 15);
    const charge = await stripe.charges.retrieve(
      pi.latest_charge,
      {},
      org.options,
    );
    assert.equal(charge.amount_captured, 500);
    for (const request of [
      () => stripe.paymentIntents.retrieve(id, {}, other.options),
      () => stripe.charges.retrieve(charge.id, {}, other.options),
      () =>
        stripe.paymentIntents.update(
          id,
          { metadata: { isolation_test: "denied" } },
          other.options,
        ),
    ])
      await assert.rejects(
        request,
        (e) => e.code === "resource_missing" && e.statusCode === 404,
      );
    const deliver = (account) => {
      const payload = JSON.stringify({
        id: "evt_" + token,
        account,
        type: "payment_intent.succeeded",
        livemode: false,
        data: { object: pi },
      });
      return receive(
        payload,
        stripe.webhooks.generateTestHeaderString({ payload, secret }),
        secret,
        rpc,
        stripe,
      );
    };
    await assert.rejects(deliver(other.account), /Payment mismatch/);
    await deliver(org.account);
    await deliver(org.account);
    t.diagnostic(
      org.name +
        " captured 500 cents, 15-cent fee, foreign Stripe reads and update denied",
    );
  }
  for (const org of orgs) {
    const other = orgs.find((x) => x !== org);
    const rows = await api(
      org.user,
      "select p.owner,p.paid,p.email,r.amount,r.fee from plans p join payments r on p.id=r.plan",
    );
    assert.deepEqual(rows, [
      {
        owner: org.user,
        paid: 500,
        email: "buyer@example.test",
        amount: 500,
        fee: 15,
      },
    ]);
    for (const table of ["items", "plans", "payments"]) {
      assert.deepEqual(
        await api(org.user, "select * from " + table + " where owner=$1", [
          other.user,
        ]),
        [],
      );
      await assert.rejects(api(null, "select * from " + table), {
        code: "42501",
      });
    }
    for (const table of ["plans", "payments"]) {
      await assert.rejects(
        api(org.user, "delete from " + table + " where owner=$1", [other.user]),
        { code: "42501" },
      );
      await assert.rejects(
        api(org.user, "update " + table + " set owner=$1 where owner=$2", [
          org.user,
          other.user,
        ]),
        { code: "42501" },
      );
    }
    await assert.rejects(
      items(org.user, "archive", other.item.id),
      /Item unavailable/,
    );
  }
  t.diagnostic(
    "Both database roles isolated, anonymous reads blocked, wrong-account events rejected, replays counted once",
  );
});
