// Production build step: upload dist/assets to Cloudflare Pages so the browser fetches the hashed JS/CSS/fonts
// from there instead of from Vercel. Does nothing unless this is a Vercel production build with ASSET_HOST set
// (previews and local builds serve everything themselves). If the upload fails the build fails, so the live
// site never points at files that are not there.
import { cpSync, mkdirSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { spawnSync } from "node:child_process";

const host = (process.env.ASSET_HOST || "").replace(/\/+$/, "");
if (process.env.VERCEL_ENV !== "production" || !host) {
  console.log("[publish-assets] skipped (not a production build with ASSET_HOST)");
  process.exit(0);
}
for (const key of ["CLOUDFLARE_API_TOKEN", "CLOUDFLARE_ACCOUNT_ID"]) {
  if (!process.env[key]) {
    console.error(`[publish-assets] ${key} is missing`);
    process.exit(1);
  }
}

const project = host.replace(/^https:\/\//, "").replace(/\.pages\.dev$/, "");
const out = ".pages-assets";
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
cpSync("dist/assets", `${out}/assets`, { recursive: true });
writeFileSync(
  `${out}/_headers`,
  `/assets/*\n  Access-Control-Allow-Origin: *\n  Cache-Control: public, max-age=31536000, immutable\n`
);
if (!existsSync(`${out}/assets`)) process.exit(1);

const run = spawnSync(
  "npx",
  ["--yes", "wrangler@4", "pages", "deploy", out, "--project-name", project, "--branch", "main", "--commit-dirty=true"],
  { stdio: "inherit", shell: true }
);
rmSync(out, { recursive: true, force: true });
process.exit(run.status ?? 1);
