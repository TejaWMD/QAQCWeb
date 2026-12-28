import React, { useEffect, useMemo, useState } from "react";
import { base44 } from "@/api/base44Client";
import {
  listAllUsers,
  updateUserPermissions,
  updateUserDetails,
  createUserRecord,
  softDeleteUser,
} from "@/services/authService";
import { useAuth } from "@/lib/AuthContext";
import {
  APP_ROLES,
  MODULES,
  ASSIGNABLE_MODULE_KEYS,
  isAdminUser,
  isEffectiveAdmin,
  effectiveModuleKeys,
} from "@/lib/permissions";
import { logHistory } from "@/lib/historyLog";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableHeader,
  TableRow,
  TableHead,
  TableBody,
  TableCell,
} from "@/components/ui/table";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Users,
  Search,
  ShieldCheck,
  Save,
  UserPlus,
  CheckSquare,
  Square,
  CheckCircle2,
  AlertCircle,
  SlidersHorizontal,
  Building2,
  UserCheck,
  Shield,
  Eye,
  EyeOff,
} from "lucide-react";
import { toast } from "sonner";

const ASSIGNABLE_MODULES = MODULES.filter((m) => !m.adminOnly && m.key !== "attention_dashboard");
const ASSIGNABLE_OPTIONAL_KEYS = ASSIGNABLE_MODULE_KEYS.filter((k) => k !== "attention_dashboard");

const initialDraftForUser = (u) => {
  if (!u) return [];
  const base = Array.isArray(u.permissions) && u.permissions.length > 0
    ? u.permissions
    : effectiveModuleKeys(u);
  return base.filter((k) => k !== "attention_dashboard");
};

