import { usePageTitle } from "src/hooks/use-page-title";
import { SignInView } from "src/sections/auth/view";
export default function SignInPage() {
  usePageTitle("Sign in");
  return <SignInView />;
}
