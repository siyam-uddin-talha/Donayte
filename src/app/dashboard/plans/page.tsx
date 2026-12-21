import { usePageTitle } from "src/hooks/use-page-title";
import { PlanView } from "src/sections/plan/view";
export default function PlanPage() {
  usePageTitle("Plans");
  return <PlanView />;
}
