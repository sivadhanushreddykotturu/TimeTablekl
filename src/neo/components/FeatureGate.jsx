import React from "react";
import { Link } from "react-router-dom";
import NeoShell from "../Shell.jsx";
import { featureOn } from "../../utils/features.js";

/** A screen that can be switched off from GitHub (see utils/features.js): old links land on a short notice. */
export default function FeatureGate({ name, children }) {
  if (featureOn(name)) return children;
  return (
    <NeoShell>
      <div className="np-empty">
        <h2 className="np-empty__title">Switched off for now</h2>
        <p className="np-empty__text">This screen is taking a break. It will be back soon.</p>
        <Link to="/home" className="np-pill">Go to Today</Link>
      </div>
    </NeoShell>
  );
}
