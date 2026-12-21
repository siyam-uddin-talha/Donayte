import { usePageTitle } from "src/hooks/use-page-title";
import { CheckoutView } from "src/sections/checkout/view";
export default function CheckoutPage() {
  usePageTitle("Checkout");
  return <CheckoutView />;
}
