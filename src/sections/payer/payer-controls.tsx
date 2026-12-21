import { zodResolver } from "@hookform/resolvers/zod";
import { useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";

import { request } from "src/actions/payer";
import { Problem } from "src/components/feedback/problem";
import { Field, Form } from "src/components/hook-form";
import Card, { type CardApi } from "src/components/payment/card";
import { Button } from "src/components/ui/button";
import { type Action, type Plan } from "src/types/payer";
import { cents, money } from "src/utils/format-money";
export const titles: Record<Action, string> = {
  pay: "Pay extra",
  payoff: "Pay off balance",
  change: "Change schedule",
  replace: "Change card",
  pause: "Pause",
  resume: "Resume",
  cancel: "Cancel plan",
};
export function Controls({
  plan: p,
  action,
  token,
  close,
  saved,
}: {
  plan: Plan;
  action: Action;
  token: string;
  close: () => void;
  saved: (data: Plan) => void;
}) {
  const left = p.status === "refunded" ? 0 : p.price - p.paid - p.sponsored;
  const card = useRef<CardApi>(null);
  const [error, fail] = useState("");
  const [attempt] = useState(() => crypto.randomUUID());
  const payment = action === "pay" || action === "payoff";
  const schema = z
    .object({ amount: z.string(), unit: z.enum(["rate", "months"]) })
    .refine(
      (v) => {
        if (action === "pay")
          return (
            cents(v.amount) >= 50 &&
            (left === cents(v.amount) || left - cents(v.amount) >= 50) &&
            cents(v.amount) <= left &&
            (cents(v.amount) >= 500 || cents(v.amount) === left)
          );
        if (action !== "change") return true;
        const rate =
          v.unit === "rate"
            ? cents(v.amount)
            : Math.round(left / Number(v.amount));
        const count =
          v.unit === "months" ? Number(v.amount) : Math.ceil(left / rate);
        return (
          Number.isInteger(count) &&
          count >= 2 &&
          count <= 120 &&
          rate >= Math.max(50, p.minimum) &&
          left - rate * (count - 1) >= 50
        );
      },
      {
        path: ["amount"],
        message:
          action === "pay"
            ? "Pay at least $5 and leave at least $0.50, or pay the balance ($0.50 minimum)."
            : "Use 2 to 120 months and at least " +
              money(p.minimum) +
              " monthly. Leave at least $0.50 for the final payment.",
      },
    );
  const form = useForm<z.infer<typeof schema>>({
    resolver: zodResolver(schema),
    defaultValues: { amount: "", unit: "rate" },
  });
  const busy = form.formState.isSubmitting;
  const unit = form.watch("unit");
  const amount = action === "payoff" ? left : cents(form.watch("amount"));
  const call = (name: string, args?: object) => request(token, name, args);
  return (
    <Form
      methods={form}
      className="space-y-4"
      onSubmit={async (v) => {
        fail("");
        try {
          if (payment || action === "replace") {
            if (!card.current?.ready) return;
            const result = await call(payment ? "pay" : "setup", {
              amount,
              attempt,
            });
            if (payment) {
              await card.current.confirm(result.secret, "");
              saved(await call("sync", { intent: result.id }));
            } else {
              await card.current.setup(result.secret);
              saved(await call("replace", { setup: result.id }));
            }
          } else
            saved(
              await call(action, {
                unit,
                value: unit === "months" ? Number(v.amount) : amount,
              }),
            );
        } catch (e) {
          fail((e as Error).message);
        }
      }}
    >
      <h3 className="text-xl">{titles[action]}</h3>
      {action === "change" && (
        <label className="block">
          Change by
          <select
            {...form.register("unit", {
              onChange: () => form.setValue("amount", ""),
            })}
          >
            <option value="rate">Monthly amount</option>
            <option value="months">Number of months</option>
          </select>
        </label>
      )}
      {(action === "change" || action === "pay") && (
        <Field
          name="amount"
          label={unit === "months" ? "Months" : "Amount (USD)"}
          inputMode={unit === "months" ? "numeric" : "decimal"}
          readOnly={busy}
        />
      )}
      {action === "cancel" && (
        <p>
          Stop automatic payments and retries. You will still owe {money(left)}{" "}
          and can pay through this link.
        </p>
      )}
      {action === "pause" && <p>Stop billing until you resume.</p>}
      {action === "resume" && (
        <p>Your next payment will be due one month after you resume.</p>
      )}
      {action === "replace" && (
        <p>
          Save this card for scheduled payments.
          {p.missed && p.status !== "paused"
            ? " This will retry your missed payment now."
            : ""}
        </p>
      )}
      {payment || action === "replace" ? (
        <Card
          account={p.account}
          card={card}
          loading={busy}
          label={payment ? "Pay " + money(amount) : "Save card"}
        />
      ) : (
        <Button loading={busy} className="w-full">
          Confirm {titles[action].toLowerCase()}
        </Button>
      )}
      <Problem message={error} />
      <Button type="button" variant="outline" disabled={busy} onClick={close}>
        Back
      </Button>
    </Form>
  );
}
