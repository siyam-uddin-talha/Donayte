import { db } from "src/lib/supabase";

export async function request(
  token: string,
  action: string,
  args: object = {},
) {
  const result = await db?.functions.invoke("payer", {
    body: { ...args, token, action },
  });
  if (!result || result.error)
    throw Error(
      "Unable to complete this request. Refresh your plan before retrying.",
    );
  return result.data;
}
