import { lazy } from "react";
import { Route, Routes } from "react-router-dom";
import Layout from "src/app/dashboard/layout";
import { paths } from "./paths";
const Item = lazy(() => import("src/app/dashboard/items/page"));
const Plan = lazy(() => import("src/app/dashboard/plans/page"));
const LinkForm = lazy(() => import("src/app/dashboard/links/page"));
const Report = lazy(() => import("src/app/dashboard/reports/page"));
const Receiver = lazy(() => import("src/app/dashboard/receiver/page"));
const Checkout = lazy(() => import("src/app/pay/page"));
const Payer = lazy(() => import("src/app/plan/page"));
export function AppRoutes() {
  return (
    <Routes>
      <Route path={paths.plan} element={<Payer />} />
      <Route path={paths.checkoutPattern} element={<Checkout />} />
      <Route element={<Layout />}>
        <Route path={paths.items} element={<Item />} />
        <Route path={paths.plansPattern} element={<Plan />} />
        <Route path={paths.links} element={<LinkForm />} />
        <Route path={paths.reports} element={<Report />} />
        <Route path={paths.receiver} element={<Receiver />} />
      </Route>
    </Routes>
  );
}
