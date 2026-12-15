import { cn } from "../../lib/cn.ts";

/** The Morfolo mark. Same paths as public/favicon.svg, colored by the app theme instead of the OS one. */
export function Mark({ className }: { className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 16 16" className={cn("shrink-0", className)}>
      <path className="fill-ink" fillRule="evenodd" d="M0 0h8v8H0zM2 2v4h4V2z" />
      <path className="fill-signal" d="M8 8h8v8H8z" />
    </svg>
  );
}
