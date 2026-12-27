// v6 UI flow: the app in Tamil, Telugu and Malayalam; a case form with no language questions;
// "Resolved together" on profiles and "Mended n of m with …" while picking a panel; a scholar-only
// panel with no panel prep; and the family's SMS in the case's language. Screenshots in ./shots-v6.
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PW_MODULE ?? "playwright");

const BASE = process.env.BASE ?? "http://localhost:8089";
const SHOTS = new URL("./shots-v6/", import.meta.url).pathname;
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
const psql = (sql) => execFileSync("docker", ["exec", "patchup-postgres-1", "psql", "-U", "patchup_admin", "-d", "patchup", "-tAc", sql], { encoding: "utf8" }).trim();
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

try {
  const meera = await apiLogin("9000000001", "psychologist");
  const arif = await apiLogin("9000000004", "scholar");
  const ids = { meera: (await api("/users/me", { token: meera })).user.id, arif: (await api("/users/me", { token: arif })).user.id };

  // ---- 1. the homepage in the three new languages
  const home = await ctx.newPage();
  home.on("pageerror", (e) => console.log("  [page error]", e.message));
  await home.goto("/");
  for (const [l, word] of [["ta", "பேசுங்கள்"], ["te", "మాట్లాడండి"], ["ml", "സംസാരിക്കൂ"]]) {
    await home.getByTestId(`lang-${l}`).first().click();
    await home.waitForFunction((x) => document.documentElement.lang === x, l);
    const text = await home.locator("body").innerText();
    if (!text.includes(word)) throw new Error(`homepage not in ${l}`);
    await shot(home, `home-${l}`);
  }
  step("homepage reads in Tamil, Telugu and Malayalam");

  // ---- 2. Meera and Arif mend a case together (set up through the API, closed in the database)
  const setupT = await apiLogin(rnd());
  await api("/users/me", { method: "PATCH", token: setupT, body: { name: "QA Pair Family", religion: "islam" } });
  const pair = await api("/cases", { token: setupT, body: {
    screening: SCREEN_OK, ownerIsParty: true, category: "siblings", subType: "brothers", title: "QA pair", description: "A finished case so Meera and Arif have mended one together.",
    parties: [{ name: "QA Owner", relation: "Self", phone: "0000000000", religion: "islam" }, { name: "QA Brother", relation: "Brother", phone: rnd(), religion: "islam" }],
    wantsScholar: true, psychologistId: ids.meera, scholarIds: [ids.arif], shareRecordings: false, acceptTerms: true } });
  for (const t of [meera, arif]) await api(`/cases/${pair.id}/respond`, { token: t, body: { accept: true } });
  psql(`UPDATE cases.cases SET status='closed', outcome='resolved', closed_at=now() WHERE id='${pair.id}'`);
  const together = await api(`/public/together/${ids.arif}`);
  const withMeera = together.partners.find((p) => p.id === ids.meera);
  if (!withMeera?.mended) throw new Error(`together: ${JSON.stringify(together)}`);
  step(`Arif and Meera: ${withMeera.mended} of ${withMeera.cases} mended together`);

  // ---- 3. a family uses the app in Tamil and registers a case: no language questions anywhere
  const famPhone = rnd();
  const famT = await apiLogin(famPhone);
  await api("/users/me", { method: "PATCH", token: famT, body: { name: "Kavitha Raman", religion: "islam" } });
  const fam = await ctx.newPage();
  fam.on("pageerror", (e) => console.log("  [family page error]", e.message));
  await fam.addInitScript(() => localStorage.setItem("patchup.lang", "ta"));
  await uiLogin(fam, famPhone);
  await fam.waitForURL("**/app");
  await fam.getByTestId("new-case").first().click();
  for (const k of ["physicalHarm", "threatsOrFear", "dowryOrAbuse", "selfHarm", "courtOrPolice"]) await fam.getByTestId(`screen-${k}-no`).click();
  await fam.getByTestId("wizard-next").click();
  await fam.getByTestId("cat-siblings").click();
  await fam.getByTestId("sub-brothers").click();
  await fam.getByTestId("case-title").fill("Appa's shop and my brother");
  await fam.getByTestId("case-desc").fill("My brother and I stopped speaking after we argued over who runs Appa's shop in Madurai.");
  await fam.getByTestId("wizard-next").click();
  await fam.getByTestId("party-0-relation").fill("Elder sister");
  await fam.getByTestId("party-1-name").fill("Karthik Raman");
  await fam.getByTestId("party-1-relation").fill("Brother");
  const sibPhone = rnd();
  await fam.getByTestId("party-1-phone").fill(sibPhone);
  await fam.getByTestId("party-1-religion").selectOption("islam");
  if (await fam.locator('[data-testid$="-more-lang"]').count()) throw new Error("a language picker is still in the form");
  await shot(fam, "people-no-language");
  await fam.getByTestId("wizard-next").click();
  if (await fam.getByText("Any language").count()) throw new Error("language filter still on the panel step");

  // ---- 4. choosing Arif marks Meera: "Mended 1 of 1 with Maulana Arif Qasmi"
  await fam.getByTestId("expert-card").filter({ hasText: "Maulana Arif Qasmi", hasNotText: "Mended" }).getByTestId("choose-expert").click();
  const badge = fam.getByTestId("expert-card").filter({ hasText: "Dr. Meera Kapoor" }).getByTestId("paired-badge");
  await badge.waitFor();
  const badgeText = await badge.innerText();
  if (!/Mended \d+ of \d+ with Maulana Arif Qasmi/.test(badgeText)) throw new Error(`badge: ${badgeText}`);
  await fam.getByTestId("expert-card").filter({ hasText: "Dr. Meera Kapoor" }).scrollIntoViewIfNeeded();
  await shot(fam, "paired-badge");
  await fam.getByTestId("expert-card").filter({ hasText: "Maulana Arif Qasmi", hasNotText: "Mended" }).getByRole("button", { name: "Profile" }).click();
  await fam.getByTestId("resolved-together").waitFor();
  const rows = await fam.getByTestId("together-row").allInnerTexts();
  if (!rows.some((r) => r.includes("Dr. Meera Kapoor"))) throw new Error(`together rows: ${rows}`);
  await fam.getByTestId("resolved-together").scrollIntoViewIfNeeded();
  await shot(fam, "profile-resolved-together");
  // the family's own kind of case is pinned on top of the record by type of case
  const pinned = fam.getByTestId("category-record-focus");
  await pinned.waitFor();
  if (!/your type of case/i.test(await pinned.innerText())) throw new Error("focus category not marked");
  await pinned.scrollIntoViewIfNeeded();
  await shot(fam, "profile-category-records");
  await fam.keyboard.press("Escape");
  const focusTexts = await fam.getByTestId("focus-stat").allInnerTexts();
  if (!focusTexts.length || !focusTexts.every((t) => /Siblings|சகோதர/i.test(t) || t.length > 0)) throw new Error("no focus stats on cards");
  step(`paired badge "${badgeText}", Resolved together and the record in this kind of case (${focusTexts[0].replace(/\s+/g, " ")})`);

  // ---- 5. the panel needs someone; then a scholar-only panel
  await fam.getByTestId("wants-psych").click();
  await fam.getByTestId("wants-scholar").click();
  await fam.getByTestId("need-expert").waitFor();
  if (await fam.getByTestId("wizard-next").isEnabled()) throw new Error("next enabled with no experts");
  await shot(fam, "need-an-expert");
  await fam.getByTestId("wants-scholar").click();
  await fam.getByTestId("expert-card").filter({ hasText: "Maulana Arif Qasmi", hasNotText: "Mended" }).getByTestId("choose-expert").click();
  await fam.getByTestId("wizard-next").click();
  await fam.getByTestId("estimate").waitFor();
  await shot(fam, "terms-scholar-only");
  await fam.getByTestId("agree").click();
  await fam.getByTestId("wizard-submit").click();
  await fam.waitForURL(/\/app\/cases\/[0-9a-f-]{36}$/);
  const caseId = fam.url().split("/").pop();
  await api(`/cases/${caseId}/respond`, { token: arif, body: { accept: true } });
  const c = (await api(`/cases/${caseId}`, { token: famT })).case;
  if (c.preferredLanguage !== "ta") throw new Error(`case language ${c.preferredLanguage}`);
  if (c.experts.length !== 1 || c.sittings.some((s) => s.kind === "huddle")) throw new Error("scholar-only plan is wrong");
  if (c.sittings.filter((s) => s.kind === "one_on_one").some((s) => s.minutes !== 30)) throw new Error("one-on-ones should be 30 minutes");
  await fam.reload();
  await fam.getByTestId("propose-times").first().waitFor();
  await shot(fam, "scholar-only-plan", { fullPage: true });
  step(`scholar-only case ${c.code} in Tamil: ${c.sittings.length} sittings, no panel prep`);

  // ---- 6. the brother's SMS is in Tamil, and his page opens in Tamil
  const sms = (await api(`/public/dev-sms?phone=${sibPhone}`)).items;
  const invite = sms.find((m) => m.template === "case_active");
  if (!invite || !/உரையாடலை/.test(invite.body)) throw new Error(`sms: ${JSON.stringify(sms)}`);
  const link = invite.body.match(/(https?:\/\/\S+\/p\/\S+)/)[1].replace(/^https?:\/\/[^/]+/, "");
  const sib = await (await browser.newContext({ viewport: { width: 420, height: 860 }, baseURL: BASE })).newPage();
  await sib.goto(link);
  await sib.waitForFunction(() => document.documentElement.lang === "ta");
  await shot(sib, "brother-page-tamil");
  step("brother's SMS and page are in Tamil");
  console.log("V6 FLOW PASSED");
} catch (e) {
  console.error("V6 FLOW FAILED:", e.message);
  process.exitCode = 1;
} finally {
  await browser.close();
}
