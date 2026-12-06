# BeforeYouBuy — Canonical Graph Schema (M6.1 / Schema v2.2.0)

This document defines the canonical node labels, uniqueness constraints, properties, and relationship types implemented in Relate (`@relate/relate@1.5.0`) for **BeforeYouBuy**.

All nodes and relationships carry `catalogContext: "illustrative" | "commercial"` (added in `2.2.0`) for strict dual-catalog isolation within the single Relate store. `Product` nodes also support `productConfiguration` (`"single_camera" | "addon_camera" | "starter_kit" | "hub" | "accessory"`), `mpns`, `gtins`, and `aliases` for hardened canonical identity resolution.

## 1. Unique Constraints (14 Total)

All 14 canonical entity identifiers are enforced by Relate node property uniqueness constraints (`CREATE CONSTRAINT ... IF NOT EXISTS FOR (n:Label) REQUIRE n.prop IS UNIQUE`):

| Constraint Name | Node Label | Unique Property |
|---|---|---|
| `product_product_id_unique` | `Product` | `productId` |
| `offer_offer_id_unique` | `Offer` | `offerId` |
| `merchant_merchant_id_unique` | `Merchant` | `merchantId` |
| `price_observation_observation_id_unique` | `PriceObservation` | `observationId` |
| `subscription_subscription_id_unique` | `Subscription` | `subscriptionId` |
| `cost_item_cost_item_id_unique` | `CostItem` | `costItemId` |
| `requirement_requirement_id_unique` | `Requirement` | `requirementId` |
| `ecosystem_ecosystem_id_unique` | `Ecosystem` | `ecosystemId` |
| `protocol_protocol_id_unique` | `Protocol` | `protocolId` |
| `user_setup_setup_id_unique` | `UserSetup` | `setupId` |
| `source_source_id_unique` | `Source` | `sourceId` |
| `dependency_assertion_assertion_id_unique` | `DependencyAssertion` | `assertionId` |
| `compatibility_assertion_assertion_id_unique` | `CompatibilityAssertion` | `assertionId` |
| `requirement_assertion_assertion_id_unique` | `RequirementAssertion` | `assertionId` |

> **Note:** Relate does not rely on relationship uniqueness constraints; relationship identity (`dependencyId`, `assertionId`, `conditionCode`) is enforced in the repository layer via deterministic `MERGE` keys and pre-write validation.

---

## 2. Node Types & Properties

### `Product`
Represents a canonical hardware model (`camera`, `hub`, `accessory`, `storage_device`). Retailer prices are never stored on `Product`.
- `productId`, `name`, `manufacturer`, `model`, `variant`, `productType`, `category`, `region`, `dataClassification`, `catalogCoverage` (`"complete_illustrative" | "partial" | "unverified"`), `createdAt`, `updatedAt`

### `Offer`
Represents a merchant-specific listing of a `Product`.
- `offerId`, `sellerSku`, `productUrl`, `region`, `availability`, `condition`, `dataClassification`

### `Merchant`
Represents a seller/retailer.
- `merchantId`, `name`, `domain`, `region`, `dataClassification`

### `PriceObservation`
Represents a point-in-time monetary observation in **integer minor currency units** (e.g., `7900` = USD 79.00).
- `observationId`, `amountMinor`, `currency`, `priceType` (`"one_time" | "recurring"`), `billingIntervalMonths`, `observedAt`, `validUntil`, `region`, `taxIncluded`, `dataClassification`

### `Subscription`
Represents a recurring software/cloud service.
- `subscriptionId`, `name`, `provider`, `planType`, `freeTrialMonths`, `region`, `dataClassification`

### `CostItem`
Represents a non-product consumable or replacement expense (e.g., replacement battery pack, cleaning kit).
- `costItemId`, `name`, `itemType`, `unit`, `firstReplacementMonth`, `replacementIntervalMonths`, `region`, `dataClassification`

### `Requirement`
Represents a technical prerequisite or capability constraint.
- `requirementId`, `kind`, `key`, `operator`, `value`, `unit`, `region`, `dataClassification`

### `Ecosystem`
Represents a smart home platform (e.g., Apple Home, Google Home, Amazon Alexa, Home Assistant).
- `ecosystemId`, `name`, `vendor`, `version`, `dataClassification`

