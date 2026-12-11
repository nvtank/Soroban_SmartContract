"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Pause, Play } from "lucide-react";

type FieldNode = {
  ox: number;
  oy: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  phase: number;
  tone: 0 | 1 | 2;
};

function subscribeReducedMotion(cb: () => void) {
  if (typeof window === "undefined") return () => {};
  const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
}

function getReducedMotion() {
  if (typeof window === "undefined") return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * Trường hạt định hướng tương tác con trỏ kiểu Antigravity:
 * các vạch vi mô bố trí theo lưới hữu cơ, gợn sóng nhẹ liên tục
 * và xoay/đẩy rõ nét tạo vòng xoáy từ trường theo chuyển động chuột.
 */
function buildField(width: number, height: number): FieldNode[] {
  const spacing = width < 640 ? 44 : 38;
  const cols = Math.ceil(width / spacing) + 2;
  const rows = Math.ceil(height / spacing) + 2;
  const offsetX = (width - (cols - 1) * spacing) / 2;
  const offsetY = (height - (rows - 1) * spacing) / 2;
  const nodes: FieldNode[] = [];

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const jitterX = (r % 2) * spacing * 0.35 + Math.sin(r * 1.6 + c * 0.9) * 3.5;
      const jitterY = Math.cos(c * 1.3 + r * 0.85) * 3.5;
      const ox = offsetX + c * spacing + jitterX;
      const oy = offsetY + r * spacing + jitterY;
      const hash = (c * 7 + r * 13) % 9;
      const tone: FieldNode["tone"] = hash === 0 || hash === 4 ? 1 : hash === 2 ? 2 : 0;
      nodes.push({
        ox,
        oy,
        x: ox,
        y: oy,
        vx: 0,
        vy: 0,
        angle: -Math.PI * 0.25,
        phase: (c * 0.26 + r * 0.21) % (Math.PI * 2),
        tone,
      });
    }
  }
  return nodes;
}

