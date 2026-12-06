import path from "node:path";
import { DEMO_CATALOG } from "../../../data/catalog/demo-catalog.js";

export { DEMO_CATALOG };

export const DEFAULT_CATALOG_DB_PATH = path.resolve(
  process.cwd(),
  process.env.RELATE_CATALOG_DB_PATH ?? ".relate-db/catalog"
);

export function resolveCatalogDbPath(cliArg?: string): string {
  const target = cliArg ?? process.env.RELATE_CATALOG_DB_PATH;
  return target ? path.resolve(process.cwd(), target) : DEFAULT_CATALOG_DB_PATH;
}
