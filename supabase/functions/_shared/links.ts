import { sign, verify } from "./reports.ts";
import type { Rpc } from "./service.ts";
type Details = {
  name: string;
  email: string;
  reference: string;
  method: string;
};
const raw = (row: { id: string; item: string; details: Details }) =>
  JSON.stringify([
    row.id,
    row.item,
    row.details.name,
    row.details.email,
    row.details.reference,
    row.details.method,
  ]);
export async function createLink(
  actor: string,
  item: string,
  details: Details,
  rpc: Rpc
) {
  const { name, email, reference, method } = details;
  if (
    !name?.trim() ||
    name.length > 100 ||
    !reference?.trim() ||
    reference.length > 100 ||
    email.length > 254 ||
    !/^\S+@\S+\.\S+$/.test(email)
  )
    throw Error("Invalid fields");
  const row = await rpc("link_job", {
    req: {
      op: "create",
      actor,
      item,
      details: {
        name: name.trim(),
        email: email.toLowerCase(),
        reference: reference.trim(),
        method,
      },
    },
  });
  return { token: row.id + "." + (await sign(row.secret, raw(row))) };
}
export async function resolveLink(item: string, token: string, rpc: Rpc) {
  const [id, sig] = token.split(".");
  if (
    !/^[a-f0-9-]{36}\.[a-zA-Z0-9+/]{43}=$/.test(token) ||
    btoa(atob(sig)) !== sig
  )
    throw Error("Invalid link");
  const row = await rpc("link_job", { req: { op: "read", id } });
  if (
    row.item !== item ||
    row.id !== id ||
    !(await verify(row.secret, raw(row), sig))
  )
    throw Error("Invalid link");
  return row.access ? { id, access: row.access } : { id, details: row.details };
}
