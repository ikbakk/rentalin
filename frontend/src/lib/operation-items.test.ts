import { expect, test } from "vitest"
import { buildOperationItems, getTimeBucket } from "./operation-items"

const now = new Date(2026, 10, 10, 9, 0)
const at = (day: number) => new Date(2026, 10, day, 12, 0).toISOString()
const reservation = (id: string, endDate: string) => ({ id, status: "Active", vehicleSummary: "Avanza", customerName: "Ayu", currency: "IDR", estimatedCost: 1, startDate: at(1), endDate })
const rental = (reservationId: string) => ({ id: `rental-${reservationId}`, reservationId, status: "Active", vehicleSummary: "Avanza", customerName: "Ayu" })

test("active rentals are dated by the reservation end date", () => {
  const items = buildOperationItems(
    [reservation("late", at(9)), reservation("due", at(10)), reservation("next", at(11)), reservation("far", at(28))],
    [rental("late"), rental("due"), rental("next"), rental("far"), rental("missing")],
    [],
  )
  expect(items.map((item) => [item.id, getTimeBucket(item, now)])).toEqual([
    ["rental-late", "overdue"],
    ["rental-due", "today"],
    ["rental-next", "tomorrow"],
    ["rental-far", "later"],
    ["rental-missing", "later"],
  ])
})
