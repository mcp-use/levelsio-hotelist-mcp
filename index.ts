import * as cheerio from "cheerio";
import { MCPServer, error, object, text, widget } from "mcp-use/server";
import { z } from "zod";

const HOTELIST_BASE_URL = "https://hotelist.com";
const HOTELIST_API_URL = `${HOTELIST_BASE_URL}/api`;
const CURRENT_YEAR = 2026;

const server = new MCPServer({
  name: "hotelist",
  title: "Hotelist",
  version: "1.0.0",
  description:
    "Search Hotelist hotels rated by AI, with map browsing and hotel detail views.",
  baseUrl: process.env.MCP_URL || "http://localhost:3000",
  favicon: "favicon.ico",
  websiteUrl: HOTELIST_BASE_URL,
  icons: [
    {
      src: "icon.svg",
      mimeType: "image/svg+xml",
      sizes: ["512x512"],
    },
  ],
});

const bboxSchema = z.object({
  latMin: z.number().describe("Minimum latitude for the visible map bounds"),
  latMax: z.number().describe("Maximum latitude for the visible map bounds"),
  lngMin: z.number().describe("Minimum longitude for the visible map bounds"),
  lngMax: z.number().describe("Maximum longitude for the visible map bounds"),
});

const histogramSchema = z.object({
  labels: z.array(z.union([z.string(), z.number()])),
  data: z.array(z.number()),
});

