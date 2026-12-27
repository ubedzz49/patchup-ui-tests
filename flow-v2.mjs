// v2 UI flow: the scholar stops a live sitting for safety, the admin reviews the report with the
// real recordings and confirms it, the case closes for conduct, the other party reads the
// transcript from their SMS, and a family rates its panel (a low rating asks what went wrong).
import { createRequire } from "node:module";
import fs from "node:fs";
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PW_MODULE ?? "playwright");

const BASE = process.env.BASE ?? "http://localhost:8089";
const SHOTS = new URL("./shots-v2/", import.meta.url).pathname;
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
const TITLE = `The shop on Mohammad Ali Road (${Math.floor(Math.random() * 900 + 100)})`;
const SCREEN = { physicalHarm: false, threatsOrFear: false, dowryOrAbuse: false, selfHarm: false, courtOrPolice: false };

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
  // ---- setup through the API: a fresh family, Dr. Meera + Maulana Arif, first sitting paid
  const famPhone = rnd(), other = rnd();
  const fam = await apiLogin(famPhone);
  await api("/users/me", { method: "PATCH", token: fam, body: { name: "Rashid Khan", religion: "islam", language: "hi" } });
  const psyT = await apiLogin("9000000001", "psychologist");
  const schT = await apiLogin("9000000004", "scholar");
  const experts = (await api("/experts?role=psychologist", { token: fam })).experts;
  const scholars = (await api("/experts?role=scholar&religion=islam", { token: fam })).experts;
  const psyId = experts.find((e) => e.name === "Dr. Meera Kapoor").id, schId = scholars.find((e) => e.name === "Maulana Arif Qasmi").id;
  const { id: caseId, code: CODE } = await api("/cases", { token: fam, body: {
    screening: SCREEN, ownerIsParty: true, category: "property", subType: "ancestral_house", title: TITLE, description: "My cousin and I disagree about who runs our late grandfather's shop. It has become very bitter.",
    parties: [{ name: "Rashid", relation: "Self", phone: "0000000000", religion: "islam" }, { name: "Tariq Khan", relation: "Cousin", phone: other, religion: "islam" }],
    wantsScholar: true, psychologistId: psyId, scholarIds: [schId], shareRecordings: true, acceptTerms: true } });
  for (const t of [psyT, schT]) await api(`/cases/${caseId}/respond`, { token: t, body: { accept: true } });
  let c = (await api(`/cases/${caseId}`, { token: fam })).case;
  const s1 = c.sittings[0];
  await api(`/cases/${caseId}/sittings/${s1.id}/options`, { token: fam, body: { times: [new Date(Date.now() + 3 * 60_000).toISOString()] } });
  c = (await api(`/cases/${caseId}`, { token: fam })).case;
  await api(`/cases/${caseId}/sittings/${s1.id}/picks`, { token: schT, body: { optionIds: [c.sittings[0].options[0].id] } });
  await api(`/cases/${caseId}/sittings/${s1.id}/confirm`, { token: fam, body: { optionId: c.sittings[0].options[0].id } });
  const co = await api("/payments/checkout", { token: fam, body: { sittingId: s1.id } });
  if (!co.free) await api(`/payments/${co.payment.id}/confirm`, { token: fam, body: { method: "upi" } });
  step(`setup: case ${CODE}, first sitting paid`);

  // ---- the call, then the scholar stops it for safety
  const famPage = await (await ctx()).newPage();
  await uiLogin(famPage, famPhone);
  await famPage.goto(`/app/cases/${caseId}`);
  await famPage.getByTestId("join-sitting").first().click();
  await famPage.getByTestId("call-room").waitFor();
  const sch = await (await ctx()).newPage();
  await uiLogin(sch, "9000000004");
  await sch.goto(`/expert/cases/${caseId}`);
  await sch.getByTestId("join-sitting").first().click();
  await sch.getByTestId("call-room").waitFor();
  await famPage.waitForFunction(() => document.querySelectorAll("video").length >= 2, null, { timeout: 30_000 });
  await sch.waitForTimeout(35_000);
  await sch.getByTestId("stop-sitting").click();
  await sch.getByTestId("stop-abuse").click();
  await sch.getByTestId("stop-details").fill("He started shouting insults at me and would not calm down.");
  await shot(sch, "stop-dialog");
  await sch.getByTestId("stop-confirm").click();
  await sch.getByTestId("call-room").waitFor({ state: "detached", timeout: 20_000 });
  step("scholar stopped the sitting for safety");

  // ---- admin reviews: evidence + real recordings, then confirms
  const adm = await (await ctx()).newPage();
  await adm.goto("/admin/login");
  await adm.locator("#u").fill(process.env.ADMIN_USERNAME);
  await adm.getByTestId("admin-pass").fill(process.env.ADMIN_PASSWORD);
  await adm.getByTestId("admin-login").click();
  await adm.waitForURL("**/admin");
  await adm.getByTestId("tab-reports").click();
  await adm.getByTestId("report-row").filter({ hasText: CODE }).getByTestId("report-open").click();
  await adm.getByTestId("report-chat").waitFor();
  // egress finishes the files a few seconds after the room closes
  let recs = 0;
  for (let i = 0; i < 10 && recs < 2; i++) {
    recs = await adm.locator("audio").count();
    if (recs < 2) { await adm.waitForTimeout(3000); await adm.getByTestId("tab-reports").click(); await adm.getByTestId("report-row").filter({ hasText: CODE }).getByTestId("report-open").click(); await adm.getByTestId("report-chat").waitFor(); }
  }
  if (recs < 2) throw new Error(`expected 2 recordings, saw ${recs}`);
  const src = await adm.locator("audio").first().getAttribute("src");
  const audio = await adm.request.get(src);
  if (audio.status() !== 200 || (await audio.body()).length < 10_000) throw new Error(`recording not playable: ${audio.status()}`);
  await shot(adm, "admin-report-evidence");
  step(`admin sees chat, sittings and ${recs} playable recordings`);
  await adm.getByTestId("resolve-note").fill("Recording confirms repeated insults towards the scholar.");
  await adm.getByTestId("confirm-report").click();
  await adm.getByTestId("report-row").filter({ hasText: CODE }).waitFor({ state: "detached" });
  step("report confirmed");

  // ---- the family sees the conduct closure; the other party reads the transcript
  await famPage.goto(`/app/cases/${caseId}`);
  await famPage.getByText("conduct terms were broken").first().waitFor();
  await shot(famPage, "family-violation-banner");
  const party = await (await ctx()).newPage();
  await party.goto(`/dev/sms?phone=${other}`);
  await party.getByTestId("sms").filter({ hasText: "conduct review" }).waitFor();
  const href = await party.getByTestId("sms").filter({ hasText: "conduct review" }).getByTestId("sms-link").getAttribute("href");
  await party.goto(new URL(href).pathname);
  await party.getByTestId("transcript").waitFor();
  await shot(party, "party-transcript");
  step("other party reads the transcript from their SMS");

  // ---- ratings on a normally closed case (shared recordings visible to the family)
  const { id: c2 } = await api("/cases", { token: fam, body: {
    screening: SCREEN, ownerIsParty: true, category: "siblings", subType: "sisters", title: "My sister and the wedding", description: "We fell out over my sister's wedding arrangements and haven't talked since.",
    parties: [{ name: "Rashid", relation: "Self", phone: "0000000000", religion: "islam" }, { name: "Sana Khan", relation: "Sister", phone: rnd(), religion: "islam" }],
    wantsScholar: true, psychologistId: psyId, scholarIds: [schId], shareRecordings: true, acceptTerms: true } });
  for (const t of [psyT, schT]) await api(`/cases/${c2}/respond`, { token: t, body: { accept: true } });
  await api(`/cases/${c2}/close`, { token: fam, body: { outcome: "party_no_show" } });
  await famPage.goto(`/app/cases/${c2}`);
  await famPage.getByTestId("rate-panel").waitFor();
  const cards = famPage.getByTestId("rate-card");
  await cards.filter({ hasText: "Dr. Meera Kapoor" }).getByTestId("star-5").click();
  await cards.filter({ hasText: "Dr. Meera Kapoor" }).getByTestId("rate-comment").fill("She made us both feel heard.");
  await cards.filter({ hasText: "Maulana Arif Qasmi" }).getByTestId("star-2").click();
  await cards.filter({ hasText: "Maulana Arif Qasmi" }).getByTestId("problem-no_show").click();
  await cards.filter({ hasText: "Maulana Arif Qasmi" }).getByTestId("problem-details").fill("He did not reply to our messages for days.");
  await shot(famPage, "rating-cards");
  await cards.filter({ hasText: "Dr. Meera Kapoor" }).getByTestId("rate-submit").click();
  await cards.filter({ hasText: "Maulana Arif Qasmi" }).getByTestId("rate-submit").click();
  await famPage.getByText("Rated. Thank you.").nth(1).waitFor();
  await shot(famPage, "rating-done");
  step("family rated both experts; the low rating opened a report");

  // ---- the directory shows the new rating
  await famPage.goto("/app/cases/new");
  for (const k of ["physicalHarm", "threatsOrFear", "dowryOrAbuse", "selfHarm", "courtOrPolice"]) await famPage.getByTestId(`screen-${k}-no`).click();
  await famPage.getByTestId("wizard-next").click();
  await famPage.getByTestId("cat-siblings").click();
  await famPage.getByTestId("sub-brothers").click();
  await famPage.getByTestId("case-title").fill("Checking ratings");
  await famPage.getByTestId("case-desc").fill("Just looking at the directory to see the ratings shown on each expert.");
  await famPage.getByTestId("wizard-next").click();
  await famPage.getByTestId("party-0-relation").fill("Self");
  await famPage.getByTestId("party-1-name").fill("Someone");
  await famPage.getByTestId("party-1-relation").fill("Brother");
  await famPage.getByTestId("party-1-phone").fill(rnd());
  await famPage.getByTestId("wizard-next").click();
  await famPage.getByTestId("expert-card").filter({ hasText: "Dr. Meera Kapoor" }).getByTestId("expert-rating").waitFor();
  await shot(famPage, "directory-rating");
  step("expert cards show the star rating");
  console.log("UI V2 FLOW PASSED");
} catch (e) {
  console.error("UI V2 FLOW FAILED:", e.message);
  let i = 0;
  for (const c of browser.contexts()) for (const p of c.pages()) await p.screenshot({ path: `${SHOTS}fail-${i++}.png` }).catch(() => {});
  process.exitCode = 1;
} finally {
  await browser.close();
}
