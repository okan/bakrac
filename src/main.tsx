import React from "react";
import ReactDOM from "react-dom/client";
import App from "./app/App";
import "./styles/tokens.css";
import "./styles/base.css";
import "./app/app.css";
import "./shared/shared.css";
import "./features/connections/connections.css";
import "./features/response/response.css";
import "./features/editor/editor.css";
import "./features/saved/saved.css";
import "./features/updates/updates.css";
import "./features/run/run.css";
import "./features/variables/variables.css";
import "./features/tabs/tabs.css";

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
