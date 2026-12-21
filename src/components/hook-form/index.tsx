import { useId, type InputHTMLAttributes, type ReactNode } from "react";
import {
  FormProvider,
  useFormContext,
  type FieldValues,
  type SubmitHandler,
  type UseFormReturn,
} from "react-hook-form";
import { z } from "zod";
export const emailSchema = z
  .string()
  .trim()
  .max(254)
  .email("Enter a valid email address.");
export const nameSchema = z.string().trim().min(1, "Enter a name.").max(100);
export function Form<T extends FieldValues>({
  methods,
  onSubmit,
  children,
  className,
}: {
  methods: UseFormReturn<T>;
  onSubmit: SubmitHandler<T>;
  children: ReactNode;
  className?: string;
}) {
  return (
    <FormProvider {...methods}>
      <form
        noValidate
        onSubmit={methods.handleSubmit(onSubmit)}
        className={className}
      >
        {children}
      </form>
    </FormProvider>
  );
}
export function Field({
  label,
  name,
  ...props
}: InputHTMLAttributes<HTMLInputElement> & { label: string; name: string }) {
  const {
    register,
    formState: { errors },
  } = useFormContext();
  const id = useId();
  const message = errors[name]?.message;
  return (
    <div className="min-w-0">
      <label className="label" htmlFor={id}>
        {label}
      </label>
      <input
        {...register(name)}
        {...props}
        id={id}
        aria-invalid={!!message}
        aria-describedby={message ? id + "-error" : undefined}
      />
      {message && (
        <p
          className="text-primary mt-1 text-sm"
          id={id + "-error"}
          role="alert"
        >
          {String(message)}
        </p>
      )}
    </div>
  );
}
