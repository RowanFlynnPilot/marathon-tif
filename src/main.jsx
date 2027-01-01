import React from "react";
import { createRoot } from "react-dom/client";
import App from "./App.jsx";
import { reportHeight } from "./embed.js";
import "./styles.css";

createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);

reportHeight();
