import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";
import { registerServiceWorker } from "./lib/offline";

createRoot(document.getElementById("root")!).render(<App />);
// Offline-first (brief (c)9): production builds only; never caches personal endpoints (see public/sw.js).
registerServiceWorker();
