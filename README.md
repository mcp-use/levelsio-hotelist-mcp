# Hotelist MCP App

This repository is an MCP App implementation of [Hotelist](https://hotelist.com), a hotel search product created by [levelsio](https://x.com/levelsio).

Hotelist is designed to help people find actually good hotels instead of hotels that paid for better placement. This implementation brings the Hotelist search and hotel-detail experience into MCP clients as an interactive app built with [mcp-use](https://mcp-use.com) and deployed on [Manufact MCP Cloud](https://dev.manufact.com/platform/hosting).

## What Is Hotelist?

Hotelist is a hotel search engine that tries to rank hotels by real quality, not by ad spend or commission agreements.

Most hotel booking sites are pay-to-play: hotels can pay higher commissions or give booking platforms a larger cut to appear more prominently. Review platforms also suffer from rating inflation, fake reviews, and inconsistent scoring systems, which makes it hard to tell an average hotel from an exceptional one.

Hotelist was created by levelsio because he wanted a place to find genuinely good hotels for himself and share it with others.

## How Hotelist Rates Hotels

Hotelist aggregates ratings from booking sites and review platforms, then uses AI to make the ratings more useful.

The AI reads what actual travelers say across the web, including travel communities, forums, trip reports, and social media. It extracts the real consensus and turns it into practical pros and cons.

Hotelist also uses vision AI to inspect hotel photos. Instead of relying only on marketing copy, it looks at rooms, bathrooms, gyms, amenities, cleanliness, newness, and ambiance. This helps surface issues that written reviews or inflated ratings can hide.

Amenities are verified against photos and other evidence. A hotel may claim to have a gym, kitchen, desk, bathtub, pool, or fast wifi, but Hotelist tries to verify whether those amenities are real and useful.

Because the ranking is AI-driven and not based on paid placement, hotel PR teams and booking commissions cannot buy their way to the top.

## What You See On Each Hotel

Each hotel detail page includes:

- Hotelist Score: the overall 0-10 rating.
- AI rating of photos: the vision AI score after inspecting hotel photos.
- AI rating of reviews: the AI summary of what real travelers say.
- Consensus: how strongly rating sources agree.
- Per-source normalized ratings: booking and review-site scores rescaled onto a comparable 0-10 scale.
- Photos: hotel and room imagery.
- Pros and cons: AI-extracted review themes.
- Amenities: verified hotel features.
- Video: a YouTube tour when available.

Hotels with a Hotelist Score of 8 or higher, high consensus, and recent construction can be treated as standout candidates.

## MCP App Implementation

This project turns Hotelist into an MCP App using [mcp-use](https://mcp-use.com), the TypeScript framework for building MCP servers and interactive MCP widgets.

The app exposes:

- `open-hotelist`: opens the interactive Hotelist search app with map browsing, filters, hotel cards, and detail tabs.
- `search-hotels-data`: fetches hotels for a city, country, region, map bounds, filters, amenities, and sort order.
- `get-hotel-detail`: returns a standalone Hotelist hotel detail page widget with structured hotel data.

The UI uses MCP app concepts instead of cloning the original web app behavior directly. Search, map, and detail interactions call MCP tools, while the app keeps lightweight UI state such as selected hotel and active tab inside the widget.

## Deployment

This MCP App is built with [mcp-use](https://mcp-use.com) and deployed on [Manufact MCP Cloud](https://dev.manufact.com/platform/hosting), which provides hosting, preview URLs, production deployment, and cloud inspection for MCP apps and servers.

## Local Development

Install dependencies:

```bash
npm install
```

Run the development server:

```bash
npm run dev
```

Build and typecheck:

```bash
npm run build
```

Connect with the mcp-use client:

```bash
npx mcp-use client connect hotelist http://localhost:3000/mcp
npx mcp-use client hotelist tools list
```

Capture a widget screenshot:

```bash
npx mcp-use client hotelist screenshot --tool open-hotelist cityGeohash=u09t --output ./hotelist.png
```

## Credits

Hotelist is created by [levelsio](https://x.com/levelsio). This repository is an MCP App implementation of Hotelist built with [mcp-use](https://mcp-use.com) and hosted on [Manufact MCP Cloud](https://dev.manufact.com/platform/hosting).
