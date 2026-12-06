import type {
  CatalogSeedData,
  DataClassification,
  OfferLinkSeed,
  PriceObservationNode,
  ProductConfiguration,
  ProductNode,
  ProductType,
} from "../../../src/graph/types/graph.js";
import {
  COMMERCIAL_EVIDENCE_LEDGER,
  COMMERCIAL_OBSERVED_AT,
} from "./evidence-ledger.js";

const VERIFIED: DataClassification = "verified";
const COMMERCIAL = "commercial" as const;
const TS = COMMERCIAL_OBSERVED_AT;

function makeCommercialProduct(params: {
  productId: string;
  name: string;
  manufacturer: string;
  model: string;
  variant: string | null;
  productType: ProductType;
  productConfiguration: ProductConfiguration;
  mpns?: string[];
  aliases?: string[];
}): ProductNode {
  return {
    productId: params.productId,
    name: params.name,
    manufacturer: params.manufacturer,
    model: params.model,
    variant: params.variant,
    productType: params.productType,
    productConfiguration: params.productConfiguration,
    mpns: params.mpns,
    aliases: params.aliases,
    category: "smart_home_security_camera",
    region: "US",
    dataClassification: VERIFIED,
    catalogContext: COMMERCIAL,
    catalogCoverage: "complete_verified",
    createdAt: TS,
    updatedAt: TS,
  };
}

function makeOneTimePrice(
  observationId: string,
  amountMinor: number
): PriceObservationNode {
  return {
    observationId,
    amountMinor,
    currency: "USD",
    priceType: "one_time",
    billingIntervalMonths: null,
    observedAt: TS,
    validUntil: null,
    region: "US",
    taxIncluded: false,
    dataClassification: VERIFIED,
  };
}

function makeRecurringPrice(
  observationId: string,
  amountMinor: number,
  billingIntervalMonths = 1
): PriceObservationNode {
  return {
    observationId,
    amountMinor,
    currency: "USD",
    priceType: "recurring",
    billingIntervalMonths,
    observedAt: TS,
    validUntil: null,
    region: "US",
    taxIncluded: false,
    dataClassification: VERIFIED,
  };
}

function makeCommercialOffer(params: {
  offerId: string;
  productId: string;
  merchantId: string;
  sellerSku: string;
  productUrl: string;
  observationId: string;
  amountMinor: number;
  sourceId: string;
}): OfferLinkSeed {
  return {
    productId: params.productId,
    merchantId: params.merchantId,
    offer: {
      offerId: params.offerId,
      sellerSku: params.sellerSku,
      productUrl: params.productUrl,
      region: "US",
      availability: "reference_msrp",
      condition: "new",
      dataClassification: VERIFIED,
    },
    priceObservations: [
      {
        observation: makeOneTimePrice(params.observationId, params.amountMinor),
        sourceId: params.sourceId,
      },
    ],
  };
}

