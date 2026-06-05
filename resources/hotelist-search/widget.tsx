import {
  McpUseProvider,
  ModelContext,
  useCallTool,
  useWidget,
  type WidgetMetadata,
} from "mcp-use/react";
import maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import "../styles.css";
import {
  hotelDetailSchema,
  propSchema,
  searchResultSchema,
  type BBox,
  type FilterOptions,
  type Hotel,
  type HotelDetail,
  type HotelistSearchProps,
  type SearchInput,
  type SearchResult,
} from "./types";

export const widgetMetadata: WidgetMetadata = {
  description:
    "Browse Hotelist AI-rated hotels on a map with filters, hotel cards, and detail tabs.",
  props: propSchema,
  exposeAsTool: false,
  metadata: {
    prefersBorder: false,
    invoking: "Loading Hotelist...",
    invoked: "Hotelist loaded",
    csp: {
      connectDomains: ["https://hotelist.com", "https://tile.openstreetmap.org"],
      resourceDomains: [
        "https://hotelist.com",
        "https://r2.hotellist.com",
        "https://resizeapi.com",
        "https://tile.openstreetmap.org",
        "https://www.google.com",
        "https://www.youtube-nocookie.com",
      ],
    },
  },
};

type FilterState = Omit<SearchInput, "location"> & {
  amenities: string[];
};

type DetailTab = "ratings" | "info" | "photos" | "pros-cons" | "amenities" | "video";
type MapStatus = "booting" | "ready" | "failed";

const MAP_STYLE: maplibregl.StyleSpecification = {
  version: 8,
  sources: {
    osm: {
      type: "raster",
      tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"],
      tileSize: 256,
      attribution: "OpenStreetMap",
    },
  },
  layers: [{ id: "osm", type: "raster", source: "osm" }],
};

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function formatPrice(price: number | null | undefined) {
  if (typeof price !== "number" || !Number.isFinite(price)) return "";
  return `$${Math.round(price).toLocaleString()}`;
}

function formatRating(rating: number | null | undefined) {
  if (typeof rating !== "number" || !Number.isFinite(rating)) return "--";
  return rating.toFixed(rating >= 9.95 ? 1 : 1);
}

function splitLines(value: string | null | undefined) {
  return (value ?? "")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
}

function optionByValue<T extends { value: string }>(options: T[], value?: string) {
  if (!value) return undefined;
  return options.find((option) => option.value === value);
}

function initialFilters(input: SearchInput): FilterState {
  return {
    search: input.search ?? "",
    cityGeohash: input.cityGeohash ?? "",
    country: input.country ?? "",
    region: input.region ?? "",
    bbox: input.bbox,
    chain: input.chain ?? "",
    newness: input.newness ?? "",
    amenities: input.amenities ?? [],
    sort: input.sort ?? "",
    priceMin: input.priceMin,
    priceMax: input.priceMax,
    ratingMin: input.ratingMin,
    ratingMax: input.ratingMax,
    yearBuiltMin: input.yearBuiltMin,
    yearBuiltMax: input.yearBuiltMax,
  };
}

function toSearchInput(filters: FilterState): SearchInput {
  const input: SearchInput = {};
  if (filters.search?.trim()) input.search = filters.search.trim();
  if (filters.cityGeohash) input.cityGeohash = filters.cityGeohash;
  if (filters.country) input.country = filters.country;
  if (filters.region) input.region = filters.region;
  if (filters.bbox) input.bbox = filters.bbox;
  if (filters.chain) input.chain = filters.chain;
  if (filters.newness) input.newness = filters.newness;
  if (filters.amenities.length) input.amenities = filters.amenities;
  if (filters.sort) input.sort = filters.sort;
  if (typeof filters.priceMin === "number") input.priceMin = filters.priceMin;
  if (typeof filters.priceMax === "number") input.priceMax = filters.priceMax;
  if (typeof filters.ratingMin === "number") input.ratingMin = filters.ratingMin;
  if (typeof filters.ratingMax === "number") input.ratingMax = filters.ratingMax;
  if (typeof filters.yearBuiltMin === "number") input.yearBuiltMin = filters.yearBuiltMin;
  if (typeof filters.yearBuiltMax === "number") input.yearBuiltMax = filters.yearBuiltMax;
  return input;
}

