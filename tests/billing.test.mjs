import test from "node:test";
import assert from "node:assert/strict";
import { fixture } from "./billing-fixture.mjs";
for (const succeeds of [true, false])
  test("Final retry success=" + succeeds, async (t) => {
    const f = await fixture(t);
    f.mode.decline = true;
    for (const due of [
      "2027-02-28",
      "2027-03-03",
      "2027-03-07",
      "2027-03-14",
      "2027-03-31",
    ]) {
      assert.equal((await f.state()).due, due);
      assert.equal(await f.run(), false);
      await f.day(due);
      if (due === "2027-03-31") f.mode.decline = !succeeds;
      await f.run();
    }
    assert.deepEqual(
      [...f.intents.values()].map((i) => i.amount),
      Array(5).fill(10000),
    );
    const p = await f.state();
    assert.equal(p.due, succeeds ? "2027-04-30" : null);
    assert.equal(p.status, succeeds ? "active" : "stopped");
    assert.equal(p.paid, succeeds ? 70000 : 60000);
    if (!succeeds) {
      await f.day("2028-01-01");
      assert.equal(await f.run(), false);
    }
  });
test("Test 4: parallel workers and interruption after provider capture", async (t) => {
  const f = await fixture(t);
  await f.day("2027-02-28");
  f.mode.crash = true;
  const outcomes = await Promise.allSettled([f.run(), f.run()]);
  assert.equal(
    outcomes.filter(
      (x) => x.status === "rejected" && x.reason.message === "interrupted",
    ).length,
    1,
  );
  assert.equal(f.intents.size, 1);
  await f.sql("update payments set lease_until=now()-interval '1 second'");
  f.mode.crash = false;
  await Promise.all([f.run(), f.run()]);
  assert.equal(f.intents.size, 1);
  assert.equal((await f.state()).paid, 70000);
});
test("Concurrent payoff and billing", async (t) => {
  const f = await fixture(t);
  await f.day("2027-02-28");
  const key = crypto.randomUUID();
  const [, [{ amount }]] = await Promise.all([
    f.run(),
    f.sql("select reserve_balance($1,$2,60000) amount", [f.id, key]),
  ]);
  if (amount) await f.settle(key, amount);
  assert.equal((await f.state()).paid, 120000);
  assert.equal(await f.run(), false);
});
test("Seven payments close exactly", async (t) => {
  const f = await fixture(t, 17143, 17143, 6);
  for (let i = 0; i < 6; i++) {
    await f.day((await f.state()).due);
    await f.run();
  }
  assert.equal([...f.intents.values()].at(-1).amount, 17142);
  assert.equal((await f.state()).status, "paid");
});
test("Lost cancellation response reconciles the provider state before a retry", async (t) => {
  const f = await fixture(t);
  f.mode.decline = true;
  await f.day("2027-02-28");
  f.stripe.paymentIntents.cancel = async () => {
    throw Error("dropped connection");
  };
  f.stripe.paymentIntents.retrieve = async (key) => ({
    ...f.intents.get(key),
    status: "canceled",
  });
  await f.run();
  assert.equal((await f.state()).due, "2027-03-03");
  assert.equal((await f.state()).paid, 60000);
  assert.equal(await f.run(), false);
});
