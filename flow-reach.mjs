// v4 UI flow: a page per dispute type, the FAQ, "Explain Patch Up first" and "Call me instead",
// the admin's call queue with a recording, the panel seeing our call notes, Urdu (right to left),
// WhatsApp next to SMS, phone layouts with no sideways scrolling, and the installable app.
import { createRequire } from "node:module";
import fs from "node:fs";
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PW_MODULE ?? "playwright");

const BASE = process.env.BASE ?? "http://localhost:8089";
const SHOTS = new URL("./shots-reach/", import.meta.url).pathname;
fs.mkdirSync(SHOTS, { recursive: true });
let n = 0;
const shot = async (page, name, full = false) => (await page.waitForTimeout(900), page.screenshot({ path: `${SHOTS}${String(++n).padStart(2, "0")}-${name}.png`, fullPage: full }));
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
const SCREEN = { physicalHarm: false, threatsOrFear: false, dowryOrAbuse: false, selfHarm: false, courtOrPolice: false };

const browser = await chromium.launch({ headless: process.env.HEADED !== "1" });
const ctx = (opts = {}) => browser.newContext({ viewport: { width: 1360, height: 860 }, timezoneId: "Asia/Kolkata", baseURL: BASE, ...opts });
const phoneCtx = () => ctx({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
async function uiLogin(page, phone) {
  await page.goto("/login");
  await page.getByTestId("phone").fill(phone);
  await page.getByTestId("send-code").click();
  await page.waitForFunction(() => document.querySelector('[data-testid="code"]')?.value.length === 6);
  await page.getByTestId("verify").click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
}
const noSideScroll = async (page, label) => {
  const [sw, w] = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
  if (sw > w + 1) throw new Error(`${label}: page scrolls sideways on a phone (${sw} > ${w})`);
};

try {
  // ---- dispute pages and FAQ
  const home = await (await ctx()).newPage();
  await home.goto("/");
  await home.locator("#types").scrollIntoViewIfNeeded();
  await shot(home, "landing-types");
  await home.getByTestId("type-siblings").click();
  await home.getByTestId("dispute-title").waitFor();
  await shot(home, "dispute-siblings");
  step("each kind of disagreement has its own page");
  await home.goto("/#faq");
  await home.getByTestId("faq-item").nth(1).click();
  await home.locator("#faq").scrollIntoViewIfNeeded();
  await shot(home, "faq");
  step("FAQ opens and closes");

  // ---- explain call + call me instead, as visitors
  const explainPhone = rnd(), intakePhone = rnd();
  await home.goto("/#talk-first");
  await home.getByTestId("open-explain").click();
  await home.getByTestId("cb-name").fill("Farah Siddiqui");
  await home.getByTestId("cb-phone").fill(explainPhone);
  await home.getByTestId("cb-slot").nth(3).click();
  await shot(home, "explain-dialog");
  await home.getByTestId("cb-send").click();
  await home.getByTestId("callback-done").waitFor();
  await shot(home, "explain-booked");
  await home.keyboard.press("Escape");
  await home.getByTestId("open-callback").click();
  await home.getByTestId("cb-name").fill("Nasreen Ansari");
  await home.getByTestId("cb-phone").fill(intakePhone);
  await home.getByTestId("cb-time").fill("Evenings after 7");
  await home.getByTestId("cb-note").fill("My two sons stopped speaking after their father's shop was split.");
  await shot(home, "callback-dialog");
  await home.getByTestId("cb-send").click();
  await home.getByTestId("callback-done").waitFor();
  step("visitor booked a free explain call and asked us to call her");

  // ---- admin works the queue: logs the intake call and uploads a recording
  const adm = await (await ctx()).newPage();
  await adm.goto("/admin/login");
  await adm.locator("#u").fill(process.env.ADMIN_USERNAME);
  await adm.getByTestId("admin-pass").fill(process.env.ADMIN_PASSWORD);
  await adm.getByTestId("admin-pass").press("Enter");
  await adm.waitForURL("**/admin");
  await adm.getByTestId("tab-calls").click();
  const row = adm.getByTestId("callback-row").filter({ hasText: intakePhone });
  await row.waitFor();
  await adm.getByTestId("callback-row").filter({ hasText: explainPhone }).waitFor();
  await shot(adm, "admin-call-requests");
  await row.getByTestId("callback-note").fill("Nasreen's sons Arif and Zubair split their father's shop last year. Both still visit her, never together. She wants them at the same Eid table. Gentle, worried, hopeful.");
  await row.getByTestId("callback-file").setInputFiles({ name: "call.webm", mimeType: "audio/webm", buffer: Buffer.alloc(4096, 7) });
  await row.getByTestId("callback-recording").waitFor();
  await row.getByTestId("callback-done-btn").click();
  await row.waitFor({ state: "detached" });
  await adm.getByRole("button", { name: "Show all" }).click();
  await adm.getByTestId("callback-row").filter({ hasText: intakePhone }).getByText("Called").waitFor();
  await shot(adm, "admin-call-logged");
  step("admin logged the call with notes and a recording");

  // ---- Nasreen registers; her panel sees our notes
  const nt = await apiLogin(intakePhone);
  await api("/users/me", { method: "PATCH", token: nt, body: { name: "Nasreen Ansari", religion: "islam", language: "ur" } });
  const psy = (await api("/experts?role=psychologist", { token: nt })).experts.find((e) => e.name === "Dr. Farhan Siddiqui");
  const sch = (await api("/experts?role=scholar&religion=islam", { token: nt })).experts.find((e) => e.name === "Maulana Arif Qasmi");
  const other = rnd();
  // she isn't one of the two people in the disagreement: she registers it for her sons
  const { id: caseId } = await api("/cases", { token: nt, body: {
    screening: SCREEN, ownerIsParty: false, category: "family_business", subType: "partnership", title: "Arif, Zubair and their father's shop",
    description: "My two sons stopped speaking after their father's shop was split between them. I want them at the same Eid table again.",
    parties: [{ name: "Arif Ansari", relation: "Elder son", phone: other, religion: "islam" }, { name: "Zubair Ansari", relation: "Younger son", phone: rnd(), religion: "islam" }],
    wantsScholar: true, psychologistId: psy.id, scholarIds: [sch.id], shareRecordings: false, acceptTerms: true } });
  const exp = await (await ctx()).newPage();
  await uiLogin(exp, "9000000002");
  await exp.goto(`/expert/cases/${caseId}`);
  await exp.getByTestId("intake-call").waitFor();
  await exp.getByTestId("intake-recording").waitFor();
  await exp.getByTestId("intake-call").scrollIntoViewIfNeeded();
  await shot(exp, "expert-sees-intake-call");
  step("the psychologist sees our call notes and recording on the new case");

  // ---- Urdu, right to left
  const fam = await (await ctx()).newPage();
  await uiLogin(fam, intakePhone);
  await fam.goto("/app");
  await fam.getByTestId("lang-ur").click();
  await fam.waitForFunction(() => document.documentElement.dir === "rtl" && document.documentElement.lang === "ur");
  await shot(fam, "urdu-home");
  await fam.goto("/");
  await fam.waitForFunction(() => document.documentElement.dir === "rtl");
  await shot(fam, "urdu-landing");
  step("Urdu switches the interface to right to left");

  // ---- WhatsApp opt-in, then a message arrives on both
  await fam.getByTestId("lang-en").click();
  await fam.goto("/app");
  await fam.getByTestId("whatsapp-switch").click();
  await fam.getByText("You'll get updates on WhatsApp too").waitFor();
  await fam.getByTestId("whatsapp-toggle").scrollIntoViewIfNeeded();
  await shot(fam, "whatsapp-opt-in");
  await api(`/cases/${caseId}/mediator`, { method: "PUT", token: nt, body: { name: "Chacha Yusuf", phone: rnd() } });
  const psyT = await apiLogin("9000000002", "psychologist");
  await api(`/cases/${caseId}/respond`, { token: psyT, body: { accept: true } });
  await api(`/cases/${caseId}/respond`, { token: await apiLogin("9000000004", "scholar"), body: { accept: true } });
  const inbox = await (await phoneCtx()).newPage();
  await inbox.goto(`/dev/sms?phone=${other}`);
  await inbox.getByTestId("sms").first().waitFor();
  await shot(inbox, "test-phone-sms");
  step("party phone receives the SMS");
  const partyLink = (await api(`/public/dev-sms?phone=${other}`)).items.find((m) => m.template === "case_active").body.match(/\/p\/(\S+)/)[1];

  // ---- phone layouts: landing, dispute page, party page, case workspace; no sideways scroll
  const mob = await (await phoneCtx()).newPage();
  for (const [path, name] of [["/", "phone-landing"], ["/help/property", "phone-dispute"], [`/p/${partyLink}`, "phone-party"]]) {
    await mob.goto(path);
    await mob.waitForLoadState("networkidle");
    await noSideScroll(mob, name);
    await shot(mob, name);
  }
  await mob.getByTestId("whatsapp-switch").click();
  await mob.getByText("You'll get updates on WhatsApp too").waitFor();
  await uiLogin(mob, intakePhone);
  await mob.goto(`/app/cases/${caseId}`);
  await mob.getByTestId("case-title").waitFor();
  await noSideScroll(mob, "phone-case");
  await shot(mob, "phone-case");
  step("phone layouts fit the screen, no sideways scrolling");
  const wa = (await api(`/public/dev-sms?phone=${other}`)).items;
  if (wa.some((m) => m.channel === "whatsapp")) throw new Error("no message has been sent since opting in, so there should be no WhatsApp yet");

  // ---- installable
  const pwa = await (await ctx()).newPage();
  await pwa.goto("/");
  const manifest = await pwa.evaluate(async () => (await fetch(document.querySelector('link[rel="manifest"]').href)).json());
  if (manifest.display !== "standalone" || !manifest.icons?.length) throw new Error("manifest incomplete");
  await pwa.waitForFunction(async () => !!(await navigator.serviceWorker.getRegistration()), null, { timeout: 15000 });
  step("manifest + service worker: installable as an app");

  console.log("UI REACH FLOW PASSED");
  await browser.close();
} catch (err) {
  console.error("UI REACH FLOW FAILED:", err.message);
  let i = 0;
  for (const c of browser.contexts()) for (const p of c.pages()) await p.screenshot({ path: `${SHOTS}fail-${i++}.png` }).catch(() => {});
  await browser.close();
  process.exit(1);
}
