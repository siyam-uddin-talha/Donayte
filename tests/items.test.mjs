import test from "node:test";
import assert from "node:assert/strict";
import { database, a, b, example } from "./database.mjs";
test("Items, RPC isolation (5), price and deletion locks (6)", async (t) => {
  const { items, api, sql } = await database(t);
  const { id } = await items(a, "create", null, example);
  const link = async () =>
    (await api(null, "select public_item($1) as result", [id]))[0].result;
  assert.deepEqual(await link(), {
    ...example,
    organization: "Good Table Soup Kitchen",
    account: "acct_test1",
  });
  assert.equal((await items(b, "list")).items.length, 0);
  await assert.rejects(items(null, "list"));
  for (const user of [b, null]) {
    for (const action of ["edit", "archive", "duplicate", "delete"])
      await assert.rejects(items(user, action, id, example));
  }
  await assert.rejects(items(a, "create", null, { ...example, methods: [] }));
  await items(a, "edit", id, { ...example, name: "Course" });
  await sql("update items set locked=true where id=$1", [id]);
  await assert.rejects(
    api(a, "update items set locked=false where id=$1", [id]),
  );
  await assert.rejects(
    items(a, "edit", id, { ...example, price: 130000 }),
    /repriced/,
  );
  await assert.rejects(items(a, "delete", id), /deleted/);
  assert.equal((await link()).price, 120000);
  const copy = await items(a, "duplicate", id, { price: 130000 });
  assert.equal(copy.name, "Course");
  assert.equal(copy.price, 130000);
  await items(a, "delete", copy.id);
  await items(a, "archive", id);
  assert.equal(await link(), null);
  assert.equal((await items(a, "list")).items.length, 1);
});
