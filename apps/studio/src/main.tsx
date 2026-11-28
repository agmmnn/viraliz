import * as React from "react";
import { createRoot } from "react-dom/client";
import { installDesktopGuards } from "@/lib/desktopGuards";
import { App } from "./App";
import "./index.css";

installDesktopGuards();

createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
