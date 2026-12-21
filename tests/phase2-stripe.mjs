import { chromium } from "playwright-core";
import { createServer } from "vite";
import test from "node:test";
import assert from "node:assert/strict";
import Stripe from "stripe";
import { database, a, example } from "./database.mjs";
import { checkout } from "../supabase/functions/_shared/service.ts";
import { payer } from "../supabase/functions/_shared/payer.ts";
import { bill } from "../supabase/functions/_shared/billing.ts";
test("Phase 2 connected checkout, monthly billing, payer controls and manual payments", async (t) => {
  const key = process.env.STRIPE_SECRET_KEY;
  assert.ok(key?.startsWith("sk_test_"));
  const stripe = new Stripe(key);
  const accounts = (await stripe.accounts.list()).data.filter((x) =>
    x.id.endsWith(process.argv[2]),
  );
  assert.equal(accounts.length, 1);
  const { sql, items } = await database(t);
  await sql("update organizations set stripe_account=$1 where id=$2", [
    accounts[0].id,
    a,
  ]);
  await sql("update billing_clock set today='2027-01-01'");
  const item = await items(a, "create", null, {
    ...example,
    price: 5000,
    minimum: 500,
  });
  const rpc = async (name, args) =>
    (await sql("select " + name + "($1) as data", [Object.values(args)[0]]))[0]
      .data;
  const server = await createServer({
    server: { host: "127.0.0.1", port: 5197, hmr: false, watch: null },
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
  page.setDefaultTimeout(14000);
  await page.route("https://test.invalid/**", async (route) => {
    const path = route.request().url().split("/").pop();
    const input = route.request().postDataJSON();
    try {
      const json =
        path === "public_item"
          ? await rpc(path, input)
          : await (path === "checkout" ? checkout : payer)(input, rpc, stripe);
      await route.fulfill({ json });
    } catch (e) {
      t.diagnostic(path + " " + (e.code || e.name));
      await route.fulfill({ status: 400, json: { error: true } });
    }
  });
  const click = (name) =>
    page.getByRole("button", { name, exact: true }).click();
  const wait = (text) =>
    page.getByText(text, { exact: true }).first().waitFor();
  const card = async () => {
    const frame = page.frameLocator(".StripeElement iframe").first();
    for (const [name, value] of Object.entries({
      cardnumber: "4242424242424242",
      "exp-date": "1234",
      cvc: "123",
    })) {
      await frame
        .locator('input[name="' + name + '"]')
        .pressSequentially(value, { delay: 40 });
    }
    const postal = frame.locator(
      'input[autocomplete="postal-code"], input[name="postal"]',
    );
    if (await postal.isVisible()) await postal.pressSequentially("10001");
  };
  await page.goto(server.resolvedUrls.local[0] + "pay/" + item.id);
  await page.getByText("Monthly only").click();
  await page.getByLabel("Months").fill("5");
  await page.getByLabel("Full name").fill("Test Buyer");
  await page.getByLabel("Email address").fill("payer@example.test");
  await page.getByLabel(/authorize/).check();
  await card();
  await click("Pay $10.00");
  const receipt = page.getByRole("link", { name: "View Stripe receipt" });
  await receipt.waitFor();
  assert.equal(
    new URL(await receipt.getAttribute("href")).origin,
    "https://pay.stripe.com",
  );
  assert.equal(await receipt.getAttribute("target"), "_blank");
  await page.getByText("Open my plan").click();
  await wait("$40.00");
  for (const width of [320, 375, 768, 1280]) {
    await page.setViewportSize({ width, height: 700 });
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
  }
  await sql("update billing_clock set today='2027-02-01'");
  await Promise.all([bill(rpc, stripe), bill(rpc, stripe)]);
  await page.reload();
  await wait("$30.00");
  t.diagnostic("Exactly one scheduled charge after two concurrent jobs");
  await click("Pause");
  await click("Confirm pause");
  await wait("paused");
  await click("Resume");
  await click("Confirm resume");
  await wait("active");
  await click("Change schedule");
  await page.getByLabel("Amount (USD)").fill("5");
  await click("Confirm change schedule");
  await wait("6");
  await click("Change card");
  await card();
  await click("Save card");
  await wait("Change card");
  await click("Pay extra");
  await page.getByLabel("Amount (USD)").fill("5");
  await card();
  await click("Pay $5.00");
  await wait("$25.00");
  await click("Cancel plan");
  await click("Confirm cancel plan");
  await wait("cancelled");
  await sql("update billing_clock set today='2027-04-01'");
  assert.equal(await bill(rpc, stripe), false);
  await click("Pay off balance");
  await card();
  await click("Pay $25.00");
  await wait("$0.00");
  assert.deepEqual(await sql("select status,paid from plans"), [
    { status: "paid", paid: 5000 },
  ]);
  assert.equal(
    (await sql("select * from payments where state='paid'")).length,
    4,
  );
});
