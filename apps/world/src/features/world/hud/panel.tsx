import type { ReactNode } from "react";

/** The glass card every HUD piece sits on, so they read as one set over the 3D world. */
export function Panel({ className = "", children }: { className?: string; children: ReactNode }) {
  return (
    <div
      className={`pointer-events-auto rounded-2xl border border-white/10 bg-[#0c0f14]/72 text-white shadow-[0_10px_40px_-12px_rgba(0,0,0,0.6)] backdrop-blur-xl ${className}`}
    >
      {children}
    </div>
  );
}

/** A small round-cornered button for the HUD. */
export function HudButton({
  active = false,
  className = "",
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { active?: boolean }) {
  return (
    <button
      type="button"
      {...props}
      className={`inline-flex h-9 items-center gap-1.5 rounded-xl px-3 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:ring-[#4dff2a] focus-visible:outline-none disabled:opacity-40 ${
        active ? "bg-[#4dff2a] text-black" : "bg-white/6 text-white/85 hover:bg-white/12"
      } ${className}`}
    />
  );
}