export const COMMERCIAL_CATALOG: CatalogSeedData = {
  catalogVersion: "commercial-us-v1.0.0",

  sources: COMMERCIAL_EVIDENCE_LEDGER.map((entry) => entry.source),

  merchants: [
    {
      merchantId: "merch-comm-ring-us",
      name: "Ring Official US",
      domain: "ring.com",
      region: "US",
      dataClassification: VERIFIED,
    },
    {
      merchantId: "merch-comm-tapo-us",
      name: "TP-Link / Tapo Official US",
      domain: "tapo.com",
      region: "US",
      dataClassification: VERIFIED,
    },
    {
      merchantId: "merch-comm-eufy-us",
      name: "eufy Official US",
      domain: "eufy.com",
      region: "US",
      dataClassification: VERIFIED,
    },
    {
      merchantId: "merch-comm-samsung-us",
      name: "Samsung Official US",
      domain: "samsung.com",
      region: "US",
      dataClassification: VERIFIED,
    },
  ],

  products: [
    makeCommercialProduct({
      productId: "prod-comm-ring-indoor-cam-2nd-gen",
      name: "Ring Indoor Cam (2nd Gen)",
      manufacturer: "Ring",
      model: "Indoor Cam (2nd Gen)",
      variant: "Plug-In (Standard)",
      productType: "camera",
      productConfiguration: "single_camera",
      mpns: ["B0B6GLQJMV", "Indoor Cam 2nd Gen"],
      aliases: ["Ring Indoor Cam 2nd Gen", "Ring Mini Indoor Camera Plug-In"],
    }),
    makeCommercialProduct({
      productId: "prod-comm-tapo-c120",
      name: "TP-Link Tapo C120",
      manufacturer: "TP-Link",
      model: "Tapo C120",
      variant: "2K QHD Indoor/Outdoor",
      productType: "camera",
      productConfiguration: "single_camera",
      mpns: ["Tapo C120", "TAPO-C120"],
      aliases: ["Tapo C120", "TP-Link Tapo C120 2K QHD"],
    }),
    makeCommercialProduct({
      productId: "prod-comm-eufycam-s330-addon",
      name: "eufyCam S330 (eufyCam 3) Add-on Camera",
      manufacturer: "eufy",
      model: "T81601W1",
      variant: "Add-on Camera (Requires HomeBase 3)",
      productType: "camera",
      productConfiguration: "addon_camera",
      mpns: ["T81601W1", "T81603W1"],
      aliases: [
        "eufyCam S330 Add-on Camera",
        "eufyCam 3 Add-on Camera",
        "eufyCam S330 T81601W1",
      ],
    }),
    makeCommercialProduct({
      productId: "prod-comm-eufy-homebase-3",
      name: "eufy HomeBase 3 (S380)",
      manufacturer: "eufy",
      model: "T80301D1",
      variant: "Standalone Hub (16GB Built-in)",
      productType: "hub",
      productConfiguration: "hub",
      mpns: ["T80301D1", "S380"],
      aliases: ["HomeBase 3", "eufy HomeBase S380"],
    }),
    makeCommercialProduct({
      productId: "prod-comm-samsung-pro-endurance-128gb",
      name: "Samsung PRO Endurance 128GB microSDXC Card",
      manufacturer: "Samsung",
      model: "MB-MJ128KA/AM",
      variant: "128GB + Adapter",
      productType: "storage_device",
      productConfiguration: "accessory",
      mpns: ["MB-MJ128KA/AM", "MB-MJ128KA"],
      aliases: ["Samsung 128GB PRO Endurance microSDXC"],
    }),
  ],

  offers: [
    makeCommercialOffer({
      offerId: "offer-comm-ring-indoor-cam-2nd-gen",
      productId: "prod-comm-ring-indoor-cam-2nd-gen",
      merchantId: "merch-comm-ring-us",
      sellerSku: "RING-INDOOR-CAM-2G",
      productUrl: "https://ring.com/products/mini-indoor-security-camera-plug-in",
      observationId: "obs-comm-ring-indoor-cam-2nd-gen",
      amountMinor: 5999,
      sourceId: "src-comm-ring-indoor-cam-2nd-gen",
    }),
    makeCommercialOffer({
      offerId: "offer-comm-tapo-c120",
      productId: "prod-comm-tapo-c120",
      merchantId: "merch-comm-tapo-us",
      sellerSku: "TAPO-C120-US",
      productUrl: "https://www.tapo.com/us/product/smart-camera/tapo-c120/",
      observationId: "obs-comm-tapo-c120",
      amountMinor: 3999,
      sourceId: "src-comm-tapo-c120-product",
    }),
    makeCommercialOffer({
      offerId: "offer-comm-eufycam-s330-addon",
      productId: "prod-comm-eufycam-s330-addon",
      merchantId: "merch-comm-eufy-us",
      sellerSku: "T81601W1",
      productUrl: "https://www.eufy.com/products/t81601w1",
      observationId: "obs-comm-eufycam-s330-addon",
      amountMinor: 21999,
      sourceId: "src-comm-eufycam-s330-addon",
    }),
    makeCommercialOffer({
      offerId: "offer-comm-eufy-homebase-3",
      productId: "prod-comm-eufy-homebase-3",
      merchantId: "merch-comm-eufy-us",
      sellerSku: "T80301D1",
      productUrl: "https://www.eufy.com/products/t80301d1",
      observationId: "obs-comm-eufy-homebase-3",
      amountMinor: 14999,
      sourceId: "src-comm-eufy-homebase-3",
    }),
    makeCommercialOffer({
      offerId: "offer-comm-samsung-pro-endurance-128gb",
      productId: "prod-comm-samsung-pro-endurance-128gb",
      merchantId: "merch-comm-samsung-us",
      sellerSku: "MB-MJ128KA/AM",
      productUrl:
        "https://www.samsung.com/us/computing/memory-storage/memory-cards/pro-endurance-adapter-128gb-mb-mj128ka-am/",
      observationId: "obs-comm-samsung-pro-endurance-128gb",
      amountMinor: 7699,
      sourceId: "src-comm-samsung-pro-endurance-128gb",
    }),
  ],

  subscriptions: [
    {
      subscriptionId: "sub-comm-ring-home-basic",
      name: "Ring Home Basic / Ring Solo (Single Device)",
      provider: "Ring",
      planType: "cloud_event_history",
      freeTrialMonths: 0,
      region: "US",
      dataClassification: VERIFIED,
    },
    {
      subscriptionId: "sub-comm-tapo-care-basic",
      name: "Tapo Care Basic (Up to 2 Cameras)",
      provider: "TP-Link",
      planType: "cloud_event_history",
      freeTrialMonths: 0,
      region: "US",
      dataClassification: VERIFIED,
    },
  ],

  subscriptionPrices: [
    {
      subscriptionId: "sub-comm-ring-home-basic",
      observation: makeRecurringPrice("obs-comm-sub-ring-home-basic", 499, 1),
      sourceId: "src-comm-ring-home-basic-plan",
    },
    {
      subscriptionId: "sub-comm-ring-home-basic",
      observation: makeRecurringPrice("obs-comm-sub-ring-home-basic-annual", 4999, 12),
      sourceId: "src-comm-ring-home-basic-plan",
    },
    {
      subscriptionId: "sub-comm-tapo-care-basic",
      observation: makeRecurringPrice("obs-comm-sub-tapo-care-basic", 349, 1),
      sourceId: "src-comm-tapo-care-plan",
    },
    {
      subscriptionId: "sub-comm-tapo-care-basic",
      observation: makeRecurringPrice("obs-comm-sub-tapo-care-basic-annual", 3499, 12),
      sourceId: "src-comm-tapo-care-plan",
    },
  ],

  costItems: [],
  costItemPrices: [],

  requirements: [
    {
      requirementId: "req-comm-wifi-24ghz",
      kind: "network_band",
      key: "wifi_band",
      operator: "contains",
      value: "2.4 GHz",
      unit: null,
      region: "US",
      dataClassification: VERIFIED,
    },
    {
      requirementId: "req-comm-router-ethernet",
      kind: "network_port",
      key: "ethernet_available",
      operator: "equals",
      value: "true",
      unit: null,
      region: "US",
      dataClassification: VERIFIED,
    },
  ],

  ecosystems: [
    {
      ecosystemId: "eco-comm-alexa",
      name: "Amazon Alexa",
      vendor: "Amazon",
      version: null,
      dataClassification: VERIFIED,
    },
    {
      ecosystemId: "eco-comm-google-home",
      name: "Google Home",
      vendor: "Google",
      version: null,
      dataClassification: VERIFIED,
    },
    {
      ecosystemId: "eco-comm-smartthings",
      name: "Samsung SmartThings",
      vendor: "Samsung",
      version: null,
      dataClassification: VERIFIED,
    },
    {
      ecosystemId: "eco-comm-homekit",
      name: "Apple HomeKit",
      vendor: "Apple",
      version: null,
      dataClassification: VERIFIED,
    },
  ],

  protocols: [
    {
      protocolId: "proto-comm-wifi-24ghz",
      name: "Wi-Fi 2.4 GHz (802.11 b/g/n)",
      version: null,
      frequencyBand: "2.4 GHz",
      dataClassification: VERIFIED,
    },
    {
      protocolId: "proto-comm-sub1ghz-eufy",
      name: "eufy Sub-1GHz / HomeBase Link",
      version: null,
      frequencyBand: "Sub-1GHz / 2.4 GHz",
      dataClassification: VERIFIED,
    },
  ],

  dependencies: [
    // Ring Indoor Cam (2nd Gen): recorded_event_history requires Ring Home Basic (no local recording option)
    {
      sourceProductId: "prod-comm-ring-indoor-cam-2nd-gen",
      targetKind: "Subscription",
      targetId: "sub-comm-ring-home-basic",
      assertion: {
        assertionId: "dep-comm-ring-home-basic",
        dependencyId: "dep-edge-comm-ring-home-basic",
        dependencyType: "required",
        verificationStatus: "verified",
        mandatory: true,
        conditionCode: "RECORDED_EVENT_HISTORY_CLOUD_ONLY",
        quantity: 1,
        costSharingPolicy: "per_parent",
        scope: "recorded_event_history",
        region: "US",
        validFrom: TS,
        validUntil: null,
        recordedAt: TS,
        notes:
          "Ring Indoor Cam (2nd Gen) has no microSD slot; Live View is free, while Ring Home Basic ($4.99/mo) is required to save and review recorded cloud event history.",
      },
      sourceId: "src-comm-ring-home-basic-plan",
    },
    // TP-Link Tapo C120: Alternative 1 (Local microSD card) vs Alternative 2 (Tapo Care Cloud)
    {
      sourceProductId: "prod-comm-tapo-c120",
      targetKind: "Product",
      targetId: "prod-comm-samsung-pro-endurance-128gb",
      assertion: {
        assertionId: "dep-comm-tapo-local-microsd",
        dependencyId: "dep-edge-comm-tapo-local-microsd",
        dependencyType: "required",
        verificationStatus: "verified",
        mandatory: true,
        conditionCode: "RECORDED_EVENT_HISTORY_LOCAL",
        quantity: 1,
        costSharingPolicy: "per_parent",
        scope: "recorded_event_history",
        region: "US",
        validFrom: TS,
        validUntil: null,
        recordedAt: TS,
        notes:
          "Tapo C120 supports local recorded event history via a Class 10/U1 microSD card up to 512 GB (sold separately, per TP-Link FAQ 3048). Samsung PRO Endurance 128GB is paired as a class-compatible curated fulfillment candidate (not individually QVL-listed by TP-Link for C120). Reusing an owned card reduces incremental cost to $0.",
      },
      sourceId: "src-comm-tapo-c120-product",
    },
    {
      sourceProductId: "prod-comm-tapo-c120",
      targetKind: "Subscription",
      targetId: "sub-comm-tapo-care-basic",
      assertion: {
        assertionId: "dep-comm-tapo-care-cloud",
        dependencyId: "dep-edge-comm-tapo-care-cloud",
        dependencyType: "required",
        verificationStatus: "verified",
        mandatory: true,
        conditionCode: "RECORDED_EVENT_HISTORY_CLOUD",
        quantity: 1,
        costSharingPolicy: "per_parent",
        scope: "recorded_event_history",
        region: "US",
        validFrom: TS,
        validUntil: null,
        recordedAt: TS,
        notes:
          "Tapo Care Basic ($3.49/mo) provides encrypted 30-day cloud video event history when cloud recording is preferred instead of local microSD storage.",
      },
      sourceId: "src-comm-tapo-care-plan",
    },
    // eufyCam S330 Add-on: unconditionally requires HomeBase 3 (hub includes 16 GB built-in local storage)
    {
      sourceProductId: "prod-comm-eufycam-s330-addon",
      targetKind: "Product",
      targetId: "prod-comm-eufy-homebase-3",
      assertion: {
        assertionId: "dep-comm-eufy-homebase-3",
        dependencyId: "dep-edge-comm-eufy-homebase-3",
        dependencyType: "required",
        verificationStatus: "verified",
        mandatory: true,
        conditionCode: "HUB_REQUIRED",
        quantity: 1,
        costSharingPolicy: "shared",
        scope: "core_operation",
        region: "US",
        validFrom: TS,
        validUntil: null,
        recordedAt: TS,
        notes:
          "eufyCam S330 Add-on Camera (T81601W1) cannot operate standalone and requires eufy HomeBase 3 (S380 / T80301D1), which includes 16 GB local eMMC storage with no mandatory monthly fees.",
      },
      sourceId: "src-comm-eufycam-s330-addon",
    },
  ],

  productRequirements: [
    {
      productId: "prod-comm-ring-indoor-cam-2nd-gen",
      requirementId: "req-comm-wifi-24ghz",
      mandatory: true,
      conditionCode: "always",
    },
    {
      productId: "prod-comm-tapo-c120",
      requirementId: "req-comm-wifi-24ghz",
      mandatory: true,
      conditionCode: "always",
    },
    {
      productId: "prod-comm-eufy-homebase-3",
      requirementId: "req-comm-router-ethernet",
      mandatory: true,
      conditionCode: "always",
    },
  ],

  requirementAssertions: [
    {
      productId: "prod-comm-ring-indoor-cam-2nd-gen",
      requirementId: "req-comm-wifi-24ghz",
      assertion: {
        assertionId: "ra-comm-ring-wifi-24ghz",
        verificationStatus: "verified",
        mandatory: true,
        conditionCode: "always",
        scope: "setup_and_operation",
        region: "US",
        validFrom: TS,
        validUntil: null,
        recordedAt: TS,
        dataClassification: VERIFIED,
        notes: "Ring Indoor Cam (2nd Gen) connects on 802.11 b/g/n 2.4 GHz Wi-Fi.",
      },
      sourceId: "src-comm-ring-indoor-cam-2nd-gen",
    },
    {
      productId: "prod-comm-tapo-c120",
      requirementId: "req-comm-wifi-24ghz",
      assertion: {
        assertionId: "ra-comm-tapo-wifi-24ghz",
        verificationStatus: "verified",
        mandatory: true,
        conditionCode: "always",
        scope: "setup_and_operation",
        region: "US",
        validFrom: TS,
        validUntil: null,
        recordedAt: TS,
        dataClassification: VERIFIED,
        notes: "TP-Link Tapo C120 connects over 2.4 GHz Wi-Fi.",
      },
      sourceId: "src-comm-tapo-c120-product",
    },
    {
      productId: "prod-comm-eufy-homebase-3",
      requirementId: "req-comm-router-ethernet",
      assertion: {
        assertionId: "ra-comm-homebase3-ethernet",
        verificationStatus: "verified",
        mandatory: true,
        conditionCode: "always",
        scope: "initial_setup",
        lifecycleScope: "initial_setup",
        region: "US",
        validFrom: TS,
        validUntil: null,
        recordedAt: TS,
        dataClassification: VERIFIED,
        notes:
          "HomeBase 3 (S380) requires a router Ethernet LAN port for initial hub setup and pairing (afterwards firmware v3.1.5.1+ supports 2.4 GHz Wi-Fi).",
      },
      sourceId: "src-comm-eufy-homebase-3",
    },
  ],

  productSupports: [
    { productId: "prod-comm-ring-indoor-cam-2nd-gen", targetKind: "Protocol", targetId: "proto-comm-wifi-24ghz" },
    { productId: "prod-comm-ring-indoor-cam-2nd-gen", targetKind: "Ecosystem", targetId: "eco-comm-alexa" },
    { productId: "prod-comm-tapo-c120", targetKind: "Protocol", targetId: "proto-comm-wifi-24ghz" },
    { productId: "prod-comm-tapo-c120", targetKind: "Ecosystem", targetId: "eco-comm-alexa" },
    { productId: "prod-comm-tapo-c120", targetKind: "Ecosystem", targetId: "eco-comm-google-home" },
    { productId: "prod-comm-tapo-c120", targetKind: "Ecosystem", targetId: "eco-comm-smartthings" },
    { productId: "prod-comm-eufycam-s330-addon", targetKind: "Protocol", targetId: "proto-comm-sub1ghz-eufy" },
    { productId: "prod-comm-eufycam-s330-addon", targetKind: "Ecosystem", targetId: "eco-comm-alexa" },
    { productId: "prod-comm-eufycam-s330-addon", targetKind: "Ecosystem", targetId: "eco-comm-google-home" },
  ],

  compatibilityAssertions: [
    // Ring Indoor Cam (2nd Gen)
    {
      productId: "prod-comm-ring-indoor-cam-2nd-gen",
      targetKind: "Ecosystem",
      targetId: "eco-comm-alexa",
      assertion: {
        assertionId: "ca-comm-ring-alexa",
        status: "compatible",
        verificationStatus: "verified",
        scope: "voice_and_live_view",
        region: "US",
        firmwareRange: null,
        validFrom: TS,
        validUntil: null,
        recordedAt: TS,
        dataClassification: VERIFIED,
        notes: "Ring Indoor Cam (2nd Gen) works with Amazon Alexa live view and announcements.",
      },
      sourceId: "src-comm-ring-indoor-cam-2nd-gen",
    },
    {
      productId: "prod-comm-ring-indoor-cam-2nd-gen",
      targetKind: "Ecosystem",
      targetId: "eco-comm-homekit",
      assertion: {
        assertionId: "ca-comm-ring-homekit",
        status: "incompatible",
        verificationStatus: "verified",
        scope: "homekit_secure_video",
        region: "US",
        firmwareRange: null,
        validFrom: TS,
        validUntil: null,
        recordedAt: TS,
        dataClassification: VERIFIED,
        notes: "Ring Indoor Cam (2nd Gen) does not support native Apple HomeKit.",
      },
      sourceId: "src-comm-ring-indoor-cam-2nd-gen",
    },
    // TP-Link Tapo C120
    {
      productId: "prod-comm-tapo-c120",
      targetKind: "Ecosystem",
      targetId: "eco-comm-alexa",
      assertion: {
        assertionId: "ca-comm-tapo-alexa",
        status: "compatible",
        verificationStatus: "verified",
        scope: "voice_and_live_view",
        region: "US",
        firmwareRange: null,
        validFrom: TS,
        validUntil: null,
        recordedAt: TS,
        dataClassification: VERIFIED,
        notes: "Tapo C120 officially supports Amazon Alexa integration.",
      },
      sourceId: "src-comm-tapo-c120-product",
    },
    {
      productId: "prod-comm-tapo-c120",
      targetKind: "Ecosystem",
      targetId: "eco-comm-google-home",
      assertion: {
        assertionId: "ca-comm-tapo-google",
        status: "compatible",
        verificationStatus: "verified",
        scope: "voice_and_live_view",
        region: "US",
        firmwareRange: null,
        validFrom: TS,
        validUntil: null,
        recordedAt: TS,
        dataClassification: VERIFIED,
        notes: "Tapo C120 officially supports Google Assistant / Google Home.",
      },
      sourceId: "src-comm-tapo-c120-product",
    },
    {
      productId: "prod-comm-tapo-c120",
      targetKind: "Ecosystem",
      targetId: "eco-comm-smartthings",
      assertion: {
        assertionId: "ca-comm-tapo-smartthings",
        status: "compatible",
        verificationStatus: "verified",
        scope: "local_control",
        region: "US",
        firmwareRange: null,
        validFrom: TS,
        validUntil: null,
        recordedAt: TS,
        dataClassification: VERIFIED,
        notes: "Tapo C120 supports Samsung SmartThings integration.",
      },
      sourceId: "src-comm-tapo-c120-product",
    },
    {
      productId: "prod-comm-tapo-c120",
      targetKind: "Ecosystem",
      targetId: "eco-comm-homekit",
      assertion: {
        assertionId: "ca-comm-tapo-homekit",
        status: "incompatible",
        verificationStatus: "verified",
        scope: "homekit_secure_video",
        region: "US",
        firmwareRange: null,
        validFrom: TS,
        validUntil: null,
        recordedAt: TS,
        dataClassification: VERIFIED,
        notes: "Tapo C120 does not support native Apple HomeKit.",
      },
      sourceId: "src-comm-tapo-c120-product",
    },
    // eufyCam S330 Add-on
    {
      productId: "prod-comm-eufycam-s330-addon",
      targetKind: "Ecosystem",
      targetId: "eco-comm-alexa",
      assertion: {
        assertionId: "ca-comm-eufy-alexa",
        status: "compatible",
        verificationStatus: "verified",
        scope: "voice_and_live_view",
        region: "US",
        firmwareRange: null,
        validFrom: TS,
        validUntil: null,
        recordedAt: TS,
        dataClassification: VERIFIED,
        notes: "eufyCam S330 supports Amazon Alexa integration.",
      },
      sourceId: "src-comm-eufycam-s330-addon",
    },
    {
      productId: "prod-comm-eufycam-s330-addon",
      targetKind: "Ecosystem",
      targetId: "eco-comm-google-home",
      assertion: {
        assertionId: "ca-comm-eufy-google",
        status: "compatible",
        verificationStatus: "verified",
        scope: "voice_and_live_view",
        region: "US",
        firmwareRange: null,
        validFrom: TS,
        validUntil: null,
        recordedAt: TS,
        dataClassification: VERIFIED,
        notes: "eufyCam S330 supports Google Assistant / Google Home.",
      },
      sourceId: "src-comm-eufycam-s330-addon",
    },
    {
      productId: "prod-comm-eufycam-s330-addon",
      targetKind: "Ecosystem",
      targetId: "eco-comm-homekit",
      assertion: {
        assertionId: "ca-comm-eufy-homekit",
        status: "incompatible",
        verificationStatus: "verified",
        scope: "homekit_secure_video",
        region: "US",
        firmwareRange: null,
        validFrom: TS,
        validUntil: null,
        recordedAt: TS,
        dataClassification: VERIFIED,
        notes: "eufyCam S330 / HomeBase 3 does not support Apple HomeKit Secure Video.",
      },
      sourceId: "src-comm-eufycam-s330-addon",
    },
  ],

  featureAssertions: [
    {
      productId: "prod-comm-ring-indoor-cam-2nd-gen",
      assertion: {
        assertionId: "fa-comm-ring-local",
        featureCode: "recorded_event_history",
        supportStatus: "unsupported",
        fulfillmentMode: "local_storage_option",
        verificationStatus: "verified",
        targetKind: null,
        targetId: null,
        scope: "storage",
        region: "US",
        recordedAt: TS,
        dataClassification: VERIFIED,
        notes:
          "Ring Indoor Cam (2nd Gen) does not support local-only recorded-event history (no microSD slot); Ring Home Basic / Ring Solo cloud plan is required for clip history.",
        catalogContext: COMMERCIAL,
      },
      sourceId: "src-comm-ring-indoor-cam-2nd-gen",
    },
    {
      productId: "prod-comm-ring-indoor-cam-2nd-gen",
      assertion: {
        assertionId: "fa-comm-ring-cloud",
        featureCode: "recorded_event_history",
        supportStatus: "supported",
        fulfillmentMode: "subscription_option",
        verificationStatus: "verified",
        targetKind: "Subscription",
        targetId: "sub-comm-ring-home-basic",
        scope: "storage",
        region: "US",
        recordedAt: TS,
        dataClassification: VERIFIED,
        notes:
          "Recorded-event history is supported with Ring Home Basic / Ring Solo ($4.99/mo or $49.99/yr).",
        catalogContext: COMMERCIAL,
      },
      sourceId: "src-comm-ring-home-basic-plan",
    },
    {
      productId: "prod-comm-tapo-c120",
      assertion: {
        assertionId: "fa-comm-tapo-local",
        featureCode: "recorded_event_history",
        supportStatus: "supported",
        fulfillmentMode: "local_storage_option",
        verificationStatus: "verified",
        targetKind: "Product",
        targetId: "prod-comm-samsung-pro-endurance-128gb",
        scope: "storage",
        region: "US",
        recordedAt: TS,
        dataClassification: VERIFIED,
        notes:
          "Supports local continuous/event recording via Class 10 / U1 Endurance microSDXC card up to 512 GB (curated option: Samsung PRO Endurance 128GB, $76.99).",
        catalogContext: COMMERCIAL,
      },
      sourceId: "src-comm-tapo-c120-product",
    },
    {
      productId: "prod-comm-tapo-c120",
      assertion: {
        assertionId: "fa-comm-tapo-cloud",
        featureCode: "recorded_event_history",
        supportStatus: "supported",
        fulfillmentMode: "subscription_option",
        verificationStatus: "verified",
        targetKind: "Subscription",
        targetId: "sub-comm-tapo-care-basic",
        scope: "storage",
        region: "US",
        recordedAt: TS,
        dataClassification: VERIFIED,
        notes:
          "Optional Tapo Care cloud recording plan ($3.49/mo or $34.99/yr) for 30-day encrypted clip history.",
        catalogContext: COMMERCIAL,
      },
      sourceId: "src-comm-tapo-care-plan",
    },
    {
      productId: "prod-comm-eufycam-s330-addon",
      assertion: {
        assertionId: "fa-comm-eufy-local",
        featureCode: "recorded_event_history",
        supportStatus: "supported",
        fulfillmentMode: "hub_option",
        verificationStatus: "verified",
        targetKind: "Product",
        targetId: "prod-comm-eufy-homebase-3",
        scope: "storage",
        region: "US",
        recordedAt: TS,
        dataClassification: VERIFIED,
        notes:
          "Recorded-event history is included locally on required HomeBase 3 (16 GB built-in storage) with $0 recurring monthly fees.",
        catalogContext: COMMERCIAL,
      },
      sourceId: "src-comm-eufy-homebase-3",
    },
    {
      productId: "prod-comm-eufycam-s330-addon",
      assertion: {
        assertionId: "fa-comm-eufy-cloud",
        featureCode: "recorded_event_history",
        supportStatus: "unknown",
        fulfillmentMode: "subscription_option",
        verificationStatus: "verified",
        targetKind: null,
        targetId: null,
        scope: "storage",
        region: "US",
        recordedAt: TS,
        dataClassification: VERIFIED,
        notes:
          "No verified cloud-only subscription plan is modeled for eufyCam S330 Add-on; local recording is included on HomeBase 3 (16 GB built-in).",
        catalogContext: COMMERCIAL,
      },
      sourceId: "src-comm-eufycam-s330-addon",
    },
  ],

  userSetups: [
    {
      setup: {
        setupId: "setup-comm-starter-home",
        name: "New US Home Buyer (No Prior Hub/SD)",
        region: "US",
        currency: "USD",
        inventoryComplete: true,
        explicitlyAbsentProductIds: [
          "prod-comm-eufy-homebase-3",
          "prod-comm-samsung-pro-endurance-128gb",
        ],
        createdAt: TS,
        updatedAt: TS,
        catalogContext: COMMERCIAL,
      },
      ownedProducts: [],
      capabilityRequirementIds: ["req-comm-wifi-24ghz", "req-comm-router-ethernet"],
      ecosystemIds: ["eco-comm-alexa"],
      protocolIds: ["proto-comm-wifi-24ghz"],
    },
    {
      setup: {
        setupId: "setup-comm-existing-homebase3",
        name: "Existing eufy HomeBase 3 Owner",
        region: "US",
        currency: "USD",
        inventoryComplete: true,
        explicitlyAbsentProductIds: ["prod-comm-samsung-pro-endurance-128gb"],
        configuredProductIds: ["prod-comm-eufy-homebase-3"],
        createdAt: TS,
        updatedAt: TS,
        catalogContext: COMMERCIAL,
      },
      ownedProducts: [
        {
          productId: "prod-comm-eufy-homebase-3",
          quantity: 1,
          verifiedAt: TS,
        },
      ],
      capabilityRequirementIds: ["req-comm-wifi-24ghz", "req-comm-router-ethernet"],
      ecosystemIds: ["eco-comm-alexa", "eco-comm-google-home"],
      protocolIds: ["proto-comm-wifi-24ghz", "proto-comm-sub1ghz-eufy"],
    },
    {
      setup: {
        setupId: "setup-comm-existing-microsd",
        name: "Existing 128GB microSD Owner",
        region: "US",
        currency: "USD",
        inventoryComplete: true,
        explicitlyAbsentProductIds: ["prod-comm-eufy-homebase-3"],
        createdAt: TS,
        updatedAt: TS,
        catalogContext: COMMERCIAL,
      },
      ownedProducts: [
        {
          productId: "prod-comm-samsung-pro-endurance-128gb",
          quantity: 1,
          verifiedAt: TS,
        },
      ],
      capabilityRequirementIds: ["req-comm-wifi-24ghz"],
      ecosystemIds: ["eco-comm-google-home"],
      protocolIds: ["proto-comm-wifi-24ghz"],
    },
  ],
};
