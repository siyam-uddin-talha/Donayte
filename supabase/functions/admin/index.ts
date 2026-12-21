import { headers, owner, rpc, provider } from "../_shared/runtime.ts";
import { manage } from "../_shared/admin.ts";
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers });
  if (req.method !== "POST") return new Response(null, { status: 405, headers });
  const actor = await owner(req).catch(() => null);
  if (!actor)
    return Response.json({ error: "Sign in required" }, { status: 401, headers });
  try {
    const body = await req.json();
    return Response.json(await manage(actor, body, rpc, provider()), {
      headers,
    });
  } catch (error) {
    if (error instanceof Error && error.message === "Refund pending")
      return Response.json({ error: "Refund pending" }, { status: 409, headers });
    return Response.json(
      { error: "Action unavailable" },
      { status: 400, headers }
    );
  }
});
