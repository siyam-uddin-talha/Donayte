const plans = "/plans";
const pay = "/pay";
const plan = "/plan";
export const paths = {
  items: "/",
  plans,
  links: "/links",
  reports: "/reports",
  receiver: "/receiver",
  plan,
  checkoutPattern: pay + "/:id",
  plansPattern: plans + "/:id?",
  details: (id: string) => plans + "/" + id,
  checkout: (id: string, token?: string) =>
    pay + "/" + id + (token ? "#" + token : ""),
  payer: (token: string) => plan + "#" + token,
};
