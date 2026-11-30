// Screenshot app routes with Playwright (uses the local Google Chrome).
// Usage: node scripts/screenshot.mjs <outdir> <light|dark> <route> [route...]
// Env: BASE (default http://localhost:5173/), W/H viewport, WAIT ms, FULL=0 for
// viewport-only shots, CLICK="selector||selector" to click before capturing.
import { chromium } from "playwright";

const [outDir, theme, ...routes] = process.argv.slice(2);
const browser = await chromium.launch({ channel: "chrome" });
const ctx = await browser.newContext({
  viewport: { width: Number(process.env.W ?? 1440), height: Number(process.env.H ?? 900) },
  deviceScaleFactor: 1,
  colorScheme: theme,
});
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
for (const route of routes) {
  await page.goto(`${process.env.BASE ?? "http://localhost:5173/"}#${route}`, { waitUntil: "networkidle" });
  await page.waitForTimeout(Number(process.env.WAIT ?? 1200));
  if (process.env.CLICK) {
    for (const sel of process.env.CLICK.split("||")) {
      await page.click(sel).catch((e) => errors.push(`click ${sel}: ${e.message.split("\n")[0]}`));
      await page.waitForTimeout(700);
    }
  }
  const name = route.replace(/[^a-z0-9]+/gi, "_").replace(/^_|_$/g, "") || "home";
  await page.screenshot({ path: `${outDir}/${name}-${theme}.png`, fullPage: process.env.FULL !== "0" });
}
console.log(errors.length ? errors.join("\n") : "no errors");
await browser.close();
