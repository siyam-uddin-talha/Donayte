import type { Rpc } from "./service.ts";
const bytes = new TextEncoder();
async function key(secret: string) {
  return crypto.subtle.importKey(
    "raw",
    bytes.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"]
  );
}
export async function sign(secret: string, raw: string) {
  const mac = await crypto.subtle.sign(
    "HMAC",
    await key(secret),
    bytes.encode(raw)
  );
  return btoa(String.fromCharCode(...new Uint8Array(mac)));
}
export async function verify(secret: string, raw: string, sig: string) {
  if (!secret || !sig) return false;
  try {
    return await crypto.subtle.verify(
      "HMAC",
      await key(secret),
      Uint8Array.from(atob(sig), (c) => c.charCodeAt(0)),
      bytes.encode(raw)
    );
  } catch {
    return false;
  }
}
export function destination(url: string, allowed: string[]) {
  const u = new URL(url);
  if (
    u.protocol !== "https:" ||
    u.username ||
    u.password ||
    u.hash ||
    !allowed.includes(u.origin)
  )
    throw Error("Destination not approved");
  return u.href;
}
export async function deliver(
  rpc: Rpc,
  actor: string | null,
  demo: string,
  allowed: string[],
  send = fetch
) {
  const row = await rpc("report_job", { req: { op: "claim", actor } });
  if (!row) return false;
  let result = "Unavailable";
  try {
    const raw = JSON.stringify(row.payload);
    const url =
      row.url === "demo"
        ? demo + "?receiver=" + row.owner
        : destination(row.url, allowed);
    const response = await send(url, {
      method: "POST",
      body: raw,
      redirect: "error",
      signal: AbortSignal.timeout(5000),
      headers: {
        "content-type": "application/json",
        "x-donayte-signature": await sign(row.secret, raw),
      },
    });
    result = response.ok ? "Delivered" : "HTTP " + response.status;
    await response.body?.cancel();
  } catch {
    result = "Unavailable";
  }
  await rpc("report_job", {
    req: { op: "finish", id: row.payload.id, attempt: row.attempt, result },
  });
  return true;
}
