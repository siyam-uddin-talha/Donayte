import { usePageTitle } from "src/hooks/use-page-title";
import { ReportView } from "src/sections/report/view";
export default function ReceiverPage() {
  usePageTitle("Demo receiver");
  return <ReportView receiver />;
}
