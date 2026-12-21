import { headers, env, rpc, owner } from "../_shared/runtime.ts";
import { deliver, destination, verify } from "../_shared/reports.ts";
Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response(null, { headers });
  if (request.method !== "POST") return new Response(null, { status: 405 });
  try {
    const receiver = new URL(request.url).searchParams.get("receiver");
    if (receiver) {
      const raw = await request.text();
      const secret = await rpc("report_job", {
        req: { op: "secret", actor: receiver },
      });
      if (
        !(await verify(
          secret,
          raw,
          request.headers.get("x-donayte-signature") ?? "",
        ))
      )
        return new Response(null, { status: 403 });
      await rpc("report_job", {
        req: { op: "receive", actor: receiver, payload: JSON.parse(raw) },
      });
      return new Response(null, { status: 204 });
    }
    const allowed = (Deno.env.get("REPORT_ORIGINS") ?? "")
      .split(",")
      .map((x) => x.trim())
      .filter(Boolean);
    const worker = Deno.env.get("BILLING_SECRET");
    const actor =
      worker && request.headers.get("authorization") === "Bearer " + worker
        ? null
        : await owner(request);
    if (actor) {
      const { op, id, url } = await request.json();
      if (op === "settings")
        await rpc("report_job", {
          req: {
            op,
            actor,
            url: url === "demo" ? url : destination(url, allowed),
          },
        });
      else if (op === "resend")
        await rpc("report_job", { req: { op, actor, id } });
      else if (op !== "run") throw Error("Invalid");
    }
    for (let i = 0; i < 8; i++)
      if (
        !(await deliver(
          rpc,
          actor,
          env("SUPABASE_URL") + "/functions/v1/reports",
          allowed,
        ))
      )
        break;
    return Response.json({ ok: true }, { headers });
  } catch {
    return Response.json(
      { error: "Report unavailable" },
      { status: 400, headers },
    );
  }
});
