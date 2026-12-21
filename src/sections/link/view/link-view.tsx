import { Loading } from "src/components/feedback/loading";
import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { emailSchema, Field, Form, nameSchema } from "src/components/hook-form";
import { z } from "zod";

import { signLink, useLinkItems } from "src/actions/links";
import { Problem } from "src/components/feedback/problem";
import { Button } from "src/components/ui/button";
import { paths } from "src/routes/paths";
import { labels } from "src/types/product";
import { money } from "src/utils/format-money";
const schema = z.object({
  name: nameSchema,
  email: emailSchema,
  reference: z.string().trim().min(1, "Enter a reference.").max(100),
  item: z.string().uuid(),
  method: z.string().min(1),
});
export function LinkFormView() {
  const form = useForm({
    resolver: zodResolver(schema),
    defaultValues: { item: "", name: "", email: "", reference: "", method: "" },
  });
  const [link, set] = useState("");
  const [error, fail] = useState("");
  const items = useLinkItems();
  const item = items.data?.find((i) => i.id === form.watch("item"));
  if (items.isLoading) return <Loading label="Loading active items" />;
  return (
    <main className="max-w-3xl mx-auto p-4 md:p-8 space-y-6">
      <h1>Prefilled links</h1>
      <Form
        methods={form}
        className="panel p-5 sm:p-8 space-y-5"
        onSubmit={async ({ item, ...details }) => {
          fail("");
          set("");
          const { data, error } = await signLink({
            body: { item, details },
          });
          if (error?.context?.status === 401)
            return fail("Sign in again to create a signed link.");
          if (error?.context?.status === 404)
            return fail(
              "The signed link service is unavailable. Contact the administrator.",
            );
          if (error?.name === "FunctionsFetchError")
            return fail(
              "Could not reach the signed link service. Check your connection and try again.",
            );
          if (error || !data?.token)
            return fail(
              "Could not create the link. Check that the item is active and the payment method is still available.",
            );
          set(location.origin + paths.checkout(item, data.token));
        }}
      >
        <label className="block">
          Item
          <select
            {...form.register("item", {
              onChange: (e) =>
                form.setValue(
                  "method",
                  items.data?.find((i) => i.id === e.target.value)
                    ?.methods[0] ?? "",
                ),
            })}
          >
            <option value="">Select an active item</option>
            {items.data?.map((i) => (
              <option key={i.id} value={i.id}>
                {i.name} · {money(i.price)}
              </option>
            ))}
          </select>
        </label>
        <Field name="name" label="Payer name" />
        <Field name="email" label="Payer email" type="email" />
        <Field name="reference" label="Reference" />
        <label className="block">
          Payment method
          <select {...form.register("method")}>
            {item?.methods.map((m) => (
              <option key={m} value={m}>
                {labels[m]}
              </option>
            ))}
          </select>
        </label>
        <Button disabled={!item} loading={form.formState.isSubmitting}>
          Create signed link
        </Button>
        <Problem message={items.isError ? "Unable to load items." : error} />
      </Form>
      {link && (
        <section className="panel p-5 space-y-3">
          <p>
            Share only with this payer. The link opens their private plan after
            checkout.
          </p>
          <a className="block text-primary underline" href={link}>
            Open checkout
          </a>
          <input
            readOnly
            aria-label="Signed link"
            value={link}
            onFocus={(e) => e.target.select()}
          />
          <Button onClick={() => navigator.clipboard.writeText(link)}>
            Copy signed link
          </Button>
        </section>
      )}
    </main>
  );
}
