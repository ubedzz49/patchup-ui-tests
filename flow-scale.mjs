// v5 UI flow: an expert sets weekly hours, a family registers a case for four people, the
// family picks a suggested time when the whole panel is free, a real recorded one-on-one (Piper
// voices as fake microphones) becomes an AI transcript and summary in the panel notes, and the
// admin reads the analytics. Screenshots land in ./shots-scale.
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PW_MODULE ?? "playwright");

const BASE = process.env.BASE ?? "http://localhost:8089";
const SHOTS = new URL("./shots-scale/", import.meta.url).pathname;
const VOICES = new URL("./voices/", import.meta.url).pathname;
fs.mkdirSync(SHOTS, { recursive: true });
if (!fs.existsSync(`${VOICES}sana.wav`)) execFileSync(`${VOICES}make.sh`, { stdio: "inherit" });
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
function internal(container, port, path, body = {}) {
  const js = `fetch("http://127.0.0.1:${port}${path}",{method:"POST",headers:{"content-type":"application/json","x-internal-token":process.env.INTERNAL_SERVICE_TOKEN},body:${JSON.stringify(JSON.stringify(body))}}).then(async r=>{if(!r.ok){console.error(r.status,await r.text());process.exit(1)}console.log(await r.text())})`;
  return execFileSync("docker", ["exec", container, "node", "-e", js], { encoding: "utf8" });
}

// one browser per speaker, each with its own voice as the microphone
const media = (wav) => ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--autoplay-policy=no-user-gesture-required", ...(wav ? [`--use-file-for-fake-audio-capture=${VOICES}${wav}`] : [])];
const famBrowser = await chromium.launch({ headless: process.env.HEADED !== "1", args: media("sana.wav") });
const schBrowser = await chromium.launch({ headless: process.env.HEADED !== "1", args: media("scholar.wav") });
const ctxOf = (b) => b.newContext({ viewport: { width: 1360, height: 860 }, timezoneId: "Asia/Kolkata", permissions: ["camera", "microphone"], baseURL: BASE });
async function uiLogin(page, phone, role) {
  await page.goto("/login");
  await page.getByTestId("phone").fill(phone);
  await page.getByTestId("send-code").click();
  await page.waitForFunction(() => document.querySelector('[data-testid="code"]')?.value.length === 6);
  if (role) {
    const b = page.getByTestId(`role-${role}`);
    if (await b.count()) await b.click();
  }
  await page.getByTestId("verify").click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
}

