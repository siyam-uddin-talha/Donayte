export type Choice = {
  method: string;
  down: number;
  monthly: number;
  months: number;
};
export type Terms = { price: number; minimum: number; methods: string[] };
export function quote(item: Terms, c: Choice) {
  const { method, down, monthly, months } = c;
  if (
    !item.methods.includes(method) ||
    ![down, monthly, months].every(
      (n) => Number.isSafeInteger(n) && n >= 0 && n <= 99999999,
    )
  )
    throw Error("Choose an available option and enter valid amounts.");
  const scheduled = method === "split" || method === "monthly";
  const base = item.price - (method === "split" ? down : 0);
  let rate = 0,
    count = 0;
  if (scheduled) {
    if (months > 0 === monthly > 0)
      throw Error("Enter a monthly amount or a term.");
    rate = months ? Math.round(base / months) : monthly;
    count = months || Math.ceil(base / rate);
    if (count < 2 || count > 120 || rate * (count - 1) >= base)
      throw Error("Choose a term from 2 to 120 months.");
    if (rate < 50 || base - rate * (count - 1) < 50)
      throw Error(
        "Each card installment must be at least $0.50. Try a different monthly amount or number of months.",
      );
    if (rate < item.minimum)
      throw Error("Increase the monthly payment to meet the minimum.");
  }
  const today =
    method === "full" ? item.price : method === "monthly" ? rate : down;
  if (
    today < 500 ||
    today > item.price ||
    (method !== "full" && today === item.price)
  )
    throw Error(
      "Pay at least $5 today. Choose full payment to pay the entire price.",
    );
  if (method === "later" && item.price - today < 50)
    throw Error("Leave at least $0.50 or pay in full.");
  return {
    today,
    left: item.price - today,
    rate,
    count,
    remaining: count - (method === "monthly" ? 1 : 0),
    last: scheduled ? base - rate * (count - 1) : 0,
  };
}

// After a partial payment, reserve at least 50 cents for the last charge.
export function nextInstallment(left: number, rate: number, months: number) {
  if (months <= 1 || left <= rate) return left;
  return Math.min(rate, left - 50);
}
