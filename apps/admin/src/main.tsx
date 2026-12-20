import * as React from "react";
import ReactDOM from "react-dom/client";
import { QueryClientProvider } from "@tanstack/react-query";
import { HashRouter } from "react-router-dom";
import { ToastProvider } from "@business-suite/ui";
import "@business-suite/ui/styles.css";
import { App } from "./App";
import { createQueryClient } from "./lib/api";

/** Our own team's panel (plans/Admin panel plan.md), served by the server at /admin/. */
const queryClient = createQueryClient();

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <HashRouter>
        <ToastProvider>
          <App />
        </ToastProvider>
      </HashRouter>
    </QueryClientProvider>
  </React.StrictMode>,
);
