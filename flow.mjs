// P1 UI flow against the local stack, in real Chromium with a fake camera and mic:
// family registers a case -> experts accept -> times proposed, picked, confirmed -> sitting paid
// (free case) -> family and scholar meet in LiveKit -> scholar ends -> other party opens the SMS
// link -> admin console. Screenshots land in ./shots. Exit code 1 on the first failure.
import { createRequire } from "node:module";
import fs from "node:fs";
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PW_MODULE ?? "playwright");

const BASE = process.env.BASE ?? "http://localhost:8089";
const SHOTS = new URL("./shots/", import.meta.url).pathname;
fs.mkdirSync(SHOTS, { recursive: true });
const OTHER = "9" + String(Math.floor(1e8 + Math.random() * 8.9e8));
let n = 0;
const shot = async (page, name) => (await page.waitForTimeout(900), page.screenshot({ path: `${SHOTS}${String(++n).padStart(2, "0")}-${name}.png`, fullPage: false }));
const step = (m) => console.log(`• ${m}`);

const browser = await chromium.launch({
  headless: process.env.HEADED !== "1",
  args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--autoplay-policy=no-user-gesture-required"],
});
const ctx = () => browser.newContext({ viewport: { width: 1360, height: 860 }, timezoneId: "Asia/Kolkata", permissions: ["camera", "microphone"], baseURL: BASE });

async function login(page, phone, role = "user") {
  await page.goto("/login");
  await page.getByTestId("phone").fill(phone);
  await page.getByTestId("send-code").click();
  await page.getByTestId("code").waitFor();
  await page.waitForFunction(() => document.querySelector('[data-testid="code"]')?.value.length === 6);
  const roleBtn = page.getByTestId(`role-${role}`);
  if (await roleBtn.count()) await roleBtn.click();
  await page.getByTestId("verify").click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
}

