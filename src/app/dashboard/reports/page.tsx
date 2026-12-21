import { usePageTitle } from "src/hooks/use-page-title";
import { ReportView } from "src/sections/report/view";
export default function ReportPage() {
  usePageTitle("Reports");
  return <ReportView />;
}