const hotelSchema = z.object({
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

const searchResultSchema = z.object({
  hotels: z.array(hotelSchema),
  price_histogram: histogramSchema,
  rating_histogram: histogramSchema,
  year_built_histogram: histogramSchema,
  runtime_ms: z.number().nullable(),
});

const optionSchema = z.object({
  label: z.string(),
  value: z.string(),
  slug: z.string().nullable(),
});

const locationOptionSchema = optionSchema.extend({
  bbox: bboxSchema.nullable(),
});

const cityOptionSchema = optionSchema.extend({
  country: z.string().nullable(),
  region: z.string().nullable(),
});

const chainOptionSchema = optionSchema.extend({
  isSubBrand: z.boolean(),
});

const amenityOptionSchema = optionSchema.extend({
  source: z.enum(["ai", "claimed", "either", "not_ai"]),
});

const filterOptionsSchema = z.object({
  cities: z.array(cityOptionSchema),
  countries: z.array(locationOptionSchema),
  regions: z.array(locationOptionSchema),
  chains: z.array(chainOptionSchema),
  newness: z.array(optionSchema),
  amenities: z.array(amenityOptionSchema),
  sortOptions: z.array(optionSchema),
});

const searchInputSchema = z.object({
  location: z
    .string()
    .max(80)
    .optional()
    .describe("Optional city, country, or region name to initialize the search"),
  search: z
    .string()
    .max(120)
    .optional()
    .describe("Optional hotel name text search"),
  cityGeohash: z
    .string()
    .optional()
    .describe("Hotelist city geohash prefix, such as u09t for Paris"),
  country: z
    .string()
    .optional()
    .describe("Exact Hotelist country name to filter, such as United Kingdom"),
  region: z
    .string()
    .optional()
    .describe("Exact Hotelist region name to filter, such as Europe"),
  bbox: bboxSchema.optional().describe("Map bounds to search within"),
  chain: z
    .string()
    .optional()
    .describe(
      "Hotelist chain code, sub-brand code prefixed with sub:, __BOUTIQUE__, or __COLLECTION__"
    ),
  newness: z
    .string()
    .optional()
    .describe("Newness filter such as <5 for under five years old or >100"),
  amenities: z
    .array(z.string())
    .max(12)
    .optional()
    .describe("Amenity filter values from Hotelist, such as ai_ocean or SWIMMING_POOL"),
  sort: z
    .string()
    .optional()
    .describe("Sort option value, such as rating|desc or best_value|desc"),
  priceMin: z.number().min(0).optional().describe("Minimum nightly price"),
  priceMax: z.number().min(0).optional().describe("Maximum nightly price"),
  ratingMin: z.number().min(0).max(10).optional().describe("Minimum Hotelist rating"),
  ratingMax: z.number().min(0).max(10).optional().describe("Maximum Hotelist rating"),
  yearBuiltMin: z.number().min(1).optional().describe("Minimum year built"),
  yearBuiltMax: z.number().min(1).optional().describe("Maximum year built"),
});

const widgetPropsSchema = z.object({
  creator: z.literal("by levelsio"),
  filters: filterOptionsSchema,
  initialInput: searchInputSchema,
  results: searchResultSchema,
});

const ratingRowSchema = z.object({
  label: z.string(),
  value: z.string(),
  percent: z.number().nullable(),
  updated: z.string().nullable(),
});

const infoRowSchema = z.object({
  label: z.string(),
  value: z.string(),
  href: z.string().nullable(),
  updated: z.string().nullable(),
});

const detailPhotoSchema = z.object({
  src: z.string(),
  title: z.string().nullable(),
});

const detailAmenitySchema = z.object({
  icon: z.string().nullable(),
  name: z.string(),
});

const hotelDetailSchema = z.object({
  hotel_id: z.string(),
  name: z.string(),
  city: z.string(),
  score: z.number().nullable(),
  hero: z.string().nullable(),
  bookUrl: z.string().nullable(),
  ratings: z.array(ratingRowSchema),
  info: z.array(infoRowSchema),
  photos: z.array(detailPhotoSchema),
  pros: z.array(z.string()),
  cons: z.array(z.string()),
  amenities: z.array(detailAmenitySchema),
  videoUrl: z.string().nullable(),
});

type SearchInput = z.infer<typeof searchInputSchema>;
type BBox = z.infer<typeof bboxSchema>;
type FilterOptions = z.infer<typeof filterOptionsSchema>;
type SearchResult = z.infer<typeof searchResultSchema>;
type HotelDetail = z.infer<typeof hotelDetailSchema>;

type HotelistFilter = {
  target: string;
  value: string | number | Record<string, number | string>;
  type?: string;
};

let filterOptionsCache:
  | { expiresAt: number; data: FilterOptions }
  | undefined;

function cleanText(value: string | null | undefined) {
  return (value ?? "").replace(/\s+/g, " ").trim();
}

function toNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const parsed = Number(value.replace(/[^0-9.-]/g, ""));
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function parseBbox(raw: string | undefined): BBox | null {
  if (!raw) return null;
  const [latMin, latMax, lngMin, lngMax] = raw
    .split(",")
    .map((part) => Number(part.trim()));
  if ([latMin, latMax, lngMin, lngMax].every(Number.isFinite)) {
    return { latMin, latMax, lngMin, lngMax };
  }
  return null;
}

function normalizeImageUrl(src: string | undefined): string | null {
  const value = cleanText(src);
  return value || null;
}

function parseOptionLabel($: cheerio.CheerioAPI, element: any) {
  return cleanText($(element).text());
}

async function getFilterOptions(): Promise<FilterOptions> {
  const now = Date.now();
  if (filterOptionsCache && filterOptionsCache.expiresAt > now) {
    return filterOptionsCache.data;
  }

  const response = await fetch(HOTELIST_BASE_URL, {
    headers: { accept: "text/html" },
  });
  if (!response.ok) {
    throw new Error(`Failed to fetch Hotelist filters: HTTP ${response.status}`);
  }

  const html = await response.text();
  const $ = cheerio.load(html);

  const cities: FilterOptions["cities"] = $(".city-selector option")
    .toArray()
    .flatMap((option) => {
      const value = $(option).attr("value") ?? "";
      const label = parseOptionLabel($, option);
      if (!value || !label || label === "City") return [];
      return [{
        label,
        value,
        slug: null,
        country: $(option).attr("data-country") ?? null,
        region: $(option).attr("data-region") ?? null,
      }];
    });

  const countries: FilterOptions["countries"] = $(".country-selector option")
    .toArray()
    .flatMap((option) => {
      const value = $(option).attr("value") ?? "";
      const label = parseOptionLabel($, option);
      if (!value || !label || label === "Country") return [];
      return [{
        label,
        value,
        slug: $(option).attr("data-slug") ?? null,
        bbox: parseBbox($(option).attr("data-bbox")),
      }];
    });

  const regions: FilterOptions["regions"] = $(".region-selector option")
    .toArray()
    .flatMap((option) => {
      const value = $(option).attr("value") ?? "";
      const label = parseOptionLabel($, option);
      if (!value || !label || label === "Region") return [];
      return [{
        label,
        value,
        slug: $(option).attr("data-slug") ?? null,
        bbox: parseBbox($(option).attr("data-bbox")),
      }];
    });

  const chains: FilterOptions["chains"] = $(".chain-filter option")
    .toArray()
    .flatMap((option) => {
      const value = $(option).attr("value") ?? "";
      const label = parseOptionLabel($, option);
      if (!value || !label || label === "Chain") return [];
      return [{
        label,
        value,
        slug: $(option).attr("data-slug") ?? null,
        isSubBrand: $(option).attr("data-is-sub") === "1" || value.startsWith("sub:"),
      }];
    });

  const amenities: FilterOptions["amenities"] = $(".amenities-filter option")
    .toArray()
    .flatMap((option) => {
      const value = $(option).attr("value") ?? "";
      const label = parseOptionLabel($, option);
      if (!value || !label || label === "Amenities") return [];
      const source = value.startsWith("ai_")
        ? "ai"
        : value.startsWith("either_")
          ? "either"
          : value.startsWith("not_ai_")
            ? "not_ai"
            : "claimed";
      return [{ label, value, slug: null, source }];
    });

  const sortOptions: FilterOptions["sortOptions"] = $(".sort-by option")
    .toArray()
    .flatMap((option) => {
      const value = $(option).attr("value") ?? "";
      const label = parseOptionLabel($, option);
      if (!value || !label || label === "Sort by") return [];
      return [{ label, value, slug: null }];
    });

  const newness: FilterOptions["newness"] = $(".years-old-filter option")
    .toArray()
    .flatMap((option) => {
      const value = $(option).attr("value") ?? "";
      const label = parseOptionLabel($, option);
      if (!value || !label || label === "Newness") return [];
      return [{ label, value, slug: null }];
    });

  const data = { cities, countries, regions, chains, newness, amenities, sortOptions };
  filterOptionsCache = { expiresAt: now + 10 * 60 * 1000, data };
  return data;
}

function findOption<T extends { label: string; value: string }>(options: T[], query?: string) {
  if (!query) return undefined;
  const normalized = query.trim().toLowerCase();
  return options.find(
    (option) =>
      option.value.toLowerCase() === normalized ||
      option.label.toLowerCase() === normalized
  );
}

function resolveInput(input: SearchInput, options: FilterOptions): SearchInput {
  if (!input.location) return input;
  const city = findOption(options.cities, input.location);
  if (city) return { ...input, cityGeohash: city.value };
  const country = findOption(options.countries, input.location);
  if (country) return { ...input, country: country.value, bbox: country.bbox ?? input.bbox };
  const region = findOption(options.regions, input.location);
  if (region) return { ...input, region: region.value, bbox: region.bbox ?? input.bbox };
  return input;
}

function pushLocationFilters(filters: HotelistFilter[], input: SearchInput, options?: FilterOptions) {
  if (input.cityGeohash) {
    filters.push({ target: "geohash", value: input.cityGeohash, type: "starts_with" });
    return;
  }

  let bbox = input.bbox;

  if (!bbox && input.country && options) {
    bbox = findOption(options.countries, input.country)?.bbox ?? undefined;
  }

  if (!bbox && input.region && options) {
    bbox = findOption(options.regions, input.region)?.bbox ?? undefined;
  }

  bbox ??= { latMin: -55, latMax: 72, lngMin: -180, lngMax: 180 };

  filters.push({
    target: "bbox",
    value: {
      lat_min: bbox.latMin,
      lat_max: bbox.latMax,
      lng_min: bbox.lngMin,
      lng_max: bbox.lngMax,
    },
    type: "exact-match",
  });

  if (input.country) {
    filters.push({ target: "country", value: input.country, type: "exact-match" });
  }
}

function buildFilters(input: SearchInput, options?: FilterOptions) {
  const filters: HotelistFilter[] = [];
  pushLocationFilters(filters, input, options);

  if (input.sort) {
    const [key, order] = input.sort.split("|");
    if (key && order) filters.push({ target: "sort-by", value: { key, order } });
  }

  if (typeof input.priceMin === "number" && input.priceMin > 0) {
    filters.push({ target: "price", value: Math.round(input.priceMin), type: "greater-than" });
  }
  if (typeof input.priceMax === "number" && input.priceMax > 0) {
    filters.push({ target: "price", value: Math.round(input.priceMax), type: "less-than" });
  }
  if (typeof input.ratingMin === "number" && input.ratingMin > 0) {
    filters.push({ target: "hotellist_rating", value: input.ratingMin, type: "greater-than" });
  }
  if (typeof input.ratingMax === "number" && input.ratingMax < 10) {
    filters.push({ target: "hotellist_rating", value: input.ratingMax, type: "less-than" });
  }
  if (typeof input.yearBuiltMin === "number") {
    filters.push({ target: "year_built", value: Math.round(input.yearBuiltMin), type: "greater-than" });
  }
  if (typeof input.yearBuiltMax === "number") {
    filters.push({ target: "year_built", value: Math.round(input.yearBuiltMax), type: "less-than" });
  }

  if (input.newness) {
    const years = Number(input.newness.substring(1));
    if (Number.isFinite(years)) {
      filters.push({
        target: "year_built",
        value: CURRENT_YEAR - years,
        type: input.newness.startsWith("<") ? "greater-than" : "less-than",
      });
    }
  }

  if (input.chain) {
    if (input.chain === "__BOUTIQUE__") {
      filters.push({ target: "boutique", value: 1, type: "exact-match" });
    } else if (input.chain === "__COLLECTION__") {
      filters.push({ target: "collection", value: 1, type: "exact-match" });
    } else if (input.chain.startsWith("sub:")) {
      filters.push({
        target: "chain_code",
        value: input.chain.substring(4),
        type: "exact-match",
      });
    } else {
      filters.push({ target: "parent_chain_code", value: input.chain, type: "exact-match" });
    }
  }

  for (const amenity of input.amenities ?? []) {
    if (!amenity) continue;
    if (amenity.startsWith("ai_")) {
      filters.push({
        target: "ai_amenities_json",
        value: amenity.substring(3),
        type: "contains",
      });
    } else if (amenity.startsWith("either_")) {
      filters.push({
        target: "either_amenities",
        value: amenity.substring(7),
        type: "contains",
      });
    } else if (amenity.startsWith("not_ai_")) {
      filters.push({
        target: "not_ai_amenities_json",
        value: amenity.substring(7),
        type: "contains",
      });
    } else {
      filters.push({ target: "amenities_json", value: amenity, type: "contains" });
    }
  }

  return filters;
}

function appendFormValue(
  body: URLSearchParams,
  key: string,
  value: string | number | Record<string, string | number>
) {
  if (typeof value === "object") {
    for (const [subKey, subValue] of Object.entries(value)) {
      body.append(`${key}[${subKey}]`, String(subValue));
    }
    return;
  }
  body.append(key, String(value));
}

function encodeFilters(filters: HotelistFilter[], search?: string) {
  const body = new URLSearchParams();
  filters.forEach((filter, index) => {
    body.append(`filters[${index}][target]`, filter.target);
    appendFormValue(body, `filters[${index}][value]`, filter.value);
    if (filter.type) body.append(`filters[${index}][type]`, filter.type);
  });
  const query = search?.trim();
  if (query) body.append("search", query);
  return body;
}

function parseGridMetadata(gridHtml: string | undefined) {
  const metadata = new Map<
    string,
    {
      city: string | null;
      slug: string | null;
      map_url: string | null;
      description: string | null;
      rank: number | null;
    }
  >();
  if (!gridHtml) return metadata;
  const $ = cheerio.load(`<div>${gridHtml}</div>`);
  $(".hotel").each((_, element) => {
    const id = $(element).attr("id");
    if (!id) return;
    metadata.set(id, {
      city: cleanText($(element).find(".text h3").first().text()) || null,
      slug: $(element).attr("data-slug") ?? null,
      map_url: $(element).attr("data-url") ?? null,
      description: cleanText($(element).find(".description").first().text()) || null,
      rank: toNumber($(element).find(".rank").first().text()),
    });
  });
  return metadata;
}

function normalizeSearchResponse(raw: any): SearchResult {
  const metadata = parseGridMetadata(raw.grid_html);
  const hotels = Array.isArray(raw.hotels)
    ? raw.hotels.map((hotel: any, index: number) => {
        const id = String(hotel.hotel_id ?? "");
        const grid = metadata.get(id);
        return {
          hotel_id: id,
          hotellist_rating: toNumber(hotel.hotellist_rating),
          price: toNumber(hotel.price),
          latitude: toNumber(hotel.latitude) ?? 0,
          longitude: toNumber(hotel.longitude) ?? 0,
          photo: normalizeImageUrl(hotel.photo),
          name: cleanText(hotel.name) || "Untitled hotel",
          pros: typeof hotel.pros === "string" ? hotel.pros : "",
          cons: typeof hotel.cons === "string" ? hotel.cons : "",
          year_built: toNumber(hotel.year_built),
          city: grid?.city ?? null,
          slug: grid?.slug ?? null,
          map_url: grid?.map_url ?? null,
          description: grid?.description ?? null,
          rank: grid?.rank ?? index + 1,
        };
      })
    : [];

  return {
    hotels,
    price_histogram: raw.price_histogram ?? { labels: [], data: [] },
    rating_histogram: raw.rating_histogram ?? { labels: [], data: [] },
    year_built_histogram: raw.year_built_histogram ?? { labels: [], data: [] },
    runtime_ms: toNumber(raw.runtime_ms),
  };
}

async function searchHotels(input: SearchInput, options?: FilterOptions): Promise<SearchResult> {
  const filters = buildFilters(input, options);
  const body = encodeFilters(filters, input.search);
  const response = await fetch(HOTELIST_API_URL, {
    method: "POST",
    headers: {
      accept: "application/json, text/javascript, */*; q=0.01",
      "content-type": "application/x-www-form-urlencoded; charset=UTF-8",
      origin: HOTELIST_BASE_URL,
      referer: `${HOTELIST_BASE_URL}/`,
      "x-requested-with": "XMLHttpRequest",
    },
    body,
  });

  if (!response.ok) {
    throw new Error(`Hotelist API returned HTTP ${response.status}`);
  }

  return normalizeSearchResponse(await response.json());
}

function parseModalRows($: cheerio.CheerioAPI, selector: string): z.infer<typeof ratingRowSchema>[] {
  return $(`${selector} table tr`)
    .toArray()
    .map((row) => {
      const label = cleanText($(row).find("td.key").first().text());
      if (!label) return null;
      const filling = $(row).find(".filling").first();
      const style = filling.attr("style") ?? "";
      const percentMatch = style.match(/width\s*:\s*([0-9.]+)%/i);
      return {
        label,
        value: cleanText(filling.text()) || cleanText($(row).find("td.value").first().text()),
        percent: percentMatch ? Number(percentMatch[1]) : null,
        updated: cleanText($(row).find(".last-updated").first().text()) || null,
      };
    })
    .filter((row): row is z.infer<typeof ratingRowSchema> => Boolean(row));
}

function parseInfoRows($: cheerio.CheerioAPI): z.infer<typeof infoRowSchema>[] {
  return $(".tab-info table tr")
    .toArray()
    .map((row) => {
      const label = cleanText($(row).find("td.key").first().text());
      if (!label) return null;
      const valueCell = $(row).find("td.value").first();
      const value = cleanText(valueCell.clone().children(".last-updated").remove().end().text());
      return {
        label,
        value,
        href: valueCell.find("a[href]").first().attr("href") ?? null,
        updated: cleanText(valueCell.find(".last-updated").first().text()) || null,
      };
    })
    .filter((row): row is z.infer<typeof infoRowSchema> => Boolean(row));
}

function parseHotelDetail(html: string, hotelId: string): HotelDetail {
  const $ = cheerio.load(html);
  $("script").remove();
  const prosConsSections = $(".tab-pros-cons > div").toArray();

  return {
    hotel_id: hotelId,
    name: cleanText($(".modal-header h1").first().text()) || "Untitled hotel",
    city: cleanText($(".modal-header h2").first().text()),
    score: toNumber($(".modal-header .badge").first().text()),
    hero: normalizeImageUrl($(".modal-header img").first().attr("src")),
    bookUrl: $(".modal-header .buttons a[href]").first().attr("href") ?? null,
    ratings: parseModalRows($, ".tab-ratings"),
    info: parseInfoRows($),
    photos: $(".tab-photos img")
      .toArray()
      .map((image) => ({
        src: normalizeImageUrl($(image).attr("src")) ?? "",
        title: cleanText($(image).attr("title")) || null,
      }))
      .filter((photo) => Boolean(photo.src)),
    pros:
      prosConsSections[0] != null
        ? $(prosConsSections[0])
            .find("p")
            .toArray()
            .map((p) => cleanText($(p).text()))
            .filter(Boolean)
        : [],
    cons:
      prosConsSections[1] != null
        ? $(prosConsSections[1])
            .find("p")
            .toArray()
            .map((p) => cleanText($(p).text()))
            .filter(Boolean)
        : [],
    amenities: $(".tab-amenities .amenity")
      .toArray()
      .map((amenity) => ({
        icon: cleanText($(amenity).find(".amenity-icon").first().text()) || null,
        name: cleanText($(amenity).find(".amenity-name").first().text()),
      }))
      .filter((amenity) => Boolean(amenity.name)),
    videoUrl: $(".tab-video iframe").first().attr("src") ?? null,
  };
}

async function getHotelDetail(hotelId: string, amenities?: string[]): Promise<HotelDetail> {
  const amenityParam = (amenities ?? [])
    .map((amenity) => {
      if (amenity.startsWith("ai_")) return amenity.substring(3);
      if (amenity.startsWith("either_")) return amenity.substring(7);
      return "";
    })
    .filter(Boolean)
    .join(",");
  const url = `${HOTELIST_BASE_URL}/modal/${encodeURIComponent(hotelId)}${
    amenityParam ? `?amenity=${encodeURIComponent(amenityParam)}` : ""
  }`;
  const response = await fetch(url, {
    method: "POST",
    headers: {
      accept: "text/html, */*; q=0.01",
      origin: HOTELIST_BASE_URL,
      referer: `${HOTELIST_BASE_URL}/`,
      "x-requested-with": "XMLHttpRequest",
    },
  });
  if (!response.ok) {
    throw new Error(`Hotelist detail endpoint returned HTTP ${response.status}`);
  }
  return parseHotelDetail(await response.text(), hotelId);
}

server.tool(
  {
    name: "open-hotelist",
    description:
      "Open a Hotelist hotel search app with map browsing, AI-rated hotel cards, filters, and hotel detail tabs.",
    schema: searchInputSchema,
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      openWorldHint: true,
    },
    outputSchema: widgetPropsSchema,
    widget: {
      name: "hotelist-search",
      invoking: "Loading Hotelist...",
      invoked: "Hotelist loaded",
    },
  },
  async (input) => {
    try {
      const filters = await getFilterOptions();
      const initialInput = resolveInput(input, filters);
      const results = await searchHotels(initialInput, filters);
      return widget({
        props: {
          creator: "by levelsio",
          filters,
          initialInput,
          results,
        },
        output: text(`Loaded ${results.hotels.length} Hotelist hotels by levelsio.`),
      });
    } catch (err) {
      console.error("open-hotelist failed", err);
      return error(
        `Failed to load Hotelist: ${err instanceof Error ? err.message : "unknown error"}`
      );
    }
  }
);

server.tool(
  {
    name: "search-hotels-data",
    description:
      "Fetch Hotelist hotels for map bounds, city/country/region, filters, amenities, and sort order.",
    schema: searchInputSchema,
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      openWorldHint: true,
    },
    outputSchema: searchResultSchema,
  },
  async (input) => {
    try {
      const options = await getFilterOptions();
      return object(await searchHotels(resolveInput(input, options), options));
    } catch (err) {
      console.error("search-hotels-data failed", err);
      return error(
        `Failed to search Hotelist: ${err instanceof Error ? err.message : "unknown error"}`
      );
    }
  }
);

