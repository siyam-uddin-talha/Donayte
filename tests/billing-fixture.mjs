import { database, a, example } from "./database.mjs";
import { bill } from "../supabase/functions/_shared/billing.ts";
export async function fixture(t, paid = 60000, rate = 10000, count = 6) {
  const db = await database(t);
  const { sql, items } = db;
  const day = async (date) => sql("update billing_clock set today=$1", [date]);
  await day("2027-01-31");
  const item = await items(a, "create", null, example);
  const [{ id }] = await sql(
    "insert into plans(owner,item,email,payer,price,method,installment,installments_left) values($1,$2,'test@example.test','Buyer',120000,'split',$3,$4) returning id",
    [a, item.id, rate, count],
  );
  const token = crypto.randomUUID();
  await sql("insert into payments(id,plan,owner,amount) values($1,$2,$3,$4)", [
    token,
    id,
    a,
    paid,
  ]);
  const rpc = async (name, args) =>
    (await sql("select " + name + "($1) as data", [Object.values(args)[0]]))[0]
      .data;
  const settle = (payment, amount) =>
    rpc("apply_event", {
      evt: {
        payment,
        id: payment,
        kind: "payment_intent.succeeded",
        amount,
        fee: Math.round((amount * 3) / 100),
        currency: "usd",
        intent: "pi_" + payment,
        account: "acct_test1",
        customer: "cus",
        card: "pm",
      },
    });
  await settle(token, paid);
  const state = async () =>
    (await sql("select *,next_due::text as due from plans"))[0];
  const intents = new Map();
  const mode = { decline: false, crash: false };
  const stripe = {
    paymentIntents: {
      create: async (data, options) => {
        const key = options.idempotencyKey;
        if (!intents.has(key))
          intents.set(key, {
            ...data,
            id: key,
            amount_received: data.amount,
            status: mode.decline ? "requires_payment_method" : "succeeded",
          });
        if (mode.crash) throw Error("interrupted");
        return intents.get(key);
      },
      cancel: async (key) =>
        Object.assign(intents.get(key), { status: "canceled" }),
    },
  };
  return {
    ...db,
    day,
    id,
    token,
    rpc,
    state,
    settle,
    mode,
    stripe,
    intents,
    run: () => bill(rpc, stripe),
  };
}
