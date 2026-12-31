/// <reference types="vite/client" />

import { convexTest } from "convex-test";
import { expect, test } from "vitest";
import { toUpdateVehicleArgs } from "../frontend/src/lib/vehicle-args";
import { api, internal } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob("./**/*.ts");
const DAY = 86_400_000;
const day = (offset: number) => new Date(Date.now() + offset * DAY).toISOString();

async function setup(role: "owner" | "admin" | "staff" = "owner") {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const userId = await ctx.db.insert("users", {});
    const businessId = await ctx.db.insert("businesses", { name: "Rental", slug: "rental" });
    await ctx.db.insert("memberships", { userId, businessId, role, isActive: true });
    const vehicleId = await ctx.db.insert("vehicles", { businessId, make: "Toyota", model: "Avanza", plateNumber: "DR 1 AB", status: "available" });
    return { userId, businessId, vehicleId };
  });
  const asUser = t.withIdentity({ subject: String(ids.userId) });
  const reserve = (start: number, end: number, status: "preRental" | "ready" | "active" | "confirmed") => t.run(async (ctx) => {
    const reservationId = await ctx.db.insert("reservations", { businessId: ids.businessId, vehicleId: ids.vehicleId, startDate: day(start), endDate: day(end), estimatedCost: 1, currency: "IDR", status });
    await ctx.db.insert("inspections", { businessId: ids.businessId, reservationId, vehicleId: ids.vehicleId, inspectionType: "PreRental", photoUrls: [], status: "Completed" });
    return reservationId;
  });
  const vehicle = () => t.run((ctx) => ctx.db.get(ids.vehicleId));
  const customers = () => t.run((ctx) => ctx.db.query("customers").collect());
  const book = (start: number, end: number, customerPhone = "081234567890", customerName = "Ayu") =>
    t.mutation(internal.inquiries.createVerified, { slug: "rental", vehicleId: ids.vehicleId, customerName, customerPhone, startDate: day(start), endDate: day(end) });
  return { t, ...ids, asUser, reserve, vehicle, customers, book };
}

test("the edit-vehicle form payload is accepted by fleet.update", async () => {
  const { asUser, businessId, vehicleId, vehicle } = await setup();
  await asUser.mutation(api.fleet.update, toUpdateVehicleArgs({ id: vehicleId, businessId, licensePlate: "DR 2 CD", make: "Toyota", model: "Avanza", year: 2024, color: "Black", seatingCapacity: 7, dailyRate: 500000, currency: "IDR" }));
  expect((await vehicle())?.plateNumber).toBe("DR 2 CD");
});

test("a vehicle on an overdue rental cannot be handed over again", async () => {
  const { asUser, reserve } = await setup();
  await asUser.mutation(api.rentals.start, { reservationId: await reserve(-5, -3, "ready"), odometerStart: 1 });
  const next = await reserve(-1, 2, "ready");
  await expect(asUser.mutation(api.rentals.start, { reservationId: next, odometerStart: 2 })).rejects.toThrow("still out on another rental");
});

test("owners and admins can return a maintenance vehicle to service; staff cannot", async () => {
  for (const role of ["owner", "admin", "staff"] as const) {
    const { t, asUser, vehicleId, vehicle } = await setup(role);
    await t.run((ctx) => ctx.db.patch(vehicleId, { status: "maintenance" }));
    const attempt = asUser.mutation(api.fleet.returnToService, { id: vehicleId });
    if (role === "staff") await expect(attempt).rejects.toThrow("Forbidden");
    else await attempt;
    expect((await vehicle())?.status).toBe(role === "staff" ? "maintenance" : "available");
  }
});

test("returning to service never revives a retired vehicle and keeps an active rental rented", async () => {
  const { t, asUser, vehicleId, reserve, vehicle } = await setup();
  await t.run((ctx) => ctx.db.patch(vehicleId, { status: "inactive" }));
  await expect(asUser.mutation(api.fleet.returnToService, { id: vehicleId })).rejects.toThrow("Only a vehicle in maintenance");
  const reservationId = await reserve(-1, 1, "active");
  await t.run(async (ctx) => {
    await ctx.db.insert("rentals", { businessId: (await ctx.db.get(vehicleId))!.businessId, reservationId, vehicleId, status: "active" });
    await ctx.db.patch(vehicleId, { status: "maintenance" });
  });
  await asUser.mutation(api.fleet.returnToService, { id: vehicleId });
  expect((await vehicle())?.status).toBe("rented");
});

