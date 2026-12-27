// v7 UI flow: someone else can pay. The family adds a helper abroad, the helper opens the pay link
// (no account), pays a booked sitting and pays ahead; the family sees "Paid by …"; a gift is bought
// and opened; the pay page at phone width. Screenshots in ./shots-v7.
import { createRequire } from "node:module";
import fs from "node:fs";
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PW_MODULE ?? "playwright");

const BASE = process.env.BASE ?? "http://localhost:8089";
const SHOTS = new URL("./shots-v7/", import.meta.url).pathname;
fs.mkdirSync(SHOTS, { recursive: true });
let n = 0;
const shot = async (page, name, opts = {}) => (await page.waitForTimeout(900), page.screenshot({ path: `${SHOTS}${String(++n).padStart(2, "0")}-${name}.png`, ...opts }));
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
const SCREEN_OK = { physicalHarm: false, threatsOrFear: false, dowryOrAbuse: false, selfHarm: false, courtOrPolice: false };

const browser = await chromium.launch({ headless: process.env.HEADED !== "1" });
const ctx = await browser.newContext({ viewport: { width: 1360, height: 860 }, timezoneId: "Asia/Kolkata", baseURL: BASE });
async function uiLogin(page, phone) {
  await page.goto("/login");
  await page.getByTestId("phone").fill(phone);
  await page.getByTestId("send-code").click();
  await page.waitForFunction(() => document.querySelector('[data-testid="code"]')?.value.length === 6);
  await page.getByTestId("verify").click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
}
async function newCase(token, ids, title) {
  const c = await api("/cases", { token, body: {
    screening: SCREEN_OK, ownerIsParty: true, category: "siblings", subType: "brothers", title, description: "My brother and I stopped speaking after an argument about our father's shop.",
    parties: [{ name: "Sana Sheikh", relation: "Self", phone: "0000000000", religion: "islam" }, { name: "Faisal Sheikh", relation: "Brother", phone: rnd(), religion: "islam" }],
    wantsScholar: true, psychologistId: ids.meera, scholarIds: [ids.arif], shareRecordings: false, acceptTerms: true } });
  return c.id;
}

