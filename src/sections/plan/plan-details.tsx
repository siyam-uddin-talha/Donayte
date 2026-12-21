import { useState } from "react";

import { Link2 } from "lucide-react";
import { Button } from "src/components/ui/button";
import { paths } from "src/routes/paths";
import {
  Adjustment,
  titles,
  type Action,
} from "src/sections/plan/plan-adjustment-form";
import { cols, fields, left } from "src/sections/plan/plan-fields";
import { type Plan } from "src/types/plan";
import { money } from "src/utils/format-money";
export function Detail({
  p,
  refresh,
}: {
  p: Plan;
  refresh: () => Promise<void>;
}) {
  const [op, set] = useState<{ action: Action; payment?: string }>();
  const [notice, say] = useState("");
  const choices: Action[] = [];
  if (p.status === "refunding")
    choices.push(p.refund_mode === "all" ? "all" : "refund");
  else if (!["forgiven", "refunded"].includes(p.status)) {
    if (left(p) > 0) {
      if (["active", "paused"].includes(p.status))
        choices.push("change", p.status === "active" ? "pause" : "resume");
      if (p.status !== "cancelled") choices.push("cancel");
      choices.push("offline", "forgive");
    }
    choices.push("all");
  }
  return (
    <>
      <div>
        <p className="eyebrow text-primary">
          {p.items.name} · {p.reference}
        </p>
        <h1 className="my-2">{p.payer}</h1>
        <p>{p.email}</p>
      </div>
      <section className="panel p-4 md:p-6 space-y-5">
        <dl className="grid grid-cols-2 lg:grid-cols-3 gap-5">
          {fields(p)
            .slice(2)
            .concat(money(p.sponsored))
            .map((v, i) => (
              <div key={i}>
                <dt className="eyebrow">{cols[i + 2] ?? "Sponsored"}</dt>
                <dd className="tabular-nums">{v}</dd>
              </div>
            ))}
        </dl>
        <div className="flex flex-wrap gap-2">
          <Button
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(
                  location.origin + paths.payer(p.access_token)
                );
                say("Private link copied");
              } catch {
                say("Clipboard unavailable");
              }
            }}
          >
            <Link2 />
            Copy payer link
          </Button>
          {choices.map((action) => (
            <Button
              variant="outline"
              key={action}
              onClick={() => set({ action })}
            >
              {titles[action]}
            </Button>
          ))}
        </div>
        <p role="status">{notice}</p>
      </section>
      {op && (
        <Adjustment
          key={op.action + op.payment}
          {...op}
          p={p}
          close={() => set(undefined)}
          done={async () => {
            await refresh();
            set(undefined);
            say("Plan updated");
          }}
        />
      )}
      <h2>Payment history</h2>
      <ul className="bg-white divide-y border">
        {[...p.payments]
          .sort((a, b) => b.created_at.localeCompare(a.created_at))
          .map((r) => (
            <li className="flex flex-wrap items-center gap-4 p-4" key={r.id}>
              <div className="flex-1">
                <p>{r.recorded ?? r.created_at.slice(0, 10)}</p>
                <p className="capitalize text-gray-600">
                  {r.intent ? "Card" : r.kind} ·{" "}
                  {r.kind === "billing" && r.state === "cancelled"
                    ? "failed"
                    : r.state}
                </p>
              </div>
              <strong className="tabular-nums">{money(r.amount)}</strong>
              {r.intent && r.state === "paid" && choices.includes("all") && (
                <Button
                  variant="outline"
                  onClick={() => set({ action: "refund", payment: r.id })}
                >
                  Refund
                </Button>
              )}
            </li>
          ))}
      </ul>
    </>
  );
}
