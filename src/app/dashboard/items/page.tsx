import { usePageTitle } from "src/hooks/use-page-title";
import { ItemView } from "src/sections/item/view";
export default function ItemPage() {
  usePageTitle("Items");
  return <ItemView />;
}
