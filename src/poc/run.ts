import { spawnSync } from "node:child_process";

function runScript(scriptRelPath: string, dbPathArg?: string): void {
  const args = ["--import", "tsx", scriptRelPath];
  if (dbPathArg) args.push(dbPathArg);

  const res = spawnSync(process.execPath, args, {
    stdio: "inherit",
  });

  if (res.status !== 0) {
    process.exit(res.status ?? 1);
  }
}

const dbPathArg = process.argv[2];
runScript("src/poc/seed.ts", dbPathArg);
runScript("src/poc/verify.ts", dbPathArg);
