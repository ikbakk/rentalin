import { mutation, query } from "./_generated/server";
import { v } from "convex/values";
import { requireMembership } from "./tenancy";
import { findOrCreateCustomer } from "./customers";

export const listInquiries = query({ args: { businessId: v.id("businesses") }, handler: async (ctx, { businessId }) => {
  await requireMembership(ctx, businessId);
  const inquiries = await ctx.db.query("inquiries").withIndex("by_business", q => q.eq("businessId", businessId)).collect();
  return Promise.all(inquiries.map(async (inquiry) => {
    const vehicle = await ctx.db.get(inquiry.vehicleId);
    const customer = inquiry.customerId ? await ctx.db.get(inquiry.customerId) : null;
    return {
      ...inquiry,
      customerName: customer?.name ?? inquiry.customerName,
      customerPhone: customer?.phoneNumber ?? inquiry.customerPhone,
      vehicleSummary: vehicle ? `${vehicle.make} ${vehicle.model} (${vehicle.plateNumber})` : "Vehicle unavailable",
    };
  }));
} });
export const createInquiry = mutation({ args: { businessId: v.id("businesses"), customerId: v.optional(v.id("customers")), customerName: v.string(), customerPhone: v.optional(v.string()), vehicleId: v.id("vehicles"), startDate: v.string(), endDate: v.optional(v.string()), notes: v.optional(v.string()) }, handler: async (ctx, { businessId, customerPhone, endDate, ...data }) => {
  await requireMembership(ctx, businessId);
  const vehicle = await ctx.db.get(data.vehicleId);
  if (!vehicle || vehicle.businessId !== businessId) throw new Error("Vehicle not found");
  if (data.customerId) {
    const customer = await ctx.db.get(data.customerId);
    if (!customer || customer.businessId !== businessId) throw new Error("Customer not found");
  }
  const customerId = data.customerId ?? await findOrCreateCustomer(ctx, businessId, data.customerName, customerPhone ?? "");
  return ctx.db.insert("inquiries", { ...data, businessId, customerId, customerPhone: customerPhone ?? "", endDate: endDate ?? data.startDate, status: "new" });
} });
export const setInquiryStatus = mutation({ args: { id: v.id("inquiries"), status: v.union(v.literal("new"), v.literal("contacted"), v.literal("converted"), v.literal("cancelled")) }, handler: async (ctx, { id, status }) => { const item = await ctx.db.get(id); if (!item) throw new Error("Inquiry not found"); await requireMembership(ctx, item.businessId); const customerId = item.customerId ?? (status === "converted" ? await findOrCreateCustomer(ctx, item.businessId, item.customerName, item.customerPhone) : undefined); return ctx.db.patch(id, { status, customerId }); } });
