"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { usePathname } from "next/navigation";
import { TourOverlay } from "@/components/app/tour/TourOverlay";
import { needsScrollIntoView, rectsSignificantlyDifferent } from "@/components/app/tour/positioning";
import { TOUR_DISABLED_KEY } from "@/components/app/tour/state";
import type { TourRect, ViewportSize } from "@/components/app/tour/types";
import { ADMIN_TOURS, resolveAdminTourTab, type AdminTourStep, type AdminTourTabId } from "./admin-tours";
import { AdminTourPopover } from "./AdminTourPopover";

const ADMIN_TOUR_AUTO_MUTED_KEY = "rentflow.admin.tour.auto.muted.v1";
const TARGET_WAIT_MS = 3500;

function tabSeenKey(tabId: AdminTourTabId): string {
  return `rentflow.admin.tour.${tabId}.v1`;
}

function readStorage(key: string): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Bỏ qua khi storage bị giới hạn
  }
}

function removeStorage(key: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Bỏ qua
  }
}

function readElementRect(el: Element): TourRect {
  const r = el.getBoundingClientRect();
  return {
    top: r.top,
    left: r.left,
    width: r.width,
    height: r.height,
    right: r.right,
    bottom: r.bottom,
  };
}

function isVisibleElement(el: Element): el is HTMLElement {
  if (!(el instanceof HTMLElement)) return false;
  const r = el.getBoundingClientRect();
  if (r.width <= 0 || r.height <= 0) return false;
  const style = window.getComputedStyle(el);
  return style.display !== "none" && style.visibility !== "hidden" && style.opacity !== "0";
}

function findStepTarget(step: AdminTourStep): HTMLElement | null {
  const primary = document.querySelector(step.target);
  if (primary && isVisibleElement(primary)) return primary;
  if (step.fallbackTargets) {
    for (const sel of step.fallbackTargets) {
      const candidate = document.querySelector(sel);
      if (candidate && isVisibleElement(candidate)) return candidate;
    }
  }
  return null;
}

function subscribeReducedMotion(onStoreChange: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
  mq.addEventListener("change", onStoreChange);
  return () => mq.removeEventListener("change", onStoreChange);
}