### `Protocol`
Represents a communication protocol (e.g., Wi-Fi, Zigbee, Matter).
- `protocolId`, `name`, `version`, `frequencyBand`, `dataClassification`

### `UserSetup`
Represents a user's existing equipment, capabilities, protocols, and ecosystems.
- `setupId`, `name`, `region`, `currency`, `inventoryComplete`, `explicitlyAbsentProductIds`, `createdAt`, `updatedAt`

### `Source`
Represents provenance evidence backing prices, dependency assertions, and compatibility assertions.
- `sourceId`, `url`, `publisher`, `sourceType` (`"manufacturer_documentation" | "official_support_page" | "retailer_listing" | "community_report" | "synthetic_demo"`), `title`, `publishedAt`, `retrievedAt`, `contentHash`, `dataClassification`

### `DependencyAssertion`
Evidence-backed claim about a mandatory or optional dependency.
- `assertionId`, `dependencyId`, `dependencyType` (`"required" | "optional"`), `verificationStatus` (`"verified" | "illustrative" | "disputed" | "superseded"`), `mandatory`, `conditionCode`, `quantity`, `costSharingPolicy` (`"shared" | "per_parent" | "unknown"`), `scope`, `region`, `validFrom`, `validUntil`, `recordedAt`, `notes`

### `CompatibilityAssertion`
Evidence-backed compatibility claim (`"compatible"` or `"incompatible"` — `"unknown"` is derived at query/evaluation time when no verified evidence exists or when active evidence conflicts).
- `assertionId`, `status` (`"compatible" | "incompatible"`), `verificationStatus`, `scope`, `region`, `firmwareRange`, `validFrom`, `validUntil`, `recordedAt`, `dataClassification`, `notes`

### `RequirementAssertion`
Evidence-backed provenance claim supporting a product's mandatory or conditional technical requirement.
- `assertionId`, `verificationStatus`, `mandatory`, `conditionCode`, `scope`, `region`, `validFrom`, `validUntil`, `recordedAt`, `dataClassification`, `notes`

---

## 3. Canonical Relationships

| Relationship | Direction | Key Properties |
|---|---|---|
| `HAS_OFFER` | `(Product)->(Offer)` | — |
| `SOLD_BY` | `(Offer)->(Merchant)` | — |
| `HAS_PRICE_OBSERVATION` | `(Offer\|Subscription\|CostItem)->(PriceObservation)` | — |
| `SUPPORTED_BY` | `(PriceObservation\|DependencyAssertion\|CompatibilityAssertion\|RequirementAssertion)->(Source)` | — |
| `REQUIRES` | `(Product)->(Product\|Subscription\|CostItem)` | `dependencyId`, `assertionId`, `mandatory`, `conditionCode`, `quantity`, `costSharingPolicy`, `verificationStatus`, `region` |
| `OPTIONAL_ADDON` | `(Product)->(Product\|Subscription\|CostItem)` | `dependencyId`, `assertionId`, `mandatory: false`, `conditionCode`, `quantity`, `costSharingPolicy`, `verificationStatus`, `region` |
| `HAS_DEPENDENCY_ASSERTION` | `(Product)->(DependencyAssertion)` | — |
| `ABOUT_TARGET` | `(DependencyAssertion\|CompatibilityAssertion)->(target)` | — |
| `HAS_REQUIREMENT` | `(Product)->(Requirement)` | `mandatory`, `conditionCode` |
| `HAS_REQUIREMENT_ASSERTION` | `(Product)->(RequirementAssertion)` | — |
| `SUPPORTS` | `(Product)->(Protocol\|Ecosystem)` | — |
| `HAS_COMPATIBILITY_ASSERTION` | `(Product)->(CompatibilityAssertion)` | — |
| `OWNS` | `(UserSetup)->(Product)` | `quantity`, `verifiedAt` |
| `HAS_CAPABILITY` | `(UserSetup)->(Requirement)` | — |
| `USES_ECOSYSTEM` | `(UserSetup)->(Ecosystem)` | — |
| `HAS_PROTOCOL` | `(UserSetup)->(Protocol)` | — |
