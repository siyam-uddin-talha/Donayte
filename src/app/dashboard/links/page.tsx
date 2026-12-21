import { usePageTitle } from "src/hooks/use-page-title";
import { LinkFormView } from "src/sections/link/view";
export default function LinkFormPage() {
  usePageTitle("Prefilled links");
  return <LinkFormView />;
}
