type Payment = {
  id: string;
  kind: string;
  state: string;
  amount: number;
  created_at: string;
  recorded: string;
  fee: number;
  intent: string | null;
};
export type Plan = {
  id: string;
  payer: string;
  email: string;
  reference: string;
  price: number;
  paid: number;
  sponsored: number;
  installment: number;
  status: string;
  next_due: string | null;
  access_token: string;
  refund_mode: string | null;
  payments: Payment[];
  items: { name: string };
};
