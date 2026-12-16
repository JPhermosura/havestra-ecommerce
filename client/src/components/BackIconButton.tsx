import type { MouseEventHandler } from "react";
import { ArrowLeft } from "lucide-react";
import { Link } from "wouter";

type BackIconButtonProps =
  | {
      label: string;
      href: string;
      className?: string;
      onClick?: never;
    }
  | {
      label: string;
      onClick: MouseEventHandler<HTMLButtonElement>;
      className?: string;
      href?: never;
    };

const backButtonClassName =
  "inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-emerald-200 bg-white p-0 text-emerald-800 shadow-sm transition-colors hover:bg-emerald-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2";

export default function BackIconButton(props: BackIconButtonProps) {
  const className = `${backButtonClassName} ${props.className || ""}`.trim();
  const arrow = (
    <ArrowLeft
      className="role-back-arrow h-5 w-5"
      aria-hidden="true"
    />
  );

  if (props.href !== undefined) {
    return (
      <Link
        href={props.href}
        aria-label={props.label}
        title={props.label}
        className={className}
      >
        {arrow}
      </Link>
    );
  }

  return (
    <button
      type="button"
      aria-label={props.label}
      title={props.label}
      className={className}
      onClick={props.onClick}
    >
      {arrow}
    </button>
  );
}
