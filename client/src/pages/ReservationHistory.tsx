import { useEffect, useState } from "react";
import axios from "axios";
import { Calendar, Loader2 } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { toast } from "sonner";

type Reservation = {
  _id: string;
  quantity: number;
  expectedHarvestDate: string;
  status: "pending" | "accepted" | "rejected" | "cancelled";
  productId?: {
    name?: string;
    title?: string;
  } | null;
};

export default function ReservationHistory() {
  const { user } = useAuth();
  const [reservations, setReservations] = useState<Reservation[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [cancellingId, setCancellingId] = useState<string | null>(null);

  const loadReservations = async () => {
    setIsLoading(true);
    try {
      const response = await axios.get("/api/reservations/buyer");
      setReservations(
        Array.isArray(response.data?.reservations)
          ? response.data.reservations
          : []
      );
    } catch (error: any) {
      toast.error(
        error?.response?.data?.error || "Unable to load your reservations."
      );
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (user?.role === "buyer") void loadReservations();
  }, [user?.role]);

  const cancelReservation = async (reservationId: string) => {
    if (cancellingId) return;
    setCancellingId(reservationId);
    try {
      await axios.patch(`/api/reservations/buyer/${reservationId}/cancel`);
      toast.success("Reservation cancelled.");
      await loadReservations();
    } catch (error: any) {
      toast.error(
        error?.response?.data?.error || "Unable to cancel the reservation."
      );
    } finally {
      setCancellingId(null);
    }
  };

  if (isLoading) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-emerald-700" />
      </div>
    );
  }

  return (
    <div className="container mx-auto max-w-5xl px-4 py-8">
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-slate-900 sm:text-3xl">
          My Reservations
        </h1>
        <p className="mt-1 text-slate-600">
          Track your pre-harvest product reservation requests.
        </p>
      </div>

      {reservations.length === 0 ? (
        <Card className="p-8 text-center text-slate-500">
          You have no product reservations.
        </Card>
      ) : (
        <div className="grid gap-4">
          {reservations.map(reservation => {
            const status = reservation.status;
            return (
              <Card
                key={reservation._id}
                className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-slate-900">
                    <Calendar className="h-5 w-5 text-emerald-700" />
                    <h2 className="font-semibold">
                      {reservation.productId?.title ||
                        reservation.productId?.name ||
                        "Product"}
                    </h2>
                  </div>
                  <p className="mt-2 text-sm text-slate-600">
                    Quantity: {reservation.quantity}
                  </p>
                  <p className="text-sm text-slate-600">
                    Expected harvest:{" "}
                    {new Date(
                      `${reservation.expectedHarvestDate}T00:00:00`
                    ).toLocaleDateString()}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <Badge
                    variant="outline"
                    className={
                      status === "accepted"
                        ? "border-emerald-300 text-emerald-700"
                        : status === "rejected" || status === "cancelled"
                          ? "border-red-300 text-red-700"
                          : "border-amber-300 text-amber-700"
                    }
                  >
                    {status}
                  </Badge>
                  {status === "pending" && (
                    <Button
                      type="button"
                      variant="outline"
                      className="min-h-11 border-red-300 text-red-700"
                      disabled={cancellingId === reservation._id}
                      onClick={() => void cancelReservation(reservation._id)}
                    >
                      {cancellingId === reservation._id
                        ? "Cancelling..."
                        : "Cancel"}
                    </Button>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
