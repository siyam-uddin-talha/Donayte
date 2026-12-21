import { type Plan } from "src/types/plan";
import { money } from "src/utils/format-money";
export const left = (p: Plan) =>
  p.status === "refunded" ? 0 : p.price - p.paid - p.sponsored;
export const cols = [
  "Payer",
  "Reference",
  "Paid",
  "Left",
  "Monthly",
  "Status",
  "Next payment",
];
export const fields = (p: Plan) => [
  p.payer,
  p.reference,
  money(p.paid),
  money(left(p)),
  p.installment ? money(p.installment) : "None",
  p.status,
  p.next_due ?? "None",
];
