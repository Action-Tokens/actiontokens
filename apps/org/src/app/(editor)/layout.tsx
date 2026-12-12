import type { ReactNode } from "react";

/** The map editor takes the whole screen: no portal menu around it. */
export default function EditorLayout({ children }: { children: ReactNode }) {
  return <div className="bg-background min-h-dvh">{children}</div>;
}
