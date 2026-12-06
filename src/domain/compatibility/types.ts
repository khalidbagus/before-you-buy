import type {
  CatalogCoverage,
  DataClassification,
  EcosystemNode,
  ProtocolNode,
} from "../../graph/types/graph.js";
import type { CompatibilityIssue, CompatibilityIssueCode } from "./issues.js";

export type CompatibilityStatus = "compatible" | "incompatible" | "unknown";
export type RequirementStatus = "satisfied" | "unsatisfied" | "unknown";
export type ReadinessStatus = "ready" | "not_ready" | "unknown";

export interface IntegrationRequest {
  targetId: string;
  targetKind: "Ecosystem" | "Protocol" | "Product";
  featureScope: string;
  mandatory: boolean;
}

export interface RequirementFinding {
  requirementId: string;
  subjectProductId: string;
  subjectProductName: string;
  key: string;
  operator: string;
  label: string;
  expectedValue: string;
  unit: string | null;
  actualValue: string | string[] | number | boolean | null;
  status: RequirementStatus;
  reasonCode: CompatibilityIssueCode;
  mandatory: boolean;
  originatingPaths: Array<{
    nodeIds: string[];
    dependencyIds: string[];
    hopDepth: number;
  }>;
  dependencyAssertionIds: string[];
  requirementAssertionIds: string[];
  sourceIds: string[];
  dataClassification: DataClassification;
}

export interface IntegrationFinding {
  targetId: string;
  targetKind: "Ecosystem" | "Protocol" | "Product";
  targetName: string;
  featureScope: string;
  mandatory: boolean;
  status: CompatibilityStatus;
  explanationCode: CompatibilityIssueCode;
  explanation: string;
  supportingAssertionIds: string[];
  conflictingAssertionIds: string[];
  sourceIds: string[];
  sourceUrls: Array<string | null>;
  excludedAssertions: Array<{
    assertionId: string;
    reason: string;
  }>;
  asOf: string;
  dataClassification: DataClassification;
}

export interface HardwarePrerequisiteFinding {
  productId: string;
  productName: string;
  requiredQuantity: number;
  ownedQuantity: number;
  status: RequirementStatus;
  explicitlyAbsent: boolean;
  relatedCostId: string;
  dependencyAssertionIds: string[];
}

export type RemediationActionKind =
  | "acquire_hardware"
  | "confirm_capability"
  | "check_firmware"
  | "verify_integration"
  | "supply_setup_info";

export interface RemediationAction {
  kind: RemediationActionKind;
  priority: "blocking" | "recommended";
  title: string;
  description: string;
  targetKind?: string;
  targetId?: string;
  relatedCostId?: string;
}

export interface ReadinessAssessment {
  status: ReadinessStatus;
  scope: string;
  actions: RemediationAction[];
  disclosures: string[];
}

export interface CompatibilityAssessment {
  compatibility: {
    status: CompatibilityStatus;
    scope: string;
  };
  readiness: ReadinessAssessment;
  requirements: RequirementFinding[];
  hardwareDependencies: HardwarePrerequisiteFinding[];
  integrations: IntegrationFinding[];
  advertisedSupports: {
    protocols: ProtocolNode[];
    ecosystems: EcosystemNode[];
    note: string;
  };
  issues: CompatibilityIssue[];
  evidence: Array<{
    assertionId: string;
    assertionKind: "RequirementAssertion" | "CompatibilityAssertion" | "DependencyAssertion";
    sourceIds: string[];
    sourceUrls: Array<string | null>;
    dataClassification: DataClassification;
  }>;
  coverage: {
    catalogCoverage: CatalogCoverage;
    evaluatedRequirementCount: number;
    evaluatedIntegrationCount: number;
    excludedAspects: string[];
  };
  assumptions: string[];
}
