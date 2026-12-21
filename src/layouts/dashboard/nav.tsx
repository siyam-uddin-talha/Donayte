import { NavLink } from "react-router-dom";
import { pages } from "src/layouts/config-nav-dashboard";
export function DashboardNav() {
  return (
    <nav
      aria-label="Workspace"
      className="bg-white shrink-0 border-b md:border-r md:w-48 xl:w-60 p-2 md:p-4 flex md:flex-col gap-1 overflow-auto"
    >
      <p className="eyebrow hidden md:block px-3 my-4">Workspace</p>
      {pages.map(({ to, title, Icon }) => (
        <NavLink
          key={to}
          to={to}
          className={({ isActive }) =>
            "flex flex-1 md:flex-none flex-col md:flex-row items-center gap-1 md:gap-2 text-xs md:text-sm font-medium px-1.5 py-3 md:px-3 border-l-2 " +
            (isActive
              ? "bg-white text-primary border-primary"
              : "border-transparent hover:bg-gray-100")
          }
        >
          <Icon size={17} />
          {title}
        </NavLink>
      ))}
    </nav>
  );
}