try {
  const meera = await apiLogin("9000000001", "psychologist");
  const arif = await apiLogin("9000000004", "scholar");
  const ids = { meera: (await api("/users/me", { token: meera })).user.id, arif: (await api("/users/me", { token: arif })).user.id };

  // the experts' first three cases are free, and a free sitting has nothing to pay: use them up
  const setup = await apiLogin(rnd());
  await api("/users/me", { method: "PATCH", token: setup, body: { name: "QA Burner", religion: "islam" } });
  for (let i = 0; i < 3; i++) {
    const left = Math.max((await api("/experts/me", { token: meera })).expert.freeCasesLeft, (await api("/experts/me", { token: arif })).expert.freeCasesLeft);
    if (!left) break;
    const id = await newCase(setup, ids, "QA burner");
    for (const t of [meera, arif]) await api(`/cases/${id}/respond`, { token: t, body: { accept: true } });
    await api(`/cases/${id}/close`, { token: setup, body: { outcome: "party_no_show" } });
  }

  // ---- 1. Sana's case, with the first joint sitting booked
  const sanaPhone = rnd();
  const sana = await apiLogin(sanaPhone);
  await api("/users/me", { method: "PATCH", token: sana, body: { name: "Sana Sheikh", religion: "islam" } });
  const caseId = await newCase(sana, ids, "Abbu's shop");
  for (const t of [meera, arif]) await api(`/cases/${caseId}/respond`, { token: t, body: { accept: true } });
  const book = async (s) => {
    const at = new Date(Date.now() + 26 * 3600_000).toISOString();
    await api(`/cases/${caseId}/sittings/${s.id}/options`, { token: sana, body: { times: [at] } });
    const opt = (await api(`/cases/${caseId}`, { token: sana })).case.sittings.find((x) => x.id === s.id).options[0];
    for (const [t, id] of [[meera, ids.meera], [arif, ids.arif]]) if (s.expertIds.includes(id)) await api(`/cases/${caseId}/sittings/${s.id}/picks`, { token: t, body: { optionIds: [opt.id] } });
    return (await api(`/cases/${caseId}/sittings/${s.id}/confirm`, { token: sana, body: { optionId: opt.id } })).status;
  };
  const billable = (await api(`/cases/${caseId}`, { token: sana })).case.sittings.filter((s) => s.billable);
  await book(billable[0]);

  // ---- 2. Sana adds her cousin in Dubai from the case page
  const fam = await ctx.newPage();
  fam.on("pageerror", (e) => console.log("  [family page error]", e.message));
  await uiLogin(fam, sanaPhone);
  await fam.goto(`/app/cases/${caseId}`);
  const card = fam.getByTestId("sponsors-card");
  await card.waitFor();
  await fam.getByTestId("add-sponsor").click();
  await fam.getByTestId("sponsor-name").fill("Imran Sheikh");
  await fam.getByTestId("sponsor-phone").fill("+971 50 123 4567");
  await fam.getByTestId("sponsor-save").click();
  await fam.getByTestId("sponsor-row").first().waitFor();
  await card.scrollIntoViewIfNeeded();
  await shot(fam, "family-adds-helper");
  const { sponsors } = await api(`/payments/sponsors?caseId=${caseId}`, { token: sana });
  const link = new URL(sponsors[0].link);
  step(`Sana added Imran (Dubai); pay link ${link.pathname.slice(0, 12)}…`);

  // ---- 3. Imran opens the link: no login, sittings and amounts only
  const helperCtx = await browser.newContext({ viewport: { width: 1280, height: 860 }, timezoneId: "Asia/Dubai", baseURL: BASE });
  const imran = await helperCtx.newPage();
  imran.on("pageerror", (e) => console.log("  [helper page error]", e.message));
  await imran.goto(link.pathname);
  await imran.getByTestId("pay-case-name").waitFor();
  const body = await imran.locator("body").innerText();
  if (/stopped speaking|Faisal Sheikh|Brother|0000000000/.test(body)) throw new Error("pay page leaks case details");
  if (!/Mending What Matters/.test(body)) throw new Error("pay page lacks the case name");
  await shot(imran, "helper-page", { fullPage: true });
  await imran.getByTestId("method-card").click();
  await imran.getByTestId("pay-this-sitting").first().click();
  await imran.getByText("Paid by you").first().waitFor();
  await shot(imran, "helper-paid-sitting");
  step("Imran paid the booked sitting by card");

  // ---- 4. Imran pays ahead ₹2,000; the next sitting Sana books is paid the moment she books it
  await imran.getByTestId("pay-ahead-amount").fill("2000");
  await imran.getByTestId("pay-ahead-custom").click();
  await imran.getByTestId("paid-by-you").waitFor();
  await imran.waitForFunction(() => /waiting for the next sittings/.test(document.querySelector('[data-testid="paid-by-you"]')?.textContent ?? ""));
  await shot(imran, "helper-paid-ahead");
  const st = await book(billable[1]);
  if (st !== "paid") throw new Error(`second sitting should be paid from credit, got ${st}`);
  step("Imran paid ₹2,000 ahead; the next booking was paid from it automatically");

  // ---- 5. Sana sees who paid
  await fam.reload();
  await fam.getByTestId("paid-by").first().waitFor();
  const paidBy = await fam.getByTestId("paid-by").allInnerTexts();
  if (!paidBy.some((t) => t === "Paid by Imran Sheikh") || !paidBy.some((t) => /paid ahead/.test(t))) throw new Error(`paid-by: ${paidBy}`);
  await fam.getByTestId("credit-banner").waitFor();
  await fam.getByTestId("paid-by").first().scrollIntoViewIfNeeded();
  await shot(fam, "family-sees-paid-by");
  await card.scrollIntoViewIfNeeded();
  await shot(fam, "family-credit-banner");
  step(`Sana sees: ${paidBy.join(" / ")}`);

  // ---- 6. the pay page at phone width
  const phoneCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, baseURL: BASE });
  const mob = await phoneCtx.newPage();
  await mob.goto(link.pathname);
  await mob.getByTestId("pay-case-name").waitFor();
  const overflow = await mob.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  if (overflow) throw new Error("pay page scrolls sideways on a phone");
  await shot(mob, "helper-page-mobile", { fullPage: true });
  step("pay page fits a phone");

  // ---- 7. a gift from Toronto for Abbu, then Abbu's gift card
  const giver = await helperCtx.newPage();
  await giver.goto("/");
  await giver.getByTestId("footer-gift").click();
  await giver.waitForURL("**/gift");
  await giver.getByTestId("gift-giver").fill("Imran Sheikh");
  await giver.getByTestId("gift-giver-phone").fill("+1 416 555 0199");
  await giver.getByTestId("gift-recipient").fill("Abbu");
  const abbu = rnd();
  await giver.getByTestId("gift-recipient-phone").fill(abbu);
  await giver.getByTestId("gift-amount-2500").click();
  await giver.getByTestId("gift-message").fill("Abbu, talk to Faisal once. For me.");
  await shot(giver, "gift-form", { fullPage: true });
  await giver.getByTestId("gift-send").click();
  await giver.getByTestId("gift-done").waitFor();
  const code = (await giver.getByTestId("gift-code").innerText()).trim();
  await shot(giver, "gift-sent");
  const g = await api(`/public/gifts/${code}`);
  if (g.gift.availablePaise !== 250000) throw new Error(`gift ${JSON.stringify(g)}`);
  const abbuPage = await ctx.newPage();
  await abbuPage.goto(`/gift/${code}`);
  await abbuPage.getByTestId("gift-card").waitFor();
  await shot(abbuPage, "gift-card");
  step(`gift ${code} for Abbu: ₹2,500 waiting on his number`);

  console.log("\nV7 UI FLOW PASSED");
} catch (e) {
  console.error("\nV7 UI FLOW FAILED:", e.message);
  process.exitCode = 1;
} finally {
  await browser.close();
}