server.tool(
  {
    name: "get-hotel-detail",
    description:
      "Fetch parsed Hotelist detail data for one hotel, including ratings, info, photos, pros and cons, amenities, and video.",
    schema: z.object({
      hotelId: z.string().describe("Hotelist hotel_id, such as LXOXFFMN"),
      amenities: z
        .array(z.string())
        .optional()
        .describe("Active amenity filter values so matching photos can be prioritized"),
    }),
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      openWorldHint: true,
    },
    outputSchema: hotelDetailSchema,
    widget: {
      name: "hotelist-detail",
      invoking: "Loading hotel details...",
      invoked: "Hotel details loaded",
    },
  },
  async ({ hotelId, amenities }) => {
    try {
      const detail = await getHotelDetail(hotelId, amenities);
      return widget({
        props: detail,
        output: text(
          `Loaded Hotelist detail page for ${detail.name} in ${detail.city}. Hotelist score: ${
            detail.score === null ? "unknown" : detail.score.toFixed(1)
          }.`
        ),
      });
    } catch (err) {
      console.error("get-hotel-detail failed", err);
      return error(
        `Failed to load hotel details: ${
          err instanceof Error ? err.message : "unknown error"
        }`
      );
    }
  }
);

server.listen().then(() => {
  console.log("Hotelist MCP server running");
});
