import "../ui/tokens.css";
import "../index.css";
import "../ui/styles.css";
import { StrictMode } from "react";
import ReactDOM from "react-dom/client";
import { CatalogPage } from "./CatalogPage";

/** Development-only entry (http://localhost:5175/catalog.html). Not part of the production build. */
const root = document.getElementById("root");
if (!root) throw new Error("Root element not found");
ReactDOM.createRoot(root).render(
  <StrictMode>
    <CatalogPage />
  </StrictMode>
);
