import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource/michroma/latin-400.css";
import "@fontsource-variable/atkinson-hyperlegible-next/wght.css";
import "@fontsource/atkinson-hyperlegible-mono/latin-400.css";
import "@fontsource/atkinson-hyperlegible-mono/latin-500.css";
import App from "./App";
import { initTheme } from "./theme";
import "./styles.css";

initTheme();
createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
