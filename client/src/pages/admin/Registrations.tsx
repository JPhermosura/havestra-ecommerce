import { useState } from "react";
import axios from "axios";
import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import BackIconButton from "@/components/BackIconButton";

type Registration = {
  id: string;
  name: string;
  phone: string;
  email?: string;
  role: "buyer" | "seller";
  registeredAt: string | null;
  sellerVerification?: "pending" | "approved" | "rejected";
  idVerificationStatus?: string;
  farmName?: string;
  farmLocation?: string;
};

type RegistrationResponse = {
  registrations: Registration[];
  total: number;
  page: number;
  limit: number;
  pages: number;
};

function formatDate(value: string | null) {
  if (!value) return "Not available";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Not available" : date.toLocaleString();
}

function statusStyle(status: Registration["sellerVerification"]) {
  if (status === "approved") return "bg-emerald-100 text-emerald-800";
  if (status === "rejected") return "bg-red-100 text-red-800";
  return "bg-amber-100 text-amber-800";
}

export default function AdminRegistrations() {
  const [search, setSearch] = useState("");
  const [role, setRole] = useState<"all" | "buyer" | "seller">("all");
  const [page, setPage] = useState(1);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const { data, isLoading, isError } = useQuery<RegistrationResponse>(
    ["admin_registrations", { search, role, page }],
    async () => {
      const response = await axios.get("/api/admin/registrations", {
        params: { search, role, page, limit: 20 },
      });
      return response.data;
    },
    { keepPreviousData: true }
  );

  const registrations = data?.registrations ?? [];
  const pages = Math.max(1, data?.pages ?? 1);

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-6 sm:px-8">
      <div className="mx-auto max-w-7xl space-y-6">
        <header className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">
              Registration Management
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              View Buyer and Seller registrations and verification status.
            </p>
          </div>
          <BackIconButton
            href="/admin"
            label="Back to Admin Dashboard"
            className="self-end sm:self-auto"
          />
        </header>

        <section
          aria-label="Registration search and filters"
          className="grid gap-3 rounded-xl border bg-white p-4 sm:grid-cols-[minmax(0,1fr)_12rem]"
        >
          <div>
            <label
              htmlFor="registration-search"
              className="mb-1.5 block text-sm font-medium text-slate-700"
            >
              Search by name or phone
            </label>
            <Input
              id="registration-search"
              value={search}
              onChange={event => {
                setSearch(event.target.value);
                setPage(1);
              }}
              maxLength={100}
              autoComplete="off"
              className="min-h-11"
            />
          </div>
          <div>
            <label
              htmlFor="registration-role"
              className="mb-1.5 block text-sm font-medium text-slate-700"
            >
              Account type
            </label>
            <select
              id="registration-role"
              value={role}
              onChange={event => {
                setRole(event.target.value as "all" | "buyer" | "seller");
                setPage(1);
              }}
              className="min-h-11 w-full rounded-md border border-slate-300 bg-white px-3 text-sm"
            >
              <option value="all">All registrations</option>
              <option value="buyer">Buyers</option>
              <option value="seller">Sellers</option>
            </select>
          </div>
        </section>

        <section className="overflow-hidden rounded-xl border bg-white shadow-sm">
          {isLoading ? (
            <p role="status" className="p-8 text-center text-slate-600">
              Loading registrations...
            </p>
          ) : isError ? (
            <p role="alert" className="p-8 text-center text-red-700">
              Registration records could not be loaded. Please try again.
            </p>
          ) : registrations.length === 0 ? (
            <p className="p-8 text-center text-slate-600">
              No registrations match these filters.
            </p>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[760px] text-left text-sm">
                  <thead className="bg-slate-100 text-slate-600">
                    <tr>
                      <th scope="col" className="px-4 py-3">Name</th>
                      <th scope="col" className="px-4 py-3">Phone</th>
                      <th scope="col" className="px-4 py-3">Account type</th>
                      <th scope="col" className="px-4 py-3">Registered</th>
                      <th scope="col" className="px-4 py-3">Seller verification</th>
                      <th scope="col" className="px-4 py-3">Details</th>
                    </tr>
                  </thead>
                  <tbody>
                    {registrations.map(registration => {
                      const expanded = expandedId === registration.id;
                      return (
                        <FragmentRow
                          key={registration.id}
                          registration={registration}
                          expanded={expanded}
                          onToggle={() =>
                            setExpandedId(expanded ? null : registration.id)
                          }
                        />
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <footer className="flex flex-col gap-3 border-t px-4 py-3 text-sm text-slate-600 sm:flex-row sm:items-center sm:justify-between">
                <span>
                  Showing {registrations.length} of {data?.total ?? 0}{" "}
                  registrations
                </span>
                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    disabled={page <= 1}
                    onClick={() => setPage(current => Math.max(1, current - 1))}
                  >
                    Previous
                  </Button>
                  <span>
                    Page {page} of {pages}
                  </span>
                  <Button
                    variant="outline"
                    disabled={page >= pages}
                    onClick={() => setPage(current => current + 1)}
                  >
                    Next
                  </Button>
                </div>
              </footer>
            </>
          )}
        </section>
      </div>
    </main>
  );
}

function FragmentRow({
  registration,
  expanded,
  onToggle,
}: {
  registration: Registration;
  expanded: boolean;
  onToggle: () => void;
}) {
  return (
    <>
      <tr className="border-t border-slate-100">
        <td className="px-4 py-3 font-medium text-slate-900">
          {registration.name}
        </td>
        <td className="px-4 py-3">{registration.phone}</td>
        <td className="px-4 py-3">
          <span
            className={`rounded-full px-2.5 py-1 text-xs font-semibold ${
              registration.role === "buyer"
                ? "bg-blue-100 text-blue-800"
                : "bg-violet-100 text-violet-800"
            }`}
          >
            {registration.role === "buyer" ? "Buyer" : "Seller"}
          </span>
        </td>
        <td className="px-4 py-3">{formatDate(registration.registeredAt)}</td>
        <td className="px-4 py-3">
          {registration.role === "seller" && registration.sellerVerification ? (
            <span
              className={`rounded-full px-2.5 py-1 text-xs font-semibold capitalize ${statusStyle(
                registration.sellerVerification
              )}`}
            >
              {registration.sellerVerification}
            </span>
          ) : (
            <span className="text-slate-400">Not applicable</span>
          )}
        </td>
        <td className="px-4 py-3">
          <button
            type="button"
            aria-expanded={expanded}
            onClick={onToggle}
            className="font-medium text-emerald-800 underline-offset-2 hover:underline"
          >
            {expanded ? "Hide details" : "View details"}
          </button>
        </td>
      </tr>
      {expanded && (
        <tr className="border-t bg-slate-50">
          <td colSpan={6} className="px-4 py-4">
            <dl className="grid gap-x-8 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
              <Detail label="Full name" value={registration.name} />
              <Detail label="Phone number" value={registration.phone} />
              <Detail label="Email" value={registration.email || "Not provided"} />
              <Detail
                label="Registration date"
                value={formatDate(registration.registeredAt)}
              />
              {registration.role === "seller" && (
                <>
                  <Detail
                    label="Farm name"
                    value={registration.farmName || "Not provided"}
                  />
                  <Detail
                    label="Farm location"
                    value={registration.farmLocation || "Not provided"}
                  />
                  <Detail
                    label="ID review status"
                    value={registration.idVerificationStatus || "Not available"}
                  />
                </>
              )}
            </dl>
          </td>
        </tr>
      )}
    </>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
        {label}
      </dt>
      <dd className="mt-1 break-words text-sm text-slate-900">{value}</dd>
    </div>
  );
}