function mapBoundsToBBox(map: maplibregl.Map): BBox {
  const bounds = map.getBounds();
  const southWest = bounds.getSouthWest();
  const northEast = bounds.getNorthEast();
  return {
    latMin: southWest.lat,
    latMax: northEast.lat,
    lngMin: southWest.lng,
    lngMax: northEast.lng,
  };
}

function lngLatToTile(lng: number, lat: number, zoom: number) {
  const scale = 2 ** zoom;
  const clampedLat = Math.max(-85.05112878, Math.min(85.05112878, lat));
  const latRad = (clampedLat * Math.PI) / 180;
  return {
    x: ((lng + 180) / 360) * scale,
    y: ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * scale,
  };
}

function wrapTileX(x: number, zoom: number) {
  const scale = 2 ** zoom;
  return ((x % scale) + scale) % scale;
}

function chooseFallbackZoom(hotels: Hotel[], width: number, height: number) {
  if (!hotels.length || width <= 0 || height <= 0) return 2;
  const lats = hotels.map((hotel) => hotel.latitude);
  const lngs = hotels.map((hotel) => hotel.longitude);
  const minLat = Math.min(...lats);
  const maxLat = Math.max(...lats);
  const minLng = Math.min(...lngs);
  const maxLng = Math.max(...lngs);
  if (hotels.length === 1 || (Math.abs(maxLat - minLat) < 0.01 && Math.abs(maxLng - minLng) < 0.01)) {
    return 11;
  }

  const sw = lngLatToTile(minLng, minLat, 0);
  const ne = lngLatToTile(maxLng, maxLat, 0);
  const mercatorWidth = Math.max(0.000001, Math.abs(ne.x - sw.x) * 256);
  const mercatorHeight = Math.max(0.000001, Math.abs(sw.y - ne.y) * 256);
  const fitScale = Math.min(
    Math.max(1, width - 180) / mercatorWidth,
    Math.max(1, height - 180) / mercatorHeight
  );
  return Math.max(1, Math.min(12, Math.floor(Math.log2(fitScale))));
}

function popupHtml(hotel: Hotel) {
  const facts = splitLines(hotel.pros).slice(0, 4);
  const price = formatPrice(hotel.price);
  return `
    <div class="hl-map-card">
      ${hotel.photo ? `<img src="${escapeHtml(hotel.photo)}" alt="${escapeHtml(hotel.name)}" />` : ""}
      <div class="hl-map-card-score">${escapeHtml(formatRating(hotel.hotellist_rating))}</div>
      <h3>${escapeHtml(hotel.name)}</h3>
      <p>${escapeHtml(hotel.city ?? "")}${price ? ` · ${escapeHtml(price)} / night` : ""}</p>
      <ul>${facts.map((fact) => `<li>${escapeHtml(fact)}</li>`).join("")}</ul>
    </div>
  `;
}

function MiniHistogram({
  title,
  histogram,
  min,
  max,
  compact,
}: {
  title: string;
  histogram: SearchResult["price_histogram"];
  min?: number;
  max?: number;
  compact?: boolean;
}) {
  const peak = Math.max(1, ...histogram.data);
  return (
    <div className={compact ? "hl-histogram compact" : "hl-histogram"}>
      <div className="hl-histogram-title">{title}</div>
      <div className="hl-bars">
        {histogram.data.map((value, index) => {
          const labelValue = Number(histogram.labels[index]);
          const active =
            Number.isFinite(labelValue) &&
            (typeof min !== "number" || labelValue >= min) &&
            (typeof max !== "number" || labelValue <= max);
          return (
            <span
              key={`${title}-${index}`}
              className={active ? "active" : ""}
              style={{ height: `${Math.max(4, (value / peak) * 48)}px` }}
            />
          );
        })}
      </div>
    </div>
  );
}

function NumberInput({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number | undefined;
  onChange: (value: number | undefined) => void;
}) {
  return (
    <label className="hl-number-input">
      <span>{label}</span>
      <input
        type="number"
        value={value ?? ""}
        onChange={(event) => {
          const next = event.currentTarget.value;
          onChange(next === "" ? undefined : Number(next));
        }}
      />
    </label>
  );
}

