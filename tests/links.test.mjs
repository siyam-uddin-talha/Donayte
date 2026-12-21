import test from "node:test";
import assert from "node:assert/strict";
import { database, a, b, example } from "./database.mjs";
import {
  createLink,
  resolveLink,
} from "../supabase/functions/_shared/links.ts";
import { checkout } from "../supabase/functions/_shared/service.ts";
import { settle } from "../supabase/functions/_shared/billing.ts";
test("Test 7 signed identity, editable method, tampering and archived reopen", async (t) => {
  const { sql, api, items } = await database(t);
  const rpc = async (name, args) =>
    (await sql("select " + name + "($1) as data", [Object.values(args)[0]]))[0]
      .data;
  const { id: item } = await items(a, "create", null, example);
  const details = {
    name: "Test Buyer",
    email: "test@example.test",
    reference: "TEST-1",
    method: "full",
  };
  await assert.rejects(createLink(b, item, details, rpc));
  const { token } = await createLink(a, item, details, rpc);
  await assert.rejects(api(null, "select * from prefills"));
  const changed =
    token.slice(0, 40) + (token[40] === "A" ? "B" : "A") + token.slice(41);
  await assert.rejects(resolveLink(item, changed, rpc));
  await assert.rejects(resolveLink(item, token + "x", rpc));
  await assert.rejects(resolveLink(crypto.randomUUID(), token, rpc));
  assert.deepEqual((await resolveLink(item, token, rpc)).details, details);
  const body = {
    ...details,
    item,
    token: crypto.randomUUID(),
    prefill: token,
    method: "later",
    down: 10000,
    expected: 10000,
    price: 120000,
    monthly: 0,
    months: 0,
  };
  const stripe = {
    paymentIntents: { create: async () => ({ client_secret: "fixture" }) },
  };
  await assert.rejects(
    checkout({ ...body, email: "other@example.test" }, rpc, stripe),
  );
  const result = await checkout(body, rpc, stripe);
  await settle(
    {
      id: "pi_first",
      status: "succeeded",
      currency: "usd",
      amount_received: 10000,
      application_fee_amount: 300,
      metadata: { payment: body.token },
    },
    "acct_test1",
    rpc,
  );
  await items(a, "archive", item);
  assert.equal((await resolveLink(item, token, rpc)).access, result.link);
  await assert.rejects(
    checkout({ ...body, token: crypto.randomUUID() }, rpc, stripe),
  );
  assert.deepEqual(await sql("select reference,method from plans"), [
    { reference: "TEST-1", method: "later" },
  ]);
});

test("Same payer and item with different signed references have independent plans", async (t) => {
  const { sql, items } = await database(t);
  const rpc = async (name, args) =>
    (await sql("select " + name + "($1) as data", [Object.values(args)[0]]))[0]
      .data;
  const { id: item } = await items(a, "create", null, example);
  const details = {
    name: "Buyer",
    email: "buyer@example.test",
    method: "full",
  };
  async function order(reference) {
    const { token } = await createLink(
      a,
      item,
      { ...details, email: details.email.toUpperCase(), reference },
      rpc,
    );
    return {
      ...details,
      item,
      prefill: token,
      token: crypto.randomUUID(),
      price: 120000,
      expected: 120000,
      monthly: 0,
      months: 0,
      down: 0,
    };
  }
  const first = await order("ORDER-1");
  const duplicate = await order(" ORDER-1 ");
  const next = await order("ORDER-2");
  const intents = new Set();
  const stripe = {
    paymentIntents: {
      create: async (params, options) => {
        intents.add(options.idempotencyKey);
        return { client_secret: "fixture", livemode: false };
      },
    },
  };
  const submit = (body) => checkout(body, rpc, stripe);
  const [one, retry, two] = await Promise.all([
    submit(first),
    submit(first),
    submit(next),
  ]);
  assert.equal(one.link, retry.link);
  assert.notEqual(one.link, two.link);
  await assert.rejects(
    submit({ ...duplicate, reference: "FORGED" }),
    /Checkout already started/,
  );
  await assert.rejects(
    submit({ ...first, token: crypto.randomUUID() }),
    /Checkout already started/,
  );
  for (const [body, expected] of [
    [first, one],
    [next, two],
  ]) {
    await settle(
      {
        id: "pi_" + body.token,
        status: "succeeded",
        amount_received: 120000,
        application_fee_amount: 3600,
        currency: "usd",
        metadata: { payment: body.token },
      },
      "acct_test1",
      rpc,
    );
    assert.equal(
      (await resolveLink(item, body.prefill, rpc)).access,
      expected.link,
    );
    await assert.rejects(submit(body), /Already started/);
  }
  assert.equal(
    (await resolveLink(item, duplicate.prefill, rpc)).access,
    undefined,
  );
  await assert.rejects(submit(duplicate), /Checkout already started/);
  const third = await order("ORDER-3");
  const result = await submit(third);
  assert.notEqual(result.link, one.link);
  assert.equal(intents.size, 3);
  assert.deepEqual(
    await sql("select reference,status from plans order by reference"),
    [
      { reference: "ORDER-1", status: "paid" },
      { reference: "ORDER-2", status: "paid" },
      { reference: "ORDER-3", status: "draft" },
    ],
  );
  assert.equal((await sql("select id from payments")).length, 3);
});
