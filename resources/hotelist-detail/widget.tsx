import {
  McpUseProvider,
  ModelContext,
  useWidget,
  type WidgetMetadata,
} from "mcp-use/react";
import React, { useMemo, useState } from "react";
import "../styles.css";
import { hotelDetailSchema, type HotelDetail } from "../hotelist-search/types";

export const widgetMetadata: WidgetMetadata = {
  description: "Show a Hotelist hotel detail page with ratings, photos, pros, cons, and amenities.",
  props: hotelDetailSchema,
  exposeAsTool: false,
  metadata: {
    prefersBorder: false,
    invoking: "Loading hotel details...",
    invoked: "Hotel details loaded",
    csp: {
      resourceDomains: [
        "https://hotelist.com",
        "https://r2.hotellist.com",
        "https://resizeapi.com",
        "https://www.google.com",
        "https://www.youtube-nocookie.com",
      ],
    },
  },
};

type DetailTab = "ratings" | "info" | "photos" | "pros-cons" | "amenities" | "video";

function formatScore(value: number | null | undefined) {
  if (typeof value !== "number" || !Number.isFinite(value)) return "-";
  return value.toFixed(1);
}

function numberFromText(value: string) {
  const parsed = Number.parseFloat(value.replace(/[^0-9.]/g, ""));
  return Number.isFinite(parsed) ? parsed : null;
}

function DetailPage() {
  const { props, isPending, sendFollowUpMessage } = useWidget<HotelDetail>();
  const [activeTab, setActiveTab] = useState<DetailTab>("ratings");

  const tabs = useMemo<DetailTab[]>(() => {
    const next: DetailTab[] = ["ratings", "info", "photos", "pros-cons", "amenities"];
    if (!isPending && props.videoUrl) next.push("video");
    return next;
  }, [isPending, props]);

  if (isPending) {
    return (
      <McpUseProvider autoSize>
        <div className="hl-loading">
          <strong>Hotelist</strong>
          <span>Loading hotel details...</span>
        </div>
      </McpUseProvider>
    );
  }

  const photos = props.photos.length
    ? props.photos
    : props.hero
      ? [{ src: props.hero, title: props.name }]
      : [];
  const score = props.score ?? numberFromText(props.ratings[0]?.value ?? "");

  const askAi = () => {
    sendFollowUpMessage(
      `Analyze ${props.name} in ${props.city} from this Hotelist detail page. Summarize who it is best for, the main tradeoffs, and whether the photos, ratings, amenities, pros, and cons point to a strong hotel choice.`
    );
  };

  return (
    <McpUseProvider autoSize>
      <ModelContext content={`Hotelist detail page by levelsio. Viewing ${props.name} in ${props.city}.`}>
        <div className="hl-detail-page">
          <header className="hl-detail-page-bar">
            <div className="hl-detail-page-logo">
              <strong>Hotelist</strong>
              <span>No pay-to-play, only hotels rated by AI</span>
              <em>by levelsio</em>
            </div>
            <button type="button" onClick={askAi}>
              Ask AI
            </button>
          </header>

          <section className="hl-detail-page-hero">
            {props.hero ? <img src={props.hero} alt={props.name} /> : null}
            <div className="hl-hero-shade" />
            <div className="hl-detail-page-title">
              <h1>{props.name}</h1>
              <p>{props.city}</p>
              {props.bookUrl ? (
                <a href={props.bookUrl} target="_blank" rel="noreferrer">
                  Book this hotel
                </a>
              ) : null}
            </div>
            <div className="hl-detail-page-score">{formatScore(score)}</div>
          </section>

          <nav className="hl-detail-page-tabs" aria-label="Hotel detail sections">
            {tabs.map((tab) => (
              <button
                key={tab}
                type="button"
                className={activeTab === tab ? "active" : ""}
                onClick={() => setActiveTab(tab)}
              >
                {tab === "pros-cons" ? "Pros and Cons" : tab[0].toUpperCase() + tab.slice(1)}
              </button>
            ))}
          </nav>

          <main className="hl-detail-page-content">
            {activeTab === "ratings" ? (
              <section className="hl-detail-page-ratings">
                <div className="hl-rating-table">
                  {props.ratings.map((row) => (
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
                <div className="hl-photo-grid">
                  {photos.slice(0, 6).map((photo) => (
                    <img key={photo.src} src={photo.src} alt={photo.title ?? props.name} />
                  ))}
                </div>
              </section>
            ) : null}

            {activeTab === "info" ? (
              <section className="hl-info-table">
                {props.info.map((row) => (
                  <div key={`${row.label}-${row.value}`}>
                    <span>{row.label}</span>
                    {row.href ? (
                      <a href={row.href} target="_blank" rel="noreferrer">
                        {row.value}
                      </a>
                    ) : (
                      <strong>{row.value}</strong>
                    )}
                  </div>
                ))}
              </section>
            ) : null}

            {activeTab === "photos" ? (
              <section className="hl-photo-grid hl-detail-page-photos">
                {photos.map((photo) => (
                  <img key={photo.src} src={photo.src} alt={photo.title ?? props.name} />
                ))}
              </section>
            ) : null}

            {activeTab === "pros-cons" ? (
              <section className="hl-pros-cons">
                <div>
                  <h3>Pros</h3>
                  {props.pros.map((line) => (
                    <p key={line}>{line}</p>
                  ))}
                </div>
                <div>
                  <h3>Cons</h3>
                  {props.cons.length ? (
                    props.cons.map((line) => <p key={line}>{line}</p>)
                  ) : (
                    <p>No major cons surfaced.</p>
                  )}
                </div>
              </section>
            ) : null}

            {activeTab === "amenities" ? (
              <section className="hl-amenities">
                {props.amenities.length ? (
                  props.amenities.map((amenity) => (
                    <span key={`${amenity.icon}-${amenity.name}`}>
                      <b>{amenity.icon}</b>
                      {amenity.name}
                    </span>
                  ))
                ) : (
                  <p className="hl-empty">No amenities surfaced.</p>
                )}
              </section>
            ) : null}

            {activeTab === "video" && props.videoUrl ? (
              <section className="hl-video">
                <iframe title={`${props.name} video`} src={props.videoUrl} allowFullScreen />
              </section>
            ) : null}
          </main>
        </div>
      </ModelContext>
    </McpUseProvider>
  );
}

export default DetailPage;
