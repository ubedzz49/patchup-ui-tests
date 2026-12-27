// v3 UI flow: panel notes, the board, the understanding note (shared, acknowledged, PDF), the
// trusted mediator's page, moving a paid sitting, and a testimonial that reaches the homepage and
// the admin. Setup and "the sitting happened" go through the API and internal hooks; everything
// the people do is clicked in real Chromium. Screenshots land in ./shots-panel.
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PW_MODULE ?? "playwright");

const BASE = process.env.BASE ?? "http://localhost:8089";
const SHOTS = new URL("./shots-panel/", import.meta.url).pathname;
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
function internal(path, body = {}) {
  const js = `fetch("http://127.0.0.1:4001${path}",{method:"POST",headers:{"content-type":"application/json","x-internal-token":process.env.INTERNAL_SERVICE_TOKEN},body:${JSON.stringify(JSON.stringify(body))}}).then(async r=>{if(!r.ok){console.error(r.status,await r.text());process.exit(1)}console.log(await r.text())})`;
  return execFileSync("docker", ["exec", "patchup-case-service-1", "node", "-e", js], { encoding: "utf8" });
}
const sms = async (phone) => (await api(`/public/dev-sms?phone=${phone}`)).items;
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

try {
  // ---- setup: Sana's case about her brother Rashid, with Chacha Rafiq as mediator
  const famPhone = rnd(), otherPhone = rnd(), medPhone = rnd();
  const fam = await apiLogin(famPhone);
  await api("/users/me", { method: "PATCH", token: fam, body: { name: "Sana Qureshi", religion: "islam", language: "en" } });
  const psyT = await apiLogin("9000000001", "psychologist");
  const schT = await apiLogin("9000000004", "scholar");
  const psy = (await api("/experts?role=psychologist", { token: fam })).experts.find((e) => e.name === "Dr. Meera Kapoor");
  const sch = (await api("/experts?role=scholar&religion=islam", { token: fam })).experts.find((e) => e.name === "Maulana Arif Qasmi");
  const { id: caseId } = await api("/cases", { token: fam, body: {
    screening: SCREEN, ownerIsParty: true, category: "siblings", subType: "brother_sister", title: "Rashid and me, after Ammi's illness",
    description: "When Ammi fell ill, Rashid felt I took every decision without him. We said things we regret. I want my brother back.",
    parties: [{ name: "Sana Qureshi", relation: "Sister", phone: "0000000000", religion: "islam" }, { name: "Rashid Qureshi", relation: "Brother", phone: otherPhone, religion: "islam" }],
    wantsScholar: true, psychologistId: psy.id, scholarIds: [sch.id], shareRecordings: false, acceptTerms: true, mediator: { name: "Chacha Rafiq", phone: medPhone } } });
  for (const t of [psyT, schT]) await api(`/cases/${caseId}/respond`, { token: t, body: { accept: true } });
  let c = (await api(`/cases/${caseId}`, { token: fam })).case;
  const sana = c.parties.find((p) => p.isOwner), rashid = c.parties.find((p) => !p.isOwner);
  const schedule = async (s, minutesAhead = 3) => {
    await api(`/cases/${caseId}/sittings/${s.id}/options`, { token: fam, body: { times: [new Date(Date.now() + minutesAhead * 60_000).toISOString()] } });
    const opt = (await api(`/cases/${caseId}`, { token: fam })).case.sittings.find((x) => x.id === s.id).options[0];
    for (const [t, id] of [[psyT, psy.id], [schT, sch.id]]) if (s.expertIds.includes(id)) await api(`/cases/${caseId}/sittings/${s.id}/picks`, { token: t, body: { optionIds: [opt.id] } });
    await api(`/cases/${caseId}/sittings/${s.id}/confirm`, { token: fam, body: { optionId: opt.id } });
    if (s.billable) {
      const co = await api("/payments/checkout", { token: fam, body: { sittingId: s.id } });
      if (!co.free) await api(`/payments/${co.payment.id}/confirm`, { token: fam, body: { method: "upi" } });
    }
  };
  const one = c.sittings.find((s) => s.kind === "one_on_one" && s.partyIds.includes(sana.id) && s.expertIds.includes(sch.id));
  const joint = c.sittings.find((s) => s.kind === "joint");
  await schedule(one);
  await schedule(joint);
  internal(`/internal/sittings/${one.id}/complete`, { billableMinutes: 14, expertsPresent: [sch.id], partiesPresent: [sana.id] });
  internal(`/internal/sittings/${joint.id}/complete`, { billableMinutes: 55, expertsPresent: [psy.id, sch.id], partiesPresent: [sana.id, rashid.id] });
  step("setup: case with a mediator; Sana's call with the scholar and the first family sitting are done");

  // ---- the scholar writes a panel note
  const schPage = await (await ctx()).newPage();
  await uiLogin(schPage, "9000000004");
  await schPage.goto(`/expert/cases/${caseId}`);
  await schPage.getByTestId("panel-notes").waitFor();
  await schPage.getByTestId("note-write").first().click();
  await schPage.getByTestId("note-body").fill("Rashid's hurt is about being left out, not about money. Let him speak first next time.");
  await schPage.getByTestId("note-save").click();
  await schPage.getByTestId("panel-note").first().waitFor();
  await schPage.getByTestId("panel-notes").scrollIntoViewIfNeeded();
  await shot(schPage, "scholar-panel-note");
  step("scholar wrote a private panel note");

  // ---- the psychologist reads it, fills the board and shares the understanding note
  const psyPage = await (await ctx()).newPage();
  await uiLogin(psyPage, "9000000001");
  await psyPage.goto(`/expert/cases/${caseId}`);
  await psyPage.getByTestId("panel-note").filter({ hasText: "left out" }).waitFor();
  step("psychologist reads the scholar's note");
  await psyPage.getByTestId("board-body").fill("Big decisions about Ammi's care are made together, on a call with both of us.");
  await psyPage.getByTestId("board-submit").click();
  await psyPage.getByTestId("board-agreed").first().waitFor();
  await psyPage.getByTestId("board-kind-homework").click();
  await psyPage.getByTestId("board-for-Rashid").click();
  await psyPage.getByTestId("board-body").fill("Write Sana a short note about one good memory from childhood.");
  await psyPage.getByTestId("board-submit").click();
  await psyPage.getByTestId("board-step").first().waitFor();
  await psyPage.getByTestId("board").scrollIntoViewIfNeeded();
  await shot(psyPage, "psychologist-board");
  await psyPage.getByTestId("understanding-edit").click();
  await psyPage.getByTestId("understanding-body").fill("Sana and Rashid both love Ammi and want the best care for her.\n\nRashid felt left out of decisions while Ammi was in hospital. Sana didn't mean to shut him out; she was frightened and moved fast.\n\nFrom now on, they will decide big things about Ammi's care together, on a call, and Rashid will visit every Sunday.");
  await psyPage.getByTestId("understanding-save").click();
  await psyPage.getByTestId("understanding-publish").waitFor();
  await psyPage.getByTestId("understanding").scrollIntoViewIfNeeded();
  await shot(psyPage, "understanding-draft");
  await psyPage.getByTestId("understanding-publish").click();
  await psyPage.getByTestId("understanding-acks").waitFor();
  step("psychologist added an agreed point, a small step for Rashid, and shared the understanding note");
  if (!(await sms(otherPhone)).some((m) => m.template === "homework")) throw new Error("Rashid got no SMS for his small step");

  // ---- Sana acknowledges; sees the board and her mediator
  const famPage = await (await ctx()).newPage();
  await uiLogin(famPage, famPhone);
  await famPage.goto(`/app/cases/${caseId}`);
  await famPage.getByTestId("understanding-ack").click();
  await famPage.getByTestId("understanding-acks").filter({ hasText: "Sana acknowledged" }).waitFor();
  await famPage.getByTestId("understanding").scrollIntoViewIfNeeded();
  await shot(famPage, "family-understanding-acknowledged");
  if ((await famPage.getByTestId("mediator-name").innerText()) !== "Chacha Rafiq") throw new Error("mediator card missing");
  await famPage.getByTestId("board").scrollIntoViewIfNeeded();
  await shot(famPage, "family-board-and-mediator");
  step("Sana acknowledged the note; board and mediator card are visible");

  // ---- Rashid, from his SMS: acknowledges and ticks his small step
  const party = await (await ctx()).newPage();
  const link = (await sms(otherPhone)).find((m) => m.template === "understanding").body.match(/\/p\/(\S+)/)[1];
  await party.goto(`/p/${link}`);
  await party.getByTestId("understanding-ack").click();
  await party.getByText("Everyone has acknowledged this").waitFor();
  await party.getByTestId("step-tick").first().click();
  await party.getByText("done 🌱").waitFor();
  await party.getByTestId("understanding").scrollIntoViewIfNeeded();
  await shot(party, "rashid-acknowledged-and-ticked");
  step("Rashid acknowledged from his SMS link and ticked his small step");

  // ---- the PDF view opens
  const [pdf] = await Promise.all([famPage.waitForEvent("popup"), famPage.getByTestId("understanding-pdf").click()]);
  await pdf.waitForLoadState();
  if (!(await pdf.content()).includes("not a legal agreement")) throw new Error("PDF view missing the disclaimer");
  await pdf.screenshot({ path: `${SHOTS}${String(++n).padStart(2, "0")}-understanding-pdf.png` });
  await pdf.close();
  step("the understanding note opens as a printable PDF page");

  // ---- the mediator's page from their SMS
  const med = await (await ctx()).newPage();
  const mlink = (await sms(medPhone)).find((m) => m.template === "mediator_added").body.match(/\/m\/(\S+)/)[1];
  await med.goto(`/m/${mlink}`);
  await med.getByTestId("mediator-hello").waitFor();
  if ((await med.getByTestId("mediator-sitting").count()) !== 6) throw new Error("mediator should see 3 preps + 3 family sittings");
  await shot(med, "mediator-page");
  step("Chacha Rafiq sees his welcome page with the 6 sittings he's invited to");

  // ---- Sana moves a paid sitting
  c = (await api(`/cases/${caseId}`, { token: fam })).case;
  const toMove = c.sittings.find((s) => s.kind === "one_on_one" && s.partyIds.includes(sana.id) && s.expertIds.includes(psy.id));
  await schedule(toMove);
  internal(`/internal/sittings/${toMove.id}/time`, { scheduledAt: new Date(Date.now() + 10 * 3600_000).toISOString() });
  await famPage.reload();
  await famPage.getByTestId(`sitting-${toMove.seq}`).getByTestId("reschedule").click();
  await famPage.getByRole("dialog").waitFor();
  await shot(famPage, "move-sitting-dialog");
  await famPage.getByTestId("send-times").click();
  await famPage.getByTestId(`sitting-${toMove.seq}`).getByText("Being moved · already paid").waitFor();
  await famPage.getByTestId(`sitting-${toMove.seq}`).scrollIntoViewIfNeeded();
  await shot(famPage, "sitting-being-moved");
  step("Sana moved a paid sitting; it shows 'already paid'");

  // ---- close, rate with a testimonial, see it on the homepage and in admin
  await api(`/cases/${caseId}/close`, { token: fam, body: { outcome: "resolved", note: "Thank you, both of you." } });
  await famPage.reload();
  const card = famPage.getByTestId("rate-card").filter({ hasText: "Dr. Meera Kapoor" });
  await card.getByTestId("star-5").click();
  const words = `Dr. Meera made my brother and me feel heard, gently, without taking sides. (${caseId.slice(0, 4)})`;
  await card.getByTestId("rate-testimonial").fill(words);
  await card.scrollIntoViewIfNeeded();
  await shot(famPage, "rating-with-testimonial");
  await card.getByTestId("rate-submit").click();
  await card.getByText("Rated. Thank you.").waitFor();
  const home = await (await ctx()).newPage();
  await home.goto("/#words");
  await home.getByTestId("testimonial").filter({ hasText: words }).waitFor();
  await home.locator("#words").scrollIntoViewIfNeeded();
  await shot(home, "homepage-testimonials");
  const adm = await (await ctx()).newPage();
  await adm.goto("/admin/login");
  await adm.locator("#u").fill(process.env.ADMIN_USERNAME);
  await adm.getByTestId("admin-pass").fill(process.env.ADMIN_PASSWORD);
  await adm.getByTestId("admin-pass").press("Enter");
  await adm.waitForURL("**/admin");
  await adm.getByTestId("tab-testimonials").click();
  await adm.getByTestId("testimonial-row").filter({ hasText: words }).waitFor();
  await shot(adm, "admin-testimonials");
  step("testimonial is on the homepage (no names) and in the admin's Testimonials tab");

  console.log("UI PANEL FLOW PASSED");
  await browser.close();
} catch (err) {
  console.error("UI PANEL FLOW FAILED:", err.message);
  let i = 0;
  for (const c of browser.contexts()) for (const p of c.pages()) await p.screenshot({ path: `${SHOTS}fail-${i++}.png` }).catch(() => {});
  await browser.close();
  process.exit(1);
}
