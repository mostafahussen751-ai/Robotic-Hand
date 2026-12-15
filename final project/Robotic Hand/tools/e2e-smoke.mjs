// Runs the REAL dashboard in headless Chrome, served the way the ESP32-S3 serves it
// (LittleFS: .gz files delivered with Content-Encoding: gzip, 'no-store' caching).
// Scenario A: real MediaPipe + real model on a scene without a hand  -> must say "No hand".
// Scenario B: mocked landmarker returning synthetic hands            -> checks UI + POST payload.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { buildHand, pose, rng } from "./hand-model.mjs";
const HERE = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const DATA = path.resolve(HERE, "../ESP32-S3/Main/data");
const MIME = { ".html": "text/html", ".css": "text/css", ".js": "application/javascript", ".mjs": "application/javascript", ".wasm": "application/wasm", ".task": "application/octet-stream", ".png": "image/png" };
const posts = [];
const server = http.createServer((req, res) => {
  const url = new URL(req.url, "http://x");
  if (req.method === "POST" && url.pathname === "/finger-states") {
    let b = ""; req.on("data", (c) => (b += c)); req.on("end", () => { posts.push(JSON.parse(b)); res.setHeader("Access-Control-Allow-Origin", "*"); res.end('{"ok":true}'); });
    return;
  }
  let p = url.pathname === "/" ? "/index.html" : url.pathname;
  let file = path.join(DATA, p), gz = false;
  if (!fs.existsSync(file) && fs.existsSync(file + ".gz")) { file += ".gz"; gz = true; }
  if (!fs.existsSync(file)) { res.statusCode = 404; return res.end("nf " + p); }
  res.setHeader("Content-Type", MIME[path.extname(p)] || "text/plain");
  res.setHeader("Cache-Control", "no-store");
  if (gz) res.setHeader("Content-Encoding", "gzip");
  fs.createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}`;
const jpeg = fs.readFileSync(path.join(HERE, "blank-scene.jpg"));

async function openPage(browser, { mock, modelError = false, missingClassifier = false, cameraFailures = 0 } = {}) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } }); // phone-sized
  const errors = [];
  let captureAttempts = 0;
  page.on("pageerror", (e) => errors.push("pageerror: " + e.message));
  page.on("console", (m) => { if (m.type() === "error" && !m.text().startsWith("INFO:")) errors.push("console: " + m.text()); });
  await page.route("http://192.168.4.2/capture**", (route) => {
    if (captureAttempts++ < cameraFailures) return route.fulfill({ status: 503, contentType: "text/plain", headers: { "Access-Control-Allow-Origin": "*" }, body: "capture unavailable" });
    return route.fulfill({ status: 200, contentType: "image/jpeg", headers: { "Access-Control-Allow-Origin": "*", "Cache-Control": "no-store" }, body: jpeg });
  });
  if (missingClassifier) {
    await page.route("**/hand-classifier.js", (route) => route.fulfill({ status: 404, contentType: "text/plain", body: "Asset not found: /hand-classifier.js" }));
  }
  if (mock) {
    await page.route("**/lib/vision_bundle.mjs", (route) => route.fulfill({ status: 200, contentType: "application/javascript", body: `
      export const FilesetResolver = { forVisionTasks: async () => ({}) };
      export const HandLandmarker = { createFromOptions: async () => { ${modelError ? 'throw new Error("test model failure");' : 'return { detectForVideo: () => window.__mock ? window.__mock : { landmarks: [] } };'} } };` }));
  }
  await page.goto(base + "/");
  return { page, errors };
}
const results = [];
const check = (name, ok, extra = "") => { results.push(ok); console.log(`${ok ? "PASS" : "FAIL"}  ${name} ${extra}`); };

const browser = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
try {
  // ---------- Scenario A: real MediaPipe ----------
  {
    const { page, errors } = await openPage(browser);
    await page.waitForFunction(() => document.getElementById("metricCamera").textContent === "ONLINE", null, { timeout: 15000 });
    check("A1 camera capture stub shows ONLINE", true);
    await page.click("#startButton");
    await page.waitForFunction(() => document.getElementById("metricEngine").textContent === "RUNNING", null, { timeout: 90000 }).catch(() => {});
    const engine = await page.textContent("#metricEngine");
    const status = await page.textContent("#systemStatus");
    check("A2 real MediaPipe + model loaded from gz assets, engine RUNNING", engine === "RUNNING", `(engine=${engine}; ${status})`);
    await page.waitForTimeout(2500);
    const hand = await page.textContent("#handStatus");
    const fps = await page.textContent("#trackingFps");
    check("A3 no-hand scene reports 'No hand detected'", hand === "No hand detected", `(${hand})`);
    check("A4 fps/latency readout works", /\d+ FPS · \d+ ms/.test(fps), `(${fps})`);
    check("A5 no page/console errors", errors.length === 0, errors.join(" | "));
    await page.close();
  }
  // ---------- Scenario B: mocked landmarker, synthetic hands ----------
  {
    const r = rng(5);
    const mk = (flex, thumb) => {
      const world = pose(buildHand(flex, thumb), r, { noise: 0.2, rotate: false }).map((p) => ({ x: p.x / 100, y: -p.y / 100, z: p.z / 100 }));
      const norm = world.map((p) => ({ x: 0.5 + p.x * 3, y: 0.5 + p.y * 3, z: p.z }));
      return { landmarks: [norm], worldLandmarks: [world] };
    };
    const { page, errors } = await openPage(browser, { mock: true });
    await page.waitForFunction(() => document.getElementById("metricCamera").textContent === "ONLINE", null, { timeout: 15000 });
    await page.click("#startButton");
    await page.waitForFunction(() => document.getElementById("metricEngine").textContent === "RUNNING", null, { timeout: 10000 });
    const read = async () => page.evaluate(() => [0, 1, 2, 3, 4].map((i) => document.getElementById("finger" + i).textContent));

    posts.length = 0;
    await page.evaluate((m) => (window.__mock = m), mk([0.03, 0.03, 0.03, 0.03], { pose: "abducted" }));
    await page.waitForTimeout(1200);
    let f = await read();
    check("B1 open hand -> all 5 OPEN with %", f.every((t) => t.startsWith("OPEN") && t.includes("%")), JSON.stringify(f));
    check("B2 status line shows count", (await page.textContent("#handStatus")) === "Hand detected · 5/5 open");

    await page.evaluate((m) => (window.__mock = m), mk([0.95, 0.95, 0.95, 0.95], { fold: 1 }));
    await page.waitForTimeout(1200);
    f = await read();
    check("B3 fist -> all 5 CLOSED", f.every((t) => t.startsWith("CLOSED")), JSON.stringify(f));

    await page.evaluate((m) => (window.__mock = m), mk([0.03, 0.95, 0.95, 0.95], { fold: 1 }));  // index pointing, others folded
    await page.waitForTimeout(1200);
    f = await read();
    const exp = ["CLOSED", "OPEN", "CLOSED", "CLOSED", "CLOSED"];
    check("B4 index-only pointing", f.every((t, i) => t.startsWith(exp[i])), JSON.stringify(f));
    const last = posts.filter((p) => p.hand).at(-1);
    check("B5 POST payload to /finger-states is [0,1,0,0,0]", JSON.stringify(last?.fingers) === "[0,1,0,0,0]", JSON.stringify(last));

    await page.evaluate(() => (window.__mock = null));
    await page.waitForTimeout(1200);
    check("B6 hand removed -> 'No hand detected', dashes, POST hand:false",
      (await page.textContent("#handStatus")) === "No hand detected" && (await read()).every((t) => t === "—") && posts.at(-1)?.hand === false);
    check("B7 no page/console errors", errors.length === 0, errors.join(" | "));
    await page.close();
  }
  // ---------- Scenario C: missing imported script ----------
  {
    const { page } = await openPage(browser, { missingClassifier: true });
    await page.waitForFunction(() => document.getElementById("metricCamera").textContent === "NO SCRIPT", null, { timeout: 25000 });
    check("C1 missing hand-classifier.js shows NO SCRIPT and a visible reason",
      (await page.textContent("#metricCamera")) === "NO SCRIPT" && (await page.textContent("#diagnosticMessage")).includes("hand-classifier.js"));
    await page.close();
  }
  // ---------- Scenario D: model load failure ----------
  {
    const { page } = await openPage(browser, { mock: true, modelError: true });
    await page.waitForFunction(() => document.getElementById("metricCamera").textContent === "ONLINE", null, { timeout: 15000 });
    await page.click("#startButton");
    await page.waitForFunction(() => document.getElementById("diagnosticTitle").textContent === "Hand model failed to load", null, { timeout: 10000 });
    check("D1 model error is shown with its reason", (await page.textContent("#diagnosticMessage")).includes("test model failure"));
    await page.close();
  }
  // ---------- Scenario E: camera fetch failure and automatic recovery ----------
  {
    const { page } = await openPage(browser, { cameraFailures: 5 });
    await page.waitForFunction(() => document.getElementById("metricCamera").textContent === "OFFLINE", null, { timeout: 10000 });
    check("E1 repeated /capture failures show an offline diagnostic",
      (await page.textContent("#diagnosticTitle")) === "Camera fetch failed");
    await page.waitForFunction(() => document.getElementById("metricCamera").textContent === "ONLINE", null, { timeout: 15000 });
    check("E2 camera polling recovers and clears the old camera error",
      await page.locator("#diagnosticBanner").evaluate((el) => el.hidden));
    await page.close();
  }
  // ---------- Scenario F: unsupported WebAssembly SIMD ----------
  {
    const { page } = await openPage(browser);
    await page.waitForFunction(() => document.getElementById("metricCamera").textContent === "ONLINE", null, { timeout: 15000 });
    await page.evaluate(() => { WebAssembly.validate = () => false; });
    await page.click("#startButton");
    await page.waitForFunction(() => document.getElementById("diagnosticTitle").textContent === "WASM unsupported", null, { timeout: 10000 });
    check("F1 unsupported SIMD displays a browser support message",
      (await page.textContent("#diagnosticMessage")).includes("WASM SIMD unsupported"));
    await page.close();
  }
} finally {
  await browser.close();
  server.close();
}
console.log(results.every(Boolean) ? "\nALL PASS" : "\nSOME FAILED");
process.exit(results.every(Boolean) ? 0 : 1);