try {
  // ---- 1. the scholar sets weekly hours and a day away
  const sch = await (await ctxOf(schBrowser)).newPage();
  sch.on("pageerror", (e) => console.log("  [scholar page error]", e.message));
  await uiLogin(sch, "9000000004", "scholar");
  await sch.goto("/expert/profile");
  await sch.getByTestId("availability").waitFor();
  // saved hours load into the form first, so the preset isn't overwritten by them
  await sch.waitForLoadState("networkidle");
  await sch.getByTestId("preset-weekday").click();
  await sch.getByTestId("add-6").click();
  // a clean slate for days away (an earlier run may have saved one)
  while (await sch.getByTestId("away-day").count()) await sch.getByTestId("away-day").first().getByRole("button", { name: "Remove" }).click();
  const away = new Date(Date.now() + 330 * 60_000 + 3 * 86_400_000).toISOString().slice(0, 10);
  await sch.getByTestId("away-input").fill(away);
  await sch.getByTestId("away-add").click();
  await sch.getByTestId("away-day").first().waitFor();
  await sch.getByTestId("availability").scrollIntoViewIfNeeded();
  await shot(sch, "expert-hours");
  await sch.getByTestId("save-hours").click();
  await sch.getByText("Hours saved").waitFor();
  const hours = await api("/experts/me/availability", { token: await apiLogin("9000000004", "scholar") });
  if (!hours.isSet || !hours.away.includes(away) || hours.weekly["6"]?.length !== 1) throw new Error(`hours not saved: ${JSON.stringify(hours)}`);
  step("scholar saved weekday evenings, a Saturday block and a day away");

  // ---- 2. a family registers one case for four siblings
  const famPhone = rnd();
  const famT = await apiLogin(famPhone);
  await api("/users/me", { method: "PATCH", token: famT, body: { name: "Sana Qureshi", religion: "islam", language: "ur" } });
  const fam = await (await ctxOf(famBrowser)).newPage();
  fam.on("pageerror", (e) => console.log("  [family page error]", e.message));
  await uiLogin(fam, famPhone);
  await fam.waitForURL("**/app");
  await fam.getByTestId("new-case").first().click();
  for (const k of ["physicalHarm", "threatsOrFear", "dowryOrAbuse", "selfHarm", "courtOrPolice"]) await fam.getByTestId(`screen-${k}-no`).click();
  await fam.getByTestId("wizard-next").click();
  await fam.getByTestId("cat-property").click();
  await fam.getByTestId("sub-ancestral_house").click();
  await fam.getByTestId("case-title").fill("Abbu's house in Lucknow, and the four of us");
  await fam.getByTestId("case-desc").fill("Since Abbu passed, the four of us can't agree whether to sell the house or keep it. Rashid feels I decided everything while Ammi was ill. Eid went by in silence.");
  await fam.getByTestId("wizard-next").click();
  await fam.getByTestId("party-0-relation").fill("Eldest sister");
  const sibs = [["Rashid Qureshi", "Brother", "hi"], ["Ayesha Qureshi", "Sister", "ur"], ["Farhan Qureshi", "Youngest brother", "ta"]];
  for (const [i, [name, rel]] of sibs.entries()) {
    const k = i + 1;
    if (k >= 2) await fam.getByTestId("add-person").click();
    await fam.getByTestId(`party-${k}-name`).fill(name);
    await fam.getByTestId(`party-${k}-relation`).fill(rel);
    await fam.getByTestId(`party-${k}-phone`).fill(rnd());
    await fam.getByTestId(`party-${k}-religion`).selectOption("islam");
  }
  await fam.getByTestId("party-3-more-lang").selectOption("ta");
  await fam.getByTestId("group-note").waitFor();
  const note = await fam.getByTestId("group-note").innerText();
  if (!/90 minutes/.test(note)) throw new Error(`group note: ${note}`);
  if (await fam.getByTestId("add-person").count()) throw new Error("add-person still shown at four people");
  await fam.getByTestId("party-3").scrollIntoViewIfNeeded();
  await shot(fam, "wizard-four-people");
  await fam.getByTestId("wizard-next").click();
  await fam.getByTestId("expert-card").filter({ hasText: "Dr. Meera Kapoor" }).getByTestId("choose-expert").click();
  const ws = fam.getByTestId("wants-scholar");
  if ((await ws.getAttribute("aria-checked")) !== "true" && !(await ws.isChecked().catch(() => false))) await ws.click();
  await fam.getByTestId("expert-card").filter({ hasText: "Maulana Arif Qasmi" }).getByTestId("choose-expert").click();
  await fam.getByTestId("wizard-next").click();
  await fam.getByTestId("agree").click();
  await fam.getByTestId("wizard-submit").click();
  await fam.waitForURL(/\/app\/cases\/[0-9a-f-]{36}$/);
  const caseId = fam.url().split("/").pop();
  for (const [ph, role] of [["9000000001", "psychologist"], ["9000000004", "scholar"]]) await api(`/cases/${caseId}/respond`, { token: await apiLogin(ph, role), body: { accept: true } });
  let c = (await api(`/cases/${caseId}`, { token: famT })).case;
  if (c.displayName !== "Sana, Rashid, Ayesha & Farhan: Mending What Matters") throw new Error(`name: ${c.displayName}`);
  if (c.sittings.filter((s) => s.kind === "one_on_one").length !== 8 || c.sittings.find((s) => s.kind === "joint").minutes !== 90) throw new Error("group plan is wrong");
  await fam.reload();
  await fam.getByTestId("propose-times").first().waitFor();
  await shot(fam, "group-case-plan", { fullPage: true });
  step(`four-person case ${c.code}: 8 one-on-ones, 8 check-ins, 90-minute family sittings`);

  // ---- 3. suggested times for the first family sitting (the scholar's hours shape them)
  const joint = c.sittings.find((s) => s.kind === "joint");
  const row = fam.getByTestId(`sitting-${joint.seq}`);
  await row.scrollIntoViewIfNeeded();
  await row.getByTestId("propose-times").click();
  await fam.getByTestId("suggestions").waitFor();
  const unsetText = await fam.getByTestId("suggestions").innerText();
  if (/Maulana/.test(unsetText)) throw new Error("scholar listed as not having hours");
  await fam.getByTestId("suggestion").nth(0).click();
  await fam.getByTestId("suggestion").nth(1).click();
  await shot(fam, "suggested-times");
  await fam.getByTestId("send-times").click();
  await fam.getByText("Times sent to your panel").waitFor();
  c = (await api(`/cases/${caseId}`, { token: famT })).case;
  const opts = c.sittings.find((s) => s.id === joint.id).options;
  for (const o of opts) {
    const d = new Date(new Date(o.startsAt).getTime() + 330 * 60_000);
    const min = d.getUTCHours() * 60 + d.getUTCMinutes();
    const day = d.getUTCDay();
    // scholar: Mon-Sat 18:00-21:00; psychologist has no hours set, so the default 10:00-20:00
    const ok = day >= 1 && day <= 6 && min >= 1080 && min + 90 <= 1200;
    if (!ok || d.toISOString().slice(0, 10) === away) throw new Error(`suggested time outside the scholar's hours: ${o.startsAt}`);
  }
  if (opts.length !== 2) throw new Error(`expected 2 options, got ${opts.length}`);
  step("family sent two suggested times, both inside the scholar's hours");

  // ---- 4. a real recorded one-on-one: Sana and the scholar talk, the AI writes it up
  const sana = c.parties.find((p) => p.isOwner);
  const one = c.sittings.find((s) => s.kind === "one_on_one" && s.partyIds.includes(sana.id) && s.expertIds.includes(c.experts.find((e) => e.kind === "scholar").id));
  const schT = await apiLogin("9000000004", "scholar");
  await api(`/cases/${caseId}/sittings/${one.id}/options`, { token: famT, body: { times: [new Date(Date.now() + 3 * 60_000).toISOString()] } });
  const opt = (await api(`/cases/${caseId}`, { token: famT })).case.sittings.find((x) => x.id === one.id).options[0];
  await api(`/cases/${caseId}/sittings/${one.id}/picks`, { token: schT, body: { optionIds: [opt.id] } });
  await api(`/cases/${caseId}/sittings/${one.id}/confirm`, { token: famT, body: { optionId: opt.id } });
  const co = await api("/payments/checkout", { token: famT, body: { sittingId: one.id } });
  if (!co.free) await api(`/payments/${co.payment.id}/confirm`, { token: famT, body: { method: "upi" } });
  await fam.reload();
  const oneRow = fam.getByTestId(`sitting-${one.seq}`);
  await oneRow.getByTestId("join-sitting").click();
  await fam.getByTestId("call-room").waitFor();
  await sch.goto(`/expert/cases/${caseId}`);
  await sch.getByTestId(`sitting-${one.seq}`).getByTestId("join-sitting").click();
  await sch.getByTestId("call-room").waitFor();
  step("Sana and the scholar are talking (recorded, one audio file each)");
  await sch.waitForTimeout(42_000);
  await shot(sch, "recorded-sitting");
  await sch.getByTestId("end-sitting").click();
  await sch.getByTestId("call-room").waitFor({ state: "detached", timeout: 20_000 });
  await fam.getByTestId("call-room").waitFor({ state: "detached", timeout: 30_000 }).catch(async () => fam.getByTestId("leave-call").click());
  // egress needs a moment to close the files before they can be read
  await sch.waitForTimeout(12_000);
  let ran = "";
  for (let i = 0; i < 6 && !/"done"|"empty"/.test(ran); i++) {
    ran = internal("patchup-meeting-service-1", 4003, "/internal/ai-notes/run", { sittingId: one.id });
    if (!/"done"|"empty"/.test(ran)) await sch.waitForTimeout(10_000);
  }
  if (!/"done"/.test(ran)) throw new Error(`ai notes did not finish: ${ran}`);
  const ai = (await api(`/cases/${caseId}/ai-notes`, { token: schT })).notes.find((x) => x.sittingId === one.id);
  if (!/Sana Qureshi:.*brother/i.test(ai.transcript) || !/Maulana Arif Qasmi \(scholar\):/.test(ai.transcript)) throw new Error(`transcript: ${ai.transcript}`);
  if (!/What was said/i.test(ai.summary)) throw new Error(`summary: ${ai.summary}`);
  step(`AI notes done with ${ai.model}`);
  console.log(ai.transcript.split("\n").slice(0, 4).map((l) => `    ${l}`).join("\n"));

  await sch.reload();
  await sch.getByTestId("ai-draft").waitFor();
  await sch.getByTestId("ai-transcript-toggle").click();
  await sch.getByTestId("ai-transcript").waitFor();
  await sch.getByTestId("ai-draft").scrollIntoViewIfNeeded();
  await shot(sch, "ai-summary");
  await sch.getByTestId("ai-copy").click();
  const body = await sch.getByTestId("note-body").inputValue();
  if (!/What was said/i.test(body)) throw new Error("copy into note failed");
  await sch.getByTestId("note-body").fill(body + "\n\nMy note: Sana carried the decisions out of fear. Begin the Listening sitting with Rashid's side of those weeks.");
  await sch.getByTestId("note-save").click();
  await sch.getByTestId("panel-note").first().waitFor();
  step("scholar started a panel note from the AI summary");
  // the family never sees the AI notes
  const famCase = await fam.content();
  if (/AI summary/.test(famCase)) throw new Error("family can see AI summary");

  // ---- 5. admin analytics
  const adm = await (await ctxOf(schBrowser)).newPage();
  await adm.goto("/admin/login");
  await adm.locator("#u").fill(process.env.ADMIN_USERNAME);
  await adm.getByTestId("admin-pass").fill(process.env.ADMIN_PASSWORD);
  await adm.getByTestId("admin-pass").press("Enter");
  await adm.waitForURL("**/admin");
  await adm.getByTestId("tab-analytics").click();
  await adm.getByTestId("analytics").waitFor();
  await adm.getByTestId("category-row").first().waitFor();
  const groups = Number((await adm.getByTestId("stat-groups").innerText()).match(/\d+/)[0]);
  if (groups < 1) throw new Error("group cases not counted");
  await shot(adm, "admin-analytics", { fullPage: true });
  step(`admin analytics: ${groups} group cases, funnel, drop-off, by dispute, money by month`);

  console.log("SCALE UI FLOW PASSED");
} catch (e) {
  console.error("FAILED:", e.message);
  process.exitCode = 1;
} finally {
  await famBrowser.close();
  await schBrowser.close();
}
