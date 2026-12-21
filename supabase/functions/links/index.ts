import { owner, headers, rpc } from "../_shared/runtime.ts";
import { createLink, resolveLink } from "../_shared/links.ts";
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers });
  if (req.method !== "POST")
    return new Response(null, { status: 405, headers });
  try {
    const { item, token, details } = await req.json();
    if (token)
      return Response.json(await resolveLink(item, token, rpc), { headers });
    const actor = await owner(req).catch(() => null);
    if (!actor)
      return Response.json(
        { error: "Sign in required" },
        { status: 401, headers },
      );
    return Response.json(await createLink(actor, item, details, rpc), {
      headers,
    });
  } catch {
    return Response.json({ error: "Invalid link" }, { status: 400, headers });
  }
});
