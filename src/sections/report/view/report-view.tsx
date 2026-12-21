import { Loading } from "src/components/feedback/loading";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { Link } from "react-router-dom";
import { Field, Form } from "src/components/hook-form";
import { z } from "zod";

import { useReports } from "src/actions/reports";
import { Problem } from "src/components/feedback/problem";
import { Button } from "src/components/ui/button";
import { paths } from "src/routes/paths";
const schema = z.object({
  url: z
    .string()
    .trim()
    .refine(
      (v) => v === "demo" || v.startsWith("https://"),
      "Enter demo or an approved HTTPS address.",
    ),
});
export function ReportView({ receiver = false }: { receiver?: boolean }) {
  const { settings, log, send } = useReports(receiver);
  const form = useForm({
    resolver: zodResolver(schema),
    values: { url: settings.data?.destination ?? "demo" },
  });
  if (settings.isLoading || log.isLoading)
    return <Loading label="Loading reports" />;
  const action = send.isPending ? send.variables : undefined;
  return (
    <main className="max-w-5xl mx-auto p-4 sm:p-8 space-y-5">
      <h1>{receiver ? "Demo receiver" : "Reports"}</h1>
      <Link
        className="text-primary inline-block underline"
        to={receiver ? paths.reports : paths.receiver}
      >
        {receiver ? "Back to reports" : "Open demo receiver"}
      </Link>
      {!receiver && (
        <>
          <Form
            methods={form}
            className="panel p-5 space-y-4"
            onSubmit={(v) => send.mutate({ ...v, op: "settings" })}
          >
            <Field name="url" label="Report destination" />
            <p>
              Use demo for the signed test receiver or enter an approved HTTPS
              endpoint.
            </p>
            <Button
              disabled={send.isPending}
              loading={action?.op === "settings"}
            >
              Save destination
            </Button>
            {settings.data?.secret && (
              <details>
                <summary>Show signing secret</summary>
                <code>{settings.data.secret}</code>
              </details>
            )}
          </Form>
          <div className="flex flex-wrap justify-between gap-3">
            <h2>Delivery history</h2>
            <Button
              disabled={send.isPending}
              variant="outline"
              loading={action?.op === "run"}
              onClick={() => send.mutate({ op: "run" })}
            >
              Send due messages
            </Button>
          </div>
        </>
      )}
      {(send.isError || log.isError || settings.isError) && (
        <Problem message="Check the destination and report service configuration." />
      )}
      {log.data?.length === 0 && <p>No messages yet.</p>}
      {log.data?.map((r) => (
        <article className="panel space-y-3 p-5" key={r.id}>
          <div className="flex flex-wrap gap-3 items-center justify-between">
            <span className="badge">{r.payload.event}</span>
            <span>{r.payload.reference}</span>
            <time>{new Date(r.received ?? r.created_at).toLocaleString()}</time>
            {!receiver && (
              <>
                <span>
                  {r.last_result ?? "Queued"} · {r.attempts} attempts
                </span>
                <Button
                  disabled={send.isPending}
                  variant="outline"
                  loading={action?.op === "resend" && action.id === r.id}
                  onClick={() => send.mutate({ op: "resend", id: r.id })}
                >
                  Resend
                </Button>
              </>
            )}
          </div>
          <details>
            <summary>Message {r.payload.id}</summary>
            <pre className="overflow-auto bg-gray-100 p-3 mt-3">
              {JSON.stringify(r.payload, null, 2)}
            </pre>
          </details>
        </article>
      ))}
    </main>
  );
}
