import { useState } from "react";
import axios from "axios";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useSearch } from "wouter";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";

type AccountRole = "" | "buyer" | "seller" | "admin";
type AccountStatus = "" | "active" | "suspended";

type UserRecord = {
  _id: string;
  name: string;
  phone: string;
  role: Exclude<AccountRole, "">;
  isSuspended?: boolean;
};

export default function AdminUsers() {
  const searchParams = new URLSearchParams(useSearch());
  const initialRole = searchParams.get("role");
  const [search, setSearch] = useState("");
  const [role, setRole] = useState<AccountRole>(
    initialRole === "buyer" ||
      initialRole === "seller" ||
      initialRole === "admin"
      ? initialRole
      : ""
  );
  const [status, setStatus] = useState<AccountStatus>("");
  const [page, setPage] = useState(1);
  const queryClient = useQueryClient();

  const { data, isLoading, isFetching } = useQuery(
    ["admin_users", { search, role, status, page }],
    async () => {
      const params: Record<string, string | number> = { page, limit: 20 };
      if (search) params.search = search;
      if (role) params.role = role;
      if (status) params.suspended = String(status === "suspended");
      const response = await axios.get("/api/admin/users", { params });
      return response.data;
    },
    { keepPreviousData: true }
  );

  const suspendMutation = useMutation(
    async (id: string) => axios.put(`/api/admin/users/${id}/suspend`),
    {
      onSuccess: () => {
        queryClient.invalidateQueries(["admin_users"]);
        toast.success("User suspended");
      },
    }
  );
  const reactivateMutation = useMutation(
    async (id: string) => axios.put(`/api/admin/users/${id}/reactivate`),
    {
      onSuccess: () => {
        queryClient.invalidateQueries(["admin_users"]);
        toast.success("User reactivated");
      },
    }
  );
  const deleteMutation = useMutation(
    async (id: string) => axios.delete(`/api/admin/users/${id}`),
    {
      onSuccess: () => {
        queryClient.invalidateQueries(["admin_users"]);
        toast.success("User deleted");
      },
    }
  );

  const users: UserRecord[] = data?.users ?? [];
  const total = data?.total ?? 0;

  function resetFilters() {
    setSearch("");
    setRole("");
    setStatus("");
    setPage(1);
  }

  return (
    <div className="min-h-screen bg-slate-50 p-4 py-6 sm:p-8">
      <div className="mx-auto max-w-6xl space-y-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="grid w-full grid-cols-1 gap-2 sm:flex sm:w-auto sm:items-center">
            <Input
              className="w-full sm:w-64"
              placeholder="Search name, phone or email"
              value={search}
              onChange={event => {
                setSearch(event.target.value);
                setPage(1);
              }}
            />
            <select
              aria-label="Filter by account role"
              value={role}
              onChange={event => {
                setRole(event.target.value as AccountRole);
                setPage(1);
              }}
              className="w-full rounded-lg border px-3 py-2 sm:w-auto"
            >
              <option value="">All roles</option>
              <option value="buyer">Buyer</option>
              <option value="seller">Seller</option>
              <option value="admin">Admin</option>
            </select>
            <select
              aria-label="Filter by account status"
              value={status}
              onChange={event => {
                setStatus(event.target.value as AccountStatus);
                setPage(1);
              }}
              className="w-full rounded-lg border px-3 py-2 sm:w-auto"
            >
              <option value="">All statuses</option>
              <option value="active">Active</option>
              <option value="suspended">Suspended</option>
            </select>
            <Button className="w-full sm:w-auto" onClick={resetFilters}>
              Reset
            </Button>
          </div>
        </div>

        <div
          className="rounded-2xl bg-white p-4 shadow"
          aria-busy={isFetching}
        >
          {isLoading ? (
            <div className="p-8 text-center text-slate-500">
              Loading users...
            </div>
          ) : users.length === 0 ? (
            <div className="p-8 text-center text-slate-500">
              No users found.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full table-auto text-sm">
                <thead>
                  <tr className="text-left text-slate-500">
                    <th className="p-3">Name</th>
                    <th className="p-3">Phone</th>
                    <th className="p-3">Role</th>
                    <th className="p-3">Status</th>
                    <th className="p-3">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {users.map(user => (
                    <tr key={user._id} className="border-t">
                      <td className="p-3">{user.name}</td>
                      <td className="p-3">{user.phone}</td>
                      <td className="p-3 capitalize">{user.role}</td>
                      <td className="p-3">
                        {user.isSuspended ? "Suspended" : "Active"}
                      </td>
                      <td className="space-x-2 p-3">
                        {user.role === "admin" ? (
                          <span className="text-xs font-medium text-slate-500">
                            Protected account
                          </span>
                        ) : (
                          <>
                            {user.isSuspended ? (
                              <Button
                                variant="outline"
                                onClick={() =>
                                  reactivateMutation.mutate(user._id)
                                }
                              >
                                Reactivate
                              </Button>
                            ) : (
                              <Button
                                variant="outline"
                                onClick={() => suspendMutation.mutate(user._id)}
                              >
                                Suspend
                              </Button>
                            )}
                            <Button
                              variant="destructive"
                              onClick={() => {
                                if (confirm("Delete this user?")) {
                                  deleteMutation.mutate(user._id);
                                }
                              }}
                            >
                              Delete
                            </Button>
                          </>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="mt-4 flex items-center justify-between">
            <div className="text-sm text-slate-500">
              Showing {users.length} of {total} users
            </div>
            <div className="space-x-2">
              <Button
                disabled={page <= 1}
                onClick={() => setPage(current => Math.max(1, current - 1))}
              >
                Prev
              </Button>
              <Button
                disabled={page * 20 >= total}
                onClick={() => setPage(current => current + 1)}
              >
                Next
              </Button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
