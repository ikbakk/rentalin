import type { Id } from "../../../convex/_generated/dataModel"
import type { UpdateVehicleRequest } from "./types"

// fleet.update rejects unknown fields; a vehicle's business never changes.
export function toUpdateVehicleArgs({ id, licensePlate, make, model, year, color, seatingCapacity, dailyRate, currency }: UpdateVehicleRequest) {
  return { id: id as Id<"vehicles">, licensePlate, make, model, year, color, seatingCapacity, dailyRate, currency }
}
