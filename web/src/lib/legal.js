/**
 * Who runs this exchange, for the terms and the privacy notice.
 *
 * # ⚠️ These are facts about a deployment, so they are configuration
 *
 * The code cannot know who operates a copy of it, how to write to them, or which country's
 * law they answer to. They are read from the environment at build time
 * (`web/.env.production.local`, see `.env.example`):
 *
 *   - `NEXT_PUBLIC_OPERATOR_NAME`: the person or company that runs this exchange;
 *   - `NEXT_PUBLIC_OPERATOR_CONTACT`: an email address for questions and requests;
 *   - `NEXT_PUBLIC_OPERATOR_PLACE`: the country whose law governs the terms;
 *   - `NEXT_PUBLIC_OPERATOR_URL`: the operator's own site, which its name links to;
 *   - `NEXT_PUBLIC_OPERATOR_NOTICE`: the address of the operator's legal notice (in Germany
 *     the Impressum: its postal address, who represents it, its register entry).
 *
 * ⚠️ The legal notice is linked, not copied. An address or a director's name copied here
 * would go on saying it after the company changed it; the company's own page is the one it
 * keeps true.
 *
 * ⚠️ Where one is not set, the pages say what is still true without it and invent nothing: the
 * operator is whoever's invitation brought the reader here, a request goes to that operator,
 * and no governing law is named. A made-up company name or address on a legal
 * page would be worse than a plain one.
 */
const env = (name) => (name || "").trim();

/**
 * An address a link may carry, or nothing. ⚠️ Only `https:`: a setting is typed by a person,
 * and a `javascript:` address in one would run on a legal page.
 */
export function webAddress(text) {
  try {
    return new URL(text).protocol === "https:" ? text : "";
  } catch {
    return "";
  }
}

export const OPERATOR = {
  name: env(process.env.NEXT_PUBLIC_OPERATOR_NAME),
  contact: env(process.env.NEXT_PUBLIC_OPERATOR_CONTACT),
  place: env(process.env.NEXT_PUBLIC_OPERATOR_PLACE),
  url: webAddress(env(process.env.NEXT_PUBLIC_OPERATOR_URL)),
  notice: webAddress(env(process.env.NEXT_PUBLIC_OPERATOR_NOTICE)),
};

/** The day the terms and the privacy notice last changed. Change it when either does. */
export const LEGAL_UPDATED = "31 December 2026";

/** Whether an address is one a `mailto:` link can carry. */
export function isEmail(text) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text || "");
}

/**
 * The outside services the exchange asks on a person's behalf, and what each one is sent.
 *
 * ⚠️ Kept beside the code, not in the page's prose, so that adding a provider and telling
 * people about it are one change. `legal.test.mjs` checks that every outside host named in
 * `src/lib` and `src/pages/api` has a row here.
 *
 * `by` is who makes the request: `server` (the provider sees the exchange's address, not
 * yours) or `browser` (the provider sees your device's address).
 */
