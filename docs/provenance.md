# BeforeYouBuy — Provenance & Assertion Architecture

## 1. Core Rule: Relationships Alone Are Not Evidence

In BeforeYouBuy, no price, dependency claim, technical requirement, or compatibility verdict is treated as verified simply because a graph edge exists. Every claim must be traceable to a `Source` node via `SUPPORTED_BY` (`PriceObservation`, `DependencyAssertion`, `RequirementAssertion`, and `CompatibilityAssertion`).

## 2. Dual Representation for Dependencies (Assertion + Traversal Projection)

Each dependency between a `Product` and a target (`Product`, `Subscription`, or `CostItem`) is stored in two synchronized forms within a single Relate transaction:

1. **Evidence Record (`DependencyAssertion`)**:
   - `(Product)-[:HAS_DEPENDENCY_ASSERTION]->(DependencyAssertion)-[:ABOUT_TARGET]->(Target)`
   - `(DependencyAssertion)-[:SUPPORTED_BY]->(Source)`
   - Holds `assertionId`, `dependencyId`, `dependencyType`, `verificationStatus`, `mandatory`, `conditionCode`, `quantity`, `scope`, `region`, `validFrom`, `validUntil`, `recordedAt`, and `notes`.
2. **Traversal Projection Edge (`REQUIRES` or `OPTIONAL_ADDON`)**:
   - `(Product)-[:REQUIRES {dependencyId, assertionId, mandatory: true, ...}]->(Target)` when `dependencyType === "required"`.
   - `(Product)-[:OPTIONAL_ADDON {dependencyId, assertionId, mandatory: false, ...}]->(Target)` when `dependencyType === "optional"`.

The repository enforces:
- Pre-seed validation that `dependencyType` and `mandatory` match (`required` $\leftrightarrow$ `true`, `optional` $\leftrightarrow$ `false`).
- Conflict detection so a different `assertionId` never silently overwrites an existing `dependencyId`.
- Atomic `MERGE` inside `db.runInTransaction(...)` so assertions and projection edges never drift out of sync.

## 3. Compatibility Semantics

- Stored `CompatibilityAssertion.status` is strictly `"compatible"` or `"incompatible"`.
- `"unknown"` is **never stored** as a positive assertion; M4's compatibility engine derives `"unknown"` when no applicable verified `CompatibilityAssertion` exists or when conflicting active assertions exist.
- `SUPPORTS` edges (`(Product)-[:SUPPORTS]->(Protocol|Ecosystem)`) represent advertised specifications only and must not be conflated with verified compatibility.

## 4. Illustrative vs. Verified Data Classification

All nodes and sources in the M2 demonstration catalog carry `dataClassification: "illustrative"`, with `sourceType: "synthetic_demo"`, `publisher: "BeforeYouBuy Demonstration Dataset"`, and `url: null`. No real-world retailer URLs or market prices are fabricated.