export function AntigravityBackdrop({ surface = "auth" }: { surface?: "auth" | "landing" }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const reducedMotion = useSyncExternalStore(subscribeReducedMotion, getReducedMotion, () => false);
  const [paused, setPaused] = useState(false);

  const shouldAnimate = !reducedMotion && !paused;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);
    let nodes = buildField(width, height);
    let rafId: number | null = null;
    let time = 0;

    const pointer = { x: -9999, y: -9999, active: false };

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      nodes = buildField(width, height);
    };

    const drawFrame = (advance: boolean) => {
      ctx.clearRect(0, 0, width, height);
      if (advance) time += 0.018;

      const radius = width < 640 ? 170 : 215;
      const radiusSq = radius * radius;
      const cx = width * 0.5;
      const cy = height * 0.5;
      const maxEdgeDist = Math.hypot(cx, cy) || 1;

      ctx.lineCap = "round";

      for (let i = 0; i < nodes.length; i++) {
        const n = nodes[i];

        // Sóng nền hữu cơ chạy chéo dịu nhẹ
        const wave = Math.sin(time + n.phase) * 0.35 + Math.cos(time * 0.7 + n.oy * 0.004) * 0.2;
        const waveAngle = -Math.PI * 0.25 + wave;

        let targetX = n.ox + Math.cos(time * 0.8 + n.phase) * 2.2;
        let targetY = n.oy + Math.sin(time * 0.9 + n.phase) * 2.2;
        let targetAngle = waveAngle;
        let influence = 0;

        if (pointer.active) {
          const dx = n.ox - pointer.x;
          const dy = n.oy - pointer.y;
          const distSq = dx * dx + dy * dy;
          if (distSq < radiusSq && distSq > 0.01) {
            const dist = Math.sqrt(distSq);
            const t = 1 - dist / radius;
            influence = t * t;
            const push = influence * 26;
            const nx = dx / dist;
            const ny = dy / dist;
            targetX += nx * push;
            targetY += ny * push;
            targetAngle = Math.atan2(dy, dx) + Math.PI * 0.5 * (1 - influence * 0.45);
          }
        }

        if (advance) {
          n.vx = (n.vx + (targetX - n.x) * 0.14) * 0.76;
          n.vy = (n.vy + (targetY - n.y) * 0.14) * 0.76;
          n.x += n.vx;
          n.y += n.vy;

          const angleDiff = Math.atan2(
            Math.sin(targetAngle - n.angle),
            Math.cos(targetAngle - n.angle),
          );
          n.angle += angleDiff * 0.16;
        } else {
          n.x = n.ox;
          n.y = n.oy;
          n.angle = waveAngle;
        }

        const centerDist = Math.hypot(n.x - cx, n.y - cy);
        const centerFade =
          surface === "auth"
            ? Math.min(1, Math.max(0.32, (centerDist - 140) / 220))
            : 0.72;
        const edgeFade = Math.max(0.2, 1 - (centerDist / maxEdgeDist) * 0.55);
        const visibility = centerFade * edgeFade;

        // Vạch hạt mảnh, dịu nhẹ để chữ luôn nổi bật
        const len = 3.2 + influence * 6.5;
        const lineWidth = 1.25 + influence * 0.85;
        const restAlpha = surface === "landing" ? 0.11 : 0.13;
        const alpha = Math.min(0.75, (restAlpha + influence * 0.52) * visibility);

        if (influence > 0.08 || n.tone === 1) {
          const mix = n.tone === 1 ? Math.max(0.35, influence) : influence;
          const r = Math.round(20 + (15 - 20) * mix);
          const g = Math.round(33 + (139 - 33) * mix);
          const b = Math.round(61 + (109 - 61) * mix);
          ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, ${Math.min(0.78, alpha * 1.15).toFixed(3)})`;
        } else {
          ctx.strokeStyle = `rgba(20, 33, 61, ${alpha.toFixed(3)})`;
        }

        const half = len * 0.5;
        const cos = Math.cos(n.angle);
        const sin = Math.sin(n.angle);
        ctx.lineWidth = lineWidth;
        ctx.beginPath();
        ctx.moveTo(n.x - cos * half, n.y - sin * half);
        ctx.lineTo(n.x + cos * half, n.y + sin * half);
        ctx.stroke();
      }
    };

    resize();
    drawFrame(false);

    if (!shouldAnimate) {
      window.addEventListener("resize", resize, { passive: true });
      return () => window.removeEventListener("resize", resize);
    }

    const onPointerMove = (e: PointerEvent) => {
      pointer.x = e.clientX;
      pointer.y = e.clientY;
      pointer.active = true;
    };

    const onPointerLeave = () => {
      pointer.active = false;
    };

    const loop = () => {
      if (!document.hidden) {
        drawFrame(true);
      }
      rafId = window.requestAnimationFrame(loop);
    };

    window.addEventListener("resize", resize, { passive: true });
    window.addEventListener("pointermove", onPointerMove, { passive: true });
    window.addEventListener("pointerleave", onPointerLeave, { passive: true });
    rafId = window.requestAnimationFrame(loop);

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      window.removeEventListener("resize", resize);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerleave", onPointerLeave);
    };
  }, [shouldAnimate, surface]);

  return (
    <>
      <div
        aria-hidden="true"
        className={`pointer-events-none fixed inset-0 z-0 overflow-hidden select-none ${
          surface === "auth" ? "bg-[#FAF9F5]" : "bg-transparent"
        }`}
      >
        {surface === "auth" && (
          <div
            className="absolute inset-0"
            style={{
              background:
                "radial-gradient(ellipse 68% 58% at 50% 42%, rgba(255,255,255,0.88) 0%, rgba(250,249,245,0.38) 58%, rgba(242,237,228,0.52) 100%)",
            }}
          />
        )}
        <canvas ref={canvasRef} className="absolute inset-0 block h-full w-full" />
      </div>

      {/* Nút nhỏ góc dưới phải để dừng/chạy hiệu ứng nền (WCAG 2.2.2) */}
      {!reducedMotion && (
        <button
          type="button"
          onClick={() => setPaused((p) => !p)}
          aria-label={paused ? "Chạy hiệu ứng nền" : "Tạm dừng hiệu ứng nền"}
          title={paused ? "Chạy hiệu ứng nền" : "Tạm dừng hiệu ứng nền"}
          className="fixed right-4 bottom-4 z-30 grid size-8 cursor-pointer place-items-center rounded-full border border-ink/12 bg-white/85 text-ink/60 shadow-xs backdrop-blur-sm transition-colors hover:border-ink/30 hover:bg-white hover:text-ink"
        >
          {paused ? <Play size={13} aria-hidden="true" /> : <Pause size={13} aria-hidden="true" />}
        </button>
      )}
    </>
  );
}
