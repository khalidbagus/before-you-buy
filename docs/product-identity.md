# Product Identity Resolution (`src/domain/identity/` & `POST /api/capture`)

## Architecture

Identity resolution runs deterministically in the backend over canonical `:Product` nodes and `:Offer` + `:Merchant` SKU edges queried directly from Relate (`repo.listProductIdentityRecords()`). No LLM is used, and zero catalog records are written during capture preview.

## Matching Outcomes

| Outcome | Qualification Criteria | Side Panel Behavior |
| --- | --- | --- |
| `exact_match` | Unique unambiguous strong match via preserved-leading-zero GTIN, exact `manufacturer + model` (without stripping suffixes/variants), or exact `mpn`, with zero conflicting identifiers and no variant mismatch. | Proceeds automatically to Relate ownership & compatibility analysis (`/api/analyze`). |
| `possible_match` | Name-only match, merchant-scoped SKU hint alone, partial variant conflict (`VARIANT_CONFIRMATION_REQUIRED`), conflicting identifier (`CONFLICTING_PRODUCT_IDENTIFIERS`), or multiple strong candidates (`MULTIPLE_STRONG_IDENTIFIER_CANDIDATES`). | Prompts user to pick and confirm a candidate (`userConfirmedMatch = true`). |
| `unmatched` | No canonical strong or candidate match (including real commercial cameras not modeled in the synthetic catalog). | Discloses *"This product is not yet in the BeforeYouBuy knowledge catalog."* and refuses to fabricate dependencies or complete TCO totals. |

## Captured Root Purchase Price vs. Catalog Reference

When a confirmed match includes an explicit captured listing price (`capturedRootOffer`), `OwnershipAnalysisService.analyze` overrides **only** the root `Product` purchase line item for that single request:

- Downstream hardware dependencies, recurring subscriptions, and consumables continue using authoritative Relate catalog offers.
- Currency mismatches fail closed with `CURRENCY_MISMATCH` (`status: "currency_mismatch"`, `totalMinor: null`).
- The response attaches `capturedRootOfferApplied` (`verified: false`, `sourceType: "captured_listing"`, alongside `catalogLowestAmountMinor`), keeping captured prices visually separate from curated catalog prices.
