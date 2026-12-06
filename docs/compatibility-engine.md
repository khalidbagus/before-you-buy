# BeforeYouBuy — Evidence-Backed Compatibility & Readiness Engine (M4)

## 1. Three-Valued Semantics

- **Technical Compatibility (`CompatibilityStatus`):** `"compatible" | "incompatible" | "unknown"`
- **Requirement Satisfaction (`RequirementStatus`):** `"satisfied" | "unsatisfied" | "unknown"`
- **Operational Readiness (`ReadinessStatus`):** `"ready" | "not_ready" | "unknown"`

## 2. Prohibited Inferences

1. **No protocol-to-ecosystem inference:** `(Product)-[:SUPPORTS]->(Protocol)` is informational only. Sharing `Matter` or `Wi-Fi` never establishes ecosystem compatibility.
2. **No transitive compatibility inference:** `A compatible B` and `B compatible C` never implies `A compatible C`.
3. **No absence-as-compatibility inference:** Missing assertions yield `"unknown"`, never `"compatible"`.
4. **No arbitrary numeric scores:** No percentages or weighted ratings are computed.

## 3. Assertion Applicability & Conflict Resolution

An assertion candidate is eligible only if:
- Subject product, target kind/ID, and exact `featureScope` match.
- Region matches when specified.
- `verificationStatus` is active (`"superseded"` and `"disputed"` excluded; `"illustrative"` excluded in `"verified"` mode).
- Supporting `Source` node(s) exist (`SUPPORTED_BY`).
- Validity window holds (`validFrom <= asOf <= validUntil`).
- `firmwareRange` is applicable (`*`, `>=X.Y.Z`, exact; unsupported syntax or unparsable firmware yields `"unknown"`).

Decision table for `(subject, target, featureScope)`:
- Active positive only -> `"compatible"`
- Active negative only -> `"incompatible"`
- Conflicting active positive & negative -> `"unknown"` (`COMPATIBILITY_CONFLICT`, both IDs preserved)
- None eligible / stale / unverified / firmware-unknown -> `"unknown"`

## 4. Requirement Evaluation & Multi-Hop Discovery

- Discovers `Requirement` nodes across `[rootProductId, ...applicableMandatoryProductIds]` using M3's resolved dependency paths.
- Evaluates `equals`, `contains`, `gte` / `greater_than_or_equal`, `version_gte` / `version_greater_than_or_equal`, and `exists` with typed numeric/unit normalization (`MB`/`GB`/`TB`) and dotted version comparison (`10.0 > 9.5`).
- Unparsable versions, incompatible units, unknown operators, inactive/missing `RequirementAssertion` provenance, or missing setup capabilities yield `"unknown"`.

## 5. Operational Readiness & Overall Compatibility

- **Readiness** evaluates whether modeled prerequisites (required hardware ownership, mandatory technical requirements, mandatory integrations, traversal completeness, catalog coverage) are satisfied assuming purchase of the root camera.
- Missing acquirable hardware (`prod-proprietary-hub`) causes `readiness.status = "not_ready"` with an `acquire_hardware` remediation referencing the existing TCO `costId` (`dep:Product:prod-proprietary-hub`), **without** marking the product technically `"incompatible"`.
- Mandatory subscriptions trigger a `SUBSCRIPTION_ACTIVATION_UNASSESSED` disclosure so readiness never falsely claims active cloud billing.
