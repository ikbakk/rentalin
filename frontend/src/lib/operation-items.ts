import type { OperationItem } from "../components/shared/operation-card"

export type TimeBucket = "overdue" | "today" | "tomorrow" | "week" | "later"

export interface ExtendedOperationItem extends OperationItem {
  date?: string
  endDate?: string
}

export function buildOperationItems(
  reservations: unknown[], rentals: unknown[], inquiries: unknown[]
): ExtendedOperationItem[] {
  const items: ExtendedOperationItem[] = []

  for (const r of reservations as Array<{id: string; status: string; vehicleSummary: string; customerName: string; currency: string; estimatedCost: number; startDate?: string}>) {
    if (r.status === "Ready") {
      const startDate = r.startDate ? new Date(r.startDate) : null
      items.push({
        id: r.id, type: "pickup" as const,
        title: `Pickup: ${r.vehicleSummary}`,
        subtitle: `${r.customerName} · ${r.currency} ${r.estimatedCost.toLocaleString()}`,
        status: "Ready",
        customerName: r.customerName, vehiclePlate: r.vehicleSummary,
        actionLabel: "Start Handover",
        date: startDate?.toISOString(),
        endDate: startDate?.toISOString(),
      })
    }
  }

  for (const r of rentals as Array<{id: string; reservationId: string; status: string; vehicleSummary: string; customerName: string; odometerStart?: number}>) {
    if (r.status === "Active") {
      // An active rental has no actual end yet; it is due on its reservation's end date.
      const due = (reservations as Array<{id: string; endDate?: string}>).find((item) => item.id === r.reservationId)?.endDate
      const endDate = due ? new Date(due) : null
      items.push({
        id: r.id, type: "return" as const,
        title: `Return: ${r.vehicleSummary}`,
        subtitle: `${r.customerName} · Odo: ${r.odometerStart?.toLocaleString() ?? "?"} km`,
        status: "Pending",
        customerName: r.customerName, vehiclePlate: r.vehicleSummary,
        actionLabel: "Process Return",
        date: endDate?.toISOString(),
        endDate: endDate?.toISOString(),
      })
    }
  }

  for (const r of reservations as Array<{id: string; status: string; customerName: string; vehicleSummary: string; currency: string; estimatedCost: number; startDate?: string}>) {
    if (r.status === "Confirmed" || r.status === "PreRental") {
      items.push({
        id: r.id, type: "preparation" as const,
        title: `Prepare: ${r.customerName}`,
        subtitle: `${r.vehicleSummary} · ${r.currency} ${r.estimatedCost.toLocaleString()}`,
        status: "Needs Attention",
        vehiclePlate: r.vehicleSummary,
        actionLabel: r.status === "PreRental" ? "Continue Preparation" : "Prepare Vehicle",
        date: r.startDate,
        endDate: r.startDate,
      })
    }
  }

  for (const i of inquiries as Array<{id: string; status: string; customerName: string; vehicleSummary: string; startDate: string; endDate: string}>) {
    if (i.status === "New" || i.status === "Pending") {
      items.push({
        id: i.id, type: "inquiry" as const,
        title: `Inquiry: ${i.customerName}`,
        subtitle: `${i.vehicleSummary} · ${new Date(i.startDate).toLocaleDateString()} – ${new Date(i.endDate).toLocaleDateString()}`,
        status: "New",
        customerName: i.customerName, vehiclePlate: i.vehicleSummary,
        actionLabel: "Review",
        date: i.startDate,
        endDate: i.endDate,
      })
    }
  }

  return items
}

export function getTimeBucket(item: ExtendedOperationItem, now: Date): TimeBucket {
  if (!item.date) return "later"

  const itemDate = new Date(item.date)
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const tomorrow = new Date(today.getTime() + 86400000)
  const weekEnd = new Date(today.getTime() + 7 * 86400000)

  if (itemDate < today) return "overdue"
  if (itemDate.toDateString() === today.toDateString()) return "today"
  if (itemDate.toDateString() === tomorrow.toDateString()) return "tomorrow"
  if (itemDate <= weekEnd) return "week"
  return "later"
}
