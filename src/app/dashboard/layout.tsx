import { AuthGuard } from "src/auth/guard/auth-guard";
import { DashboardLayout } from "src/layouts/dashboard/layout";
export default function Layout() {
  return (
    <AuthGuard>
      <DashboardLayout />
    </AuthGuard>
  );
}
