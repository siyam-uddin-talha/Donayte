import { database, a, example } from "./database.mjs";
import { checkout } from "../supabase/functions/_shared/service.ts";
import { settle } from "../supabase/functions/_shared/billing.ts";
import { manage } from "../supabase/functions/_shared/admin.ts";
import test from "node:test";
import assert from "node:assert/strict";
import Stripe from "stripe";
test("New $5 trial charge refunds the 15 cent fee", async (t) => {
  const key = process.env.STRIPE_SECRET_KEY;
  assert.ok(key.startsWith("sk_test_"));
  const stripe = new Stripe(key);
  const accounts = (await stripe.accounts.list()).data.filter((x) =>
    x.id.endsWith(process.argv[2]),
  );
  assert.equal(accounts.length, 1);
  const stripeAccount = accounts[0].id;
  const { items, sql } = await database(t);
  await sql("update organizations set stripe_account=$1 where id=$2", [
    stripeAccount,
    a,
  ]);
  const { id: item } = await items(a, "create", null, example);
  const rpc = async (name, args) =>
    (
      await sql(
        "select " +
          name +
          "(" +
          Object.keys(args)
            .map((_, i) => "$" + (i + 1))
            .join(",") +
          ") as data",
        Object.values(args),
      )
    )[0].data;
  const payment = crypto.randomUUID();
  const result = await checkout(
    {
      name: "Example",
      email: "refund@example.test",
      token: payment,
      item,
      method: "later",
      down: 500,
      expected: 500,
      months: 0,
      monthly: 0,
      price: 120000,
    },
    rpc,
    stripe,
  );
  const pi = await stripe.paymentIntents.confirm(
    result.secret.split("_secret_")[0],
    { payment_method: "pm_card_visa" },
    { stripeAccount },
  );
  await settle(pi, stripeAccount, rpc);
  const [{ id }] = await sql("select id from plans");
  await manage(a, { id, action: "refund", payment }, rpc, stripe);
  for (let n = 0; n < 12; n++) {
    const [fee] = (
      await stripe.applicationFees.list({ charge: pi.latest_charge })
    ).data;
    if (fee?.amount_refunded === 15) return;
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  assert.fail("Fee not verified");
});
