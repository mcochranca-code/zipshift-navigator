import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import NotFound from "@/pages/NotFound";
import { Route, Switch } from "wouter";
import ErrorBoundary from "./components/ErrorBoundary";
import { ThemeProvider } from "./contexts/ThemeContext";
import Home from "./pages/Home";
import FieldOperationsDock from "./components/field/FieldOperationsDock";
import { FieldOperationsProvider } from "./components/field/FieldOperationsContext";
import { Analytics } from "@vercel/analytics/react";
import { LiveAnnouncer, SkipLink } from "./lib/a11y";
import { StaffAccountLink } from "./components/StaffAuth";
import PartnerAckPage from "./components/PartnerAckPage";

/**
 * Invite and reset links (?invite=, ?reset=) and partner acknowledgement links (?ack=) open their
 * own screen; everything else is Home.
 */
function Landing() {
  const search = typeof window === "undefined" ? "" : window.location.search;
  const ack = new URLSearchParams(search).get("ack");
  if (ack) return <PartnerAckPage token={ack} />;
  if (/[?&](invite|reset)=/.test(search)) return <StaffAccountLink />;
  return <Home />;
}


function Router() {
  return (
    <Switch>
      <Route path={"/"} component={Landing} />
      <Route path={"/404"} component={NotFound} />
      {/* Final fallback route */}
      <Route component={NotFound} />
    </Switch>
  );
}

// NOTE: About Theme
// - First choose a default theme according to your design style (dark or light bg), than change color palette in index.css
//   to keep consistent foreground/background color across components
// - If you want to make theme switchable, pass `switchable` ThemeProvider and use `useTheme` hook

function App() {
  return (
    <ErrorBoundary>
      <FieldOperationsProvider>
        <ThemeProvider
          defaultTheme="dark"
          // switchable
        >
          <TooltipProvider>
            {/* First focusable element on every screen */}
            <SkipLink />
            <LiveAnnouncer />
            <Toaster />
            <Router />
            <FieldOperationsDock />
            <Analytics />
          </TooltipProvider>
        </ThemeProvider>
      </FieldOperationsProvider>
    </ErrorBoundary>
  );
}

export default App;
