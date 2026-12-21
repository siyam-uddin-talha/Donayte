export const labels = {
  full: "Pay in full",
  split: "Part now, rest monthly",
  monthly: "Monthly only",
  later: "Part now, rest later",
};
export type Method = keyof typeof labels;
export const methods = Object.keys(labels) as Method[];
export type Product = {
  name: string;
  price: number;
  minimum: number;
  methods: Method[];
  organization: string;
  account: string;
};