export const PROCESSORS = [
  {
    name: "Open-Meteo",
    hosts: ["api.open-meteo.com", "ensemble-api.open-meteo.com", "geocoding-api.open-meteo.com", "archive-api.open-meteo.com"],
    purpose: "Weather forecasts, past weather (also at points inside a region you draw, on the Regions page), ground elevation, and finding a place by its name",
    sent: "The coordinates of your position, of the place you chose, or of up to four points inside a region you drew (never its name or note), and the place name you typed",
    by: "server and browser",
  },
  {
    name: "ORNL DAAC (NASA)",
    hosts: ["modis.ornl.gov"],
    purpose: "Satellite readings of vegetation, of surface temperature and of burnt ground at a profile's place, for the Reasons page, and of vegetation at points inside a region you draw, for the Regions page",
    sent: "The coordinates of the place you chose, or of up to four points inside a region you drew",
    by: "server",
  },
  {
    name: "Copernicus elevation model (hosted on Amazon S3)",
    hosts: ["copernicus-dem-30m.s3.amazonaws.com"],
    purpose: "The elevation model the ground at a profile's place is read from, for the Terrain page",
    sent: "The name of the one-degree tile the place lies in. The place itself is not sent",
    by: "server",
  },
  {
    name: "Element 84 Earth Search",
    hosts: ["earth-search.aws.element84.com"],
    purpose: "The list of Sentinel-2 satellite captures that hold a profile's place, or the centre of a region you drew, for the Predictions, Changes and Growth pages",
    sent: "The coordinates of the place you chose or of a drawn region's centre, and a range of dates",
    by: "server",
  },
  {
    name: "Sentinel-2 captures (hosted on Amazon S3)",
    hosts: ["sentinel-cogs.s3.us-west-2.amazonaws.com"],
    purpose: "The satellite captures themselves: the part of each that covers the ground around a profile's place",
    sent: "The name of a capture's file and which bytes of it are wanted. No coordinate is sent",
    by: "server",
  },
  {
    name: "iSDAsoil (hosted on Amazon S3)",
    hosts: ["isdasoil.s3.amazonaws.com"],
    purpose: "Maps of soil properties, for what lies below the surface on the Terrain page",
    sent: "The name of a map's file and which bytes of it are wanted. No coordinate is sent",
    by: "server",
  },
  {
    name: "ISRIC SoilGrids",
    hosts: ["rest.isric.org"],
    purpose: "The soil profile down to two metres at a profile's place, for the Terrain page",
    sent: "The coordinates of the place you chose",
    by: "server",
  },
  {
    name: "GBIF (Global Biodiversity Information Facility)",
    hosts: ["api.gbif.org"],
    purpose: "The records of plants, animals and other organisms noted around a profile's place: how many, of which groups, in which years and months, and a sample of the records",
    sent: "The corners of a box about 22 km across with the place you chose at its middle, the number GBIF gives a group of organisms or a dataset, and paging numbers. No account and no name",
    by: "server",
  },
  {
    name: "SatNOGS DB (Libre Space Foundation)",
    hosts: ["db.satnogs.org"],
    purpose: "The published orbit elements of five Earth-observing satellites, for the time scene on the Predictions page",
    sent: "The catalogue number of a satellite. Nothing about you or your place",
    by: "server",
  },
  {
    name: "Celestrak",
    hosts: ["celestrak.org"],
    purpose: "The published orbit elements of five Earth-observing satellites, for the time scene on the Predictions page",
    sent: "The catalogue number of a satellite. Nothing about you or your place",
    by: "server",
  },
  {
    name: "Cesium ion (only if the operator has entered its token; none is set by default)",
    hosts: ["api.cesium.com", "assets.ion.cesium.com"],
    purpose: "The shape of the land under the globe of the time scene",
    sent: "Which tiles of the globe your view shows, with your address as any web request carries it",
    by: "browser",
  },
  {
    name: "TomTom",
    hosts: ["api.tomtom.com"],
    purpose: "Traffic incidents, places along a road, and routes with their travel times",
    sent: "Your position and the destination of a route",
    by: "server",
  },
  {
    name: "OpenStreetMap (Overpass)",
    hosts: ["overpass-api.de"],
    purpose: "Markets, depots and other places near you",
    sent: "Your position, rounded to about five kilometres",
    by: "server",
  },
  {
    name: "Mapbox",
    hosts: ["api.mapbox.com"],
    purpose: "The maps and the terrain drawn under your position, and the satellite map regions are drawn on",
    sent: "Requests for the map of the area shown. Your browser asks Mapbox directly",
    by: "browser",
  },
  {
    name: "ipwho.is",
    hosts: ["ipwho.is"],
    purpose: "An approximate position, only when your browser cannot give one",
    sent: "Your device's internet address",
    by: "server",
  },
  {
    name: "OpenCelliD",
    hosts: ["opencellid.org"],
    purpose: "A position from a mobile mast, when mast identifiers are submitted",
    sent: "The identifiers of the mast",
    by: "server",
  },
  {
    name: "Research indexes: OpenAlex, Europe PMC, Crossref, PubMed, arXiv and CORE",
    hosts: [],
    purpose: "Literature search",
    sent: "The words of your search",
    by: "server",
  },
  {
    name: "Wikipedia, the World Bank, UN Comtrade, PubChem and Nasdaq Data Link",
    hosts: ["en.wikipedia.org", "api.worldbank.org", "comtradeapi.un.org", "pubchem.ncbi.nlm.nih.gov", "data.nasdaq.com"],
    purpose: "Background facts for the assistant: a subject, a country, a commodity, a price series",
    sent: "The subject, country or commodity named in your question",
    by: "server",
  },
  {
    name: "Google (Gemini) and Hugging Face",
    hosts: ["generativelanguage.googleapis.com", "api-inference.huggingface.co"],
    purpose: "Parts of an assistant answer, where the operator has switched them on",
    sent: "The text of your question. Your position is not sent to them",
    by: "server",
  },
  {
    name: "Paynow",
    hosts: [],
    purpose: "Taking a payment for a sale",
    sent: "The amount, a reference, the invoice's name, the email you give for the payment and, for a mobile wallet, the phone number",
    by: "server",
  },
];
