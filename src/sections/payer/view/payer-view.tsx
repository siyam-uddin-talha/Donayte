import { nextInstallment } from "../../../../supabase/functions/_shared/quote";
import { Loading } from "src/components/feedback/loading";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link2 } from "lucide-react";
import { useState } from "react";

import { request } from "src/actions/payer";
import { Problem } from "src/components/feedback/problem";
import { Button } from "src/components/ui/button";
import { SimpleLayout } from "src/layouts/simple/layout";
import { useLinkToken } from "src/routes/hooks/use-link-token";
import { Controls, titles } from "src/sections/payer/payer-controls";
import { type Action, type Plan } from "src/types/payer";
import { date } from "src/utils/format-date";
import { money } from "src/utils/format-money";
export function PayerView() {
  const token = useLinkToken();
  const cache = useQueryClient();
  const key = ["plan", token];
  const [selected, select] = useState<Action>();
  const [copy, message] = useState("");
  const query = useQuery<Plan>({
    queryKey: key,
    queryFn: () => request(token, "view"),
    gcTime: 0,
    refetchInterval: (q) =>
      q.state.data?.status === "draft" ||
      q.state.data?.history.some((h) => h.state === "pending")
        ? 4000
        : false,
  });
  const p = query.data;
  if (!p)
    return (
      <main className="max-w-xl mx-auto p-6">
        {query.isLoading ? (
          <Loading label="Loading your plan" />
        ) : (
          <Problem message="This private link is unavailable. Check the complete link and try again." />
        )}
      </main>
    );
  const left = p.status === "refunded" ? 0 : p.price - p.paid - p.sponsored;
  const actions: Action[] = left >= 50 ? ["pay", "payoff"] : [];
  const scheduled = ["active", "paused", "stopped"].includes(p.status);
  if (scheduled) {
    if (p.status !== "stopped" && !p.missed) actions.push("change");
    actions.push("replace");
    if (p.status !== "stopped")
      actions.push(p.status === "paused" ? "resume" : "pause");
    actions.push("cancel");
  }
  const pending = p.history.find((h) => h.state === "pending");
  const next = nextInstallment(left, p.rate, p.months);
  return (
    <SimpleLayout>
      {" "}
      <main className="max-w-5xl mx-auto p-4 sm:p-8 lg:pt-12">
        <p className="eyebrow text-primary mt-3">{p.organization}</p>
        <h1 className="mt-2 mb-5">{p.item}</h1>
        <section className="sticky top-0 z-10 bg-white border-y border-gray-200 grid grid-cols-2 gap-2 py-3 px-3 sm:p-6">
          {["Paid", "Left to pay"].map((label, i) => (
            <div key={label} className={i ? "text-right text-primary" : ""}>
              <p className="eyebrow">{label}</p>
              <p className="tabular-nums text-sm min-[375px]:text-base sm:text-3xl">
                {money(i ? left : p.paid)}
              </p>
            </div>
          ))}
        </section>
        <div className="grid md:grid-cols-2 items-start gap-5 mt-5">
          <section className="panel min-w-0 p-4 sm:p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2>Your plan</h2>
              <span className="badge">{p.status}</span>
            </div>
            <dl className="space-y-3">
              {Object.entries({
                "Item price": money(p.price),
                ...(p.sponsored ? { Sponsored: money(p.sponsored) } : {}),
                "Monthly payment": scheduled ? money(p.rate) : "None",
                "Months left": scheduled ? p.months : "None",
                "Next payment": p.next
                  ? money(next) + " on " + date(p.next)
                  : "None scheduled",
              }).map(([label, value]) => (
                <div
                  className="flex justify-between gap-3 border-b pb-2"
                  key={label}
                >
                  <dt className="text-gray-600">{label}</dt>
                  <dd className="text-right tabular-nums">{value}</dd>
                </div>
              ))}
            </dl>
            {left > 0 && left < 50 && (
              <p>
                This balance is below the $0.50 card minimum. Contact the
                organization to settle it offline.
              </p>
            )}
            {p.missed && (
              <Problem message="A payment was missed. Updating your card while billing is active or stopped retries it immediately." />
            )}
            {pending && (
              <p role="status">
                A payment of {money(pending.amount)} is pending.
              </p>
            )}
            {p.status === "cancelled" && (
              <p>Automatic payments are off. You can still pay manually.</p>
            )}
            {left > 0 &&
              !["draft", "refunding"].includes(p.status) &&
              (!pending || pending.kind === "manual") &&
              (selected && actions.includes(selected) ? (
                <Controls
                  key={token + selected + left}
                  action={selected}
                  plan={p}
                  token={token}
                  close={() => select(undefined)}
                  saved={(data) => {
                    cache.setQueryData(key, data);
                    select(undefined);
                  }}
                />
              ) : (
                <div className="grid gap-2 sm:grid-cols-2 md:grid-cols-1 lg:grid-cols-2">
                  {actions.map((action) => (
                    <Button
                      key={action}
                      variant={action === "pay" ? "default" : "outline"}
                      className="px-2"
                      onClick={() => select(action)}
                    >
                      {titles[action]}
                    </Button>
                  ))}
                </div>
              ))}
            <Button
              variant="ghost"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(location.href);
                  message("Private link copied");
                } catch {
                  message("Copy the address from your browser.");
                }
              }}
            >
              <Link2 />
              Copy private link
            </Button>
            <p role="status">{copy}</p>
          </section>
          <section className="panel p-4 sm:p-6">
            <h2>Payment history</h2>
            <ul className="mt-4 divide-y">
              {p.history.map((h, i) => (
                <li key={i} className="py-4 flex justify-between gap-2">
                  <div>
                    <p>{date(h.date)}</p>
                    <p className="text-gray-600 capitalize">
                      {h.kind === "billing"
                        ? "Monthly"
                        : h.kind === "manual"
                          ? "Card"
                          : h.kind}{" "}
                      · {h.state}
                    </p>
                  </div>
                  <span className="tabular-nums">{money(h.amount)}</span>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </main>
    </SimpleLayout>
  );
}
