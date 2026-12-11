"use client";

import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Check, HelpCircle, X } from "lucide-react";
import { computePopupPosition } from "@/components/app/tour/positioning";
import type { PopupPosition, PopupSize, TourRect, ViewportSize } from "@/components/app/tour/types";
import type { AdminTourStep } from "./admin-tours";

type AdminTourPopoverProps = {
  tabLabel: string;
  step: AdminTourStep;
  stepIndex: number;
  totalSteps: number;
  targetRect: TourRect | null;
  viewport: ViewportSize;
  popupRef: React.RefObject<HTMLDialogElement | null>;
  autoStartMuted: boolean;
  onToggleAutoStartMuted: (muted: boolean) => void;
  onNext: () => void;
  onPrev: () => void;
  onSkip: () => void;
};

const DEFAULT_POPUP_SIZE: PopupSize = { width: 376, height: 268 };

export function AdminTourPopover({
  tabLabel,
  step,
  stepIndex,
  totalSteps,
  targetRect,
  viewport,
  popupRef,
  autoStartMuted,
  onToggleAutoStartMuted,
  onNext,
  onPrev,
  onSkip,
}: AdminTourPopoverProps) {
  const [popupSize, setPopupSize] = useState<PopupSize>(DEFAULT_POPUP_SIZE);
  const nextButtonRef = useRef<HTMLButtonElement | null>(null);
  const lastFocusedStepRef = useRef<string | null>(null);

  // Sử dụng Popover API (popover="manual") khi trình duyệt hỗ trợ để đưa hộp hướng dẫn lên top-layer
  // và không tự đóng khi người dùng thao tác bên ngoài; trình duyệt cũ dùng fallback fixed z-[9995].
  useLayoutEffect(() => {
    const el = popupRef.current;
    if (!el) return;
    if (typeof el.showPopover === "function") {
      try {
        if (!el.matches(":popover-open")) {
          el.showPopover();
        }
      } catch {
        // Bỏ qua nếu popover đã mở hoặc không hỗ trợ trong môi trường test
      }
    }
    return () => {
      if (typeof el.hidePopover === "function") {
        try {
          if (el.matches(":popover-open")) {
            el.hidePopover();
          }
        } catch {
          // Bỏ qua
        }
      }
    };
  }, [popupRef]);

  // Đo kích thước thật của popover mỗi khi đổi bước hoặc kích thước màn hình
  useLayoutEffect(() => {
    const el = popupRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      setPopupSize((prev) =>
        Math.abs(prev.width - rect.width) > 1 || Math.abs(prev.height - rect.height) > 1
          ? { width: Math.round(rect.width), height: Math.round(rect.height) }
          : prev,
      );
    }
  }, [step.id, viewport.width, viewport.height, popupRef]);

  // Chuyển focus vào nút "Tiếp tục" khi sang bước mới để hỗ trợ điều hướng bằng bàn phím
  useEffect(() => {
    if (lastFocusedStepRef.current !== step.id) {
      lastFocusedStepRef.current = step.id;
      nextButtonRef.current?.focus({ preventScroll: true });
    }
  }, [step.id]);

  const position: PopupPosition = targetRect
    ? computePopupPosition(targetRect, popupSize, viewport, step.placement ?? "auto")
    : {
        top: Math.max(16, Math.round((viewport.height - popupSize.height) / 2)),
        left: Math.max(16, Math.round((viewport.width - popupSize.width) / 2)),
        placement: "center",
        arrowOffset: 0,
      };

  const isSheet = position.placement === "sheet";
  const isLast = stepIndex >= totalSteps - 1;

  const arrowStyle: React.CSSProperties | null = (() => {
    if (isSheet || position.placement === "center") return null;
    if (position.placement === "bottom") return { top: -6, left: position.arrowOffset - 6 };
    if (position.placement === "top") return { bottom: -6, left: position.arrowOffset - 6 };
    if (position.placement === "right") return { left: -6, top: position.arrowOffset - 6 };
    return { right: -6, top: position.arrowOffset - 6 };
  })();

  const arrowBorderClass = (() => {
    if (position.placement === "bottom") return "border-t border-l border-line";
    if (position.placement === "top") return "border-b border-r border-line";
    if (position.placement === "right") return "border-b border-l border-line";
    return "border-t border-r border-line";
  })();

  return (
    <dialog
      ref={popupRef}
      popover="manual"
      role="dialog"
      aria-labelledby="admin-tour-title"
      aria-describedby="admin-tour-body"
      tabIndex={-1}
      data-admin-tour-popup="1"
      data-admin-tour-step={step.id}
      data-admin-tour-placement={position.placement}
      className={
        isSheet
          ? "fixed inset-x-3 z-[9995] m-0 block w-auto max-w-none overflow-visible rounded-2xl border border-line bg-paper p-4 text-ink shadow-[0_20px_50px_-16px_rgb(20_33_61/0.45)] outline-none"
          : "fixed z-[9995] m-0 block w-[376px] max-w-[calc(100vw-24px)] overflow-visible rounded-2xl border border-line bg-paper p-5 text-ink shadow-[0_20px_50px_-16px_rgb(20_33_61/0.45)] outline-none"
      }
      style={
        isSheet
          ? { top: position.top, bottom: "auto" }
          : { top: position.top, left: position.left, right: "auto", bottom: "auto" }
      }
    >
      {arrowStyle && (
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute h-3 w-3 rotate-45 bg-paper ${arrowBorderClass}`}
          style={arrowStyle}
        />
      )}

      {/* Hàng đầu: tên tab + bộ đếm bước + nút đóng */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/12 text-primary-strong">
            <HelpCircle size={14} aria-hidden="true" />
          </span>
          <span className="truncate text-[11px] font-bold tracking-wide text-primary-strong uppercase">
            Hướng dẫn · {tabLabel}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <span
            aria-live="polite"
            data-admin-tour-counter="1"
            className="font-mono text-xs font-bold text-ink/65 tabular-nums"
          >
            Bước {stepIndex + 1}/{totalSteps}
          </span>
          <button
            type="button"
            onClick={onSkip}
            aria-label="Đóng hướng dẫn"
            className="grid size-7 cursor-pointer place-items-center rounded-lg text-ink/55 hover:bg-surface hover:text-ink"
          >
            <X size={15} aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Thanh chấm tiến độ */}
      <div className="mt-2.5 flex items-center gap-1.5" aria-hidden="true">
        {Array.from({ length: totalSteps }).map((_, idx) => (
          <span
            key={idx}
            className={`h-1.5 rounded-full transition-all ${
              idx === stepIndex
                ? "w-6 bg-primary"
                : idx < stepIndex
                  ? "w-2 bg-primary/45"
                  : "w-2 bg-line"
            }`}
          />
        ))}
      </div>

      {/* Nội dung hướng dẫn */}
      <h2 id="admin-tour-title" className="mt-3 text-base leading-snug font-extrabold text-ink">
        {step.title}
      </h2>
      <p id="admin-tour-body" className="mt-1.5 text-xs leading-relaxed text-ink/80 sm:text-sm">
        {step.body}
      </p>

      {step.tip && (
        <p className="mt-2.5 rounded-xl border border-primary/20 bg-primary/8 px-3 py-2 text-xs leading-relaxed text-primary-strong">
          <strong>Lưu ý:</strong> {step.tip}
        </p>
      )}

      {/* Tùy chọn không tự hiện ở các tab mới */}
      <label className="mt-3 flex cursor-pointer items-center gap-2 text-[11px] text-ink/65 select-none">
        <input
          type="checkbox"
          checked={autoStartMuted}
          onChange={(e) => onToggleAutoStartMuted(e.target.checked)}
          className="size-3.5 accent-primary"
        />
        <span>Không tự mở khi chuyển sang tab mới (vẫn xem lại được qua nút ?)</span>
      </label>

      {/* Nút điều hướng: Bỏ qua / Quay lại / Tiếp tục */}
      <div className="mt-3.5 flex items-center justify-between gap-2 border-t border-line/70 pt-3">
        <button
          type="button"
          onClick={onSkip}
          data-admin-tour-action="skip"
          className="cursor-pointer rounded-lg px-2.5 py-1.5 text-xs font-semibold text-ink/65 transition-colors hover:bg-surface hover:text-ink"
        >
          Bỏ qua
        </button>

        <div className="flex items-center gap-2">
          {stepIndex > 0 && (
            <button
              type="button"
              onClick={onPrev}
              data-admin-tour-action="prev"
              className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-line bg-paper px-3 py-1.5 text-xs font-semibold text-ink transition-colors hover:bg-surface"
            >
              <ArrowLeft size={13} aria-hidden="true" />
              Quay lại
            </button>
          )}

          <button
            ref={nextButtonRef}
            type="button"
            onClick={onNext}
            data-admin-tour-action="next"
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-primary px-3.5 py-1.5 text-xs font-bold text-paper shadow-xs transition-colors hover:bg-primary-strong"
          >
            {isLast ? (
              <>
                <Check size={13} aria-hidden="true" />
                Hoàn tất
              </>
            ) : (
              <>
                Tiếp tục
                <ArrowRight size={13} aria-hidden="true" />
              </>
            )}
          </button>
        </div>
      </div>
    </dialog>
  );
}
