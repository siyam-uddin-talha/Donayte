import { Loading } from "src/components/feedback/loading";
import { useForm } from "react-hook-form";
import { Link, useParams } from "react-router-dom";

import { ArrowLeft, Clock, Layers, Wallet } from "lucide-react";
import { usePlans } from "src/actions/plans";
import { Problem } from "src/components/feedback/problem";
import { paths } from "src/routes/paths";
import { Detail } from "src/sections/plan/plan-details";
import { cols, fields, left } from "src/sections/plan/plan-fields";
import { money } from "src/utils/format-money";
export function PlanView() {
  const { id } = useParams();
  const filters = useForm({ defaultValues: { search: "", status: "" } });
  const { search, status } = filters.watch();
  const query = usePlans();
  const plans = query.data;
  if (!plans)
    return query.error ? (
      <p className="p-8">Could not load plans.</p>
    ) : (
      <Loading label="Loading plans" />
    );
  const visible = plans.filter(
    (p) =>
      (!status || p.status === status) &&
      [p.payer, p.email, p.reference, p.items.name]
        .join(" ")
        .toLowerCase()
        .includes(search.trim().toLowerCase()),
  );
  const selected = plans.find((p) => p.id === id);
  return (
    <main className="mx-auto max-w-7xl p-4 md:p-8 space-y-6">
      {id ? (
        <>
          <Link
            to={paths.plans}
            className="inline-flex items-center gap-2 text-primary"
          >
            <ArrowLeft size={16} />
            All plans
          </Link>
          {selected ? (
            <Detail
              key={id}
              p={selected}
              refresh={async () => {
                await query.refetch();
              }}
            />
          ) : (
            <Problem message="Plan unavailable." />
          )}
        </>
      ) : (
        <>
          <h1>Payment plans</h1>
          <div className="grid sm:grid-cols-3 gap-3">
            {[
              { name: "Plans", value: plans.length, Icon: Layers },
              {
                name: "Paid",
                value: money(plans.reduce((n, p) => n + p.paid, 0)),
                Icon: Wallet,
              },
              {
                name: "Outstanding",
                value: money(plans.reduce((n, p) => n + left(p), 0)),
                Icon: Clock,
              },
            ].map(({ name, value, Icon }) => (
              <section
                className="panel p-4 xl:p-6 flex sm:block justify-between"
                key={name}
              >
                <p className="eyebrow flex gap-2 items-center">
                  <Icon size={16} className="text-primary" />
                  {name}
                </p>
                <p className="tabular-nums text-lg xl:text-2xl sm:mt-3">{value}</p>
              </section>
            ))}
          </div>
          <div className="flex flex-col sm:flex-row gap-3">
            <input
              {...filters.register("search")}
              aria-label="Search plans"
              placeholder="Search by payer, email, item or reference"
            />
            <div className="sm:w-56">
              <select
                aria-label="Filter by status"
                {...filters.register("status")}
              >
                <option value="">All statuses</option>
                {Array.from(new Set(plans.map((p) => p.status))).map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </div>
          </div>
          <section className="bg-white border divide-y">
            <div className="hidden xl:grid grid-cols-7 p-4 gap-2 eyebrow">
              {cols.map((c) => (
                <span key={c}>{c}</span>
              ))}
            </div>
            {visible.map((p) => (
              <Link
                className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-7 items-start p-4 gap-3 xl:gap-2 hover:bg-gray-100"
                key={p.id}
                to={paths.details(p.id)}
              >
                {fields(p).map((value, i) => (
                  <div key={i}>
                    <span className="eyebrow xl:hidden block">{cols[i]}</span>
                    <span
                      className={
                        i === 5
                          ? "badge"
                          : i === 0
                            ? "font-semibold text-primary"
                            : "tabular-nums"
                      }
                    >
                      {value}
                    </span>
                  </div>
                ))}
              </Link>
            ))}
            {!visible.length && (
              <p className="text-gray-600 text-center p-8">
                No matching plans.
              </p>
            )}
          </section>
        </>
      )}
    </main>
  );
}