try {
  // ---- landing
  const fam = await (await ctx()).newPage();
  fam.on("pageerror", (e) => console.log("  [family page error]", e.message));
  await fam.goto("/");
  await fam.getByTestId("hero-start").waitFor();
  await shot(fam, "landing");
  step("landing renders");

  // ---- family registers a case
  await login(fam, "9000000101");
  await fam.waitForURL("**/app");
  await shot(fam, "family-dashboard");
  await fam.getByTestId("new-case").first().click();
  for (const k of ["physicalHarm", "threatsOrFear", "dowryOrAbuse", "selfHarm", "courtOrPolice"]) await fam.getByTestId(`screen-${k}-no`).click();
  await shot(fam, "wizard-safety");
  await fam.getByTestId("wizard-next").click();
  await fam.getByTestId("cat-siblings").click();
  await fam.getByTestId("sub-brothers").click();
  await fam.getByTestId("case-title").fill("My brother and I, about Abbu's house");
  await fam.getByTestId("case-desc").fill("Since the house was divided last year, Salman and I have not spoken. Eid went by in silence. I miss him and want us to talk properly, with someone fair in the room.");
  await shot(fam, "wizard-issue");
  await fam.getByTestId("wizard-next").click();
  await fam.getByTestId("party-0-relation").fill("Elder brother");
  await fam.getByTestId("party-1-name").fill("Salman Shaikh");
  await fam.getByTestId("party-1-relation").fill("Younger brother");
  await fam.getByTestId("party-1-phone").fill(OTHER);
  await fam.getByTestId("party-1-religion").selectOption("islam");
  await shot(fam, "wizard-people");
  await fam.getByTestId("wizard-next").click();
  await fam.getByTestId("expert-card").filter({ hasText: "Dr. Meera Kapoor" }).getByTestId("choose-expert").click();
  const ws = fam.getByTestId("wants-scholar");
  if ((await ws.getAttribute("aria-checked")) !== "true" && !(await ws.isChecked().catch(() => false))) await ws.click();
  await fam.getByTestId("expert-card").filter({ hasText: "Maulana Arif Qasmi" }).getByTestId("choose-expert").click();
  await shot(fam, "wizard-panel");
  await fam.getByTestId("wizard-next").click();
  await fam.getByTestId("agree").click();
  await shot(fam, "wizard-terms");
  await fam.getByTestId("wizard-submit").click();
  await fam.waitForURL(/\/app\/cases\/[0-9a-f-]{36}$/);
  const caseId = fam.url().split("/").pop();
  await shot(fam, "case-awaiting-panel");
  step(`case registered ${caseId}`);

  // ---- experts accept from their dashboards
  const sch = await (await ctx()).newPage();
  const psy = await (await ctx()).newPage();
  for (const [page, phone, role] of [[psy, "9000000001", "psychologist"], [sch, "9000000004", "scholar"]]) {
    await login(page, phone, role);
    await page.waitForURL("**/expert");
    await page.locator(`a[href="/expert/cases/${caseId}"]`).first().click();
    await page.getByTestId("invitation").waitFor();
    if (role === "scholar") await shot(page, "expert-invitation");
    await page.getByTestId("accept-case").click();
    await page.getByTestId("invitation").waitFor({ state: "detached" });
  }
  step("both experts accepted");

  // ---- scheduling: family proposes, scholar picks, family confirms
  await fam.reload();
  await fam.getByTestId("propose-times").first().waitFor();
  await shot(fam, "case-active-plan");
  await fam.getByTestId("propose-times").first().click();
  const t = new Date(Date.now() + 4 * 60_000);
  const local = new Date(t.getTime() + 330 * 60_000).toISOString().slice(0, 16);
  await fam.getByTestId("time-0").fill(local);
  await fam.getByTestId("send-times").click();
  await fam.getByTestId("slot-option").first().waitFor();
  await sch.reload();
  await sch.getByTestId("pick-slot").first().click();
  await sch.waitForTimeout(800);
  await shot(sch, "expert-picked-time");
  await fam.reload();
  await fam.getByTestId("confirm-slot").first().click();
  await fam.getByTestId("pay-sitting").first().waitFor();
  step("time proposed, picked, confirmed");

  // ---- payment (first case for these experts, so free)
  await fam.getByTestId("pay-sitting").first().click();
  await fam.getByTestId("confirm-pay").waitFor();
  await shot(fam, "pay-dialog");
  await fam.getByTestId("confirm-pay").click();
  await fam.getByTestId("join-sitting").first().waitFor();
  step("sitting paid");

  // ---- the call
  await fam.getByTestId("join-sitting").first().click();
  await fam.getByTestId("call-room").waitFor();
  await sch.reload();
  await sch.getByTestId("join-sitting").first().click();
  await sch.getByTestId("call-room").waitFor();
  await fam.waitForFunction(() => document.querySelectorAll("video").length >= 2, null, { timeout: 30_000 });
  await fam.waitForTimeout(35_000); // past the 30 s presence threshold
  await shot(fam, "call-family-view");
  await shot(sch, "call-scholar-view");
  step("family and scholar are in the LiveKit room with video");
  await sch.getByTestId("end-sitting").click();
  await sch.getByTestId("call-room").waitFor({ state: "detached", timeout: 20_000 });
  await fam.getByTestId("call-room").waitFor({ state: "detached", timeout: 30_000 }).catch(async () => fam.getByTestId("leave-call").click());
  await fam.reload();
  await fam.getByText(/is complete \(\d+ min\)/).first().waitFor({ timeout: 20_000 });
  await shot(fam, "case-after-sitting");
  step("sitting completed and recorded in chat");

  // ---- chat
  await fam.getByTestId("chat-input").fill("Thank you Maulana sahab, that helped more than I expected.");
  await fam.getByTestId("chat-send").click();
  await sch.reload();
  await sch.getByText("that helped more than I expected").waitFor();
  step("chat reaches the expert");

  // ---- the other party opens their SMS link
  const party = await (await ctx()).newPage();
  await party.goto(`/dev/sms?phone=${OTHER}`);
  await party.getByTestId("sms").first().waitFor();
  await shot(party, "party-sms-inbox");
  const href = await party.getByTestId("sms-link").first().getAttribute("href");
  await party.goto(new URL(href).pathname);
  await party.getByTestId("party-hello").waitFor();
  await shot(party, "party-page");
  step("other party sees their page without an account");

  // ---- admin
  const adm = await (await ctx()).newPage();
  await adm.goto("/admin/login");
  await adm.locator("#u").fill(process.env.ADMIN_USERNAME);
  await adm.getByTestId("admin-pass").fill(process.env.ADMIN_PASSWORD);
  await adm.getByTestId("admin-pass").press("Enter");
  await adm.waitForURL("**/admin");
  for (const tab of ["verify", "cases", "users", "money", "sms"]) {
    await adm.getByTestId(`tab-${tab}`).click();
    await adm.waitForTimeout(700);
    await shot(adm, `admin-${tab}`);
  }
  await adm.getByTestId("tab-cases").click();
  await adm.getByTestId("admin-case").first().waitFor();
  step("admin console works");
  console.log("UI FLOW PASSED");
} catch (e) {
  console.error("UI FLOW FAILED:", e.message);
  for (const c of browser.contexts()) for (const p of c.pages()) await p.screenshot({ path: `${SHOTS}fail-${browser.contexts().indexOf(c)}.png` }).catch(() => {});
  process.exitCode = 1;
} finally {
  await browser.close();
}
