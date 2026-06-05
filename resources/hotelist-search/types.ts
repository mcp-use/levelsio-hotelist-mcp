import { z } from "zod";

export const bboxSchema = z.object({
  latMin: z.number(),
  latMax: z.number(),
  lngMin: z.number(),
  lngMax: z.number(),
});

export const histogramSchema = z.object({
  labels: z.array(z.union([z.string(), z.number()])),
  data: z.array(z.number()),
});

export const hotelSchema = z.object({
  hotel_id: z.string(),
  hotellist_rating: z.number().nullable(),
  price: z.number().nullable(),
  latitude: z.number(),
  longitude: z.number(),
  photo: z.string().nullable(),
  name: z.string(),
  pros: z.string(),
  cons: z.string(),
  year_built: z.number().nullable(),
  city: z.string().nullable(),
  slug: z.string().nullable(),
  map_url: z.string().nullable(),
  description: z.string().nullable(),
  rank: z.number().nullable(),
});

export const searchResultSchema = z.object({
  hotels: z.array(hotelSchema),
  price_histogram: histogramSchema,
  rating_histogram: histogramSchema,
  year_built_histogram: histogramSchema,
  runtime_ms: z.number().nullable(),
});

export const optionSchema = z.object({
  label: z.string(),
  value: z.string(),
  slug: z.string().nullable(),
});

export const locationOptionSchema = optionSchema.extend({
  bbox: bboxSchema.nullable(),
});

export const cityOptionSchema = optionSchema.extend({
  country: z.string().nullable(),
  region: z.string().nullable(),
});

export const chainOptionSchema = optionSchema.extend({
  isSubBrand: z.boolean(),
});

export const amenityOptionSchema = optionSchema.extend({
  source: z.enum(["ai", "claimed", "either", "not_ai"]),
});

export const filterOptionsSchema = z.object({
  cities: z.array(cityOptionSchema),
  countries: z.array(locationOptionSchema),
  regions: z.array(locationOptionSchema),
  chains: z.array(chainOptionSchema),
  newness: z.array(optionSchema),
  amenities: z.array(amenityOptionSchema),
  sortOptions: z.array(optionSchema),
});

export const searchInputSchema = z.object({
  location: z.string().optional(),
  search: z.string().optional(),
  cityGeohash: z.string().optional(),
  country: z.string().optional(),
  region: z.string().optional(),
  bbox: bboxSchema.optional(),
  chain: z.string().optional(),
  newness: z.string().optional(),
  amenities: z.array(z.string()).optional(),
  sort: z.string().optional(),
  priceMin: z.number().optional(),
  priceMax: z.number().optional(),
  ratingMin: z.number().optional(),
  ratingMax: z.number().optional(),
  yearBuiltMin: z.number().optional(),
  yearBuiltMax: z.number().optional(),
});

export const propSchema = z.object({
  creator: z.literal("by levelsio"),
  filters: filterOptionsSchema,
  initialInput: searchInputSchema,
  results: searchResultSchema,
});

export const hotelDetailSchema = z.object({
  hotel_id: z.string(),
  name: z.string(),
  city: z.string(),
  score: z.number().nullable(),
  hero: z.string().nullable(),
  bookUrl: z.string().nullable(),
  ratings: z.array(
    z.object({
      label: z.string(),
      value: z.string(),
      percent: z.number().nullable(),
      updated: z.string().nullable(),
    })
  ),
  info: z.array(
    z.object({
      label: z.string(),
      value: z.string(),
      href: z.string().nullable(),
      updated: z.string().nullable(),
    })
  ),
  photos: z.array(
    z.object({
      src: z.string(),
      title: z.string().nullable(),
    })
  ),
  pros: z.array(z.string()),
  cons: z.array(z.string()),
  amenities: z.array(
    z.object({
      icon: z.string().nullable(),
      name: z.string(),
    })
  ),
  videoUrl: z.string().nullable(),
});

export type BBox = z.infer<typeof bboxSchema>;
export type FilterOptions = z.infer<typeof filterOptionsSchema>;
export type Hotel = z.infer<typeof hotelSchema>;
export type HotelDetail = z.infer<typeof hotelDetailSchema>;
export type HotelistSearchProps = z.infer<typeof propSchema>;
export type SearchInput = z.infer<typeof searchInputSchema>;
export type SearchResult = z.infer<typeof searchResultSchema>;
