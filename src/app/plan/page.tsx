import { usePageTitle } from "src/hooks/use-page-title";
import { PayerView } from "src/sections/payer/view";
export default function PayerPage() {
  usePageTitle("My plan");
  return <PayerView />;
}
