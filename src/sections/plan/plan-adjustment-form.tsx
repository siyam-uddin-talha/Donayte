import { zodResolver } from "@hookform/resolvers/zod";
import { useEffect, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";

import { adjustPlan } from "src/actions/plans";
import { Problem } from "src/components/feedback/problem";
import { Field, Form } from "src/components/hook-form";
import { Button } from "src/components/ui/button";
import { left } from "src/sections/plan/plan-fields";
import { type Plan } from "src/types/plan";
import { cents, money } from "src/utils/format-money";
export const titles = {
  pause: "Pause",
  resume: "Resume",
  cancel: "Cancel plan",
  change: "Change schedule",
  offline: "Record payment",
  forgive: "Forgive the rest",
  refund: "Refund payment",
  all: "Refund all and cancel",
};
export type Action = keyof typeof titles;
const schema = z.object({
  value: z.string(),
  kind: z.string(),
  unit: z.string(),
});
export function Adjustment({
  p,
  action,
  payment,
  close,
  done,
}: {
  p: Plan;
  action: Action;
  payment?: string;
  close: () => void;
  done: () => Promise<void>;
}) {
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    panel.current?.scrollIntoView({ block: "nearest" });
  }, []);
  const [attempt] = useState(() => crypto.randomUUID());
  const [error, fail] = useState("");
  const form = useForm({
    resolver: zodResolver(schema),
    defaultValues: { value: "", kind: "cash", unit: "rate" },
  });
  const busy = form.formState.isSubmitting;
  return (
    <div ref={panel}>
      <Form
        methods={form}
        className="panel p-5 space-y-4"
        onSubmit={async (v) => {
          fail("");
          const amount = cents(v.value);
          if (action === "offline" && (!amount || amount > left(p)))
            return fail(
              "Enter a positive amount within the remaining balance."
            );
          const { error } = await adjustPlan({
            body: {
              action,
              id: p.id,
              payment,
              attempt,
              amount,
              kind: v.kind,
              unit: v.unit,
              value: v.unit === "months" ? Number(v.value) : amount,
            },
          });
          if (error) {
            const status = error.context?.status;
            if (status === 404)
              return fail("The plan management service is unavailable. Contact the administrator.");
            if (status === 401)
              return fail("Your session could not be verified. Sign in again.");
            if (status === 409)
              return fail("Stripe has not confirmed the refund. Check its status before retrying.");
            if (action === "refund" || action === "all")
              return fail("Refund could not be confirmed. Refresh the plan and check Stripe for pending payments or refunds before retrying.");
            fail(
              "Action unavailable. Check the amount or pending payments and refresh before retrying."
            );
            return;
          }
          await done();
        }}
      >
        <h3 className="text-xl">
          {titles[action]}{" "}
          {payment && money(p.payments.find((r) => r.id === payment)!.amount)}?
        </h3>
        {action === "offline" && (
          <label>
            Method
            <select {...form.register("kind")}>
              <option value="cash">Cash</option>
              <option value="check">Check</option>
              <option value="transfer">Bank transfer</option>
            </select>
          </label>
        )}
        {action === "change" && (
          <label>
            Change by
            <select {...form.register("unit")}>
              <option value="rate">Monthly amount</option>
              <option value="months">Months</option>
            </select>
          </label>
        )}
        {["change", "offline"].includes(action) && (
          <Field
            label={form.watch("unit") === "months" ? "Months" : "Amount (USD)"}
            name="value"
            inputMode="decimal"
          />
        )}
        {action === "all" && (
          <p>
            Return all card payments and fees and clear the balance. Offline
            payments remain recorded.
          </p>
        )}
        {action === "forgive" && (
          <p>Mark {money(left(p))} as sponsored and stop billing.</p>
        )}
        {action === "cancel" && (
          <p>Stop automatic charges. The payer can still pay manually.</p>
        )}
        <Problem message={error} />
        <div className="flex gap-2">
          <Button loading={busy}>Confirm</Button>
          <Button variant="ghost" type="button" disabled={busy} onClick={close}>
            Back
          </Button>
        </div>
      </Form>
    </div>
  );
}
