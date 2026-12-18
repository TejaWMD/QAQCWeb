import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { Bell, BellRing, CheckCheck, CheckCircle2, Clock, XCircle } from "lucide-react";
import { useAuth } from "@/lib/AuthContext";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import {
  isNotificationForUser,
  isNotificationRead,
  loadAllNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  subscribeNotifications,
} from "@/lib/notifications";
import {
  disablePushNotifications,
  enablePushNotifications,
  getPushStatus,
  showSystemNotification,
  syncPushSubscriptionIfGranted,
} from "@/lib/pushSubscription";

const POSITIVE_STATUSES = new Set(["Approved", "Resolved", "Completed", "Fulfilled"]);

const fmtTime = (iso) => {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString("en-GB", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
};

export default function NotificationBell({ compact = false, suppressToasts = false }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [allItems, setAllItems] = useState([]);
  const [pushStatus, setPushStatus] = useState({ supported: false, isSubscribed: false, permission: "default", needsIosInstall: false });
  const [pushBusy, setPushBusy] = useState(false);
  const seenIdsRef = useRef(new Set());
  const initializedRef = useRef(false);

  const refresh = useCallback(
    async (notifyNew = false) => {
      if (!user) return;
      const list = await loadAllNotifications();
      setAllItems(list);

      const mine = list.filter((n) => isNotificationForUser(n, user));
      if (!initializedRef.current) {
        mine.forEach((n) => seenIdsRef.current.add(n.id));
        initializedRef.current = true;
        return;
      }

      if (notifyNew) {
        mine.forEach((n) => {
          if (!seenIdsRef.current.has(n.id)) {
            seenIdsRef.current.add(n.id);
            if (!suppressToasts && !isNotificationRead(n, user)) {
              if (POSITIVE_STATUSES.has(n.status)) {
                toast.success(`${n.title}: ${n.message}`, { duration: 6000 });
              } else if (n.status === "Rejected") {
                toast.error(`${n.title}: ${n.message}`, { duration: 6000 });
              } else {
                toast.info(`${n.title}: ${n.message}`, { duration: 6000 });
              }
              if (typeof document !== "undefined" && document.hidden) {
                void showSystemNotification(n.title, n.message, n.id, n.path || "/downtime");
              }
            }
          }
        });
      }
    },
    [user, suppressToasts]
  );

  useEffect(() => {
    initializedRef.current = false;
    seenIdsRef.current = new Set();
    refresh(false);
    const unsub = subscribeNotifications(() => refresh(true));
    return unsub;
  }, [refresh]);

  useEffect(() => {
    if (!user) return undefined;
    let active = true;
    syncPushSubscriptionIfGranted(user)
      .then(() => getPushStatus(user))
      .then((status) => {
        if (active) setPushStatus(status);
      })
      .catch((err) => {
        console.warn("[NotificationBell] Push sync failed:", err?.message || err);
      });
    return () => {
      active = false;
    };
  }, [user]);

  useEffect(() => {
    if (suppressToasts || typeof navigator === "undefined" || !("serviceWorker" in navigator)) return undefined;
    const onSwMessage = (event) => {
      if (event.data?.type === "QAQC_OPEN_PATH_FROM_NOTIFICATION" && event.data?.path) {
        navigate(event.data.path);
      }
    };
    navigator.serviceWorker.addEventListener("message", onSwMessage);
    return () => navigator.serviceWorker.removeEventListener("message", onSwMessage);
  }, [navigate, suppressToasts]);

  const handleTogglePush = async () => {
    if (!user || pushBusy) return;
    setPushBusy(true);
    try {
      if (pushStatus.isSubscribed) {
        const res = await disablePushNotifications(user);
        setPushStatus(res.status);
        toast.info("Background push notifications turned off for this device.");
      } else {
        const res = await enablePushNotifications(user);
        setPushStatus(res.status);
        if (res.ok) {
          toast.success("Background push notifications enabled! You will be alerted even when the app is closed.");
        } else if (res.message) {
          toast.error(res.message);
        }
      }
    } catch (err) {
      toast.error(err?.message || "Failed to update push notification settings.");
    } finally {
      setPushBusy(false);
    }
  };

  const myNotifications = useMemo(
    () => allItems.filter((n) => isNotificationForUser(n, user)),
    [allItems, user]
  );

  const unreadCount = useMemo(
    () => myNotifications.filter((n) => !isNotificationRead(n, user)).length,
    [myNotifications, user]
  );

  const handleOpenItem = async (item) => {
    try {
      await markNotificationRead(item.id, user);
    } catch (err) {
      toast.error(err?.message || "Failed to mark notification as read.");
    }
    setOpen(false);
    if (item.path) navigate(item.path);
  };

  const handleMarkAll = async () => {
    try {
      await markAllNotificationsRead(user);
      await refresh(false);
    } catch (err) {
      toast.error(err?.message || "Failed to mark all notifications as read.");
    }
  };

  if (!user) return null;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          title="Notifications"
          aria-label="Notifications"
          className={`relative inline-flex items-center justify-center rounded-full border border-white/20 bg-white/10 text-[#efd5b6] hover:text-white hover:bg-white/20 transition-colors shrink-0 ${
            compact ? "w-9 h-9" : "w-10 h-10"
          }`}
        >
          <Bell className="w-4 h-4" />
          {unreadCount > 0 && (
            <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-[#ec532f] text-white text-[10px] font-bold flex items-center justify-center ring-2 ring-[#51426e]">
              {unreadCount > 99 ? "99+" : unreadCount}
            </span>
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        className="w-[calc(100vw-24px)] sm:w-96 p-0 bg-white border-2 border-[#efd5b6] text-[#51426e] shadow-2xl rounded-2xl overflow-hidden"
      >
        <div className="px-3.5 py-2.5 border-b border-[#efd5b6] bg-[#efd5b6]/40 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-[#51426e]">Notifications</span>
            {unreadCount > 0 && (
              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-[#ec532f]/15 text-[#c93b1a] border border-[#ec532f]/35">
                {unreadCount} new
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5">
            {(pushStatus.supported || pushStatus.needsIosInstall) && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={pushBusy}
                onClick={handleTogglePush}
                title={pushStatus.isSubscribed ? "Background push alerts active (click to disable)" : "Enable background push alerts even when app is closed"}
                className={`h-6 px-2 text-[11px] ${
                  pushStatus.isSubscribed
                    ? "text-[#4f7320] hover:bg-[#8eba4e]/15"
                    : "text-[#c48044] hover:bg-[#fab247]/20"
                }`}
              >
                <BellRing className="w-3.5 h-3.5 mr-1" />
                {pushStatus.isSubscribed ? "Push On" : "Push Off"}
              </Button>
            )}
            {unreadCount > 0 && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={handleMarkAll}
                className="h-8 px-2.5 text-xs text-[#51426e] hover:bg-[#efd5b6]"
              >
                <CheckCheck className="w-3.5 h-3.5 mr-1" />
                Read all
              </Button>
            )}
          </div>
        </div>
        <div className="max-h-80 overflow-y-auto divide-y divide-[#efd5b6]">
          {myNotifications.length === 0 ? (
            <p className="px-4 py-8 text-center text-sm text-[#756256]">
              No notifications.
            </p>
          ) : (
            <>
              {myNotifications.slice(0, 30).map((item) => {
                const unread = !isNotificationRead(item, user);
                const positive = POSITIVE_STATUSES.has(item.status);
                const rejected = item.status === "Rejected";
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleOpenItem(item)}
                    className={`w-full text-left px-3.5 py-2.5 flex items-start gap-2.5 transition-colors hover:bg-[#efd5b6]/40 ${
                      unread ? "bg-[#f9ca76]/20" : ""
                    }`}
                  >
                    {positive ? (
                      <CheckCircle2 className="w-4 h-4 text-[#8eba4e] shrink-0 mt-0.5" />
                    ) : rejected ? (
                      <XCircle className="w-4 h-4 text-[#ec532f] shrink-0 mt-0.5" />
                    ) : (
                      <Clock className="w-4 h-4 text-[#fab247] shrink-0 mt-0.5" />
                    )}
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className={`text-xs font-semibold ${positive ? "text-[#4f7320]" : rejected ? "text-[#c93b1a]" : "text-[#c48044]"}`}>
                          {item.title}
                        </span>
                        <span className="text-[10px] text-[#756256] shrink-0">{fmtTime(item.created_at)}</span>
                      </div>
                      <p className="text-xs text-[#3d3154] leading-snug">{item.message}</p>
                    </div>
                    {unread && <span className="w-2 h-2 rounded-full bg-[#fab247] shrink-0 mt-1.5" />}
                  </button>
                );
              })}
              {myNotifications.length > 30 && (
                <div className="px-3.5 py-2 text-center text-[11px] text-[#756256] bg-[#fdf7ef]">
                  Showing latest 30 of {myNotifications.length} notifications
                </div>
              )}
            </>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
