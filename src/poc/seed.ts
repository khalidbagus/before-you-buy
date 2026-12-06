import fs from "node:fs";
import { Database } from "@relate/relate";
import { DEMO_DEPENDENCIES, DEMO_PRODUCTS, resolveDbPath } from "./config.js";

function main(): void {
  const dbPath = resolveDbPath(process.argv[2]);

  // Clean previous POC store so seeding is deterministic and reproducible.
  fs.rmSync(dbPath, { recursive: true, force: true });
  fs.mkdirSync(dbPath, { recursive: true });

  const db = Database.open(dbPath);
  const conn = db.connect();

  // Create uniqueness constraint on :Product(canonicalId).
  const constraintRes = conn.query(
    "CREATE CONSTRAINT product_canonical_id_unique IF NOT EXISTS FOR (p:Product) REQUIRE p.canonicalId IS UNIQUE"
  );

  conn.begin();
  try {
    for (const product of DEMO_PRODUCTS) {
      conn.query(
        `CREATE (:Product {
          canonicalId: $canonicalId,
          name: $name,
          category: $category,
          demoData: $demoData,
          dataLabel: $dataLabel
        })`,
        {
          canonicalId: product.canonicalId,
          name: product.name,
          category: product.category,
          demoData: product.demoData,
          dataLabel: product.dataLabel,
        }
      );
    }

    for (const dep of DEMO_DEPENDENCIES) {
      conn.query(
        `MATCH (src:Product {canonicalId: $fromId}), (dst:Product {canonicalId: $toId})
         CREATE (src)-[:REQUIRES {
           dependencyId: $dependencyId,
           mandatory: $mandatory,
           conditionCode: $conditionCode,
           demoData: $demoData
         }]->(dst)`,
        {
          fromId: dep.fromId,
          toId: dep.toId,
          dependencyId: dep.dependencyId,
          mandatory: dep.mandatory,
          conditionCode: dep.conditionCode,
          demoData: dep.demoData,
        }
      );
    }

    const bookmark = conn.commit();
    db.checkpoint();

    const constraints = conn.query("SHOW CONSTRAINTS");

    console.log(
      JSON.stringify(
        {
          step: "seed",
          status: "ok",
          dbPath,
          pid: process.pid,
          bookmark,
          constraintsAdded: constraintRes.stats.constraints_added,
          activeConstraints: constraints.rows,
          seededProducts: DEMO_PRODUCTS.length,
          seededDependencies: DEMO_DEPENDENCIES.length,
        },
        null,
        2
      )
    );
  } catch (err) {
    conn.rollback();
    throw err;
  }
}

main();
