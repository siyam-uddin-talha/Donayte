import { checkout } from "../supabase/functions/_shared/service.ts";
const connect = process.argv.includes("--connect");
import { chromium } from "playwright-core";
import { createServer } from "vite";
import { database, a, example } from "./database.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import Stripe from "stripe";

test(
  connect
    ? "Connect direct charge and 3% fee"
    : "Platform Stripe Elements and 50 concurrent PostgreSQL reservations",
  async (t) => {
    const key = process.env.STRIPE_SECRET_KEY;
    assert.ok(key?.startsWith("sk_test_"));
    const stripe = new Stripe(key);
    const { sql, items } = await database(t);
    let account;
    if (connect) {
      const { data } = await stripe.accounts.list({ limit: 100 });
      const suffix = process.env.TEST_ACCOUNT_SUFFIX;
      const matches = suffix ? data.filter((x) => x.id.endsWith(suffix)) : data;
      assert.equal(
        matches.length,
        1,
        "Select one account with TEST_ACCOUNT_SUFFIX",
      );
      const [org] = matches;
      t.diagnostic(
        JSON.stringify({
          accounts: data.length,
          charges: org?.charges_enabled,
          cards: org?.capabilities.card_payments,
        }),
      );
      assert.ok(
        org?.charges_enabled && org.capabilities.card_payments === "active",
      );
      account = org.id;
      await sql("update organizations set stripe_account=$1 where id=$2", [
        account,
        a,
      ]);
    }
    const item = await items(a, "create", null, {
      ...example,
      price: 10000,
      methods: ["full"],
    });
    const [{ id }] = connect
      ? [{}]
      : await sql(
          "insert into plans(owner,item,email,payer,price,method,installment,installments_left) values($1,$2,'payer@example.test','Test Buyer',10000,'full',0,0) returning id",
          [a, item.id],
        );
    const server = await createServer({
      server: { host: "127.0.0.1", port: 5198 },
      define: {
        "import.meta.env.VITE_SUPABASE_URL": JSON.stringify(
          "https://test.invalid",
        ),
        "import.meta.env.VITE_SUPABASE_ANON_KEY": JSON.stringify("fixture"),
      },
    });
    await server.listen();
    t.after(() => server.close());
    const browser = await chromium.launch({ channel: "chrome" });
    t.after(() => browser.close());
    const page = await browser.newPage();
    page.setDefaultTimeout(20000);
    let winner;
    await page.route("https://test.invalid/**", async (route) => {
      if (route.request().url().endsWith("public_item")) {
        return route.fulfill({
          json: {
            account,
            name: item.name,
            price: item.price,
            minimum: item.minimum,
            methods: item.methods,
            organization: "Good Table Soup Kitchen",
          },
        });
      }
      if (!route.request().url().endsWith("functions/v1/checkout"))
        return route.abort();
      if (connect) {
        const rpc = async (name, args) =>
          (
            await sql("select " + name + "($1) as data", [
              Object.values(args)[0],
            ])
          )[0].data;
        const result = await checkout(
          route.request().postDataJSON(),
          rpc,
          stripe,
        );
        winner = { intent: { id: result.secret.split("_secret_")[0] } };
        return route.fulfill({ json: result });
      }
      const attempts = await Promise.all(
        Array.from({ length: 50 }, async () => {
          const payment = crypto.randomUUID();
          const [{ amount }] = await sql(
            "select reserve_balance($1,$2,10000) as amount",
            [id, payment],
          );
          if (!amount) return null;
          const intent = await stripe.paymentIntents.create(
            {
              amount,
              currency: "usd",
              payment_method_types: ["card"],
              metadata: { payment, trial: id },
            },
            { idempotencyKey: payment },
          );
          return { payment, intent };
        }),
      );
      const accepted = attempts.filter(Boolean);
      assert.equal(accepted.length, 1);
      winner = accepted[0];
      await route.fulfill({ json: { secret: winner.intent.client_secret } });
    });
    await page.goto(server.resolvedUrls.local[0] + "pay/" + item.id);
    await page.getByLabel("Full name").fill("Test Buyer");
    await page.getByLabel("Email address").fill("payer@example.test");
    const frame = page
      .frameLocator('iframe[name^="__privateStripeFrame"]')
      .first();
    await frame.locator("input[name=cardnumber]").waitFor();
    t.diagnostic(
      await frame
        .locator("input")
        .evaluateAll((xs) => xs.map((x) => x.name).join(",")),
    );
    for (const [field, value] of Object.entries({
      cardnumber: "4242424242424242",
      "exp-date": "1234",
      cvc: "123",
    })) {
      await frame
        .locator('input[name="' + field + '"]')
        .pressSequentially(value, { delay: 45 });
    }
    const postal = frame.locator(
      'input[autocomplete="postal-code"], input[name="postal"]',
    );
    if (await postal.isVisible()) await postal.pressSequentially("10001");
    await page.getByRole("button", { name: /Pay \$100/ }).click();
    await page.getByText("Payment received").waitFor();
    const charges = await stripe.charges.list(
      {
        payment_intent: winner.intent.id,
      },
      connect ? { stripeAccount: account } : {},
    );
    const paid = charges.data.filter((c) => c.paid && !c.livemode);
    assert.equal(paid.length, 1);
    assert.equal(paid[0].amount_captured, 10000);
    if (connect) {
      assert.equal(paid[0].application_fee_amount, 300);
      for (let n = 0; n < 12; n++) {
        const fees = await stripe.applicationFees.list({ charge: paid[0].id });
        if (fees.data.length) {
          const [fee] = fees.data;
          assert.equal(fee.account, account);
          assert.equal(fee.amount, 300);
          assert.equal(fee.livemode, false);
          t.diagnostic(
            "Verified $100 test capture and $3 platform application fee",
          );
          return;
        }
        await new Promise((resolve) => setTimeout(resolve, 1000));
      }
      assert.fail("Fee pending");
    }
    // Platform payments have no application fee. Reconcile separately from Connect.
    const [result] = await sql(
      `with settled as (
 update payments set state='paid',intent=$1 where id=$2 and state='pending' and amount=$3 returning plan,amount)
 update plans set paid=paid+settled.amount from settled where plans.id=settled.plan returning plans.paid`,
      [winner.intent.id, winner.payment, paid[0].amount_captured],
    );
    assert.equal(result.paid, 10000);
    t.diagnostic(
      "50 attempts, one Stripe test charge, $100 captured and $100 recorded",
    );
  },
);
