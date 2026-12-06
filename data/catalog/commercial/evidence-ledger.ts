import type { SourceNode } from "../../../src/graph/types/graph.js";

export interface CommercialEvidenceEntry {
  source: SourceNode;
  claimScope: string;
  observedPriceMinor?: number;
  currency?: "USD";
  observedRegion: "US";
  excerpt: string;
  explicitUnknowns: string[];
}

export const COMMERCIAL_OBSERVED_AT = "2026-12-05T00:00:00Z";

export const COMMERCIAL_EVIDENCE_LEDGER: readonly CommercialEvidenceEntry[] = [
  {
    source: {
      sourceId: "src-comm-ring-indoor-cam-2nd-gen",
      url: "https://ring.com/products/mini-indoor-security-camera-plug-in",
      publisher: "Ring Official Store (US)",
      sourceType: "manufacturer_documentation",
      title: "Ring Indoor Cam (2nd Gen) Official Specifications & US Retail Listing",
      publishedAt: null,
      retrievedAt: COMMERCIAL_OBSERVED_AT,
      contentHash: null,
      dataClassification: "verified",
    },
    claimScope: "Purchase price ($59.99 USD), plug-in power, manual privacy cover, 2.4 GHz Wi-Fi requirement, no microSD local recording slot",
    observedPriceMinor: 5999,
    currency: "USD",
    observedRegion: "US",
    excerpt:
      "Ring Indoor Cam (2nd Gen) lists at $59.99 USD MSRP, operates on 802.11 b/g/n 2.4 GHz Wi-Fi, and provides free Live View and motion notifications without a paid plan.",
    explicitUnknowns: [
      "Retailer promotional discounts fluctuate frequently; catalog tracks official US MSRP ($59.99).",
      "Does not support Apple HomeKit or microSD local recording.",
    ],
  },
  {
    source: {
      sourceId: "src-comm-ring-home-basic-plan",
      url: "https://ring.com/plans",
      publisher: "Ring Official Support & Plans (US)",
      sourceType: "official_support_page",
      title: "Ring Home Basic (Solo) Subscription Plan Pricing & Recorded Video History",
      publishedAt: null,
      retrievedAt: COMMERCIAL_OBSERVED_AT,
      contentHash: null,
      dataClassification: "verified",
    },
    claimScope: "Ring Home Basic / Ring Solo single-device recorded event history subscription ($4.99/month or $49.99/year US)",
    observedPriceMinor: 499,
    currency: "USD",
    observedRegion: "US",
    excerpt:
      "Ring Solo (formerly Ring Home Basic) costs $4.99/month or $49.99/year USD for 1 camera/doorbell and is required to save, review, and share recorded cloud video event history (up to 180 days).",
    explicitUnknowns: [
      "Multi-device Standard/Premium tiers exist separately; single-camera TCO selects monthly ($4.99/mo) or annual ($49.99/yr) according to horizon and billing preference.",
    ],
  },
  {
    source: {
      sourceId: "src-comm-tapo-c120-product",
      url: "https://www.tapo.com/us/product/smart-camera/tapo-c120/",
      publisher: "TP-Link / Tapo Official US",
      sourceType: "manufacturer_documentation",
      title: "TP-Link Tapo C120 2K QHD Indoor/Outdoor Security Camera US Store & Specs",
      publishedAt: null,
      retrievedAt: COMMERCIAL_OBSERVED_AT,
      contentHash: null,
      dataClassification: "verified",
    },
    claimScope: "Purchase price ($39.99 USD), 2.4 GHz Wi-Fi, local microSD slot up to 512 GB (sold separately), optional Tapo Care cloud",
    observedPriceMinor: 3999,
    currency: "USD",
    observedRegion: "US",
    excerpt:
      "Tapo C120 lists at $39.99 USD on the official US Tapo store, connects over 2.4 GHz Wi-Fi, includes free local AI detection/live view, and supports up to 512 GB microSD cards (sold separately).",
    explicitUnknowns: [
      "microSD card capacity needed depends on retention target; catalog pairs a verified 128 GB high-endurance microSDXC option when local storage is required and not already owned.",
    ],
  },
  {
    source: {
      sourceId: "src-comm-tapo-care-plan",
      url: "https://www.tp-link.com/us/tapocare/",
      publisher: "TP-Link Tapo Care US",
      sourceType: "official_support_page",
      title: "TP-Link Tapo Care Cloud Subscription Pricing (US)",
      publishedAt: null,
      retrievedAt: COMMERCIAL_OBSERVED_AT,
      contentHash: null,
      dataClassification: "verified",
    },
    claimScope: "Optional Tapo Care cloud recording entry subscription ($3.49/month or $34.99/year USD)",
    observedPriceMinor: 349,
    currency: "USD",
    observedRegion: "US",
    excerpt:
      "Tapo Care cloud plans start at $3.49/month or $34.99/year USD for encrypted 30-day cloud video clip history when the user prefers cloud storage instead of local microSD recording.",
    explicitUnknowns: [
      "First-month promotional free trial availability may vary by account; baseline TCO excludes one-off trial waivers.",
    ],
  },
  {
    source: {
      sourceId: "src-comm-samsung-pro-endurance-128gb",
      url: "https://www.samsung.com/us/computing/memory-storage/memory-cards/pro-endurance-adapter-128gb-mb-mj128ka-am/",
      publisher: "Samsung Official US Store",
      sourceType: "manufacturer_documentation",
      title: "Samsung PRO Endurance 128GB microSDXC Card (MB-MJ128KA/AM)",
      publishedAt: null,
      retrievedAt: COMMERCIAL_OBSERVED_AT,
      contentHash: null,
      dataClassification: "verified",
    },
    claimScope: "Class-compatible curated Class 10 / U1 Endurance microSDXC fulfillment candidate ($76.99 USD official Samsung US listing; TP-Link FAQ 3048 specifies Class 10/U1 <=512 GB; exact MB-MJ128KA/AM model not individually QVL-listed for Tapo C120)",
    observedPriceMinor: 7699,
    currency: "USD",
    observedRegion: "US",
    excerpt:
      "Samsung 128GB PRO Endurance microSDXC Card + Adapter (MB-MJ128KA/AM) lists at $76.99 USD on Samsung US. TP-Link FAQ 3048 recommends High/Max/Pro Endurance microSD cards (Class 10/U1/V10+, up to 512 GB) and notes certain non-endurance cards (e.g., ADATA A1/V10, Samsung 256GB EVO Plus) failed lab testing.",
    explicitUnknowns: [
      "TP-Link FAQ 3048 specifies Class 10/U1 microSD up to 512 GB rather than certifying MB-MJ128KA/AM by exact model SKU for Tapo C120.",
      "SanDisk High Endurance 128GB official US store price is rendered via dynamic inventory/cart scripts and omitted from static verified catalog pricing.",
    ],
  },
  {
    source: {
      sourceId: "src-comm-eufycam-s330-addon",
      url: "https://www.eufy.com/products/t81601w1",
      publisher: "eufy Security Official US Store",
      sourceType: "manufacturer_documentation",
      title: "eufyCam S330 (eufyCam 3) Add-on Camera (T81601W1)",
      publishedAt: null,
      retrievedAt: COMMERCIAL_OBSERVED_AT,
      contentHash: null,
      dataClassification: "verified",
    },
    claimScope: "Add-on camera price ($219.99 USD), mandatory HomeBase 3 hub requirement, solar + battery, no monthly cloud fee required for local storage",
    observedPriceMinor: 21999,
    currency: "USD",
    observedRegion: "US",
    excerpt:
      "eufyCam S330 Add-on Camera (T81601W1) lists at $219.99 USD and explicitly requires HomeBase 3 (S380 / T80301D1) to operate.",
    explicitUnknowns: [
      "Cloud-only storage add-on pricing is not verified for standalone eufyCam S330 and is reported as unknown rather than estimated.",
      "Starter 2-cam kit (with HomeBase 3) is a distinct product configuration from Add-on Camera T81601W1.",
    ],
  },
  {
    source: {
      sourceId: "src-comm-eufy-homebase-3",
      url: "https://www.eufy.com/products/t80301d1",
      publisher: "eufy Security Official US Store",
      sourceType: "manufacturer_documentation",
      title: "eufy HomeBase 3 (S380 / T80301D1) Local Storage Hub",
      publishedAt: null,
      retrievedAt: COMMERCIAL_OBSERVED_AT,
      contentHash: null,
      dataClassification: "verified",
    },
    claimScope: "HomeBase 3 standalone hub ($149.99 USD), 16 GB built-in eMMC local storage, router Ethernet required for initial setup",
    observedPriceMinor: 14999,
    currency: "USD",
    observedRegion: "US",
    excerpt:
      "eufy HomeBase 3 (S380 / T80301D1) lists at $149.99 USD, includes 16 GB built-in local storage with no monthly subscription fees, and requires a router Ethernet LAN port for initial setup (after which firmware v3.1.5.1+ supports 2.4 GHz Wi-Fi).",
    explicitUnknowns: [
      "Optional 2.5-inch SATA SSD/HDD expansion beyond built-in 16 GB eMMC is not included in mandatory baseline costs.",
    ],
  },
];
