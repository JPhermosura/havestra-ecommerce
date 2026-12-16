import { useState } from "react";
import axios from "axios";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type HarvestProduct = {
  id: string;
  name: string;
  category: string;
  availability: string;
  harvestDate: string | null;
  stock: number;
  reservedQuantity: number;
  seller: { name: string; phone: string } | null;
  createdAt: string | null;
};

type HarvestReservation = {
  id: string;
  status: string;
  quantity: number;
  expectedHarvestDate: string;
  buyer: { name: string; phone: string } | null;
  seller: { name: string; phone: string } | null;
  product: {
    name: string;
    availability: string;
    harvestDate: string | null;
  } | null;
  createdAt: string | null;
};

type PageResponse<T> = {
  products?: T[];
  reservations?: T[];
  total: number;
  page: number;
  pages: number;
};

function formatDate(value: string | null | undefined) {
  return value ? new Date(value).toLocaleDateString() : "Not recorded";
}

export default function HarvestReservations() {
  const [view, setView] = useState<"products" | "reservations">("products");
  const [search, setSearch] = useState("");
  const [availability, setAvailability] = useState("all");
  const [status, setStatus] = useState("all");
  const [page, setPage] = useState(1);

  const { data, isLoading, isError, refetch } = useQuery<
    PageResponse<HarvestProduct | HarvestReservation>
  >(
    ["adminHarvest", view, search, availability, status, page],
    async () => {
      const params: Record<string, string | number> = {
        page,
        limit: 20,
      };
      if (search.trim()) params.search = search.trim();
      if (view === "products" && availability !== "all") {
        params.availability = availability;
      }
      if (view === "reservations" && status !== "all") {
        params.status = status;
      }
      const response = await axios.get(`/api/admin/harvest/${view}`, {
        params,
      });
      return response.data;
    },
    { keepPreviousData: true }
  );

  const records = (data?.[view] || []) as Array<
    HarvestProduct | HarvestReservation
  >;
  const total = data?.total || 0;
  const pages = Math.max(data?.pages || 1, 1);

  function changeView(nextView: "products" | "reservations") {
    setView(nextView);
    setPage(1);
    setSearch("");
  }

  return (
    <section className="space-y-5 rounded-3xl border border-emerald-100 bg-gradient-to-br from-emerald-50 via-amber-50/60 to-white p-4 sm:p-6">
      <header>
        <div>
          <h2 className="text-xl font-semibold text-emerald-950">
            Harvest activity
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Read-only monitoring. This page cannot change product stock or
            reservation status.
          </p>
        </div>
      </header>

      <div
        role="tablist"
        aria-label="Harvest records"
        className="grid grid-cols-2 gap-2 rounded-2xl border border-emerald-100 bg-white/80 p-2 sm:inline-flex"
      >
        {(["products", "reservations"] as const).map(item => (
          <button
            key={item}
            type="button"
            role="tab"
            aria-selected={view === item}
            onClick={() => changeView(item)}
            className={`min-h-11 rounded-xl px-4 text-sm font-medium capitalize transition-colors ${
              view === item
                ? "bg-emerald-700 text-white"
                : "text-slate-700 hover:bg-emerald-50"
            }`}
          >
            {item === "products" ? "Harvest products" : "Reservations"}
          </button>
        ))}
      </div>

      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto]">
        <div>
          <Input
            aria-label={
              view === "products"
                ? "Search harvest products"
                : "Search reservations"
            }
            value={search}
            onChange={event => {
              setSearch(event.target.value);
              setPage(1);
            }}
            maxLength={100}
            className="h-11 bg-white"
            placeholder={
              view === "products"
                ? "Search product, category, or season"
                : "Search product, Buyer, or Seller"
            }
          />
        </div>
        {view === "products" ? (
          <select
            aria-label="Filter by harvest availability"
            value={availability}
            onChange={event => {
              setAvailability(event.target.value);
              setPage(1);
            }}
            className="h-11 rounded-lg border border-slate-300 bg-white px-3 text-sm"
          >
            <option value="all">All availability</option>
            <option value="available">Available</option>
            <option value="pre-order">Pre-order</option>
            <option value="out-of-season">Out of season</option>
          </select>
        ) : (
          <select
            aria-label="Filter by reservation status"
            value={status}
            onChange={event => {
              setStatus(event.target.value);
              setPage(1);
            }}
            className="h-11 rounded-lg border border-slate-300 bg-white px-3 text-sm"
          >
            <option value="all">All statuses</option>
            <option value="pending">Pending</option>
            <option value="accepted">Accepted</option>
            <option value="rejected">Rejected</option>
            <option value="cancelled">Cancelled</option>
          </select>
        )}
      </div>

      {isLoading ? (
        <div role="status" className="rounded-2xl bg-white p-8 text-center">
          Loading harvest records...
        </div>
      ) : isError ? (
        <div
          role="alert"
          className="rounded-2xl border border-red-200 bg-white p-6 text-center"
        >
          <p className="text-sm text-red-700">
            Harvest records could not be loaded.
          </p>
          <Button
            type="button"
            variant="outline"
            className="mt-3"
            onClick={() => void refetch()}
          >
            Try again
          </Button>
        </div>
      ) : records.length === 0 ? (
        <div className="rounded-2xl border border-emerald-100 bg-white/90 p-8 text-center">
          <p className="font-medium text-slate-900">No matching records.</p>
        </div>
      ) : view === "products" ? (
        <div className="space-y-3">
          {records.map(record => {
            const product = record as HarvestProduct;
            return (
              <article
                key={product.id}
                className="rounded-2xl border border-emerald-100 bg-white p-4 shadow-sm"
              >
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <h3 className="font-semibold text-slate-900">
                      {product.name}
                    </h3>
                    <p className="text-sm text-slate-600">
                      {product.category} · {product.availability}
                    </p>
                  </div>
                  <span className="w-fit rounded-full bg-emerald-50 px-3 py-1 text-xs font-medium capitalize text-emerald-900">
                    {product.availability}
                  </span>
                </div>
                <dl className="mt-4 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
                  <div>
                    <dt className="text-slate-500">Seller</dt>
                    <dd className="break-words font-medium text-slate-900">
                      {product.seller?.name || "Unavailable"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Seller phone</dt>
                    <dd className="break-words font-medium text-slate-900">
                      {product.seller?.phone || "Not recorded"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Expected harvest</dt>
                    <dd className="font-medium text-slate-900">
                      {formatDate(product.harvestDate)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Stock / reserved</dt>
                    <dd className="font-medium text-slate-900">
                      {product.stock} / {product.reservedQuantity}
                    </dd>
                  </div>
                </dl>
              </article>
            );
          })}
        </div>
      ) : (
        <div className="space-y-3">
          {records.map(record => {
            const reservation = record as HarvestReservation;
            return (
              <article
                key={reservation.id}
                className="rounded-2xl border border-amber-100 bg-white p-4 shadow-sm"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="font-semibold text-slate-900">
                      {reservation.product?.name || "Product unavailable"}
                    </h3>
                    <p className="text-sm text-slate-600">
                      Expected harvest:{" "}
                      {formatDate(reservation.expectedHarvestDate)}
                    </p>
                  </div>
                  <span className="rounded-full bg-amber-50 px-3 py-1 text-xs font-medium capitalize text-amber-900">
                    {reservation.status}
                  </span>
                </div>
                <dl className="mt-4 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
                  <div>
                    <dt className="text-slate-500">Buyer</dt>
                    <dd className="break-words font-medium text-slate-900">
                      {reservation.buyer?.name || "Unavailable"}
                    </dd>
                    <dd className="break-words text-slate-600">
                      {reservation.buyer?.phone || "Not recorded"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Seller</dt>
                    <dd className="break-words font-medium text-slate-900">
                      {reservation.seller?.name || "Unavailable"}
                    </dd>
                    <dd className="break-words text-slate-600">
                      {reservation.seller?.phone || "Not recorded"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Quantity</dt>
                    <dd className="font-medium text-slate-900">
                      {reservation.quantity}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Created</dt>
                    <dd className="font-medium text-slate-900">
                      {formatDate(reservation.createdAt)}
                    </dd>
                  </div>
                </dl>
              </article>
            );
          })}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-emerald-100 pt-4">
        <span className="text-sm text-slate-600">
          Showing {records.length} of {total}
        </span>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={page <= 1}
            onClick={() => setPage(current => current - 1)}
          >
            Previous
          </Button>
          <span className="text-sm text-slate-600">
            {page} / {pages}
          </span>
          <Button
            type="button"
            variant="outline"
            disabled={page >= pages}
            onClick={() => setPage(current => current + 1)}
          >
            Next
          </Button>
        </div>
      </div>
    </section>
  );
}