test("failing an inspection keeps the damage photo and notes", async () => {
  const { t, asUser, userId, businessId, reserve } = await setup("staff");
  const reservationId = await reserve(1, 2, "preRental");
  const { inspectionId, storageId, claimId } = await t.run(async (ctx) => {
    const inspection = (await ctx.db.query("inspections").withIndex("by_reservation", q => q.eq("reservationId", reservationId)).first())!;
    await ctx.db.patch(inspection._id, { status: "Pending" });
    const storageId = await ctx.storage.store(new Blob(["dent"], { type: "image/png" }));
    const claimId = await ctx.db.insert("uploadClaims", { businessId, storageId, uploadedBy: userId, contentType: "image/png", size: 4, status: "pending" });
    return { inspectionId: inspection._id, storageId, claimId };
  });
  const args = { id: inspectionId, reason: "Dented door", photoUrls: [storageId as string], notes: "Left side" };
  await expect(asUser.mutation(api.inspections.fail, { ...args, photoUrls: ["https://attacker.example/a.jpg"] })).rejects.toThrow("uploaded to this business");
  await asUser.mutation(api.inspections.fail, args);
  await asUser.mutation(api.inspections.fail, args);
  await t.run(async (ctx) => {
    expect(await ctx.db.get(inspectionId)).toMatchObject({ status: "Failed", photoUrls: [storageId], notes: "Dented door\n\nLeft side" });
    expect((await ctx.db.get(claimId))?.status).toBe("attached");
  });
});

test("a future booking or a current rental does not hide a vehicle from public booking", async () => {
  for (const status of ["reserved", "rented"] as const) {
    const { t, vehicleId, reserve, book } = await setup();
    await reserve(10, 12, "confirmed");
    await t.run((ctx) => ctx.db.patch(vehicleId, { status }));
    expect(await t.query(api.vehicles.listPublicByBusinessSlug, { slug: "rental" })).toHaveLength(1);
    await book(1, 3);
    await expect(book(11, 13)).rejects.toThrow("during those dates");
  }
});

test("maintenance and retired vehicles stay hidden from public booking", async () => {
  for (const status of ["maintenance", "inactive"] as const) {
    const { t, vehicleId, book } = await setup();
    await t.run((ctx) => ctx.db.patch(vehicleId, { status }));
    expect(await t.query(api.vehicles.listPublicByBusinessSlug, { slug: "rental" })).toHaveLength(0);
    await expect(book(1, 3)).rejects.toThrow("Vehicle not found");
  }
});

test("returning a vehicle with a later booking leaves it available", async () => {
  const { asUser, reserve, vehicle } = await setup();
  await reserve(10, 12, "confirmed");
  const rental = await asUser.mutation(api.rentals.start, { reservationId: await reserve(-1, 1, "ready"), odometerStart: 1 });
  await asUser.mutation(api.rentals.complete, { rentalId: rental!._id, odometerEnd: 2 });
  expect((await vehicle())?.status).toBe("available");
});

test("public inquiries create one customer per phone number, in any format", async () => {
  const { t, customers, book } = await setup();
  const first = await book(1, 2, "0812-3456-7890");
  const second = await book(3, 4, "+62 812 3456 7890");
  const all = await customers();
  expect(all).toMatchObject([{ name: "Ayu", phoneNumber: "6281234567890" }]);
  for (const id of [first, second]) expect((await t.run((ctx) => ctx.db.get(id)))?.customerId).toBe(all[0]._id);
});

test("staff inquiries match an existing customer and name a previously unnamed one", async () => {
  const { asUser, businessId, vehicleId, customers } = await setup("staff");
  const args = { businessId, vehicleId, customerPhone: "081234567890", startDate: day(1) };
  await asUser.mutation(api.operations.createInquiry, { ...args, customerName: "" });
  await asUser.mutation(api.operations.createInquiry, { ...args, customerName: "Budi" });
  await asUser.mutation(api.operations.createInquiry, { ...args, customerName: "Someone else" });
  expect(await customers()).toMatchObject([{ name: "Budi" }]);
});

test("confirming an older inquiry creates its customer, stays repeat-safe, and exposes the tracking token", async () => {
  const { t, asUser, businessId, vehicleId, customers } = await setup("staff");
  const startDate = day(1);
  const endDate = day(3);
  const inquiryId = await t.run((ctx) => ctx.db.insert("inquiries", { businessId, vehicleId, customerName: "Citra", customerPhone: "081299998888", startDate, endDate, status: "new" }));
  const args = { businessId, inquiryId, vehicleId, startDate, endDate, estimatedCost: 100, currency: "IDR" };
  const reservationId = await asUser.mutation(api.reservations.create, args);
  expect(await asUser.mutation(api.reservations.create, args)).toBe(reservationId);

  const [customer] = await customers();
  const [reservation] = await asUser.query(api.reservations.list, { businessId });
  expect(reservation).toMatchObject({ customerId: customer._id, customerName: "Citra" });
  expect((await t.run((ctx) => ctx.db.get(inquiryId)))?.customerId).toBe(customer._id);
  expect(await t.query(api.public.reservationByToken, { token: reservation.publicToken! })).toMatchObject({ reservationId });
});
