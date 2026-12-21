import { type Product } from "src/types/product";
export type Item = Omit<Product, "organization" | "account"> & {
  id: string;
  locked: boolean;
  archived: boolean;
};
export type Edit = {
  action: "edit" | "create" | "delete" | "archive" | "duplicate";
  item?: Item;
};
