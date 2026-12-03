"use client";

import { useRef, useState } from "react";

import { live } from "../store";

const RADIUS = 48;

/** The touch stick: drag the knob to walk; pushed to the edge, it runs. */
export function Joystick() {
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const origin = useRef<{ x: number; y: number; id: number } | null>(null);

  const release = () => {
    origin.current = null;
    live.stick.x = 0;
    live.stick.y = 0;
    live.running = false;
    setKnob({ x: 0, y: 0 });
  };

  return (
    <div
      className="pointer-events-auto relative grid size-32 touch-none place-items-center rounded-full border border-white/15 bg-black/30 backdrop-blur-md"
      onPointerDown={(e) => {
        const rect = e.currentTarget.getBoundingClientRect();
        origin.current = {
          x: rect.left + rect.width / 2,
          y: rect.top + rect.height / 2,
          id: e.pointerId,
        };
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        const o = origin.current;
        if (!o || o.id !== e.pointerId) return;
        let dx = e.clientX - o.x;
        let dy = e.clientY - o.y;
        const d = Math.hypot(dx, dy);
        if (d > RADIUS) {
          dx = (dx / d) * RADIUS;
          dy = (dy / d) * RADIUS;
        }
        live.stick.x = dx / RADIUS;
        live.stick.y = -dy / RADIUS;
        live.running = d > RADIUS * 1.15;
        setKnob({ x: dx, y: dy });
      }}
      onPointerUp={release}
      onPointerCancel={release}
      aria-label="Move"
      role="application"
    >
      <span
        className="size-14 rounded-full border border-white/30 bg-white/20 shadow-lg"
        style={{ transform: `translate(${knob.x}px, ${knob.y}px)` }}
      />
    </div>
  );
}