function getReducedMotionSnapshot(): boolean {
  if (typeof window === "undefined") return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

type AdminTourContextValue = {
  currentTabId: AdminTourTabId;
  currentTabLabel: string;
  isOpen: boolean;
  hasUnseenForCurrentTab: boolean;
  openTourForCurrentTab: () => void;
  closeTour: () => void;
};

const AdminTourContext = createContext<AdminTourContextValue | null>(null);

export function useAdminTour(): AdminTourContextValue {
  const ctx = useContext(AdminTourContext);
  if (!ctx) {
    return {
      currentTabId: "overview",
      currentTabLabel: "Tổng quan",
      isOpen: false,
      hasUnseenForCurrentTab: false,
      openTourForCurrentTab: () => {},
      closeTour: () => {},
    };
  }
  return ctx;
}

export function AdminTourProvider({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const currentTabId = useMemo(() => resolveAdminTourTab(pathname), [pathname]);
  const currentTour = ADMIN_TOURS[currentTabId];

  const reducedMotion = useSyncExternalStore(
    subscribeReducedMotion,
    getReducedMotionSnapshot,
    () => false,
  );

  const [activeTabId, setActiveTabId] = useState<AdminTourTabId | null>(null);
  const [stepIndex, setStepIndex] = useState(0);
  const [targetRect, setTargetRect] = useState<TourRect | null>(null);
  const [ready, setReady] = useState(false);
  const [viewport, setViewport] = useState<ViewportSize>({ width: 1366, height: 820 });
  const [autoStartMuted, setAutoStartMuted] = useState(false);
  const [seenVersion, setSeenVersion] = useState(0);

  const popupRef = useRef<HTMLDialogElement | null>(null);
  const targetElRef = useRef<HTMLElement | null>(null);
  const lastRectRef = useRef<TourRect | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const activeTabRef = useRef<AdminTourTabId | null>(null);

  useEffect(() => {
    activeTabRef.current = activeTabId;
  }, [activeTabId]);

  const isOpen = activeTabId === currentTabId;
  const steps = currentTour.steps;
  const currentStep = isOpen && steps[stepIndex] ? steps[stepIndex] : null;

  const hasUnseenForCurrentTab = useMemo(() => {
    // Chờ mount xong (seenVersion > 0) mới đọc localStorage để SSR và lần render đầu trên client khớp nhau, tránh lỗi hydration #418
    if (seenVersion === 0) return false;
    return !readStorage(tabSeenKey(currentTabId));
  }, [currentTabId, seenVersion]);

  // Đọc cấu hình không tự mở từ localStorage sau khi mount
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setAutoStartMuted(readStorage(ADMIN_TOUR_AUTO_MUTED_KEY) === "1");
      setSeenVersion((v) => v + 1);
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  const restoreFocus = useCallback(() => {
    const prev = previousFocusRef.current;
    previousFocusRef.current = null;
    if (prev && prev.isConnected) {
      prev.focus({ preventScroll: true });
      return;
    }
    const helpBtn = document.querySelector<HTMLElement>('[data-admin-tour="topbar-help"]');
    helpBtn?.focus({ preventScroll: true });
  }, []);

  const finishTour = useCallback(
    (reason: "completed" | "skipped") => {
      writeStorage(tabSeenKey(currentTabId), reason);
      setSeenVersion((v) => v + 1);
      targetElRef.current = null;
      lastRectRef.current = null;
      setTargetRect(null);
      setReady(false);
      setActiveTabId(null);
      setStepIndex(0);
      window.setTimeout(restoreFocus, 0);
    },
    [currentTabId, restoreFocus],
  );

  const openTourForCurrentTab = useCallback(() => {
    if (document.activeElement instanceof HTMLElement) {
      previousFocusRef.current = document.activeElement;
    }
    targetElRef.current = null;
    lastRectRef.current = null;
    setTargetRect(null);
    setReady(false);
    setStepIndex(0);
    setActiveTabId(currentTabId);
  }, [currentTabId]);

  const closeTour = useCallback(() => {
    finishTour("skipped");
  }, [finishTour]);

  const handleToggleAutoStartMuted = useCallback((muted: boolean) => {
    setAutoStartMuted(muted);
    if (muted) {
      writeStorage(ADMIN_TOUR_AUTO_MUTED_KEY, "1");
    } else {
      removeStorage(ADMIN_TOUR_AUTO_MUTED_KEY);
    }
  }, []);

  // Tự động mở hướng dẫn lần đầu cho từng tab quản trị (tôn trọng rentflow.tour.disabled & tùy chọn không tự mở).
  // Không gọi setActiveTabId(null) trong timer trễ để tránh đóng nhầm hướng dẫn khi người dùng bấm nút ? sớm.
  useEffect(() => {
    if (readStorage(TOUR_DISABLED_KEY) === "1") return;
    if (readStorage(ADMIN_TOUR_AUTO_MUTED_KEY) === "1") return;
    if (readStorage(tabSeenKey(currentTabId))) return;

    const timer = window.setTimeout(() => {
      if (activeTabRef.current === currentTabId) return;
      if (readStorage(TOUR_DISABLED_KEY) === "1") return;
      if (readStorage(ADMIN_TOUR_AUTO_MUTED_KEY) === "1") return;
      if (readStorage(tabSeenKey(currentTabId))) return;

      targetElRef.current = null;
      lastRectRef.current = null;
      setTargetRect(null);
      setReady(false);
      setStepIndex(0);
      setActiveTabId(currentTabId);
    }, 450);

    return () => window.clearTimeout(timer);
  }, [currentTabId]);

  const handleNext = useCallback(() => {
    if (stepIndex >= steps.length - 1) {
      finishTour("completed");
      return;
    }
    targetElRef.current = null;
    lastRectRef.current = null;
    setStepIndex((i) => Math.min(steps.length - 1, i + 1));
  }, [stepIndex, steps.length, finishTour]);

  const handlePrev = useCallback(() => {
    if (stepIndex <= 0) return;
    targetElRef.current = null;
    lastRectRef.current = null;
    setStepIndex((i) => Math.max(0, i - 1));
  }, [stepIndex]);

  // Tìm phần tử đích, cuộn vào tầm nhìn và theo dõi thay đổi vị trí bằng rAF + ResizeObserver
  useEffect(() => {
    if (!isOpen || !currentStep) return;

    let cancelled = false;
    let rafId: number | null = null;
    let resizeObserver: ResizeObserver | null = null;
    let mutationObserver: MutationObserver | null = null;
    let waitTimer: ReturnType<typeof setTimeout> | null = null;
    let settleTimer: ReturnType<typeof setTimeout> | null = null;
    let listenersAttached = false;

    const updateMeasurement = () => {
      if (cancelled) return;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      setViewport((prev) => (prev.width !== vw || prev.height !== vh ? { width: vw, height: vh } : prev));

      const el = targetElRef.current;
      if (!el || !el.isConnected) return;
      const nextRect = readElementRect(el);
      if (rectsSignificantlyDifferent(lastRectRef.current, nextRect)) {
        lastRectRef.current = nextRect;
        setTargetRect(nextRect);
      }
    };

    const scheduleMeasure = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        updateMeasurement();
      });
    };

    const bindTarget = (el: HTMLElement) => {
      if (cancelled) return;
      mutationObserver?.disconnect();
      mutationObserver = null;
      if (waitTimer) {
        clearTimeout(waitTimer);
        waitTimer = null;
      }

      targetElRef.current = el;
      const vp: ViewportSize = { width: window.innerWidth, height: window.innerHeight };
      setViewport(vp);

      const initialRect = readElementRect(el);
      if (needsScrollIntoView(initialRect, vp, 92, 80)) {
        el.scrollIntoView({
          behavior: reducedMotion ? "auto" : "smooth",
          block: "center",
          inline: "nearest",
        });
      }

      const freshRect = readElementRect(el);
      lastRectRef.current = freshRect;
      setTargetRect(freshRect);
      setReady(true);

      window.addEventListener("scroll", scheduleMeasure, { capture: true, passive: true });
      window.addEventListener("resize", scheduleMeasure, { passive: true });
      listenersAttached = true;

      if (typeof ResizeObserver !== "undefined") {
        resizeObserver = new ResizeObserver(scheduleMeasure);
        resizeObserver.observe(el);
      }

      settleTimer = setTimeout(scheduleMeasure, 300);
    };

    const tryFind = (): boolean => {
      const found = findStepTarget(currentStep);
      if (found) {
        bindTarget(found);
        return true;
      }
      return false;
    };

    const startTimer = window.setTimeout(() => {
      if (cancelled) return;
      const vp: ViewportSize = { width: window.innerWidth, height: window.innerHeight };
      setViewport(vp);

      if (!tryFind()) {
        mutationObserver = new MutationObserver(() => {
          tryFind();
        });
        mutationObserver.observe(document.body, {
          childList: true,
          subtree: true,
          attributes: true,
          attributeFilter: ["data-admin-tour", "class", "style", "hidden"],
        });

        // Nếu phần tử tải chậm hoặc chưa xuất hiện (ví dụ bảng đang rỗng), hiển thị hộp hướng dẫn ở giữa màn hình thay vì kẹt
        waitTimer = setTimeout(() => {
          if (!cancelled && !targetElRef.current) {
            mutationObserver?.disconnect();
            mutationObserver = null;
            setTargetRect(null);
            setReady(true);
          }
        }, TARGET_WAIT_MS);
      }
    }, 0);

    return () => {
      cancelled = true;
      window.clearTimeout(startTimer);
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      if (waitTimer) clearTimeout(waitTimer);
      if (settleTimer) clearTimeout(settleTimer);
      mutationObserver?.disconnect();
      resizeObserver?.disconnect();
      if (listenersAttached) {
        window.removeEventListener("scroll", scheduleMeasure, { capture: true });
        window.removeEventListener("resize", scheduleMeasure);
      }
    };
  }, [isOpen, currentStep, reducedMotion]);

  // Hỗ trợ phím tắt: Esc bỏ qua, mũi tên trái/phải đổi bước
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopImmediatePropagation();
        finishTour("skipped");
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        handleNext();
      } else if (event.key === "ArrowLeft" && stepIndex > 0) {
        event.preventDefault();
        handlePrev();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [isOpen, finishTour, handleNext, handlePrev, stepIndex]);

  const value = useMemo<AdminTourContextValue>(
    () => ({
      currentTabId,
      currentTabLabel: currentTour.tabLabel,
      isOpen,
      hasUnseenForCurrentTab,
      openTourForCurrentTab,
      closeTour,
    }),
    [currentTabId, currentTour.tabLabel, isOpen, hasUnseenForCurrentTab, openTourForCurrentTab, closeTour],
  );

  return (
    <AdminTourContext.Provider value={value}>
      {children}

      {isOpen && currentStep && ready && (
        <>
          <TourOverlay
            targetRect={targetRect}
            viewport={viewport}
            fullBlock={!targetRect}
            reducedMotion={reducedMotion}
          />
          <AdminTourPopover
            tabLabel={currentTour.tabLabel}
            step={currentStep}
            stepIndex={stepIndex}
            totalSteps={steps.length}
            targetRect={targetRect}
            viewport={viewport}
            popupRef={popupRef}
            autoStartMuted={autoStartMuted}
            onToggleAutoStartMuted={handleToggleAutoStartMuted}
            onNext={handleNext}
            onPrev={handlePrev}
            onSkip={() => finishTour("skipped")}
          />
        </>
      )}
    </AdminTourContext.Provider>
  );
}
