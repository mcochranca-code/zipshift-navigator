import type { ComponentProps } from "react";
import StaffWorkspace from "./StaffWorkspace";

type ResearcherAnalyticsProps = Omit<ComponentProps<typeof StaffWorkspace>, "role">;

/** The researcher workspace; section, focus and case come from a deep link. */
export default function ResearcherAnalytics(props: ResearcherAnalyticsProps) {
  return <StaffWorkspace role="researcher" {...props} />;
}
