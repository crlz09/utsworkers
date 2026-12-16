// Synthetic browser/API verification. Run against a dev server configured with
// VITE_SUPABASE_URL=https://concept-preview.invalid and a synthetic anon key.
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import Papa from "papaparse";
import JSZip from "jszip";
import { GUSTO_HEADERS } from "../src/lib/conceptImport.js";
const { chromium } = await import(
  process.env.UTS_PLAYWRIGHT_MODULE || "playwright"
);
const base = process.env.CONCEPT_TEST_URL || "http://127.0.0.1:4179";
const out = process.env.CONCEPT_TEST_OUTPUT || "/tmp/uts-concept-ui";
const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const admin = {
  id: uuid(1),
  email: "admin@example.test",
  app_metadata: {},
  user_metadata: {},
  aud: "authenticated",
};
const worker = { id: uuid(2), name: "Example Worker" };
const drafts = new Map(),
  events = [],
  errors = [],
  writes = [];
let delayNextDraftSave = false,
  releaseDraftSave,
  draftSaveStarted;
const browser = await chromium.launch({
  headless: true,
  ...(process.env.UTS_CHROME_PATH
    ? { executablePath: process.env.UTS_CHROME_PATH }
    : {}),
});
const ctx = await browser.newContext({
  viewport: { width: 1194, height: 834 },
  acceptDownloads: true,
});
await ctx.addInitScript(
  ({ user }) => {
    const token = btoa(
      JSON.stringify({
        sub: user.id,
        role: "authenticated",
        aud: "authenticated",
        exp: Math.floor(Date.now() / 1000) + 3600,
      }),
    );
    localStorage.setItem(
      "sb-concept-preview-auth-token",
      JSON.stringify({
        access_token: `e30.${token}.mock`,
        refresh_token: "mock",
        expires_at: Math.floor(Date.now() / 1000) + 3600,
        expires_in: 3600,
        token_type: "bearer",
        user,
      }),
    );
  },
  { user: admin },
);
await ctx.route("https://concept-preview.invalid/**", async (route) => {
  const req = route.request(),
    url = new URL(req.url()),
    table = url.pathname.split("/").at(-1);
  const send = (value) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(value),
    });
  if (url.pathname.includes("/auth/v1/user")) return send(admin);
  if (table === "concept_can_access") return send(true);
  if (table === "admin_permissions")
    return send({
      can_edit_workers: true,
      can_delete_workers: true,
      can_access_payroll: true,
    });
  if (table === "client_users") return send(null);
  if (table === "workers") return send([worker]);
  if (table === "cts_job_candidates") {
    if (url.searchParams.get("select") === "worker_id,candidate_status") {
      assert.equal(url.searchParams.get("candidate_status"), "in.(placed,sourced,on_hold)");
    } else assert.ok(req.url().includes("cts_job_id"));
    return send([
      {
        worker_id: worker.id,
        candidate_status: "placed",
        cts_job_id: uuid(5),
        payment_type: "1099",
        rate_snapshot: 37.25,
        per_diem_snapshot: "NO",
      },
    ]);
  }
  if (table === "concept_aliases" || table === "concept_defaults")
    return send([]);
  if (table === "concept_audit") return send(events);
  if (table === "concept_payrolls") {
    if (req.method() === "POST" || req.method() === "PATCH") {
      const data = req.postDataJSON(),
        id = data.id || url.searchParams.get("id")?.replace(/^eq\./, ""),
        old = drafts.get(id);
      if (old) {
        assert.equal(url.searchParams.get("version"), `eq.${old.version}`);
        if (old.status !== "Draft") assert.deepEqual(data.payload, old.payload);
      }
      if (delayNextDraftSave && data.payload && data.status === "Draft") {
        delayNextDraftSave = false;
        draftSaveStarted();
        await new Promise((resolve) => {
          releaseDraftSave = resolve;
        });
      }
      const saved = {
        ...old,
        ...data,
        id,
        version: (old?.version || 0) + 1,
        updated_at: new Date().toISOString(),
      };
      drafts.set(id, saved);
      writes.push(saved.status);
      events.unshift({
        id: uuid(100 + events.length),
        created_at: saved.updated_at,
        actor: admin.id,
        action: `payroll:${saved.status}`,
        old_value: old,
        new_value: saved,
        reason: data.change_reason,
      });
      return send(req.method() === "POST" ? saved : [saved]);
    }
    const id = url.searchParams.get("id")?.replace(/^eq\./, "");
    if (id) return send(drafts.get(id));
    return send(
      [...drafts.values()].filter(
        (d) =>
          url.searchParams.get("status") !== "neq.Cancelled" ||
          d.status !== "Cancelled",
      ),
    );
  }
  if (req.method() !== "GET" && !url.pathname.includes("/rpc/"))
    throw new Error(`Unexpected write outside Concept: ${table}`);
  return send([]);
});
const page = await ctx.newPage();
page.on("pageerror", (e) => errors.push(e.message));
await page.emulateMedia({ reducedMotion: "reduce" });
try {
  await page.goto(`${base}/concept`);
  await page
    .getByRole("heading", { name: "Concept Payroll Management Center" })
    .waitFor();
  const navigation = await page
    .locator(".uts-ops-nav button")
    .allTextContents();
  assert.equal(
    navigation[navigation.indexOf("Activity") + 1],
    "Concept",
    "Concept appears immediately below Activity",
  );
  await page
    .getByRole("button", { name: "Create New Payroll", exact: true })
    .click();
  await page.getByText("Import the original CTS report").waitFor();
  const rows = [
    ["EMPLOYEE NAME", "CONTRACTOR"],
    ["UTS 11/29/2026", null, "HOURS", "OT HOURS", null, "RATE"],
    [
      "Example Worker",
      "Example Project",
      40,
      2,
      null,
      42.25,
      55.875,
      null,
      1690,
      111.75,
      0,
      10,
    ],
    [
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      "TOTAL DUE WK ENDING 11/29/2026",
      1811.75,
    ],
  ];
  const zip = new JSZip();
  const escape = (v) =>
    String(v)
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;");
  zip.file(
    "[Content_Types].xml",
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
  );
  zip.file(
    "_rels/.rels",
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
  );
  zip.file(
    "xl/workbook.xml",
    '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="CTS" sheetId="1" r:id="rId1"/></sheets></workbook>',
  );
  zip.file(
    "xl/_rels/workbook.xml.rels",
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
  );
  zip.file(
    "xl/worksheets/sheet1.xml",
    `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rows.map((r, i) => `<row r="${i + 1}">${r.map((v, j) => (v == null ? "" : `<c r="${String.fromCharCode(65 + j)}${i + 1}"${typeof v === "number" ? "" : ' t="inlineStr"'}>${typeof v === "number" ? `<v>${v}</v>` : `<is><t>${escape(v)}</t></is>`}</c>`)).join("")}</row>`).join("")}</sheetData></worksheet>`,
  );
  await page
    .locator("input[type=file]")
    .nth(0)
    .setInputFiles({
      name: "synthetic-cts.xlsx",
      mimeType:
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      buffer: await zip.generateAsync({ type: "nodebuffer" }),
    });
  await page
    .getByRole("button", { name: "Example Worker", exact: true })
    .first()
    .waitFor();
  const template = Papa.unparse([
    GUSTO_HEADERS,
    [
      "Worker",
      "Example",
      "",
      "EXAMPLE-01",
      "SYNTHETIC-TAX-ONLY",
      "",
      "",
      "",
      "",
      "",
      "",
      "",
      "",
      "",
    ],
  ]);
  await page
    .locator("input[type=file]")
    .nth(1)
    .setInputFiles({
      name: "synthetic-gusto.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(template),
    });
  await page.getByText("Gusto template loaded in memory.").waitFor();
  await page
    .getByRole("button", { name: "Example Worker", exact: true })
    .first()
    .click();
  const dialog = page.getByRole("dialog");
  await dialog.waitFor();
  await dialog.getByLabel("Pay OT Multiplier", { exact: true }).fill("1.5");
  await dialog.getByLabel("Pay Rate", { exact: true }).fill("38");
  await dialog.getByText("$1,634.00", { exact: true }).waitFor();
  await dialog.getByLabel("Pay Rate", { exact: true }).fill("37.25");
  await dialog.getByLabel("I verified bill rates", { exact: false }).check();
  await dialog.getByLabel("I verified payment rules", { exact: false }).check();
  await page.keyboard.press("Escape");
  await page
    .getByRole("button", { name: "Mark Reviewed", exact: true })
    .click();
  await page
    .locator(".concept-header .concept-pill")
    .filter({ hasText: "Reviewed" })
    .waitFor();
  await page
    .getByRole("button", { name: "Approve Payroll", exact: true })
    .click();
  await page
    .locator(".concept-header .concept-pill")
    .filter({ hasText: "Approved" })
    .waitFor();
  assert.equal(
    await page
      .getByLabel("Example Worker payRate", { exact: true })
      .isDisabled(),
    true,
  );
  const downloadPromise = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "Export to Gusto", exact: true })
    .click();
  const download = await downloadPromise;
  const csv = await fs.readFile(await download.path(), "utf8");
  assert.ok(csv.includes("SYNTHETIC-TAX-ONLY"));
  assert.ok(csv.includes("111.75"));
  assert.ok(csv.includes("EXAMPLE-01"));
  assert.equal(drafts.values().next().value.status, "Exported");
  assert.ok(!writes.includes("Paid"));
  const invoicePromise = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "Generate CTS Invoice", exact: true })
    .click();
  const invoice = await invoicePromise;
  assert.ok(
    (await fs.readFile(await invoice.path(), "utf8")).includes("1811.75"),
  );
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await page
    .getByText("Workspace cleared. Saved payrolls remain in Payroll History.")
    .waitFor();
  assert.equal(drafts.values().next().value.status, "Exported");
  await page.locator(".concept-history button").first().click();
  await page
    .locator(".concept-header .concept-pill")
    .filter({ hasText: "Exported" })
    .waitFor();
  const storage = await page.evaluate(() =>
    JSON.stringify({ local: localStorage, session: sessionStorage }),
  );
  assert.ok(!storage.includes("SYNTHETIC-TAX-ONLY"));
  assert.ok(
    !JSON.stringify([...drafts.values()]).includes("SYNTHETIC-TAX-ONLY"),
  );
  await fs.mkdir(out, { recursive: true });
  for (const [name, width, height] of [
    ["ipad-landscape", 1194, 834],
    ["ipad-portrait", 834, 1194],
    ["iphone", 390, 844],
  ]) {
    await page.setViewportSize({ width, height });
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForFunction(
      () =>
        parseFloat(getComputedStyle(document.body).paddingLeft) ===
        (innerWidth <= 820 ? 0 : 244),
    );
    await page.screenshot({ path: `${out}/${name}.png`, fullPage: true });
    const overflow = await page.evaluate(() => ({
      width: innerWidth,
      scroll: document.documentElement.scrollWidth,
      elements: [...document.querySelectorAll(".concept-page *")]
        .filter(
          (e) =>
            e.getBoundingClientRect().right > innerWidth + 1 &&
            !e.closest(".concept-table-scroll"),
        )
        .map((e) => [
          e.tagName,
          e.className,
          e.getBoundingClientRect().right,
          e.textContent.slice(0, 60),
        ]),
    }));
    assert.ok(
      overflow.scroll <= overflow.width + 1,
      `${name}: no page overflow ${JSON.stringify(overflow)}`,
    );
  }
  let acceptCancellation = true;
  page.on("dialog", (d) =>
    d.type() === "prompt"
      ? d.accept("Synthetic correction review")
      : acceptCancellation
        ? d.accept()
        : d.dismiss(),
  );
  await page
    .getByRole("button", { name: "Reopen for Revision", exact: true })
    .click();
  await page
    .locator(".concept-header .concept-pill")
    .filter({ hasText: "Draft" })
    .waitFor();
  await page.getByLabel("Example Worker payRate", { exact: true }).fill("39");
  await page.getByText("Saved", { exact: true }).waitFor();
  await page.reload();
  await page
    .getByRole("heading", { name: "Payroll History", exact: true })
    .waitFor();
  await page.locator(".concept-history button").first().click();
  await page.getByLabel("Example Worker payRate", { exact: true }).waitFor();
  assert.equal(
    await page
      .getByLabel("Example Worker payRate", { exact: true })
      .inputValue(),
    "39",
  );
  assert.equal(
    await page
      .getByRole("button", { name: "Mark Reviewed", exact: true })
      .isDisabled(),
    true,
  );
  acceptCancellation = false;
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await page.getByLabel("Example Worker payRate", { exact: true }).waitFor();
  assert.equal(drafts.values().next().value.status, "Draft");
  acceptCancellation = true;
  await page.getByLabel("Example Worker payRate", { exact: true }).fill("41");
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await page.getByText("Draft discarded. Workspace cleared.").waitFor();
  await new Promise((resolve) => setTimeout(resolve, 1000));
  assert.equal(drafts.values().next().value.status, "Cancelled");
  assert.equal(
    drafts.values().next().value.payload.rows[0].payRate,
    "39",
    "Pending edits were not saved by Cancel",
  );
  assert.equal(await page.locator(".concept-history button").count(), 0);
  await page.reload();
  await page
    .getByRole("heading", { name: "Payroll History", exact: true })
    .waitFor();
  assert.equal(
    await page.locator(".concept-history button").count(),
    0,
    "Cancelled drafts remain hidden after reload",
  );
  await page
    .getByRole("button", { name: "Create New Payroll", exact: true })
    .click();
  await page.getByText("Import the original CTS report").waitFor();
  assert.equal(drafts.size, 2, "Same week can be started again after discard");
  delayNextDraftSave = true;
  const savingStarted = new Promise((resolve) => {
    draftSaveStarted = resolve;
  });
  await page
    .locator("input[type=file]")
    .nth(0)
    .setInputFiles({
      name: "synthetic-cts.xlsx",
      mimeType:
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      buffer: await zip.generateAsync({ type: "nodebuffer" }),
    });
  await savingStarted;
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  releaseDraftSave();
  await page.getByText("Draft discarded. Workspace cleared.").waitFor();
  await new Promise((resolve) => setTimeout(resolve, 1000));
  assert.ok(
    [...drafts.values()].every((d) => d.status === "Cancelled"),
    "An in-flight autosave cannot revive a cancelled draft",
  );
  assert.equal(writes.at(-1), "Cancelled");
  assert.equal(await page.locator(".concept-history button").count(), 0);
  assert.deepEqual(errors, []);
  console.log(
    JSON.stringify(
      {
        responsive: ["1194×834", "834×1194", "390×844"],
        writes,
        api: "mocked with synthetic data",
        errors,
      },
      null,
      2,
    ),
  );
} catch (error) {
  console.error(await page.locator('[role="alert"]').allTextContents(), errors);
  throw error;
} finally {
  await browser.close();
}
