import {
  createLink,
  resolveLink,
} from "../supabase/functions/_shared/links.ts";
import { chromium } from "playwright-core";
import { deliver, verify } from "../supabase/functions/_shared/reports.ts";
import { createServer } from "vite";
import { database, a, b, example } from "./database.mjs";
import assert from "node:assert/strict";
import test from "node:test";
test("Browser through Supabase client with local auth and PostgreSQL RPC adapter", async (t) => {
  const { items, api, sql } = await database(t);
  const server = await createServer({
    server: { host: "127.0.0.1", port: 5199 },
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
  const page = await browser.newPage({
    permissions: ["clipboard-read", "clipboard-write"],
  });
  page.setDefaultTimeout(7000);
  page.on("pageerror", (err) => console.error(err));
  await page.route("https://test.invalid/**", async (route) => {
    const req = route.request(),
      url = req.url();
    try {
      if (url.endsWith("/functions/v1/reports")) {
        const { op, id } = req.postDataJSON();
        const job = async (req) =>
          (await sql("select report_job($1) result", [req]))[0].result;
        if (op === "resend") await job({ op, id, actor: a });
        const receiver = async (_, { body, headers }) => {
          const secret = await job({ op: "secret", actor: a });
          if (!(await verify(secret, body, headers["x-donayte-signature"])))
            return new Response(null, { status: 403 });
          await job({ op: "receive", actor: a, payload: JSON.parse(body) });
          return new Response(null, { status: 204 });
        };
        const rpc = (_, { req }) => job(req);
        while (await deliver(rpc, a, "https://test.invalid", [], receiver)) {}
        return route.fulfill({ json: { ok: true } });
      }
      for (const table of ["reports", "receipts", "report_settings"]) {
        if (url.includes("/rest/v1/" + table)) {
          const rows = await api(a, "select * from " + table);
          return route.fulfill({
            json: table === "report_settings" ? rows[0] : rows,
          });
        }
      }
      if (url.includes("/auth/"))
        return await route.fulfill({
          json: {
            access_token: "fixture",
            refresh_token: "fixture",
            token_type: "bearer",
            expires_in: 3600,
            user: { id: a, email: "owner@example.test" },
          },
        });
      if (url.includes("/rest/v1/items?")) {
        const params = new URL(url).searchParams;
        const rows = await api(
          req.headers().authorization === "Bearer fixture" ? a : null,
          "select id from items where id=$1 and owner=$2",
          [params.get("id").slice(3), params.get("owner").slice(3)],
        );
        return route.fulfill({ json: rows });
      }
      if (url.includes("/rest/v1/plans"))
        return route.fulfill({
          json: await api(
            a,
            `select p.*,json_build_object('name',i.name) items,(select json_agg(r) from payments r where plan=p.id) payments from plans p join items i on i.id=p.item`,
          ),
        });
      if (url.endsWith("/admin"))
        return route.fulfill({
          json: (
            await sql("select manage_plan($1,$2) as data", [
              a,
              req.postDataJSON(),
            ])
          )[0].data,
        });
      if (url.endsWith("/links")) {
        const { item, details, token } = req.postDataJSON();
        const rpc = async (name, args) =>
          (await sql("select link_job($1) as result", [args.req]))[0].result;
        return route.fulfill({
          json: token
            ? await resolveLink(item, token, rpc)
            : await createLink(a, item, details, rpc),
        });
      }
      const { action, target, fields } = req.postDataJSON();
      const json = url.endsWith("public_item")
        ? (await api(null, "select public_item($1) as data", [target]))[0].data
        : await items(
            req.headers().authorization === "Bearer fixture" ? a : null,
            action,
            target,
            fields,
          );
      await route.fulfill({ json });
    } catch (e) {
      await route.fulfill({ status: 400, json: { message: e.message } });
    }
  });
  const click = (name) =>
    page.getByRole("button", { name, exact: true }).last().click();
  const fill = (label, s) => page.getByLabel(label).fill(s);
  await page.goto(server.resolvedUrls.local[0]);
  const responsive = async () => {
    for (const width of [320, 375, 430, 768, 1024, 1280]) {
      await page.setViewportSize({ width, height: width < 400 ? 600 : 800 });
      await page.evaluate(() => document.fonts.ready);
      const copy = page.getByRole("button", { name: "Copy link", exact: true });
      const edit = page.getByRole("button", { name: "Edit item" });
      if ((await edit.count()) === 1 && (await copy.count()) === 1) {
        const left = await copy.boundingBox();
        const right = await edit.boundingBox();
        assert.equal(left.y, right.y);
        assert.ok(left.x + left.width <= right.x);
      }
      assert.ok(
        await page.evaluate(() =>
          [
            document.documentElement,
            ...document.querySelectorAll("[role=dialog]"),
          ].every((el) => el.scrollWidth <= el.clientWidth),
        ),
        "Overflow at " + width + "px",
      );
    }
  };
  await click("Sign in");
  await page.getByText("Enter your password.").waitFor();
  await responsive();
  await fill("Email", "owner@example.test");
  await fill("Password", "fixture");
  const holdOnce = async (pattern) => {
    const { promise, resolve } = Promise.withResolvers();
    await page.route(
      pattern,
      async (route) => {
        await promise;
        await route.fallback();
      },
      { times: 1 },
    );
    return resolve;
  };
  const releaseSignIn = await holdOnce("**/auth/v1/token**");
  const releaseItems = await holdOnce("**/rest/v1/rpc/item_api");
  await click("Sign in");
  const submitting = page.locator('button[aria-busy="true"]');
  await submitting.locator('[data-slot="spinner"]').waitFor();
  assert.ok(await submitting.isDisabled());
  releaseSignIn();
  const loading = page.getByRole("status", { name: "Loading items" });
  await loading.waitFor();
  assert.equal(
    await loading.evaluate((el) => getComputedStyle(el).animationName),
    "spin",
  );
  await page.emulateMedia({ reducedMotion: "reduce" });
  assert.equal(
    await loading.evaluate((el) => getComputedStyle(el).animationName),
    "none",
  );
  await page.emulateMedia({ reducedMotion: "no-preference" });
  releaseItems();
  await loading.waitFor({ state: "detached" });
  await click("New item");
  await click("Save item");
  await page.getByText("Enter a name.").waitFor();
  await responsive();
  await page.setViewportSize({ width: 320, height: 568 });
  await fill("Item name", example.name);
  await fill("Price (USD)", "1200");
  await fill("Monthly minimum", "10");
  await click("Save item");
  await page.getByRole("heading", { name: example.name }).waitFor();
  await responsive();
  await click("Copy link");
  await page.getByText(/Link copied/).waitFor();
  const url = await page.evaluate(() => navigator.clipboard.readText());
  assert.match(url, /pay\//);
  assert.equal(
    await page.getByRole("link", { name: "Preview" }).getAttribute("href"),
    url,
  );
  const other = await items(b, "create", null, example);
  const checked = page.waitForResponse((r) =>
    r.url().includes("/rest/v1/items?"),
  );
  await page.goto(new URL("/pay/" + other.id, url).href);
  assert.deepEqual(await (await checked).json(), []);
  await page.getByText("Choose how to pay").waitFor();
  const badge = page.getByText("Admin view", { exact: true });
  assert.equal(await badge.count(), 0);
  await page.goto(url);
  await badge.waitFor();
  await page.getByText("Choose how to pay").waitFor();
  assert.ok(
    await page.evaluate(
      () =>
        document.querySelector("h1").getBoundingClientRect().right <
        document.querySelector("h2").getBoundingClientRect().left,
    ),
  );
  const theme = await page.evaluate(async () => {
    await document.fonts.ready;
    const style = (selector) =>
      getComputedStyle(document.querySelector(selector));
    return {
      white: style("body").backgroundColor,
      blue: style("header .badge").color,
      font: ["body", "h1", "input", "button", ".tabular-nums"].every(
        (selector) => style(selector).fontFamily.includes("Plus Jakarta Sans"),
      ),
      loaded: [...document.fonts].some(
        (face) =>
          face.family.includes("Plus Jakarta Sans") && face.status === "loaded",
      ),
    };
  });
  assert.deepEqual(theme, {
    white: "rgb(255, 255, 255)",
    blue: "rgb(37, 99, 235)",
    font: true,
    loaded: true,
  });
  await page.getByText("Part now, rest monthly").click();
  await fill("Pay today", "100");
  await fill("Monthly (USD)", "50");
  assert.equal(await page.getByLabel("Months").inputValue(), "22");
  await page
    .getByText("$1,100.00", { exact: true })
    .first()
    .waitFor({ state: "attached" });
  await page.getByText("Monthly only").click();
  await fill("Months", "12");
  assert.equal(await page.getByLabel("Monthly (USD)").inputValue(), "100.00");
  await page
    .getByText("12 × $100.00. Starts today.", { exact: true })
    .waitFor();
  await fill("Months", "7");
  await page.getByText(/171.42/).waitFor();
  await responsive();
  await page.locator("form").evaluate((f) => f.requestSubmit());
  await page
    .getByText("Authorize the scheduled payments to continue.")
    .waitFor();
  await page.getByText("Enter a valid email address.").waitFor();
  await page.setViewportSize({ width: 375, height: 790 });
  await page.evaluate(() => document.fonts.ready);
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await page.getByText("Part now, rest later").click();
  await page.getByText(/No automatic/).waitFor();
  await page.keyboard.press("Tab");
  assert.ok(
    await page.evaluate(() => document.activeElement.matches(":focus-visible")),
  );
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  assert.ok(
    await page
      .getByText("Left to pay")
      .last()
      .evaluate((el) => el.getBoundingClientRect().top >= 0),
  );
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(server.resolvedUrls.local[0]);
  await click("Edit item");
  await fill("Item name", "Workshop");
  await click("Save item");
  await page.getByRole("heading", { name: "Workshop" }).waitFor();
  await click("Duplicate item");
  await fill("Price (USD)", "1300");
  await click("Save item");
  await page.getByText("$1,300.00").waitFor();
  await click("Delete item");
  await click("Delete item");
  await page.getByText("$1,200.00").waitFor({ state: "hidden" });
  await click("Archive item");
  await click("Archive item");
  await page.getByText("Create your first item").waitFor();

  const item = await items(a, "create", null, example);
  const [{ id }] = await sql(
    "insert into plans(owner,item,email,payer,price,method,installment,installments_left,paid,status) values($1,$2,'demo@example.test','Demo Buyer',120000,'split',10000,6,60000,'active') returning id",
    [a, item.id],
  );
  await sql(
    "insert into payments(id,plan,owner,amount,state) values(gen_random_uuid(),$1,$2,60000,'paid')",
    [id, a],
  );
  await page.getByRole("link", { name: "Plans", exact: true }).click();
  await page.getByText("Demo Buyer").waitFor();
  await responsive();
  await page.getByText("Demo Buyer").click();
  await click("Copy payer link");
  await page.getByText("Private link copied").waitFor();
  await responsive();
  await page.route(
    "**/functions/v1/admin",
    (route) => route.fulfill({ status: 404, json: { code: "NOT_FOUND" } }),
    { times: 1 },
  );
  await click("Refund all and cancel");
  await click("Confirm");
  await page.getByText(/plan management service is unavailable/).waitFor();
  await click("Back");
  await click("Record payment");
  await fill("Amount (USD)", "100");
  await click("Confirm");
  await page.getByText("$500.00").waitFor();
  await click("Pause");
  await click("Confirm");
  await page.getByText("paused", { exact: true }).waitFor();

  await page.getByRole("link", { name: "Reports" }).click();
  await page.getByText("Delivery history").waitFor();
  await page.getByText("paused", { exact: true }).waitFor();
  await responsive();
  await page.getByText("Open demo receiver").click();
  await page.getByText("No messages yet.").waitFor();
  await page.getByText("Back to reports").click();
  await click("Send due messages");
  const paused = page.locator("article").filter({ hasText: "paused" }).first();
  await paused.getByText(/Delivered · 1/).waitFor();
  const message = await paused.locator("summary").innerText();
  await paused.getByRole("button", { name: "Resend" }).click();
  await paused.getByText(/Delivered · 2/).waitFor();
  await page.getByText("Open demo receiver").click();
  await page.getByText(message, { exact: true }).nth(1).waitFor();

  await page.getByRole("link", { name: "Links", exact: true }).click();
  await page
    .getByRole("combobox", { name: "Item", exact: true })
    .selectOption(item.id);
  await fill("Payer name", "Test Buyer");
  await fill("Payer email", "test@example.test");
  await fill("Reference", "ORDER-100");
  await page.getByLabel("Payment method").selectOption("later");
  await page.route(
    "**/functions/v1/links",
    (route) => route.fulfill({ status: 404, json: { code: "NOT_FOUND" } }),
    { times: 1 },
  );
  await click("Create signed link");
  await page.getByText(/signed link service is unavailable/).waitFor();
  await click("Create signed link");
  await page.getByText("Open checkout").waitFor();
  await responsive();
  await page.getByText("Open checkout").click();
  await page.getByLabel("Full name").waitFor();
  assert.equal(await page.getByLabel("Full name").inputValue(), "Test Buyer");
  assert.equal(
    await page.getByLabel("Email address").inputValue(),
    "test@example.test",
  );
  await page.getByText(/No automatic/).waitFor();
  await badge.waitFor();
  await click("Copy link");
  await page.getByText("Link copied").waitFor();
  assert.equal(
    await page.evaluate(() => navigator.clipboard.readText()),
    new URL(page.url()).origin + "/pay/" + item.id,
  );
  await page.getByText("Pay in full").click();
  await page.goto(page.url() + "x");
  await page.getByText("This signed link is invalid.").waitFor();
  await page.evaluate(() => localStorage.clear());
  await page.goto(new URL("/pay/" + item.id, url).href);
  await page.getByText("Choose how to pay").waitFor();
  assert.equal(await badge.count(), 0);
  assert.equal(
    await page.getByRole("button", { name: "Copy link" }).count(),
    0,
  );

  // Exercise the confirmation screen without collecting card details.
  await page.route("**/src/components/payment/card.tsx*", (route) =>
    route.fulfill({
      contentType: "application/javascript",
      body: "export default function Card({card}) {card.current={ready:true,confirm:async()=>{}};return null;}",
    }),
  );
  await page.route("**/functions/v1/checkout", (route) =>
    route.fulfill({
      json: {
        account: "acct_test1",
        secret: "pi_fixture_secret_fixture",
        link: "fixture",
      },
    }),
  );
  const receiptUrl = "https://pay.stripe.com/receipts/fixture";
  await page.route("**/functions/v1/payer", (route) =>
    route.fulfill({ json: { receiptUrl } }),
  );
  await page.reload();
  await page.getByText("Pay in full").click();
  await fill("Full name", "Test Buyer");
  await fill("Email address", "buyer@example.test");
  await page.locator("form").evaluate((f) => f.requestSubmit());
  await page.getByText("Payment received").waitFor();
  const receipt = page.getByRole("link", { name: "View Stripe receipt" });
  assert.equal(await receipt.getAttribute("href"), receiptUrl);
  assert.equal(await receipt.getAttribute("target"), "_blank");
  await responsive();
});
