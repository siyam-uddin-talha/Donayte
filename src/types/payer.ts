export type Plan = {
  organization: string;
  item: string;
  account: string;
  price: number;
  paid: number;
  sponsored: number;
  rate: number;
  months: number;
  next: string | null;
  status: string;
  missed: boolean;
  minimum: number;
  history: { date: string; amount: number; state: string; kind: string }[];
};
export type Action =
  "pay" | "payoff" | "change" | "replace" | "pause" | "resume" | "cancel";