function HotelCard({
  hotel,
  selected,
  loading,
  onOpen,
}: {
  hotel: Hotel;
  selected: boolean;
  loading: boolean;
  onOpen: (hotel: Hotel) => void;
}) {
  return (
    <button
      className={selected ? "hl-hotel-card selected" : "hl-hotel-card"}
      type="button"
      onClick={() => onOpen(hotel)}
    >
      {hotel.photo ? <img src={hotel.photo} alt={hotel.name} /> : <div className="hl-photo-empty" />}
      <div className="hl-card-rank">{hotel.rank ?? ""}</div>
      <div className="hl-card-score">{formatRating(hotel.hotellist_rating)}</div>
      <div className="hl-card-copy">
        <h3>{hotel.name}</h3>
        <p>{hotel.city ?? hotel.description ?? ""}</p>
      </div>
      <div className="hl-card-price">
        {formatPrice(hotel.price)}
        {hotel.price ? " / night" : ""}
      </div>
      {loading ? <div className="hl-card-loading">Loading...</div> : null}
    </button>
  );
}

function StaticMapFallback({
  hotels,
  activeLocation,
  visible,
  onOpen,
}: {
  hotels: Hotel[];
  activeLocation: string;
  visible: boolean;
  onOpen: (hotel: Hotel) => void;
}) {
  const fallbackRef = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });

  useEffect(() => {
    const element = fallbackRef.current;
    if (!element) return;
    const updateSize = () => {
      const rect = element.getBoundingClientRect();
      setSize({ width: rect.width, height: rect.height });
    };
    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const staticMap = useMemo(() => {
    const width = size.width || 900;
    const height = size.height || 700;
    const usableHotels = hotels.filter(
      (hotel) =>
        Number.isFinite(hotel.latitude) &&
        Number.isFinite(hotel.longitude) &&
        Math.abs(hotel.latitude) <= 85
    );
    const centerLat = usableHotels.length
      ? usableHotels.reduce((sum, hotel) => sum + hotel.latitude, 0) / usableHotels.length
      : 28;
    const centerLng = usableHotels.length
      ? usableHotels.reduce((sum, hotel) => sum + hotel.longitude, 0) / usableHotels.length
      : 8;
    const zoom = chooseFallbackZoom(usableHotels, width, height);
    const center = lngLatToTile(centerLng, centerLat, zoom);
    const columns = Math.ceil(width / 256) + 3;
    const rows = Math.ceil(height / 256) + 3;
    const scale = 2 ** zoom;
    const tiles: Array<{ key: string; src: string; left: number; top: number }> = [];

    for (let dx = -Math.ceil(columns / 2); dx <= Math.ceil(columns / 2); dx += 1) {
      for (let dy = -Math.ceil(rows / 2); dy <= Math.ceil(rows / 2); dy += 1) {
        const x = Math.floor(center.x) + dx;
        const y = Math.floor(center.y) + dy;
        if (y < 0 || y >= scale) continue;
        tiles.push({
          key: `${zoom}-${x}-${y}`,
          src: `https://tile.openstreetmap.org/${zoom}/${wrapTileX(x, zoom)}/${y}.png`,
          left: width / 2 + (x - center.x) * 256,
          top: height / 2 + (y - center.y) * 256,
        });
      }
    }

    const markers = usableHotels
      .map((hotel) => {
        const point = lngLatToTile(hotel.longitude, hotel.latitude, zoom);
        return {
          hotel,
          left: width / 2 + (point.x - center.x) * 256,
          top: height / 2 + (point.y - center.y) * 256,
        };
      })
      .filter((marker) => marker.left > -120 && marker.left < width + 120 && marker.top > -120 && marker.top < height + 120);

    return { tiles, markers };
  }, [hotels, size.height, size.width]);

  return (
    <div
      ref={fallbackRef}
      className={visible ? "hl-static-map visible" : "hl-static-map"}
      aria-hidden={!visible}
    >
      <div className="hl-static-map-tiles">
        {staticMap.tiles.map((tile) => (
          <img
            key={tile.key}
            src={tile.src}
            alt=""
            draggable={false}
            style={{ left: `${tile.left}px`, top: `${tile.top}px` }}
          />
        ))}
      </div>
      <div className="hl-static-map-label">{activeLocation}</div>
      {staticMap.markers.map(({ hotel, left, top }) => (
        <button
          key={`fallback-${hotel.hotel_id}`}
          type="button"
          className="hl-marker"
          style={{ left: `${left}px`, top: `${top}px` }}
          onClick={() => onOpen(hotel)}
        >
          <span>{formatRating(hotel.hotellist_rating)}</span>
          {hotel.price ? <b>{formatPrice(hotel.price)}</b> : null}
        </button>
      ))}
    </div>
  );
}

function DetailPanel({
  hotel,
  detail,
  detailError,
  isLoading,
  activeTab,
  onTabChange,
  onClose,
  onAskAi,
}: {
  hotel: Hotel;
  detail: HotelDetail | null;
  detailError: string | null;
  isLoading: boolean;
  activeTab: DetailTab;
  onTabChange: (tab: DetailTab) => void;
  onClose: () => void;
  onAskAi: () => void;
}) {
  const fallbackPros = splitLines(hotel.pros);
  const fallbackCons = splitLines(hotel.cons);
  const photos = detail?.photos.length ? detail.photos : hotel.photo ? [{ src: hotel.photo, title: hotel.name }] : [];
  const score = detail?.score ?? hotel.hotellist_rating;
  const hero = detail?.hero ?? hotel.photo;
  const tabs: DetailTab[] = ["ratings", "info", "photos", "pros-cons", "amenities"];
  if (detail?.videoUrl) tabs.push("video");

  return (
    <aside className="hl-detail-panel" aria-label={`${hotel.name} details`}>
      <div className="hl-detail-head">
        <div>
          <span>Selected hotel</span>
          <strong>{detail?.name ?? hotel.name}</strong>
        </div>
        <button className="hl-detail-ai" type="button" onClick={onAskAi}>
          Ask AI
        </button>
        <button className="hl-detail-close" type="button" onClick={onClose} aria-label="Close details">
          x
        </button>
      </div>

      <div className="hl-detail-body">
        <div className="hl-detail-hero">
          {hero ? <img src={hero} alt={detail?.name ?? hotel.name} /> : null}
          <div className="hl-hero-shade" />
          <div className="hl-detail-title">
            <h2>{detail?.name ?? hotel.name}</h2>
            <p>{detail?.city || hotel.city || ""}</p>
            {detail?.bookUrl || hotel.map_url ? (
              <a target="_blank" rel="noreferrer" href={detail?.bookUrl ?? hotel.map_url ?? "#"}>
                Open booking
              </a>
            ) : null}
          </div>
          <div className="hl-detail-score">{formatRating(score)}</div>
        </div>

        <div className="hl-tabs">
          {tabs.map((tab) => (
            <button
              key={tab}
              className={activeTab === tab ? "active" : ""}
              type="button"
              onClick={() => onTabChange(tab)}
            >
              {tab === "pros-cons" ? "Pros and Cons" : tab[0].toUpperCase() + tab.slice(1)}
            </button>
          ))}
          {isLoading ? <span className="hl-detail-loading">Loading...</span> : null}
        </div>

        {detailError ? <div className="hl-error">{detailError}</div> : null}

        <div className="hl-tab-panel">
          {activeTab === "ratings" ? (
            <div className="hl-ratings-layout">
              <div className="hl-rating-table">
                {(detail?.ratings.length
                  ? detail.ratings
                  : [
                      {
                        label: "Hotelist Score",
                        value: formatRating(hotel.hotellist_rating),
                        percent: (hotel.hotellist_rating ?? 0) * 10,
                        updated: null,
                      },
                    ]
                ).map((row) => (
                  <div className="hl-rating-row" key={`${row.label}-${row.value}`}>
                    <span>{row.label}</span>
                    <div className="hl-rating-bar">
                      <i style={{ width: `${row.percent ?? 0}%` }}>{row.value}</i>
                    </div>
                  </div>
                ))}
                <p className="hl-rating-note">
                  Hotelist normalizes inflated booking-site ratings onto a 0-10 scale and
                  combines them with AI photo and review signals.
                </p>
              </div>
              <div className="hl-photo-grid small">
                {photos.slice(0, 6).map((photo) => (
                  <img key={photo.src} src={photo.src} alt={photo.title ?? hotel.name} />
                ))}
              </div>
            </div>
          ) : null}

          {activeTab === "info" ? (
            <div className="hl-info-table">
              {(detail?.info ?? []).map((row) => (
                <div key={`${row.label}-${row.value}`}>
                  <span>{row.label}</span>
                  {row.href ? (
                    <a target="_blank" rel="noreferrer" href={row.href}>
                      {row.value}
                    </a>
                  ) : (
                    <strong>{row.value}</strong>
                  )}
                </div>
              ))}
              {!detail?.info.length ? <p className="hl-empty">Detail info is loading.</p> : null}
            </div>
          ) : null}

          {activeTab === "photos" ? (
            <div className="hl-photo-grid">
              {photos.map((photo) => (
                <img key={photo.src} src={photo.src} alt={photo.title ?? hotel.name} />
              ))}
            </div>
          ) : null}

          {activeTab === "pros-cons" ? (
            <div className="hl-pros-cons">
              <div>
                <h3>Pros</h3>
                {(detail?.pros.length ? detail.pros : fallbackPros).map((line) => (
                  <p key={line}>{line}</p>
                ))}
              </div>
              <div>
                <h3>Cons</h3>
                {(detail?.cons.length ? detail.cons : fallbackCons).map((line) => (
                  <p key={line}>{line}</p>
                ))}
                {!detail?.cons.length && !fallbackCons.length ? <p>No major cons surfaced.</p> : null}
              </div>
            </div>
          ) : null}

          {activeTab === "amenities" ? (
            <div className="hl-amenities">
              {(detail?.amenities ?? []).map((amenity) => (
                <span key={`${amenity.icon}-${amenity.name}`}>
                  <b>{amenity.icon}</b>
                  {amenity.name}
                </span>
              ))}
              {!detail?.amenities.length ? <p className="hl-empty">Amenities are loading.</p> : null}
            </div>
          ) : null}

          {activeTab === "video" && detail?.videoUrl ? (
            <div className="hl-video">
              <iframe title={`${detail.name} video`} src={detail.videoUrl} allowFullScreen />
            </div>
          ) : null}
        </div>
      </div>
    </aside>
  );
}

function HotelistSearch() {
  const { props, isPending, sendFollowUpMessage } = useWidget<HotelistSearchProps>();
  const [results, setResults] = useState<SearchResult | null>(null);
  const [filters, setFilters] = useState<FilterState>(() => initialFilters({}));
  const [selectedHotel, setSelectedHotel] = useState<Hotel | null>(null);
  const [detail, setDetail] = useState<HotelDetail | null>(null);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<DetailTab>("ratings");
  const [amenitiesOpen, setAmenitiesOpen] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [mapStatus, setMapStatus] = useState<MapStatus>("booting");
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markersRef = useRef<maplibregl.Marker[]>([]);
  const popupRef = useRef<maplibregl.Popup | null>(null);
  const suppressMoveSearchRef = useRef(false);
  const lastSearchWasMapRef = useRef(false);

  const searchTool = useCallTool("search-hotels-data");
  const detailTool = useCallTool("get-hotel-detail");

  const filterOptions: FilterOptions | null = isPending ? null : props.filters;

  useEffect(() => {
    if (!isPending) {
      setResults(props.results);
      setFilters(initialFilters(props.initialInput));
    }
  }, [isPending, props]);

  const runSearch = useCallback(
    (nextFilters: FilterState, fromMap = false) => {
      lastSearchWasMapRef.current = fromMap;
      setSearchError(null);
      searchTool.callTool(toSearchInput(nextFilters), {
        onSuccess: (result) => {
          const parsed = searchResultSchema.safeParse(result.structuredContent);
          if (parsed.success) {
            setResults(parsed.data);
          } else {
            setSearchError("Hotelist returned an unexpected response.");
          }
        },
        onError: () => setSearchError("Hotelist search failed."),
      });
    },
    [searchTool]
  );

  const patchAndSearch = useCallback(
    (patch: Partial<FilterState>, fromMap = false) => {
      const next = { ...filters, ...patch };
      setFilters(next);
      runSearch(next, fromMap);
    },
    [filters, runSearch]
  );

  const openHotel = useCallback(
    (hotel: Hotel) => {
      setSelectedHotel(hotel);
      setDetail(null);
      setDetailError(null);
      setActiveTab("ratings");
      detailTool.callTool(
        { hotelId: hotel.hotel_id, amenities: filters.amenities },
        {
          onSuccess: (result) => {
            const parsed = hotelDetailSchema.safeParse(result.structuredContent);
            if (parsed.success) {
              setDetail(parsed.data);
            } else {
              setDetailError("Hotelist detail returned an unexpected response.");
            }
          },
          onError: () => setDetailError("Hotelist detail failed to load."),
        }
      );
    },
    [detailTool, filters.amenities]
  );

  const closeHotel = useCallback(() => {
    setSelectedHotel(null);
    setDetail(null);
    setDetailError(null);
    setActiveTab("ratings");
  }, []);

  const askAiAboutHotel = useCallback(() => {
    if (!selectedHotel) return;
    const name = detail?.name ?? selectedHotel.name;
    const city = detail?.city || selectedHotel.city || "the current map";
    sendFollowUpMessage(
      `Analyze ${name} in ${city} from the Hotelist detail panel. Summarize who it is best for, any tradeoffs, and whether it looks like a strong pick compared with the visible alternatives.`
    );
  }, [detail, selectedHotel, sendFollowUpMessage]);

  useEffect(() => {
    if (!selectedHotel) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeHotel();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [closeHotel, selectedHotel]);

  useEffect(() => {
    if (isPending) return;
    if (!mapContainerRef.current || mapRef.current) return;
    let fallbackTimer: number | undefined;
    let map: maplibregl.Map;
    setMapStatus("booting");
    try {
      map = new maplibregl.Map({
        container: mapContainerRef.current,
        style: MAP_STYLE,
        center: [8, 28],
        zoom: 1.3,
        attributionControl: false,
      });
    } catch (err) {
      console.warn("Hotelist map failed to initialize", err);
      setMapStatus("failed");
      return;
    }
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
    map.addControl(new maplibregl.AttributionControl({ compact: true }), "bottom-right");
    map.on("load", () => {
      window.clearTimeout(fallbackTimer);
      map.resize();
      setMapStatus("ready");
    });
    map.on("error", (event) => {
      console.warn("Hotelist map error", event.error);
      if (!map.loaded()) setMapStatus("failed");
    });
    fallbackTimer = window.setTimeout(() => {
      if (!map.loaded()) setMapStatus("failed");
    }, 2400);
    window.requestAnimationFrame(() => map.resize());
    mapRef.current = map;
    return () => {
      window.clearTimeout(fallbackTimer);
      popupRef.current?.remove();
      markersRef.current.forEach((marker) => marker.remove());
      map.remove();
      mapRef.current = null;
    };
  }, [isPending]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !results?.hotels.length) return;
    markersRef.current.forEach((marker) => marker.remove());
    markersRef.current = [];
    popupRef.current?.remove();
    popupRef.current = null;

    results.hotels.forEach((hotel) => {
      const markerEl = document.createElement("button");
      markerEl.type = "button";
      markerEl.className = "hl-marker";
      markerEl.innerHTML = `<span>${escapeHtml(formatRating(hotel.hotellist_rating))}</span>${
        hotel.price ? `<b>${escapeHtml(formatPrice(hotel.price))}</b>` : ""
      }`;
      markerEl.addEventListener("mouseenter", () => {
        popupRef.current?.remove();
        popupRef.current = new maplibregl.Popup({
          closeButton: false,
          closeOnClick: false,
          offset: 18,
          className: "hl-popup",
          maxWidth: "340px",
        })
          .setLngLat([hotel.longitude, hotel.latitude])
          .setHTML(popupHtml(hotel))
          .addTo(map);
      });
      markerEl.addEventListener("mouseleave", () => {
        popupRef.current?.remove();
        popupRef.current = null;
      });
      markerEl.addEventListener("click", () => openHotel(hotel));
      markersRef.current.push(
        new maplibregl.Marker({ element: markerEl, anchor: "bottom" })
          .setLngLat([hotel.longitude, hotel.latitude])
          .addTo(map)
      );
    });

    if (!lastSearchWasMapRef.current) {
      const bounds = new maplibregl.LngLatBounds();
      results.hotels.forEach((hotel) => bounds.extend([hotel.longitude, hotel.latitude]));
      suppressMoveSearchRef.current = true;
      if (results.hotels.length === 1) {
        map.flyTo({ center: [results.hotels[0].longitude, results.hotels[0].latitude], zoom: 11 });
      } else {
        map.fitBounds(bounds, { padding: 70, maxZoom: 8, duration: 0 });
      }
      window.setTimeout(() => {
        suppressMoveSearchRef.current = false;
      }, 600);
    }
  }, [openHotel, results]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const onMoveEnd = () => {
      if (suppressMoveSearchRef.current) return;
      const next = {
        ...filters,
        cityGeohash: "",
        country: "",
        region: "",
        bbox: mapBoundsToBBox(map),
      };
      setFilters(next);
      runSearch(next, true);
    };
    map.on("moveend", onMoveEnd);
    return () => {
      map.off("moveend", onMoveEnd);
    };
  }, [filters, runSearch]);

  const selectedAmenities = useMemo(() => new Set(filters.amenities), [filters.amenities]);
  const hotels = results?.hotels ?? [];
  const activeLocation =
    optionByValue(filterOptions?.cities ?? [], filters.cityGeohash)?.label ||
    optionByValue(filterOptions?.countries ?? [], filters.country)?.label ||
    optionByValue(filterOptions?.regions ?? [], filters.region)?.label ||
    "Map view";

  if (isPending || !filterOptions || !results) {
    return (
      <McpUseProvider autoSize>
        <div className="hl-loading">
          <strong>Hotelist</strong>
          <span>Loading AI-rated hotels...</span>
        </div>
      </McpUseProvider>
    );
  }

  return (
    <McpUseProvider autoSize>
      <ModelContext content={`Hotelist search by levelsio. Viewing ${hotels.length} hotels in ${activeLocation}.`}>
        {selectedHotel ? <ModelContext content={`Selected hotel: ${selectedHotel.name}`} /> : null}
        <div className="hl-app">
          <header className="hl-header">
            <div className="hl-logo">
              <span>▦</span>
              <strong>Hotelist</strong>
              <em>No pay-to-play, only hotels rated by AI</em>
              <a href="https://x.com/levelsio" target="_blank" rel="noreferrer">
                by levelsio
              </a>
            </div>
            <div className="hl-header-actions">
              <span>$</span>
              <span>◐</span>
              <span>?</span>
            </div>
          </header>

          <div className="hl-filterbar">
            <select
              value={filters.cityGeohash}
              onChange={(event) => {
                const city = optionByValue(filterOptions.cities, event.currentTarget.value);
                patchAndSearch({
                  cityGeohash: event.currentTarget.value,
                  country: city?.country ?? "",
                  region: city?.region ?? "",
                  bbox: undefined,
                });
              }}
            >
              <option value="">City</option>
              {filterOptions.cities.map((city) => (
                <option key={`${city.value}-${city.label}`} value={city.value}>
                  {city.label}
                </option>
              ))}
            </select>

            <select
              value={filters.country}
              onChange={(event) => {
                const country = optionByValue(filterOptions.countries, event.currentTarget.value);
                patchAndSearch({
                  cityGeohash: "",
                  country: event.currentTarget.value,
                  region: "",
                  bbox: country?.bbox ?? undefined,
                });
              }}
            >
              <option value="">Country</option>
              {filterOptions.countries.map((country) => (
                <option key={country.value} value={country.value}>
                  {country.label}
                </option>
              ))}
            </select>

            <select
              value={filters.region}
              onChange={(event) => {
                const region = optionByValue(filterOptions.regions, event.currentTarget.value);
                patchAndSearch({
                  cityGeohash: "",
                  country: "",
                  region: event.currentTarget.value,
                  bbox: region?.bbox ?? undefined,
                });
              }}
            >
              <option value="">Region</option>
              {filterOptions.regions.map((region) => (
                <option key={region.value} value={region.value}>
                  {region.label}
                </option>
              ))}
            </select>

            <select
              value={filters.chain}
              onChange={(event) => patchAndSearch({ chain: event.currentTarget.value })}
            >
              <option value="">Chain</option>
              {filterOptions.chains.map((chain) => (
                <option key={`${chain.value}-${chain.label}`} value={chain.value}>
                  {chain.label}
                </option>
              ))}
            </select>

            <select
              value={filters.newness}
              onChange={(event) => patchAndSearch({ newness: event.currentTarget.value })}
            >
              <option value="">Newness</option>
              {filterOptions.newness.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>

            <div className="hl-amenity-wrap">
              <button
                type="button"
                className={filters.amenities.length ? "active" : ""}
                onClick={() => setAmenitiesOpen((open) => !open)}
              >
                {filters.amenities.length ? `${filters.amenities.length} amenities` : "Amenities"}
              </button>
              {amenitiesOpen ? (
                <div className="hl-amenity-menu">
                  <button
                    type="button"
                    className="clear"
                    onClick={() => patchAndSearch({ amenities: [] })}
                  >
                    Clear amenities
                  </button>
                  {filterOptions.amenities.map((amenity) => (
                    <label key={amenity.value}>
                      <input
                        type="checkbox"
                        checked={selectedAmenities.has(amenity.value)}
                        onChange={(event) => {
                          const nextAmenities = event.currentTarget.checked
                            ? [...filters.amenities, amenity.value]
                            : filters.amenities.filter((value) => value !== amenity.value);
                          patchAndSearch({ amenities: nextAmenities });
                        }}
                      />
                      <span>{amenity.label}</span>
                    </label>
                  ))}
                </div>
              ) : null}
            </div>

            <select
              value={filters.sort}
              onChange={(event) => patchAndSearch({ sort: event.currentTarget.value })}
            >
              <option value="">Sort by</option>
              {filterOptions.sortOptions.map((sort) => (
                <option key={sort.value} value={sort.value}>
                  {sort.label}
                </option>
              ))}
            </select>
          </div>

          <main className={selectedHotel ? "hl-main with-detail" : "hl-main"}>
            <aside className="hl-sidebar">
              <div className="hl-ranges">
                <MiniHistogram
                  title="Price / night"
                  histogram={results.price_histogram}
                  min={filters.priceMin}
                  max={filters.priceMax}
                  compact
                />
                <MiniHistogram
                  title="Hotelist rating"
                  histogram={results.rating_histogram}
                  min={filters.ratingMin}
                  max={filters.ratingMax}
                  compact
                />
                <MiniHistogram
                  title="Year built"
                  histogram={results.year_built_histogram}
                  min={filters.yearBuiltMin}
                  max={filters.yearBuiltMax}
                  compact
                />
                <div className="hl-range-inputs">
                  <NumberInput
                    label="$ min"
                    value={filters.priceMin}
                    onChange={(value) => setFilters((current) => ({ ...current, priceMin: value }))}
                  />
                  <NumberInput
                    label="$ max"
                    value={filters.priceMax}
                    onChange={(value) => setFilters((current) => ({ ...current, priceMax: value }))}
                  />
                  <NumberInput
                    label="Rating min"
                    value={filters.ratingMin}
                    onChange={(value) => setFilters((current) => ({ ...current, ratingMin: value }))}
                  />
                  <NumberInput
                    label="Year max"
                    value={filters.yearBuiltMax}
                    onChange={(value) => setFilters((current) => ({ ...current, yearBuiltMax: value }))}
                  />
                  <button type="button" onClick={() => runSearch(filters, false)}>
                    Apply ranges
                  </button>
                </div>
              </div>

              <div className="hl-search-row">
                <input
                  type="search"
                  placeholder={`Search ${hotels.length} hotels by name...`}
                  value={filters.search ?? ""}
                  onChange={(event) =>
                    setFilters((current) => ({ ...current, search: event.currentTarget.value }))
                  }
                  onKeyDown={(event) => {
                    if (event.key === "Enter") runSearch(filters, false);
                  }}
                />
                <button type="button" onClick={() => runSearch(filters, false)}>
                  Search
                </button>
              </div>

              {searchError ? <div className="hl-error">{searchError}</div> : null}

              <div className="hl-card-grid" aria-busy={searchTool.isPending}>
                {hotels.map((hotel) => (
                  <HotelCard
                    key={hotel.hotel_id}
                    hotel={hotel}
                    selected={selectedHotel?.hotel_id === hotel.hotel_id}
                    loading={
                      detailTool.isPending &&
                      selectedHotel?.hotel_id === hotel.hotel_id &&
                      !detail
                    }
                    onOpen={openHotel}
                  />
                ))}
                {!hotels.length && <div className="hl-empty">No hotels found. Clear filters and try again.</div>}
              </div>
            </aside>

            <section className="hl-map-shell">
              {searchTool.isPending ? <div className="hl-map-loading">Updating hotels...</div> : null}
              <StaticMapFallback
                hotels={hotels}
                activeLocation={activeLocation}
                visible={mapStatus !== "ready"}
                onOpen={openHotel}
              />
              <div
                ref={mapContainerRef}
                className={mapStatus === "ready" ? "hl-map ready" : "hl-map"}
              />
              <button
                type="button"
                className="hl-search-map"
                onClick={() => {
                  const map = mapRef.current;
                  if (!map) return;
                  const next = {
                    ...filters,
                    cityGeohash: "",
                    country: "",
                    region: "",
                    bbox: mapBoundsToBBox(map),
                  };
                  setFilters(next);
                  runSearch(next, true);
                }}
              >
                Search this map
              </button>
            </section>

            {selectedHotel ? (
              <DetailPanel
                hotel={selectedHotel}
                detail={detail}
                detailError={detailError}
                isLoading={detailTool.isPending}
                activeTab={activeTab}
                onTabChange={setActiveTab}
                onClose={closeHotel}
                onAskAi={askAiAboutHotel}
              />
            ) : null}
          </main>
        </div>
      </ModelContext>
    </McpUseProvider>
  );
}

export default HotelistSearch;
