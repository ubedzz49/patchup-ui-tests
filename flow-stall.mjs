// day-30 follow-up UI flow: a family's case runs out of time with sittings never proposed, it
// pauses, our team logs calls and gives 15 more days; a second family never picks up and our team
// closes it without a refund. Screenshots in ./shots-stall
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PW_MODULE ?? "playwright");

const BASE = process.env.BASE ?? "http://localhost:8089";
const SHOTS = new URL("./shots-stall/", import.meta.url).pathname;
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
// case-service internal hooks are only reachable inside the stack, so run them from its container
function internal(path, body = {}) {
  const js = `fetch("http://127.0.0.1:4001${path}",{method:"POST",headers:{"content-type":"application/json","x-internal-token":process.env.INTERNAL_SERVICE_TOKEN},body:${JSON.stringify(JSON.stringify(body))}}).then(async r=>{if(!r.ok){console.error(r.status,await r.text());process.exit(1)}console.log(await r.text())})`;
  return execFileSync("docker", ["exec", "patchup-case-service-1", "node", "-e", js], { encoding: "utf8" });
}
const SCREEN = { physicalHarm: false, threatsOrFear: false, dowryOrAbuse: false, selfHarm: false, courtOrPolice: false };

const browser = await chromium.launch({ headless: process.env.HEADED !== "1" });
const ctx = () => browser.newContext({ viewport: { width: 1360, height: 860 }, timezoneId: "Asia/Kolkata", baseURL: BASE });
async function uiLogin(page, phone) {
  await page.goto("/login");
  await page.getByTestId("phone").fill(phone);
  await page.getByTestId("send-code").click();
  await page.waitForFunction(() => document.querySelector('[data-testid="code"]')?.value.length === 6);
  await page.getByTestId("verify").click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
}

// a family with an active case (Dr. Meera + Maulana Arif from the seed), then day 30 passes
async function stalledCase(owner, other) {
  const ph = rnd();
  const tok = await apiLogin(ph);
  await api("/users/me", { method: "PATCH", token: tok, body: { name: owner, religion: "islam", language: "hi" } });
  const psyT = await apiLogin("9000000001", "psychologist");
  const schT = await apiLogin("9000000004", "scholar");
  const psy = (await api("/experts?role=psychologist", { token: tok })).experts.find((e) => e.name.includes("Meera"));
  const sch = (await api("/experts?role=scholar", { token: tok })).experts.find((e) => e.name.includes("Arif"));
  const { id, code } = await api("/cases", {
    token: tok,
    body: {
      screening: SCREEN, ownerIsParty: true, category: "siblings", subType: "sisters", title: "My sister and the wedding", description: "We stopped talking after the wedding and want to fix it.",
      parties: [{ name: owner, relation: "Self", phone: "0000000000", religion: "islam" }, { name: other, relation: "Sister", phone: rnd(), religion: "islam" }],
      wantsScholar: true, psychologistId: psy.id, scholarIds: [sch.id], shareRecordings: false, acceptTerms: true,
    },
  });
  for (const t of [psyT, schT]) await api(`/cases/${id}/respond`, { token: t, body: { accept: true } });
  internal(`/internal/cases/${id}/clock`, { deadlineAt: new Date(Date.now() - 60_000).toISOString() });
  internal("/internal/deadlines/run");
  return { ph, tok, id, code };
}

try {
  const a = await stalledCase("Sana Shaikh", "Rukhsar Shaikh");
  const b = await stalledCase("Zoya Khan", "Mehreen Khan");
  step("two cases reached day 30 with sittings still waiting on the family");

  // ---- the family sees a calm paused banner
  const fam = await (await ctx()).newPage();
  await uiLogin(fam, a.ph);
  await fam.goto(`/app/cases/${a.id}`);
  await fam.getByTestId("stalled-banner").waitFor();
  await shot(fam, "family-paused");
  step("family sees 'Your 30 days are over, and a few sittings are still waiting'");

  // ---- our team: follow-up queue
  const adm = await (await ctx()).newPage();
  await adm.goto("/admin/login");
  await adm.locator("#u").fill(process.env.ADMIN_USERNAME);
  await adm.getByTestId("admin-pass").fill(process.env.ADMIN_PASSWORD);
  await adm.getByTestId("admin-pass").press("Enter");
  await adm.waitForURL("**/admin");
  await adm.getByTestId("tab-followups").click();
  const rowA = adm.getByTestId("followup-row").filter({ hasText: a.code });
  await rowA.waitFor();
  if (!(await rowA.getByTestId("followup-autoclose").innerText()).includes("Closes without refund")) throw new Error("no auto-close countdown");
  await shot(adm, "admin-followups");
  await rowA.getByTestId("followup-note").fill("Rang twice, no answer.");
  await rowA.getByTestId("followup-noanswer").click();
  await rowA.getByText("Rang twice, no answer.").waitFor();
  await rowA.getByTestId("followup-note").fill("Spoke to Sana: exams this month, both sisters want to continue.");
  await rowA.getByTestId("followup-reached").click();
  await rowA.getByText("Family reached · your call").waitFor();
  await shot(adm, "admin-calls-logged");
  step("calls logged; reaching the family turns off the automatic close");
  await rowA.getByTestId("followup-extend").click();
  await rowA.waitFor({ state: "detached" });
  step("15 more days given");

  await fam.reload();
  await fam.getByTestId("days-left").waitFor();
  if (!(await fam.getByTestId("days-left").innerText()).includes("extended")) throw new Error("family doesn't see the extension");
  await shot(fam, "family-extended");
  step("family is back in progress with 15 days (extended)");

  // ---- the second family never picks up: close without refund
  const rowB = adm.getByTestId("followup-row").filter({ hasText: b.code });
  await rowB.getByTestId("followup-noanswer").click();
  await rowB.getByTestId("followup-close-forfeit").click();
  await shot(adm, "admin-close-without-refund");
  await adm.getByTestId("followup-close-confirm").click();
  await rowB.waitFor({ state: "detached" });
  const famB = await (await ctx()).newPage();
  await uiLogin(famB, b.ph);
  await famB.goto(`/app/cases/${b.id}`);
  await famB.getByTestId("closed-banner").waitFor();
  const txt = await famB.getByTestId("closed-banner").innerText();
  if (!txt.includes("Time ran out") || !txt.includes("weren't refunded")) throw new Error(`closed banner wrong: ${txt}`);
  await shot(famB, "family-closed-no-refund");
  step("second case closed without refund; the family sees why");

  console.log("UI STALL FLOW PASSED");
  await browser.close();
} catch (err) {
  console.error("UI STALL FLOW FAILED:", err.message);
  await browser.close();
  process.exit(1);
}
