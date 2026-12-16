import { Link } from "wouter";
import type { LucideIcon } from "lucide-react";

type DashboardStatCardProps = {
  title: string;
  value: string | number;
  description: string;
  icon: LucideIcon;
  trend?: "up" | "down";
  trendValue?: string;
} & (
  | { href: string; onClick?: never }
  | { onClick: () => void; href?: never }
  | { href?: never; onClick?: never }
);

export default function DashboardStatCard({
  title,
  value,
  description,
  icon: Icon,
  trend,
  trendValue,
  href,
  onClick,
}: DashboardStatCardProps) {
  const content = (
    <>
      <div className="flex items-center gap-3">
        <div
          aria-hidden="true"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-600 shadow-sm transition-colors group-hover:bg-emerald-700 sm:h-10 sm:w-10"
        >
          <Icon
            aria-hidden="true"
            className="dashboard-card-icon h-4 w-4 text-white sm:h-5 sm:w-5"
          />
        </div>
        <div className="min-w-0">
          <p className="text-xs font-medium text-emerald-700 sm:text-sm">
            {title}
          </p>
          <p className="text-xl font-bold text-emerald-950 sm:text-2xl">
            {value}
          </p>
        </div>
      </div>
      <p className="mt-3 text-xs text-slate-500">{description}</p>
      {trend && (
        <div
          className={`mt-2 text-sm font-medium ${trend === "up" ? "text-emerald-700" : "text-red-600"}`}
        >
          {trendValue}
        </div>
      )}
    </>
  );
  const className =
    "dashboard-card group block h-full w-full rounded-2xl border border-emerald-100 bg-gradient-to-br from-white to-emerald-50 p-3 text-left shadow-sm transition duration-200 hover:-translate-y-0.5 hover:border-emerald-300 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 sm:p-4";

  if (href !== undefined) {
    return (
      <Link href={href} className={className}>
        {content}
      </Link>
    );
  }

  if (onClick) {
    return (
      <button type="button" onClick={onClick} className={className}>
        {content}
      </button>
    );
  }

  return <article className={className}>{content}</article>;
}
