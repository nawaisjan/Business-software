import ReactDOM from "react-dom/client";
import { AppRoot } from "@business-suite/app";

// Developer screens (component gallery): in dev, and in the build the screenshot tests use.
const devTools = import.meta.env.DEV || import.meta.env["VITE_DEV_TOOLS"] === "1";

// window.api comes from the preload (IPC); everything else lives in packages/app.
ReactDOM.createRoot(document.getElementById("root")!).render(<AppRoot devTools={devTools} />);
