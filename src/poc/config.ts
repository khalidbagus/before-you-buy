import path from "node:path";

export const DEFAULT_DB_PATH = path.resolve(
  process.cwd(),
  process.env.RELATE_DB_PATH ?? "data/poc-relate-db"
);

export function resolveDbPath(cliArg?: string): string {
  const target = cliArg ?? process.env.RELATE_DB_PATH;
  return target ? path.resolve(process.cwd(), target) : DEFAULT_DB_PATH;
}

export interface DemoProduct {
  canonicalId: string;
  name: string;
  category: string;
  demoData: true;
  dataLabel: "FICTIONAL_DEMO";
}

export interface DemoDependency {
  fromId: string;
  toId: string;
  dependencyId: string;
  mandatory: boolean;
  conditionCode: string;
  demoData: true;
}

export const DEMO_PRODUCTS: readonly DemoProduct[] = [
  {
    canonicalId: "demo-cloudcam-lite",
    name: "CloudCam Lite",
    category: "smart_camera",
    demoData: true,
    dataLabel: "FICTIONAL_DEMO",
  },
  {
    canonicalId: "demo-proprietary-hub",
    name: "Proprietary Hub",
    category: "smart_hub",
    demoData: true,
    dataLabel: "FICTIONAL_DEMO",
  },
  {
    canonicalId: "demo-power-adapter",
    name: "Power Adapter",
    category: "power_supply",
    demoData: true,
    dataLabel: "FICTIONAL_DEMO",
  },
  {
    canonicalId: "demo-wall-mount",
    name: "Weatherproof Wall Mount",
    category: "accessory",
    demoData: true,
    dataLabel: "FICTIONAL_DEMO",
  },
];

export const DEMO_DEPENDENCIES: readonly DemoDependency[] = [
  {
    fromId: "demo-cloudcam-lite",
    toId: "demo-proprietary-hub",
    dependencyId: "dep-001",
    mandatory: true,
    conditionCode: "HUB_REQUIRED",
    demoData: true,
  },
  {
    fromId: "demo-proprietary-hub",
    toId: "demo-power-adapter",
    dependencyId: "dep-002",
    mandatory: true,
    conditionCode: "POWER_REQUIRED",
    demoData: true,
  },
  {
    fromId: "demo-cloudcam-lite",
    toId: "demo-wall-mount",
    dependencyId: "dep-003",
    mandatory: false,
    conditionCode: "OPTIONAL_MOUNT",
    demoData: true,
  },
];
