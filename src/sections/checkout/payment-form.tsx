import { zodResolver } from "@hookform/resolvers/zod";
import { CalendarDays, Check, CheckCircle, ReceiptText } from "lucide-react";
import { useRef, useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { Field, Form, emailSchema, nameSchema } from "src/components/hook-form";
import type { CardApi } from "src/components/payment/card";
import { z } from "zod";

import { startCheckout, syncPayment } from "src/actions/checkout";
import { Problem } from "src/components/feedback/problem";
import Card from "src/components/payment/card";
import { Spinner } from "src/components/ui/spinner";
import { Button } from "src/components/ui/button";
import { paths } from "src/routes/paths";
import { Summary } from "src/sections/checkout/summary";
import { labels, methods, type Product } from "src/types/product";
import { cents, money } from "src/utils/format-money";
import { quote } from "../../../supabase/functions/_shared/quote";
type CheckoutItem = Product & {
  prefill?: string;
  details?: { name: string; email: string; method: keyof typeof labels };
};
const schema = z
  .object({
    name: nameSchema,
    email: emailSchema,
    method: z.enum(
      methods as [keyof typeof labels, ...(keyof typeof labels)[]],
    ),
    months: z.string(),
    monthly: z.string(),
    down: z.string(),
    consent: z.boolean(),
  })
  .refine((v) => !["monthly", "split"].includes(v.method) || v.consent, {
    path: ["consent"],
    message: "Authorize the scheduled payments to continue.",
  });
type Values = z.infer<typeof schema>;
export function Payment({ item, id }: { item: CheckoutItem; id: string }) {
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: {
      name: item.details?.name ?? "",
      email: item.details?.email ?? "",
      method:
        item.details && item.methods.includes(item.details.method)
          ? item.details.method
          : item.methods[0],
      months: "",
      monthly: "",
      down: "",
      consent: false,
    },
  });
  const { method, down, monthly, months } = form.watch();
  const busy = form.formState.isSubmitting;
  const card = useRef<CardApi>(null);
  const [unit, by] = useState<"months" | "monthly">("months");
  const [error, fail] = useState(""),
    [done, finish] = useState(false);

  const [link, setLink] = useState("");
  const [receipt, setReceipt] = useState<string>();
  const [syncPending, setSyncPending] = useState(false);
  const [started, freeze] = useState(false);
  const recurring = method === "monthly" || method === "split";
  const partial = method === "split" || method === "later";
  const choice = {
    method,
    down: partial ? cents(down) : 0,
    months: recurring && unit === "months" ? Number(months) : 0,
    monthly: recurring && unit === "monthly" ? cents(monthly) : 0,
  };
  let q: ReturnType<typeof quote> | undefined, warning;
  try {
    q = quote(item, choice);
  } catch (e) {
    warning = (e as Error).message;
  }
  const schedule = q;
  const amount = partial
    ? choice.down
    : method === "monthly"
      ? (q?.rate ?? 0)
      : item.price;
  const left = q?.left ?? Math.max(0, item.price - amount);
  async function pay(values: Values) {
    if (busy || !schedule || !card.current?.ready) return;
    fail("");
    try {
      const name = values.name,
        email = values.email.toLowerCase();
      const key =
        "attempt:" +
        id +
        ":" +
        Array.from(
          new Uint8Array(
            await crypto.subtle.digest(
              "SHA-256",
              new TextEncoder().encode(
                item.prefill ? JSON.stringify([email, item.prefill]) : email,
              ),
            ),
          ),
        ).join("-");
      const token = localStorage.getItem(key) || crypto.randomUUID();
      localStorage.setItem(key, token);
      const { data, error } = await startCheckout({
        body: {
          item: id,
          prefill: item.prefill,
          token,
          name,
          email,
          ...choice,
          price: item.price,
          expected: schedule.today,
        },
      });
      if (error?.context?.status === 409)
        throw Error(
          item.prefill
            ? "This order may already have a plan. Reopen the original link or ask the organization for a new order reference."
            : "Checkout already started. Use your private plan link or request a new order reference from the organization.",
        );
      if (error?.context?.status === 404)
        throw Error(
          "The checkout service is unavailable. Please contact the organization.",
        );
      if (error?.name === "FunctionsFetchError")
        throw Error(
          "Could not reach checkout. Check your connection and try again.",
        );
      if (error || data?.account !== item.account)
        throw Error(
          "Could not prepare this payment. Check the item price and payment options, or contact the organization.",
        );
      freeze(true);
      await card.current.confirm(data.secret, name, email);
      finish(true);
      if (data.link) {
        setLink(paths.payer(data.link));
        setSyncPending(true);
        const result = await syncPayment({
          body: {
            action: "sync",
            token: data.link,
            intent: data.secret.split("_secret_")[0],
          },
        });
        if (result.error) return;
        const url = result.data?.receiptUrl;
        if (
          typeof url === "string" &&
          url.startsWith("https://pay.stripe.com/")
        )
          setReceipt(url);
        setSyncPending(false);
      }
      localStorage.removeItem(key);
    } catch (e) {
      fail((e as Error).message);
    }
  }
  return (
    <main className="max-w-6xl mx-auto px-4 sm:px-8 pb-12 lg:grid lg:grid-cols-[minmax(0,.9fr)_minmax(0,1.1fr)] gap-8 xl:gap-16 lg:pt-12">
      <aside className="min-w-0 lg:sticky lg:top-8 self-start pt-6 lg:pt-4">
        <p className="eyebrow text-primary">{item.organization}</p>
        <h1 className="mt-3 break-words">{item.name}</h1>
        <p className="mt-5 flex justify-between items-center border-y py-4">
          <span className="text-gray-600">Item price</span>
          <b className="tabular-nums text-xl">{money(item.price)}</b>
        </p>
        <div className="hidden lg:block">
          <Summary today={amount} left={left} done={done} />
        </div>
      </aside>
      <div className="lg:hidden sticky top-0 bg-white z-10 mb-4 shadow-sm">
        <Summary today={amount} left={left} done={done} />
      </div>
      {done ? (
        <section className="panel p-8 space-y-4">
          <CheckCircle className="text-primary" />
          <h2>Payment received</h2>
          {syncPending && busy && (
            <Spinner aria-label="Confirming balance" className="text-primary" />
          )}
          {syncPending && !busy && (
            <p role="status">
              Your card payment succeeded. Your plan balance is awaiting
              confirmation. Please do not pay again.
            </p>
          )}
          <p>
            You paid {money(amount)} for {item.name}.
          </p>
          {receipt ? (
            <Button asChild className="w-full sm:w-auto px-3 sm:px-6">
              <a href={receipt} target="_blank" rel="noopener noreferrer">
                <ReceiptText aria-hidden />
                View Stripe receipt
              </a>
            </Button>
          ) : (
            !syncPending && (
              <p className="text-sm text-gray-600">
                Stripe receipt unavailable.
              </p>
            )
          )}
          {link && (
            <>
              <p>
                Save this private link for your payment history and plan
                controls.
              </p>
              <a
                className="inline-block text-primary underline font-medium"
                href={link}
              >
                Open my plan
              </a>
            </>
          )}
        </section>
      ) : (
        <Form
          methods={form}
          onSubmit={pay}
          className="panel min-w-0 p-4 sm:p-8"
        >
          <h2>Choose how to pay</h2>
          <fieldset disabled={busy || started} className="min-w-0">
            <legend className="sr-only">Payment method</legend>
            <div className="grid sm:grid-cols-2 gap-2 my-5">
              {item.methods.map((m) => (
                <label
                  key={m}
                  className={
                    "flex items-center gap-2 cursor-pointer border p-3 font-medium focus-within:ring-1 focus-within:ring-primary " +
                    (method === m
                      ? "border-primary bg-white text-gray-900"
                      : "hover:bg-gray-100")
                  }
                >
                  <input
                    type="radio"
                    {...form.register("method", {
                      onChange: () => {
                        form.setValue("consent", false);
                        fail("");
                      },
                    })}
                    value={m}
                    className="sr-only"
                  />
                  <span
                    className={
                      "border size-4 shrink-0 " +
                      (method === m
                        ? "bg-primary border-primary"
                        : "border-gray-400")
                    }
                  >
                    {method === m && <Check color="white" size={14} />}
                  </span>
                  {labels[m]}
                </label>
              ))}
            </div>
            {partial && (
              <label className="block mb-4">
                <span className="label">Pay today (USD)</span>
                <input
                  inputMode="decimal"
                  placeholder="Minimum $5"
                  {...form.register("down")}
                />
              </label>
            )}
            {recurring && (
              <>
                <div className="grid grid-cols-2 gap-3">
                  {(["monthly", "months"] as const).map((key) => (
                    <Controller
                      key={key}
                      control={form.control}
                      name={key}
                      render={({ field }) => (
                        <label className="min-w-0">
                          <span className="label">
                            {key === "monthly" ? "Monthly (USD)" : "Months"}
                          </span>
                          <input
                            {...field}
                            inputMode={
                              key === "monthly" ? "decimal" : "numeric"
                            }
                            placeholder={
                              key === "monthly" ? "Amount" : "2 to 120"
                            }
                            value={
                              unit === key
                                ? field.value
                                : !q
                                  ? ""
                                  : key === "monthly"
                                    ? (q.rate / 100).toFixed(2)
                                    : q.count
                            }
                            onChange={(e) => {
                              by(key);
                              field.onChange(e);
                            }}
                          />
                        </label>
                      )}
                    />
                  ))}
                </div>
                <p className="text-gray-600 text-xs mt-2">
                  Enter either field. Minimum {money(item.minimum)} per month.
                </p>
              </>
            )}
          </fieldset>
          {q && recurring && (
            <div className="flex gap-3 mt-4 bg-gray-100 p-4">
              <CalendarDays size={20} className="shrink-0" />
              <p>
                {q.rate === q.last
                  ? `${q.count} × ${money(q.rate)}`
                  : `${q.count - 1} × ${money(q.rate)}, then ${money(q.last)}`}
                . Starts {method === "monthly" ? "today" : "next month"}.
              </p>
            </div>
          )}
          {method === "later" && (
            <p>No automatic charges. Make the remaining payments manually.</p>
          )}
          {warning && <p className="text-primary text-sm mt-2">{warning}</p>}
          <div className="my-6 border-t pt-5 space-y-4">
            <Field
              name="name"
              label="Full name"
              autoComplete="name"
              maxLength={100}
              readOnly={busy || started || !!item.details}
            />
            <Field
              name="email"
              label="Email address"
              type="email"
              autoComplete="email"
              readOnly={busy || started || !!item.details}
            />
            {recurring && (
              <>
                <label className="flex gap-2">
                  <input
                    className="shrink-0"
                    type="checkbox"
                    {...form.register("consent")}
                  />
                  I authorize the scheduled monthly payments on this card.
                </label>
                <Problem message={form.formState.errors.consent?.message} />
              </>
            )}
          </div>
          <p className="label">Card details</p>
          <Card
            account={item.account}
            loading={busy}
            disabled={!q}
            label={q ? "Pay " + money(q.today) : "Pay"}
            card={card}
          />
          <Problem message={error} />
        </Form>
      )}
    </main>
  );
}
