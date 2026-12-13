import type { ComponentProps } from "react";
import StaffWorkspace from "./StaffWorkspace";

type AdminDashboardProps = Omit<ComponentProps<typeof StaffWorkspace>, "role">;

/** The admin workspace; section, focus and case come from a deep link. */
export default function AdminDashboard(props: AdminDashboardProps) {
  return <StaffWorkspace role="admin" {...props} />;
}
