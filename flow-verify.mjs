// verification call UI flow: a new scholar submits a profile, the admin can't approve yet, books
// a call, both join the video room, the admin marks it done and approves. Screenshots in ./shots-verify
import { createRequire } from "node:module";
import fs from "node:fs";
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PW_MODULE ?? "playwright");

const BASE = process.env.BASE ?? "http://localhost:8089";
const SHOTS = new URL("./shots-verify/", import.meta.url).pathname;
fs.mkdirSync(SHOTS, { recursive: true });
let n = 0;
const shot = async (page, name) => (await page.waitForTimeout(900), page.screenshot({ path: `${SHOTS}${String(++n).padStart(2, "0")}-${name}.png` }));
const step = (m) => console.log(`• ${m}`);
const rnd = () => "9" + String(Math.floor(1e8 + Math.random() * 8.9e8));

async function api(path, { token, body, method } = {}) {
  const res = await fetch(`${BASE}/api${path}`, { method: method ?? (body ? "POST" : "GET"), headers: { ...(body ? { "content-type": "application/json" } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${res.status} ${path} ${JSON.stringify(data)}`);
  return data;
}
async function apiLogin(phone, role = "user") {
  const s = await api("/auth/otp/send", { body: { phone } });
  return (await api("/auth/otp/verify", { body: { phone, code: s.devCode, role } })).token;
}

const browser = await chromium.launch({ headless: process.env.HEADED !== "1", args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--autoplay-policy=no-user-gesture-required"] });
const ctx = () => browser.newContext({ viewport: { width: 1360, height: 860 }, timezoneId: "Asia/Kolkata", permissions: ["camera", "microphone"], baseURL: BASE });
async function uiLogin(page, phone) {
  await page.goto("/login");
  await page.getByTestId("phone").fill(phone);
  await page.getByTestId("send-code").click();
  await page.waitForFunction(() => document.querySelector('[data-testid="code"]')?.value.length === 6);
  await page.getByTestId("verify").click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
}

try {
  // ---- a new scholar has submitted a profile (through the API)
  const NAME = `Maulana Arif Jamal ${Math.floor(Math.random() * 900 + 100)}`;
  const ph = rnd();
  const ex = await apiLogin(ph, "scholar");
  await api("/users/me", { method: "PATCH", token: ex, body: { name: NAME, religion: "islam", language: "ur" } });
  await api("/experts/me", { method: "PUT", token: ex, body: { headline: "Imam and family counsellor, 15 years", bio: "I help families talk with patience and respect.", yearsExperience: 15, languages: ["ur", "hi"], categories: ["siblings", "property"], qualification: "Alim, Darul Uloom", ratePaise: 400, religion: "islam" } });

  // ---- the expert sees the next step on their dashboard
  const exp = await (await ctx()).newPage();
  await uiLogin(exp, ph);
  await exp.goto("/expert");
  await exp.getByTestId("expert-call").waitFor();
  if (!(await exp.getByTestId("expert-call").innerText()).includes("5-minute call")) throw new Error("expert doesn't see the call step");
  await shot(exp, "expert-waiting-for-call");
  step("expert sees 'Next step: a 5-minute call with our team'");

  // ---- admin: approve is locked until the call, then books one for now
  const adm = await (await ctx()).newPage();
  await adm.goto("/admin/login");
  await adm.locator("#u").fill(process.env.ADMIN_USERNAME);
  await adm.getByTestId("admin-pass").fill(process.env.ADMIN_PASSWORD);
  await adm.getByTestId("admin-pass").press("Enter");
  await adm.waitForURL("**/admin");
  const row = adm.getByTestId("verify-row").filter({ hasText: NAME });
  await row.waitFor();
  if (!(await row.getByTestId("verify-call-cell").innerText()).includes("Needs a call")) throw new Error("queue doesn't show 'Needs a call'");
  await shot(adm, "admin-queue-needs-call");
  await row.getByTestId("verify-open").click();
  await adm.getByTestId("verify-call-admin").waitFor();
  if (await adm.getByTestId("approve").isEnabled()) throw new Error("approve should be locked before the call");
  const nowLocal = await adm.evaluate(() => {
    const d = new Date();
    const p = (x) => String(x).padStart(2, "0");
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
  });
  await adm.getByTestId("verify-call-at").fill(nowLocal);
  await shot(adm, "admin-book-call");
  await adm.getByTestId("verify-call-book").click();
  await adm.getByTestId("verify-call-time").waitFor();
  await shot(adm, "admin-call-booked");
  step("admin: approve locked, call booked");

  // ---- the expert got an SMS and joins from the dashboard
  const sms = (await api(`/public/dev-sms?phone=${ph}`)).items;
  if (!sms.some((m) => m.template === "verify_call")) throw new Error("no booking SMS");
  await exp.reload();
  await exp.getByTestId("expert-call-join").waitFor();
  await shot(exp, "expert-call-booked");
  await exp.getByTestId("expert-call-join").click();
  await exp.getByTestId("call-room").waitFor();
  step("expert got the SMS and joined the video room");

  // ---- admin joins too
  await adm.getByTestId("verify-call-join").click();
  await adm.getByTestId("call-room").waitFor();
  await adm.waitForTimeout(4000);
  await shot(adm, "admin-in-call");
  await shot(exp, "expert-in-call");
  await adm.getByTestId("leave-call").click();
  await exp.getByTestId("leave-call").click();
  step("both were on the call");

  // ---- admin marks it done and approves
  await adm.getByTestId("verify-call-done").click();
  await adm.getByTestId("verify-call-held").waitFor();
  await adm.getByTestId("approve").click();
  await adm.getByTestId("verify-row").filter({ hasText: NAME }).waitFor({ state: "detached" });
  await shot(adm, "admin-approved");
  await exp.reload();
  await exp.getByTestId("verification-banner").waitFor({ state: "detached" });
  await shot(exp, "expert-verified");
  step("call done, expert approved and listed");

  console.log("UI VERIFY FLOW PASSED");
  await browser.close();
} catch (err) {
  console.error("UI VERIFY FLOW FAILED:", err.message);
  await browser.close();
  process.exit(1);
}
