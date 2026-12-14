import { z } from "zod";

const emptyToUndefined = (value: unknown) => (value === "" || value === null ? undefined : value);

const optionalInt = (max: number) =>
  z.preprocess((value) => {
    if (typeof value === "string") {
      const trimmed = value.trim();
      if (!trimmed) return undefined;
      return Number(trimmed);
    }
    return emptyToUndefined(value);
  }, z.number().int().min(0).max(max).optional());

const stringList = (maxItems: number, maxLen: number) =>
  z.preprocess(
    (value) => {
      if (typeof value === "string") {
        return value
          .split(/[,;\n]/)
          .map((part) => part.trim())
          .filter(Boolean);
      }
      return value;
    },
    z.array(z.string().trim().min(1).max(maxLen)).max(maxItems).optional(),
  );

export const criteriaSchema = z.object({
  cities: stringList(20, 80).optional(),
  zips: stringList(40, 12).optional(),
  minBeds: optionalInt(20).optional(),
  maxBeds: optionalInt(20).optional(),
  minBaths: optionalInt(20).optional(),
  maxBaths: optionalInt(20).optional(),
  minPrice: optionalInt(100_000_000).optional(),
  maxPrice: optionalInt(100_000_000).optional(),
  propertyType: z.enum(["rent", "buy"]).optional(),
});

export const alertApiSchema = z
  .object({
    name: z.string().trim().min(1, "Name is required").max(120),
    email: z.string().trim().email("Valid email is required").max(200),
    phone: z.string().trim().max(40).optional().or(z.literal("")),
    criteria: criteriaSchema.optional(),
    property: z
      .object({
        mlsNumber: z.string().trim().max(40).optional().or(z.literal("")),
        address: z.string().trim().max(200).optional().or(z.literal("")),
      })
      .optional(),
    mlsNumber: z.string().trim().max(40).optional().or(z.literal("")),
    address: z.string().trim().max(200).optional().or(z.literal("")),
    source: z.string().trim().max(40).optional().or(z.literal("")),
  })
  .refine(
    (value) =>
      value.criteria != null ||
      Boolean(
        value.property?.mlsNumber || value.property?.address || value.mlsNumber || value.address,
      ),
    { message: "Provide criteria or a property MLS number or address." },
  );

export const saveSearchSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(120),
  email: z.string().trim().email("Valid email is required").max(200),
  phone: z.string().trim().min(7, "Phone is required").max(40),
  consent: z.literal(true, { errorMap: () => ({ message: "Please check the consent box." }) }),
  website: z.string().optional().default(""),
  mode: z.enum(["rent", "buy"]).optional().default("rent"),
  area: z.string().trim().max(80).optional().or(z.literal("")),
  minBeds: optionalInt(20).optional(),
  maxBeds: optionalInt(20).optional(),
  minBaths: optionalInt(20).optional(),
  maxBaths: optionalInt(20).optional(),
  minPrice: optionalInt(100_000_000).optional(),
  maxPrice: optionalInt(100_000_000).optional(),
});

export type AlertApiInput = z.infer<typeof alertApiSchema>;
export type SaveSearchInput = z.infer<typeof saveSearchSchema>;
