"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { AdminSyncWatermarkDto } from "@/domain/admin/dto";
import { adminApi } from "@/lib/admin/api-client";
import { ADMIN_SYNC_CHANNEL } from "@/lib/admin/sync-broadcast";

const SYNC_INTERVAL_MS = 2500;
const USE_FIXTURES = process.env.NEXT_PUBLIC_ADMIN_FIXTURES === "1";

type AdminLiveSyncContextValue = {
  /** Tăng mỗi khi dữ liệu nguồn thay đổi (hợp đồng mới, thanh toán, xác nhận, sự kiện mới...). */
  syncVersion: number;
  lastSyncedAt: string | null;
  counts: AdminSyncWatermarkDto["counts"] | null;
  connected: boolean;
  checkNow: () => Promise<void>;
};

const defaultContextValue: AdminLiveSyncContextValue = {
  syncVersion: 0,
  lastSyncedAt: null,
  counts: null,
  connected: false,
  checkNow: async () => {},
};

const AdminLiveSyncContext = createContext<AdminLiveSyncContextValue>(defaultContextValue);

export function AdminLiveSyncProvider({ children }: { children: ReactNode }) {
  const [syncVersion, setSyncVersion] = useState(0);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [counts, setCounts] = useState<AdminSyncWatermarkDto["counts"] | null>(null);
  const [connected, setConnected] = useState(false);

  const lastRevisionRef = useRef<string | null>(null);
  const inFlightRef = useRef(false);

  const checkNow = useCallback(async () => {
    if (USE_FIXTURES || inFlightRef.current) return;
    inFlightRef.current = true;
    try {
      const res = await adminApi.sync();
      setConnected(true);
      setLastSyncedAt(res.checkedAt);
      setCounts(res.counts);

      if (lastRevisionRef.current === null) {
        lastRevisionRef.current = res.revision;
      } else if (lastRevisionRef.current !== res.revision) {
        lastRevisionRef.current = res.revision;
        setSyncVersion((v) => v + 1);
      }
    } catch {
      setConnected(false);
    } finally {
      inFlightRef.current = false;
    }
  }, []);

  useEffect(() => {
    if (USE_FIXTURES) return;
    let active = true;

    const runIfVisible = () => {
      if (active && !document.hidden) {
        void checkNow();
      }
    };

    // Lấy mốc watermark ban đầu ngay sau khi mount
    const initTimer = window.setTimeout(runIfVisible, 300);
    const interval = window.setInterval(runIfVisible, SYNC_INTERVAL_MS);

    document.addEventListener("visibilitychange", runIfVisible);
    window.addEventListener("focus", runIfVisible);

    let channel: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== "undefined") {
      try {
        channel = new BroadcastChannel(ADMIN_SYNC_CHANNEL);
        channel.onmessage = () => {
          if (active) void checkNow();
        };
      } catch {
        channel = null;
      }
    }

    return () => {
      active = false;
      window.clearTimeout(initTimer);
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", runIfVisible);
      window.removeEventListener("focus", runIfVisible);
      channel?.close();
    };
  }, [checkNow]);

  const value = useMemo(
    () => ({ syncVersion, lastSyncedAt, counts, connected, checkNow }),
    [syncVersion, lastSyncedAt, counts, connected, checkNow],
  );

  return <AdminLiveSyncContext.Provider value={value}>{children}</AdminLiveSyncContext.Provider>;
}

export function useAdminLiveSync(): AdminLiveSyncContextValue {
  return useContext(AdminLiveSyncContext);
}
