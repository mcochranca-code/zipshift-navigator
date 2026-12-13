import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { AlertCircle, Home } from "lucide-react";
import { useLocation } from "wouter";

export default function NotFound() {
  const [, setLocation] = useLocation();

  const handleGoHome = () => {
    setLocation("/");
  };

  return (
    <div className="min-h-screen w-full flex items-center justify-center bg-gradient-to-br from-[var(--zs-theme-muted)] to-[var(--zs-theme-muted)]">
      <Card className="w-full max-w-lg mx-4 shadow-lg border-0 bg-white/80 backdrop-blur-sm">
        <CardContent className="pt-8 pb-8 text-center">
          <div className="flex justify-center mb-6">
            <div className="relative">
              <div className="absolute inset-0 bg-[var(--zs-color-danger-soft)] rounded-full animate-pulse" />
              <AlertCircle className="relative h-16 w-16 text-[var(--zs-color-danger-text)]" />
            </div>
          </div>

          <h1 className="text-4xl font-bold text-[var(--zs-theme-text)] mb-2">404</h1>

          <h2 className="text-xl font-semibold text-[var(--zs-theme-text)] mb-4">
            Page Not Found
          </h2>

          <p className="text-[var(--zs-theme-muted)] mb-8 leading-relaxed">
            Sorry, the page you are looking for doesn't exist.
            <br />
            It may have been moved or deleted.
          </p>

          <div className="flex flex-col sm:flex-row gap-3 justify-center">
            <Button
              onClick={handleGoHome}
              className="bg-[var(--zs-theme-primary)] hover:bg-[var(--zs-theme-primary)] text-white px-6 py-2.5 rounded-lg transition-all duration-200 shadow-md hover:shadow-lg"
            >
              <Home className="w-4 h-4 mr-2" />
              Go Home
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
