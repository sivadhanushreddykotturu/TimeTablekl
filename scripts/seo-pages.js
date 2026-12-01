// Runs after `vite build`. The app is one page (index.html), so Google used to see the home page's
// title and canonical on every address and treated them all as copies of the home page.
// This writes a real HTML file for each public page with its own title, description and canonical,
// and vercel.json serves it at that address. The same app bundle boots from every file.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dist = join(root, "dist");
const SITE = "https://timetablekl.vercel.app";

const PAGES = [
  {
    file: "kl-attendance-calculator.html",
    path: "/kl-attendance-calculator",
    title: "KL Attendance Calculator 2026 | KL University ERP %, Sick Days & Weighted Average",
    description:
      "Free KL University attendance calculator: exact ERP percentage with LTPS weighting, TCBR support, weighted average and a sick-day planner. Check how many classes you can miss.",
    keywords:
      "KL Calculator, KL University attendance calculator, KL attendance calculator, attendance percentage, KL ERP, weighted average calculator",
  },
];

const escape = (text) => text.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

function replaceTag(html, pattern, tag, label) {
  if (!pattern.test(html)) throw new Error(`seo-pages: could not find ${label} in dist/index.html`);
  return html.replace(pattern, tag);
}

const meta = (html, attr, name, content) =>
  replaceTag(html, new RegExp(`<meta[^>]*${attr}="${name}"[^>]*>`, "i"), `<meta ${attr}="${name}" content="${escape(content)}" />`, `${attr}="${name}"`);

const source = join(dist, "index.html");
if (!existsSync(source)) throw new Error("seo-pages: dist/index.html is missing. Run vite build first.");
const base = readFileSync(source, "utf8");

PAGES.forEach((page) => {
  const url = `${SITE}${page.path}`;
  let html = base;

  html = replaceTag(html, /<title>[\s\S]*?<\/title>/i, `<title>${escape(page.title)}</title>`, "<title>");
  html = meta(html, "name", "description", page.description);
  html = meta(html, "name", "keywords", page.keywords);
  html = replaceTag(html, /<link[^>]*rel="canonical"[^>]*>/i, `<link rel="canonical" href="${url}" />`, "canonical link");
  html = meta(html, "property", "og:title", page.title);
  html = meta(html, "property", "og:description", page.description);
  html = meta(html, "property", "og:url", url);
  html = meta(html, "name", "twitter:title", page.title);
  html = meta(html, "name", "twitter:description", page.description);

  writeFileSync(join(dist, page.file), html);
  console.log(`seo-pages: wrote dist/${page.file} (${url})`);
});
