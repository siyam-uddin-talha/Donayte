import test from "node:test";
import assert from "node:assert/strict";
import { fixture } from "./billing-fixture.mjs";
import { a, b } from "./database.mjs";
import {
  deliver,
  verify,
  destination,
} from "../supabase/functions/_shared/reports.ts";
test("Test 8: signed messages survive outage and replay with stable IDs", async (t) => {
  const f = await fixture(t);
  const job = (req) => f.rpc("report_job", { req });
  const secret = await job({ op: "secret", actor: a });
  const sent = [];
  let down = true;
  const send = async (url, { headers, body }) => {
    assert.equal(
      await verify(secret, body, headers["x-donayte-signature"]),
      true,
    );
    assert.equal(
      await verify(secret, body + " ", headers["x-donayte-signature"]),
      false,
    );
    if (down) return new Response(null, { status: 503 });
    sent.push(JSON.parse(body));
    await job({ op: "receive", actor: a, payload: JSON.parse(body) });
    return new Response(null, { status: 204 });
  };
  const run = () => deliver(f.rpc, a, "https://example.test", [], send);
  for (const n of [1, 2]) {
    while (await run()) {}
    const rows = await f.sql(
      "select extract(epoch from due-now())::int delay from reports",
    );
    assert.equal(rows.length, 2);
    assert.ok(rows.every((r) => Math.abs(r.delay - 60 * n) < 3));
    await f.sql("update reports set due=now()");
  }
  down = false;
  while (await run()) {}
  assert.deepEqual(sent.map((s) => s.event).sort(), ["paid", "started"]);
  const id = sent[0].id;
  await assert.rejects(job({ op: "resend", actor: b, id }));
  await job({ op: "resend", actor: a, id });
  await run();
  assert.equal(sent[2].id, id);
  assert.equal((await f.api(b, "select * from receipts")).length, 0);
  assert.equal((await f.api(a, "select * from receipts")).length, 3);
  assert.throws(() => destination("https://other.example", []));
});
test("All ten event types and final balance snapshots", async (t) => {
  const f = await fixture(t);
  const manage = async (action, args = {}) =>
    f.sql("select manage_plan($1,$2)", [a, { id: f.id, action, ...args }]);
  await manage("pause");
  await manage("resume");
  await manage("change", { unit: "months", value: 12 });
  f.mode.decline = true;
  await f.day("2027-02-28");
  await f.run();
  await manage("offline", {
    attempt: crypto.randomUUID(),
    amount: 60000,
    kind: "cash",
  });
  await manage("refund", { payment: f.token });
  await manage("finish", { payment: f.token, refund: "re_fixture" });
  await manage("cancel");
  await manage("forgive");
  const events = (await f.sql("select payload from reports")).map(
    (r) => r.payload,
  );
  assert.deepEqual([...new Set(events.map((e) => e.event))].sort(), [
    "cancelled",
    "changed",
    "failed",
    "forgiven",
    "paid",
    "paid_off",
    "paused",
    "refunded",
    "resumed",
    "started",
  ]);
  for (const event of events)
    for (const key of [
      "id",
      "reference",
      "price",
      "paid",
      "left",
      "status",
      "next_payment",
    ])
      assert.ok(key in event);
  assert.equal(events.find((e) => e.event === "refunded").status, "manual");
  assert.equal(events.find((e) => e.event === "forgiven").left, 0);
});
