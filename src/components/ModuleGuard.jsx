import React, { useEffect, useRef } from "react";
import { Outlet, Link, Navigate, useLocation } from "react-router-dom";
import { ShieldAlert } from "lucide-react";
import { useAuth } from "@/lib/AuthContext";
import { MODULES, canAccess, moduleForPath } from "@/lib/permissions";

// Blocks the route when the signed-in member has not been assigned that module. The first
// time the block is met for a path, the account is silently re-read from the server so a
// module an administrator has just saved opens without signing in again or unmounting routes.
export default function ModuleGuard() {
  const { user, checkUserAuth } = useAuth();
  const location = useLocation();
  const recheckedKeyRef = useRef("");
  const moduleKey = moduleForPath(location.pathname);
  const blocked = !!moduleKey && !canAccess(user, moduleKey);
  const guardKey = `${user?.id || ""}:${location.pathname}`;

  useEffect(() => {
    if (!blocked || !user?.id) return;
    if (recheckedKeyRef.current === guardKey) return;
    recheckedKeyRef.current = guardKey;
    checkUserAuth?.({ silent: true });
  }, [blocked, guardKey, user?.id, checkUserAuth]);

  if (!user?.id) {
    return <Navigate to="/" replace />;
  }

  if (!blocked) return <Outlet />;

  const allowed = MODULES.filter((m) => !m.adminOnly && canAccess(user, m.key));

  return (
    <div className="p-4 sm:p-6">
      <div className="max-w-xl bg-white rounded-2xl border border-slate-200 p-5 sm:p-6">
        <div className="flex items-center gap-2 mb-2">
          <ShieldAlert className="w-5 h-5 text-amber-500" />
          <h2 className="text-lg font-semibold text-slate-800">Access Restricted</h2>
        </div>
        <p className="text-sm text-slate-500 mb-4">
          Module not assigned. Ask an administrator in User Management.
        </p>
        {allowed.length > 0 ? (
          <div className="flex flex-wrap gap-2">
            {allowed.map((m) => (
              <Link
                key={m.key}
                to={m.path}
                className="inline-flex items-center min-h-[40px] px-3.5 py-1.5 rounded-full bg-[#fdf7ef] border border-[#efd5b6] text-sm font-medium text-[#51426e] hover:bg-[#f9ca76]/35"
              >
                {m.label}
              </Link>
            ))}
          </div>
        ) : (
          <p className="text-sm text-slate-400">No modules assigned.</p>
        )}
      </div>
    </div>
  );
}
