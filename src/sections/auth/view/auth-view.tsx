import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Field, Form, emailSchema } from "src/components/hook-form";
import { z } from "zod";

import { Problem } from "src/components/feedback/problem";
import { Brand } from "src/components/logo";
import { Button } from "src/components/ui/button";
import { AuthLayout } from "src/layouts/auth-centered/layout";
import { db } from "src/lib/supabase";
const schema = z.object({
  email: emailSchema,
  password: z.string().min(1, "Enter your password."),
});
export function SignInView() {
  const [error, fail] = useState("");
  const form = useForm<z.infer<typeof schema>>({
    resolver: zodResolver(schema),
    defaultValues: { email: "", password: "" },
  });
  const busy = form.formState.isSubmitting;
  return (
    <AuthLayout>
      {" "}
      <section className="panel w-full max-w-md p-5 sm:p-12 space-y-8">
        <Brand />
        <div>
          <p className="eyebrow text-primary mb-2">Nonprofit workspace</p>
          <h1>Sign in</h1>
        </div>
        <Form
          methods={form}
          className="space-y-5"
          onSubmit={async (values) => {
            if (!db) return;
            fail("");
            try {
              const { error } = await db.auth.signInWithPassword(values);
              if (error) fail(error.message);
            } catch {
              fail("Unable to connect. Try again.");
            }
          }}
        >
          <Field name="email" type="email" label="Email" autoComplete="email" />
          <Field
            name="password"
            type="password"
            label="Password"
            autoComplete="current-password"
          />
          <Problem
            message={
              !db
                ? "Set the Supabase URL and public key to enable sign-in."
                : error
            }
          />
          <Button className="w-full" disabled={!db} loading={busy}>
            Sign in
          </Button>
        </Form>
      </section>
    </AuthLayout>
  );
}
