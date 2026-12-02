import React from "react";
import { Navigate } from "react-router-dom";

// Legacy login page kept as a safe redirect; authentication flows through WMD Hub SSO.
export default function Login() {
  return <Navigate to="/" replace />;
}
