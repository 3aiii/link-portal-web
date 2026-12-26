// Retakes og.jpg, the picture shown when the link is shared: opens og.html in
// headless Chrome, lets the scene play for a moment, and saves a frame. Run it
// after changing the name, accent or links. Needs Chrome and Node 22+.
//
//   node scripts/og.js [seconds] [out.jpg]
const { spawn } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { pathToFileURL } = require("url");

const seconds = Number(process.argv[2]) || 8;
const out = path.resolve(process.argv[3] || path.join(__dirname, "..", "og.jpg"));
const chrome = [
  process.env.CHROME,
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
].find((p) => p && fs.existsSync(p));
if (!chrome) throw new Error("Chrome not found: set CHROME to its path");

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "og-"));
const child = spawn(chrome, ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--no-first-run", "--hide-scrollbars", "--window-size=1200,630", "about:blank"], { stdio: "ignore" });

(async () => {
  const portFile = path.join(profile, "DevToolsActivePort");
  for (let i = 0; !fs.existsSync(portFile); i++) {
    if (i > 100) throw new Error("Chrome didn't start");
    await sleep(100);
  }
  await sleep(200);
  const port = fs.readFileSync(portFile, "utf8").split("\n")[0];
  const page = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === "page");
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => ((ws.onopen = resolve), (ws.onerror = reject)));
  let id = 0;
  const call = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const n = ++id;
      ws.addEventListener("message", function on(e) {
        const m = JSON.parse(e.data);
        if (m.id !== n) return;
        ws.removeEventListener("message", on);
        if (m.error) reject(new Error(m.error.message));
        else resolve(m.result);
      });
      ws.send(JSON.stringify({ id: n, method, params }));
    });
  await call("Emulation.setDeviceMetricsOverride", { width: 1200, height: 630, deviceScaleFactor: 1, mobile: false });
  await call("Page.navigate", { url: `${pathToFileURL(path.join(__dirname, "og.html"))}?hour=18` });
  await sleep(seconds * 1000);
  const shot = await call("Page.captureScreenshot", { format: "jpeg", quality: 88 });
  fs.writeFileSync(out, Buffer.from(shot.data, "base64"));
  console.log(`${out}: ${Math.round(fs.statSync(out).size / 1024)} KB`);
  await call("Browser.close").catch(() => {});
  ws.close();
})()
  .catch((err) => {
    console.error(err.message);
    process.exitCode = 1;
    child.kill();
  })
  .finally(async () => {
    await sleep(800);
    try {
      fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
    } catch {} // Windows may still hold a file; it's in the temp folder
  });
