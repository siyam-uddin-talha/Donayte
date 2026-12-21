import { Loading } from "src/components/feedback/loading";
import { Fragment } from "react";
import SignInPage from "src/app/auth/sign-in/page";
import { useSession } from "../hooks/use-session";
export function AuthGuard({ children }: { children: React.ReactNode }) {
  const id = useSession();
  if (id === undefined) return <Loading label="Checking session" fullPage />;
  return id ? <Fragment key={id}>{children}</Fragment> : <SignInPage />;
}
