import { ClipboardList, Link2, Package, Send } from "lucide-react";
import { paths } from "src/routes/paths";
export const pages = [
  { to: paths.items, title: "Items", Icon: Package },
  { to: paths.plans, title: "Plans", Icon: ClipboardList },
  { to: paths.links, title: "Links", Icon: Link2 },
  { to: paths.reports, title: "Reports", Icon: Send },
];
