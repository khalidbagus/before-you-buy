# BeforeYouBuy — Graph Model & Architectural Rationale

## 1. Visual Model

```mermaid
flowchart LR
  P[Product] -->|HAS_OFFER| O[Offer]
  O -->|SOLD_BY| M[Merchant]
  O -->|HAS_PRICE_OBSERVATION| PO[PriceObservation]
  PO -->|SUPPORTED_BY| SRC[Source]

  P -->|REQUIRES / OPTIONAL_ADDON| T["Product | Subscription | CostItem"]
  T -->|HAS_PRICE_OBSERVATION| PO
  P -->|HAS_DEPENDENCY_ASSERTION| DA[DependencyAssertion]
  DA -->|ABOUT_TARGET| T
  DA -->|SUPPORTED_BY| SRC

  P -->|HAS_REQUIREMENT| REQ[Requirement]
  P -->|HAS_REQUIREMENT_ASSERTION| RA[RequirementAssertion]
  RA -->|ABOUT_TARGET| REQ
  RA -->|SUPPORTED_BY| SRC
  P -->|SUPPORTS| PROTO[Protocol]
  P -->|SUPPORTS| ECO[Ecosystem]

  P -->|HAS_COMPATIBILITY_ASSERTION| CA[CompatibilityAssertion]
  CA -->|ABOUT_TARGET| CT["Ecosystem | Protocol | Product | Requirement"]
  CA -->|SUPPORTED_BY| SRC

  US[UserSetup] -->|OWNS| P
  US -->|HAS_CAPABILITY| REQ
  US -->|USES_ECOSYSTEM| ECO
  US -->|HAS_PROTOCOL| PROTO
```

## 2. Why This Graph Design Matters vs. Disconnected Relational Tables

1. **Multi-hop dependency chains are native traversals, not recursive SQL joins:**  
   A camera (`MatterCam Outdoor`) depends on a hub (`Matter Bridge`), which itself is a `Product` with offers, prices, requirements, and its own dependency (`Power Adapter`). In Relate, `[:REQUIRES*1..5]` walks variable-depth chains in one query while filtering edge properties (`ALL(rel IN relationships(p) WHERE rel.mandatory = true)`) and projecting directly into `result.graph()` for Cytoscape.js.
2. **Hubs are first-class `Product` nodes, enabling shared-dependency & user-setup deductions:**  
   Because `Proprietary Hub` and `Matter Bridge` are `Product` nodes rather than flat columns on a camera row, the graph naturally reveals when two cameras (`CloudCam Lite` and `CloudCam Outdoor`) share a hub, and when a `UserSetup` already `OWNS` a required node so incremental ownership cost skips already-owned hardware.
3. **Claims, prices, and compatibility stay decoupled from identity:**  
   Separating `Product` from `Offer` + `PriceObservation` allows multiple merchant prices over time without mutating product identity. Separating `SUPPORTS` (advertised protocol/ecosystem) from `CompatibilityAssertion` prevents naive protocol-matching assumptions and keeps `unknown` as an honest derived state.
4. **Provenance is first-class across every cost and claim:**  
   Every monetary figure (`PriceObservation`) and every dependency or compatibility claim (`DependencyAssertion`, `CompatibilityAssertion`) traverses directly to its `Source` node, enabling explainable, auditable answers in M3–M7.