export default function UserManagement() {
  const { user: currentUser, checkUserAuth } = useAuth();
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("all");
  const [deptFilter, setDeptFilter] = useState("all");
  const [moduleSearch, setModuleSearch] = useState("");
  const [selectedUserId, setSelectedUserId] = useState(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [draftPermissions, setDraftPermissions] = useState([]);
  const [saving, setSaving] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [feedback, setFeedback] = useState(null);

  // Add User modal state
  const [addOpen, setAddOpen] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [newUser, setNewUser] = useState({
    id: "",
    name: "",
    email: "",
    password: "",
    role: "staff",
    role_label: "",
    dept: "",
    avatar_initials: "",
  });
  const [creating, setCreating] = useState(false);

  const loadUsers = async (showToast = false) => {
    setLoading(true);
    try {
      const list = await listAllUsers();
      setUsers(list);
      if (selectedUserId) {
        const refreshed = list.find((u) => u.id === selectedUserId);
        if (refreshed) {
          setDraftPermissions(initialDraftForUser(refreshed));
        }
      }
      if (showToast) {
        toast.success(`Loaded ${list.length} user(s) from Supabase.`);
      }
    } catch (err) {
      const msg = err?.message || "Failed to load users from Supabase.";
      toast.error(msg);
      setFeedback({ type: "error", message: msg });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let active = true;
    loadUsers(false);
    let timer = null;
    const unsub = base44.entities.User.subscribe(() => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        listAllUsers()
          .then((list) => {
            if (active) setUsers(list);
          })
          .catch((err) => {
            console.warn("[UserManagement] Realtime refresh failed:", err?.message || err);
          });
      }, 350);
    });
    return () => {
      active = false;
      if (timer) clearTimeout(timer);
      unsub?.();
    };
  }, []);

  const selectedUser = useMemo(
    () => users.find((u) => u.id === selectedUserId) || null,
    [users, selectedUserId]
  );

  const openUserDrawer = (u) => {
    setSelectedUserId(u.id);
    setDraftPermissions(initialDraftForUser(u));
    setModuleSearch("");
    setFeedback(null);
    setDrawerOpen(true);
  };

  const departments = useMemo(() => {
    return [...new Set(users.map((u) => u.dept).filter(Boolean))].sort();
  }, [users]);

  const stats = useMemo(() => {
    const admins = users.filter((u) => isAdminUser(u)).length;
    const staff = users.length - admins;
    return {
      total: users.length,
      admins,
      staff,
      depts: departments.length,
    };
  }, [users, departments]);

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((u) => {
      if (roleFilter === "admin" && !isAdminUser(u)) return false;
      if (roleFilter === "staff" && isAdminUser(u)) return false;
      if (deptFilter !== "all" && (u.dept || "") !== deptFilter) return false;
      if (!q) return true;
      return (
        (u.name || "").toLowerCase().includes(q) ||
        (u.email || "").toLowerCase().includes(q) ||
        (u.dept || "").toLowerCase().includes(q) ||
        (u.role_label || "").toLowerCase().includes(q)
      );
    });
  }, [users, search, roleFilter, deptFilter]);

  const filteredModules = useMemo(() => {
    const q = moduleSearch.trim().toLowerCase();
    if (!q) return ASSIGNABLE_MODULES;
    return ASSIGNABLE_MODULES.filter(
      (m) =>
        m.label.toLowerCase().includes(q) ||
        m.description.toLowerCase().includes(q) ||
        m.key.toLowerCase().includes(q)
    );
  }, [moduleSearch]);

  const toggleModule = (key) => {
    setFeedback(null);
    setDraftPermissions((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const selectAllModules = () => {
    setFeedback(null);
    setDraftPermissions([...ASSIGNABLE_OPTIONAL_KEYS]);
  };

  const clearAllModules = () => {
    setFeedback(null);
    setDraftPermissions([]);
  };

  const handleSavePermissions = async () => {
    if (!selectedUser) return;
    setSaving(true);
    setFeedback(null);
    try {
      const permissionsToSave = [...new Set(["attention_dashboard", ...draftPermissions])];
      const updated = await updateUserPermissions(selectedUser.id, permissionsToSave);
      setUsers((prev) => prev.map((u) => (u.id === updated.id ? updated : u)));
      setDraftPermissions(initialDraftForUser(updated));
      if (updated.id === currentUser?.id) {
        await checkUserAuth();
      }
      logHistory({
        user: currentUser,
        module: "User Management",
        action: "Updated",
        entity: "User",
        recordId: updated.id,
        details: `Updated module access for ${updated.name} (${permissionsToSave.length} modules)`,
      }).catch(() => {});
      const msg = `Saved module access for ${updated.name}.`;
      setFeedback({ type: "success", message: msg });
      toast.success(msg);
    } catch (err) {
      const msg = err?.message || "Failed to save permissions.";
      setFeedback({ type: "error", message: msg });
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  };

  const handleRoleChange = async (u, nextRole) => {
    if (actionBusy) return;
    setActionBusy(true);
    setFeedback(null);
    try {
      const updated = await updateUserDetails(u.id, { role: nextRole });
      setUsers((prev) => prev.map((x) => (x.id === updated.id ? updated : x)));
      if (updated.id === currentUser?.id) {
        await checkUserAuth();
      }
      logHistory({
        user: currentUser,
        module: "User Management",
        action: "Updated",
        entity: "User",
        recordId: updated.id,
        details: `Changed access level for ${updated.name}`,
        oldValue: u.role,
        newValue: nextRole,
      }).catch(() => {});
      const msg = `${updated.name} role updated to ${nextRole}.`;
      setFeedback({ type: "success", message: msg });
      toast.success(msg);
    } catch (err) {
      const msg = err?.message || "Failed to update role.";
      setFeedback({ type: "error", message: msg });
      toast.error(msg);
    } finally {
      setActionBusy(false);
    }
  };

  const handleAppRoleChange = async (u, nextAppRole) => {
    if (actionBusy) return;
    setActionBusy(true);
    setFeedback(null);
    try {
      const roleDef = APP_ROLES.find((r) => r.key === nextAppRole);
      const nextPermissions = roleDef
        ? [...new Set(["attention_dashboard", ...roleDef.preset])]
        : undefined;
      const updated = await updateUserDetails(u.id, {
        app_role: nextAppRole === "custom" ? "" : nextAppRole,
        ...(roleDef ? { role_label: roleDef.label, permissions: nextPermissions } : {}),
      });
      setUsers((prev) => prev.map((x) => (x.id === updated.id ? updated : x)));
      if (selectedUserId === updated.id) {
        setDraftPermissions(initialDraftForUser(updated));
      }
      if (updated.id === currentUser?.id) {
        await checkUserAuth();
      }
      logHistory({
        user: currentUser,
        module: "User Management",
        action: "Updated",
        entity: "User",
        recordId: updated.id,
        details: `Updated factory role for ${updated.name} to ${roleDef?.label || "Custom"}`,
        oldValue: u.app_role || "custom",
        newValue: nextAppRole,
      }).catch(() => {});
      const msg = `${updated.name} factory role updated to ${roleDef?.label || "Custom"}.`;
      setFeedback({ type: "success", message: msg });
      toast.success(msg);
    } catch (err) {
      const msg = err?.message || "Failed to update factory role.";
      setFeedback({ type: "error", message: msg });
      toast.error(msg);
    } finally {
      setActionBusy(false);
    }
  };

  const handleToggleSuspend = async (u) => {
    if (actionBusy) return;
    const nextStatus = u.status === "suspended" ? "active" : "suspended";
    setActionBusy(true);
    setFeedback(null);
    try {
      const updated = await updateUserDetails(u.id, { status: nextStatus });
      setUsers((prev) => prev.map((x) => (x.id === updated.id ? updated : x)));
      logHistory({
        user: currentUser,
        module: "User Management",
        action: "Updated",
        entity: "User",
        recordId: updated.id,
        details: `Changed user status for ${updated.name}`,
        oldValue: u.status || "active",
        newValue: nextStatus,
      }).catch(() => {});
      const msg = `${updated.name} is now ${nextStatus}.`;
      setFeedback({ type: "success", message: msg });
      toast.success(msg);
    } catch (err) {
      toast.error(err?.message || "Failed to update user status.");
    } finally {
      setActionBusy(false);
    }
  };

  const handleDeleteUser = async (u) => {
    if (actionBusy) return;
    if (!window.confirm(`Remove user "${u.name}" (${u.email})? They will lose access immediately.`)) return;
    setActionBusy(true);
    try {
      await softDeleteUser(u.id);
      setUsers((prev) => prev.filter((x) => x.id !== u.id));
      setSelectedUserId(null);
      setDrawerOpen(false);
      logHistory({
        user: currentUser,
        module: "User Management",
        action: "Deleted",
        entity: "User",
        recordId: u.id,
        details: `Removed user ${u.name} (${u.email})`,
      }).catch(() => {});
      toast.success(`Removed user ${u.name}.`);
    } catch (err) {
      toast.error(err?.message || "Failed to remove user.");
    } finally {
      setActionBusy(false);
    }
  };

  const handleCreateUser = async (e) => {
    e.preventDefault();
    if (!newUser.name.trim() || !newUser.email.trim() || !newUser.password.trim()) {
      return toast.error("Name, email, and password are required.");
    }
    setCreating(true);
    setFeedback(null);
    try {
      const created = await createUserRecord({
        ...newUser,
        permissions: newUser.role === "admin" ? ["*"] : ["attention_dashboard"],
      });
      setUsers((prev) => [...prev, created]);
      setNewUser({
        id: "",
        name: "",
        email: "",
        password: "",
        role: "staff",
        role_label: "",
        dept: "",
        avatar_initials: "",
      });
      setAddOpen(false);
      logHistory({
        user: currentUser,
        module: "User Management",
        action: "Created",
        entity: "User",
        recordId: created.id,
        details: `Created user ${created.name} (${created.email})`,
      }).catch(() => {});
      toast.success(`User "${created.name}" created in Supabase.`);
      openUserDrawer(created);
    } catch (err) {
      const msg = err?.message || "Failed to create user.";
      toast.error(msg);
    } finally {
      setCreating(false);
    }
  };

  if (!isEffectiveAdmin(currentUser)) {
    return (
      <div className="min-h-screen bg-[#F6F8FC] p-4 sm:p-6 flex items-start justify-center">
        <div className="max-w-xl w-full bg-white rounded-xl border border-[#E2E8F0] p-5 sm:p-6">
          <h2 className="text-base font-semibold text-[#0F294A]">Admin Access Required</h2>
          <p className="text-sm text-[#64748B] mt-1">Only administrators can manage users and module access.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F6F8FC] p-4 sm:p-6 space-y-4 sm:space-y-5">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <h2 className="text-[#0F294A] text-lg sm:text-xl font-semibold">User Management</h2>
        <Button
          onClick={() => setAddOpen(true)}
          className="w-full sm:w-auto min-h-[40px] bg-[#0F294A] hover:bg-[#193B68] text-white"
        >
          <UserPlus className="w-4 h-4 mr-1.5" />
          Add User
        </Button>
      </div>

      {/* Summary KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-white rounded-xl border border-[#E2E8F0] p-3.5 sm:p-4 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[11px] uppercase tracking-wider font-semibold text-[#64748B] truncate">Total Users</p>
            <p className="text-2xl font-bold text-[#0F294A] mt-1">{stats.total}</p>
          </div>
          <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-lg bg-[#EFF6FF] text-[#1D4ED8] flex items-center justify-center shrink-0">
            <Users className="w-4 h-4 sm:w-5 sm:h-5" />
          </div>
        </div>

        <div className="bg-white rounded-xl border border-[#E2E8F0] p-3.5 sm:p-4 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[11px] uppercase tracking-wider font-semibold text-[#64748B] truncate">Admins</p>
            <p className="text-2xl font-bold text-[#0F294A] mt-1">{stats.admins}</p>
          </div>
          <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-lg bg-[#ECFDF5] text-[#059669] flex items-center justify-center shrink-0">
            <Shield className="w-4 h-4 sm:w-5 sm:h-5" />
          </div>
        </div>

        <div className="bg-white rounded-xl border border-[#E2E8F0] p-3.5 sm:p-4 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[11px] uppercase tracking-wider font-semibold text-[#64748B] truncate">Staff</p>
            <p className="text-2xl font-bold text-[#0F294A] mt-1">{stats.staff}</p>
          </div>
          <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-lg bg-[#F1F5F9] text-[#334155] flex items-center justify-center shrink-0">
            <UserCheck className="w-4 h-4 sm:w-5 sm:h-5" />
          </div>
        </div>

        <div className="bg-white rounded-xl border border-[#E2E8F0] p-3.5 sm:p-4 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[11px] uppercase tracking-wider font-semibold text-[#64748B] truncate">Departments</p>
            <p className="text-2xl font-bold text-[#0F294A] mt-1">{stats.depts}</p>
          </div>
          <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-lg bg-[#FFFBEB] text-[#D97706] flex items-center justify-center shrink-0">
            <Building2 className="w-4 h-4 sm:w-5 sm:h-5" />
          </div>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="bg-white rounded-xl border border-[#E2E8F0] p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-end gap-3">
        <div className="flex-1 min-w-0 space-y-1">
          <span className="text-[11px] font-medium text-[#64748B]">Search</span>
          <div className="relative">
            <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Name, email, dept, or role..."
              className="pl-9 bg-white border-[#E2E8F0] text-[#0F294A] h-10 sm:h-9 w-full"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 sm:contents gap-3">
          <div className="w-full sm:w-[150px] space-y-1">
            <span className="text-[11px] font-medium text-[#64748B]">Role</span>
            <Select value={roleFilter} onValueChange={setRoleFilter}>
              <SelectTrigger className="bg-white border-[#E2E8F0] text-[#0F294A] h-10 sm:h-9 w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="bg-white border-[#E2E8F0] text-[#0F294A]">
                <SelectItem value="all">All roles</SelectItem>
                <SelectItem value="admin">Admin</SelectItem>
                <SelectItem value="staff">Staff</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="w-full sm:w-[180px] space-y-1">
            <span className="text-[11px] font-medium text-[#64748B]">Department</span>
            <Select value={deptFilter} onValueChange={setDeptFilter}>
              <SelectTrigger className="bg-white border-[#E2E8F0] text-[#0F294A] h-10 sm:h-9 w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="bg-white border-[#E2E8F0] text-[#0F294A]">
                <SelectItem value="all">All departments</SelectItem>
                {departments.map((d) => (
                  <SelectItem key={d} value={d}>
                    {d}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
      </div>

      {/* User Directory: Table on md+, Cards on mobile */}
      <div className="bg-white rounded-xl border border-[#E2E8F0] overflow-hidden">
        {loading ? (
          <div className="flex justify-center py-12">
            <div className="w-8 h-8 border-4 border-[#E2E8F0] border-t-[#0F294A] rounded-full animate-spin" />
          </div>
        ) : filteredUsers.length === 0 ? (
          <div className="py-12 text-center text-sm text-[#64748B]">
            No matching users found.
          </div>
        ) : (
          <>
            {/* Mobile Card List */}
            <div className="md:hidden divide-y divide-[#E2E8F0]">
              {filteredUsers.map((u) => {
                const admin = isAdminUser(u);
                const modCount = admin ? MODULES.length : effectiveModuleKeys(u).length;
                return (
                  <div key={u.id} className="p-4 space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-10 h-10 rounded-full bg-[#EFF6FF] text-[#1D4ED8] border border-[#BFDBFE] font-bold text-xs flex items-center justify-center shrink-0">
                          {u.avatar_initials || "U"}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-semibold text-sm text-[#0F294A] truncate">
                              {u.name}
                            </span>
                            <Badge
                              className={`text-[10px] capitalize ${
                                admin
                                  ? "bg-[#EFF6FF] text-[#1D4ED8] border border-[#BFDBFE] hover:bg-[#EFF6FF]"
                                  : "bg-[#F1F5F9] text-[#334155] border border-[#E2E8F0] hover:bg-[#F1F5F9]"
                              }`}
                            >
                              {u.role}
                            </Badge>
                            {u.status === "suspended" && (
                              <Badge className="text-[10px] bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-50">
                                Suspended
                              </Badge>
                            )}
                          </div>
                          <p className="text-xs text-[#64748B] truncate mt-0.5">{u.email}</p>
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#64748B]">
                      <span>
                        {[u.role_label, u.dept].filter(Boolean).join(" · ") || "No department"}
                      </span>
                      <span className="font-medium text-[#0F294A]">
                        {admin ? "All modules" : `${modCount} modules`}
                      </span>
                    </div>

                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => openUserDrawer(u)}
                      className="w-full min-h-[40px] bg-white border-[#E2E8F0] text-[#0F294A] hover:bg-[#F1F5F9]"
                    >
                      <SlidersHorizontal className="w-3.5 h-3.5 mr-1.5" />
                      Manage Access
                    </Button>
                  </div>
                );
              })}
            </div>

            {/* Desktop / Tablet Table */}
            <div className="hidden md:block">
              <Table>
                <TableHeader>
                  <TableRow className="border-[#E2E8F0] hover:bg-transparent bg-[#F8FAFC]">
                    <TableHead className="text-[#64748B]">User</TableHead>
                    <TableHead className="text-[#64748B]">Email</TableHead>
                    <TableHead className="text-[#64748B]">Role &amp; Dept</TableHead>
                    <TableHead className="text-[#64748B]">Access</TableHead>
                    <TableHead className="text-[#64748B]">Modules</TableHead>
                    <TableHead className="text-[#64748B] text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredUsers.map((u) => {
                    const admin = isAdminUser(u);
                    const modCount = admin ? MODULES.length : effectiveModuleKeys(u).length;
                    return (
                      <TableRow
                        key={u.id}
                        className="border-[#E2E8F0] hover:bg-[#F8FAFC] cursor-pointer"
                        onClick={() => openUserDrawer(u)}
                      >
                        <TableCell className="whitespace-nowrap">
                          <div className="flex items-center gap-3">
                            <div className="w-9 h-9 rounded-full bg-[#EFF6FF] text-[#1D4ED8] border border-[#BFDBFE] font-bold text-xs flex items-center justify-center shrink-0">
                              {u.avatar_initials || "U"}
                            </div>
                            <div className="min-w-0">
                              <p className="font-semibold text-sm text-[#0F294A] truncate">{u.name}</p>
                              <p className="text-[11px] text-[#64748B] truncate">{u.id}</p>
                            </div>
                          </div>
                        </TableCell>
                        <TableCell className="text-sm text-[#334155] whitespace-nowrap">{u.email}</TableCell>
                        <TableCell className="text-sm text-[#64748B] whitespace-nowrap">
                          {[u.role_label, u.dept].filter(Boolean).join(" · ") || "—"}
                        </TableCell>
                        <TableCell className="whitespace-nowrap">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <Badge
                              className={`text-xs capitalize ${
                                admin
                                  ? "bg-[#EFF6FF] text-[#1D4ED8] border border-[#BFDBFE] hover:bg-[#EFF6FF]"
                                  : "bg-[#F1F5F9] text-[#334155] border border-[#E2E8F0] hover:bg-[#F1F5F9]"
                              }`}
                            >
                              {u.role}
                            </Badge>
                            {u.status === "suspended" && (
                              <Badge className="text-xs bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-50">
                                Suspended
                              </Badge>
                            )}
                          </div>
                        </TableCell>
                        <TableCell className="text-sm font-medium text-[#0F294A] whitespace-nowrap">
                          {admin ? `All (${MODULES.length})` : `${modCount} modules`}
                        </TableCell>
                        <TableCell className="text-right whitespace-nowrap">
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={(e) => {
                              e.stopPropagation();
                              openUserDrawer(u);
                            }}
                            className="bg-white border-[#E2E8F0] text-[#0F294A] hover:bg-[#F1F5F9]"
                          >
                            <SlidersHorizontal className="w-3.5 h-3.5 mr-1.5" />
                            Manage
                          </Button>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          </>
        )}
      </div>

      {/* Slide-over Permission & Role Drawer */}
      <Sheet open={drawerOpen} onOpenChange={setDrawerOpen}>
        <SheetContent
          side="right"
          className="w-full sm:max-w-xl bg-white border-l border-[#E2E8F0] text-[#0F294A] flex flex-col p-0 overflow-hidden"
        >
          {selectedUser && (
            <>
              <SheetHeader className="px-5 py-4 border-b border-[#E2E8F0] bg-[#F8FAFC] text-left shrink-0">
                <div className="flex items-start justify-between gap-3 pr-6">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-11 h-11 rounded-full bg-[#EFF6FF] text-[#1D4ED8] border border-[#BFDBFE] font-bold text-sm flex items-center justify-center shrink-0">
                      {selectedUser.avatar_initials || "U"}
                    </div>
                    <div className="min-w-0">
                      <SheetTitle className="text-base font-semibold text-[#0F294A] truncate">
                        {selectedUser.name}
                      </SheetTitle>
                      <SheetDescription className="text-xs text-[#64748B] truncate mt-0.5">
                        {selectedUser.email}
                        {selectedUser.dept ? ` · ${selectedUser.dept}` : ""}
                      </SheetDescription>
                    </div>
                  </div>
                </div>

                <div className="space-y-2.5 pt-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div className="space-y-1">
                      <span className="text-xs font-medium text-[#64748B]">Account Role</span>
                      <Select
                        value={selectedUser.role === "super_admin" ? "admin" : selectedUser.role === "user" ? "staff" : (selectedUser.role || "staff")}
                        onValueChange={(val) => handleRoleChange(selectedUser, val)}
                        disabled={actionBusy || selectedUser.id === currentUser?.id}
                      >
                        <SelectTrigger className="w-full h-10 sm:h-9 text-xs bg-white border-[#E2E8F0] text-[#0F294A]">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent className="bg-white border-[#E2E8F0] text-[#0F294A]">
                          <SelectItem value="staff">staff</SelectItem>
                          <SelectItem value="admin">admin</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    {!isAdminUser(selectedUser) && (
                      <div className="space-y-1">
                        <span className="text-xs font-medium text-[#64748B]">Factory Role</span>
                        <Select
                          value={selectedUser.app_role || "custom"}
                          onValueChange={(val) => handleAppRoleChange(selectedUser, val)}
                          disabled={actionBusy}
                        >
                          <SelectTrigger className="w-full h-10 sm:h-9 text-xs bg-white border-[#E2E8F0] text-[#0F294A]">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent className="bg-white border-[#E2E8F0] text-[#0F294A]">
                            <SelectItem value="custom">Custom / Unassigned</SelectItem>
                            {APP_ROLES.map((r) => (
                              <SelectItem key={r.key} value={r.key}>{r.label}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                    )}
                  </div>

                  {selectedUser.id !== currentUser?.id && (
                    <div className="flex items-center gap-2 pt-1">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={actionBusy}
                        onClick={() => handleToggleSuspend(selectedUser)}
                        className="flex-1 sm:flex-none min-h-[38px] sm:min-h-[34px] text-xs border-[#E2E8F0]"
                      >
                        {selectedUser.status === "suspended" ? "Reactivate" : "Suspend"}
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={actionBusy}
                        onClick={() => handleDeleteUser(selectedUser)}
                        className="flex-1 sm:flex-none min-h-[38px] sm:min-h-[34px] text-xs border-rose-200 text-rose-600 hover:bg-rose-50 hover:text-rose-700"
                      >
                        Remove User
                      </Button>
                    </div>
                  )}
                </div>
              </SheetHeader>

              <div className="flex-1 overflow-y-auto px-4 sm:px-5 py-4 space-y-4">
                {feedback && (
                  <div
                    className={`p-3 rounded-lg border flex items-center gap-2.5 text-sm ${
                      feedback.type === "success"
                        ? "bg-[#ECFDF5] border-[#A7F3D0] text-[#065F46]"
                        : "bg-rose-50 border-rose-200 text-rose-700"
                    }`}
                  >
                    {feedback.type === "success" ? (
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                    ) : (
                      <AlertCircle className="w-4 h-4 shrink-0" />
                    )}
                    <span>{feedback.message}</span>
                  </div>
                )}

                {isAdminUser(selectedUser) ? (
                  <div className="p-4 rounded-xl bg-[#EFF6FF] border border-[#BFDBFE] flex items-start gap-3">
                    <ShieldCheck className="w-5 h-5 text-[#1D4ED8] shrink-0 mt-0.5" />
                    <div className="text-sm text-[#334155]">
                      <p className="font-semibold text-[#0F294A]">Administrator Account</p>
                      <p className="text-xs text-[#64748B] mt-1">
                        Admins have access to all modules. Switch role to{" "}
                        <strong className="text-[#0F294A]">staff</strong> to assign specific modules.
                      </p>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                      <div className="relative flex-1">
                        <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
                        <Input
                          value={moduleSearch}
                          onChange={(e) => setModuleSearch(e.target.value)}
                          placeholder="Filter modules..."
                          className="pl-9 h-10 sm:h-9 bg-white border-[#E2E8F0] text-[#0F294A]"
                        />
                      </div>
                      <div className="flex items-center gap-2">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={selectAllModules}
                          className="flex-1 sm:flex-none min-h-[38px] bg-white border-[#E2E8F0] text-[#0F294A] hover:bg-[#F1F5F9]"
                        >
                          <CheckSquare className="w-3.5 h-3.5 mr-1.5" /> Select All
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={clearAllModules}
                          className="flex-1 sm:flex-none min-h-[38px] bg-white border-[#E2E8F0] text-[#0F294A] hover:bg-[#F1F5F9]"
                        >
                          <Square className="w-3.5 h-3.5 mr-1.5" /> Clear
                        </Button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {filteredModules.map((mod) => {
                        const checked = draftPermissions.includes(mod.key);
                        return (
                          <label
  key={mod.key}
  className={`flex items-start gap-2.5 p-3 rounded-xl border cursor-pointer transition-colors ${
    checked
      ? "border-[#1D4ED8]/50 bg-[#EFF6FF]"
      : "border-[#E2E8F0] bg-white hover:bg-[#F8FAFC]"
  }`}
>
  <Checkbox
    checked={checked}
    onCheckedChange={() => toggleModule(mod.key)}
    className="mt-0.5 border-[#CBD5E1] data-[state=checked]:bg-[#0F294A] data-[state=checked]:text-white data-[state=checked]:border-[#0F294A]"
  />
  <div className="min-w-0">
    <p className={`text-xs font-semibold transition-colors ${
      checked ? "text-[#0B1F38]" : "text-[#0F294A]"
    }`}>
      {mod.label}
    </p>
    <p className={`text-[11px] line-clamp-2 mt-0.5 transition-colors ${
      checked ? "text-[#1E293B]" : "text-[#64748B]"
    }`}>
      {mod.description}
    </p>
  </div>
</label>
                        );
                      })}
                    </div>
                  </>
                )}
              </div>

              {!isAdminUser(selectedUser) && (
                <div className="px-4 sm:px-5 py-3 border-t border-[#E2E8F0] bg-[#F8FAFC] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 shrink-0">
                  <span className="text-xs text-[#64748B]">
                    {draftPermissions.length} selected (+ Attention Dashboard)
                  </span>
                  <Button
                    onClick={handleSavePermissions}
                    disabled={saving}
                    className="w-full sm:w-auto min-h-[42px] bg-[#0F294A] hover:bg-[#193B68] text-white font-semibold"
                  >
                    <Save className="w-4 h-4 mr-1.5" />
                    {saving ? "Saving..." : "Save Access"}
                  </Button>
                </div>
              )}
            </>
          )}
        </SheetContent>
      </Sheet>

      {/* Add User Dialog */}
      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent className="max-w-md bg-white border-[#E2E8F0] text-[#0F294A]">
          <DialogHeader>
            <DialogTitle className="text-[#0F294A]">Add User</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleCreateUser} className="space-y-3.5">
            <div>
              <Label className="text-xs text-[#64748B]">Full Name *</Label>
              <Input
                value={newUser.name}
                onChange={(e) => setNewUser({ ...newUser, name: e.target.value })}
                placeholder="Full name"
                required
                className="mt-1 h-10 bg-white border-[#E2E8F0] text-[#0F294A]"
              />
            </div>
            <div>
              <Label className="text-xs text-[#64748B]">Email *</Label>
              <Input
                type="email"
                value={newUser.email}
                onChange={(e) => setNewUser({ ...newUser, email: e.target.value })}
                placeholder="Email address"
                required
                className="mt-1 h-10 bg-white border-[#E2E8F0] text-[#0F294A]"
              />
            </div>
            <div>
              <Label className="text-xs text-[#64748B]">Password *</Label>
              <div className="relative mt-1">
                <Input
                  type={showPassword ? "text" : "password"}
                  value={newUser.password}
                  onChange={(e) => setNewUser({ ...newUser, password: e.target.value })}
                  placeholder="Password"
                  required
                  className="h-10 bg-white border-[#E2E8F0] text-[#0F294A] pr-10"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1.5 text-[#64748B] hover:text-[#0F294A]"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <Label className="text-xs text-[#64748B]">Role</Label>
                <Select
                  value={newUser.role}
                  onValueChange={(val) => setNewUser({ ...newUser, role: val })}
                >
                  <SelectTrigger className="mt-1 h-10 bg-white border-[#E2E8F0] text-[#0F294A]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="bg-white border-[#E2E8F0] text-[#0F294A]">
                    <SelectItem value="staff">staff</SelectItem>
                    <SelectItem value="admin">admin</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label className="text-xs text-[#64748B]">Department</Label>
                <div className="mt-1">
                  <SearchableSelect
                    value={newUser.dept}
                    onValueChange={(val) => setNewUser({ ...newUser, dept: val })}
                    options={[...new Set(["QA/QC", "Production", "Warehouse", "Planning", "Maintenance", "Management", ...users.map((u) => u.dept).filter(Boolean)])]}
                    placeholder="Select dept..."
                    searchPlaceholder="Search dept..."
                    allowCustom
                    className="bg-white border-[#E2E8F0] text-[#0F294A] hover:bg-[#F8FAFC]"
                  />
                </div>
              </div>
            </div>
            <div>
              <Label className="text-xs text-[#64748B]">Role Label</Label>
              <div className="mt-1">
                <SearchableSelect
                  value={newUser.role_label}
                  onValueChange={(val) => setNewUser({ ...newUser, role_label: val })}
                  options={[...new Set(["Administrator", ...APP_ROLES.map((r) => r.label), ...users.map((u) => u.role_label).filter(Boolean)])]}
                  placeholder="Select role label..."
                  searchPlaceholder="Search role..."
                  allowCustom
                  className="bg-white border-[#E2E8F0] text-[#0F294A] hover:bg-[#F8FAFC]"
                />
              </div>
            </div>
            <DialogFooter className="pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setAddOpen(false)}
                className="w-full sm:w-auto min-h-[42px] bg-white border-[#E2E8F0] text-[#0F294A] hover:bg-[#F1F5F9]"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={creating}
                className="w-full sm:w-auto min-h-[42px] bg-[#0F294A] hover:bg-[#193B68] text-white font-semibold"
              >
                {creating ? "Creating..." : "Create User"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
