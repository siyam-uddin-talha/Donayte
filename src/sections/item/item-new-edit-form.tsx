import { zodResolver } from "@hookform/resolvers/zod";
import { LockKeyhole } from "lucide-react";
import { useForm } from "react-hook-form";
import { Field, Form, nameSchema } from "src/components/hook-form";
import { z } from "zod";

import { Problem } from "src/components/feedback/problem";
import { Button } from "src/components/ui/button";
import { type Edit } from "src/types/item";
import { labels, methods, type Method } from "src/types/product";
import { cents } from "src/utils/format-money";
export const titles = {
  edit: "Edit item",
  create: "New item",
  delete: "Delete item",
  archive: "Archive item",
  duplicate: "Duplicate item",
};
const schema = z.object({
  name: nameSchema,
  price: z
    .string()
    .refine(
      (v) => cents(v) >= 500,
      "Enter at least $5 with up to two decimal places."
    ),
  minimum: z
    .string()
    .refine((v) => cents(v) > 0, "Enter a positive monthly minimum."),
  methods: z
    .array(z.enum(methods as [Method, ...Method[]]))
    .min(1, "Select a payment option."),
});
export function ItemForm({
  edit,
  pending,
  error,
  submit,
}: {
  edit: Edit;
  pending: boolean;
  error?: string;
  submit: (fields: object) => void;
}) {
  const { item, action } = edit;
  const duplicate = action === "duplicate";
  const confirm = action === "archive" || action === "delete";
  const form = useForm<z.infer<typeof schema>>({
    resolver: zodResolver(
      schema.refine((v) => cents(v.minimum) <= cents(v.price), {
        path: [duplicate ? "price" : "minimum"],
        message: "The price must cover the monthly minimum.",
      })
    ),
    defaultValues: {
      name: item?.name ?? "",
      price: item ? String(item.price / 100) : "",
      minimum: item ? String(item.minimum / 100) : "",
      methods: item?.methods ?? methods,
    },
  });
  return (
    <Form
      methods={form}
      className="space-y-5"
      onSubmit={(v) =>
        submit(
          confirm
            ? {}
            : { ...v, price: cents(v.price), minimum: cents(v.minimum) }
        )
      }
    >
      {!confirm && (
        <>
          <Field
            label="Item name"
            name="name"
            maxLength={100}
            readOnly={duplicate}
          />
          <Field
            label="Price (USD)"
            name="price"
            inputMode="decimal"
            readOnly={action === "edit" && item?.locked}
          />
          {item?.locked && action === "edit" && (
            <p className="flex gap-2 text-gray-600">
              <LockKeyhole size={16} />
              Duplicate to set a new price.
            </p>
          )}
          {!duplicate && (
            <>
              <Field
                label="Monthly minimum (USD)"
                name="minimum"
                inputMode="decimal"
              />
              <fieldset>
                <legend className="label">Payment options</legend>
                {methods.map((m) => (
                  <label className="flex gap-3 items-center min-h-11" key={m}>
                    <input
                      type="checkbox"
                      value={m}
                      {...form.register("methods")}
                    />
                    {labels[m]}
                  </label>
                ))}
                <Problem message={form.formState.errors.methods?.message} />
              </fieldset>
            </>
          )}
        </>
      )}
      <Problem message={error} />
      <div className="sticky bottom-0 py-3 bg-white">
        <Button className="w-full" loading={pending}>
          {confirm ? titles[action] : "Save item"}
        </Button>
      </div>
    </Form>
  );
}
