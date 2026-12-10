// Real hosted-browser verification. Credentials stay in an external private
// file supplied through CONCEPT_TEST_ACCESS; never commit credentials or tokens.
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import Papa from "papaparse";
import { GUSTO_HEADERS } from "../src/lib/conceptImport.js";
const { chromium } = await import(
  process.env.UTS_PLAYWRIGHT_MODULE || "playwright"
);
if (!process.env.CONCEPT_TEST_ACCESS)
  throw new Error(
    "Set CONCEPT_TEST_ACCESS to the private sandbox credential JSON file.",
  );
const access = JSON.parse(
  await fs.readFile(process.env.CONCEPT_TEST_ACCESS, "utf8"),
);
const base = process.env.CONCEPT_TEST_URL || access.preview;
assert.equal(
  new URL(access.url).hostname,
  "dmuwrobwtntucutfdvvh.supabase.co",
  "Only the isolated Concept test branch is allowed",
);
assert.ok(
  new URL(base).hostname.endsWith(".vercel.app"),
  "Use a protected preview, never a production domain",
);
const auth = await fetch(access.url + "/auth/v1/token?grant_type=password", {
  method: "POST",
  headers: { apikey: access.publicKey, "Content-Type": "application/json" },
  body: JSON.stringify({ email: access.email, password: access.password }),
});
assert.equal(auth.status, 200, "Sandbox Auth must accept the test account");
const session = await auth.json();
const api = async (path) => {
  const r = await fetch(access.url + "/rest/v1/" + path, {
    headers: {
      apikey: access.publicKey,
      Authorization: "Bearer " + session.access_token,
    },
  });
  assert.equal(r.status, 200);
  return r.json();
};
const [worker] = await api("workers?select=id,name&limit=1");
const anonymous = await fetch(
  access.url + "/rest/v1/concept_payrolls?select=id",
  { headers: { apikey: access.publicKey } },
);
assert.ok(
  [401, 403].includes(anonymous.status),
  "Anonymous access must be denied",
);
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
const page = await ctx.newPage(),
  errors = [],
  productionRequests = [];
page.on("pageerror", (e) => errors.push(e.message));
await ctx.route("**/*", (route) => {
  if (route.request().url().includes("jncbcgprquxsoqqyccqd.supabase.co")) {
    productionRequests.push("Blocked production request");
    return route.abort();
  }
  return route.continue();
});
try {
  const url = new URL("/login", base);
  if (process.env.CONCEPT_TEST_BYPASS_PATH) {
    const b = JSON.parse(
      await fs.readFile(process.env.CONCEPT_TEST_BYPASS_PATH, "utf8"),
    );
    url.searchParams.set("_vercel_share", b.secret);
  }
  await page.goto(url.toString());
  await page.getByRole("heading", { name: "Concept", exact: true }).waitFor();
  await page.getByLabel("Email", { exact: true }).fill(access.email);
  await page.getByLabel("Password", { exact: true }).fill(access.password);
  await page
    .getByRole("button", { name: "Sign in to Concept", exact: true })
    .click();
  await page
    .getByRole("heading", { name: "Concept Payroll Management Center" })
    .waitFor();
  await page
    .getByText("Test database · Production payroll is unchanged")
    .waitFor();
  await page.getByLabel("Week Ending", { exact: true }).fill("2099-12-27");
  await page
    .getByRole("button", { name: "Create New Payroll", exact: true })
    .click();
  await page
    .getByText("Import the original CTS report for 2099-12-27")
    .waitFor();
  const rows = [
    ["EMPLOYEE NAME", "CONTRACTOR"],
    ["UTS 12/27/2099", null, "HOURS", "OT HOURS", null, "RATE"],
    [
      worker.name,
      "Synthetic Web Test",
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
      "TOTAL DUE WK ENDING 12/27/2099",
      1811.75,
    ],
  ];
  await page
    .locator("input[type=file]")
    .nth(0)
    .setInputFiles({
      name: "synthetic-web-cts.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(Papa.unparse(rows)),
    });
  await page
    .getByRole("button", { name: worker.name, exact: true })
    .first()
    .waitFor();
  const names = worker.name.split(" "),
    last = names.pop();
  const template = Papa.unparse([
    GUSTO_HEADERS,
    [
      last,
      names.join(" "),
      "",
      "SYNTHETIC-WEB-ONLY",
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
      name: "synthetic-web-gusto.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(template),
    });
  await page.getByText("Gusto template loaded in memory.").waitFor();
  await page
    .getByRole("button", { name: worker.name, exact: true })
    .first()
    .click();
  const dialog = page.getByRole("dialog");
  await dialog
    .getByLabel("Employment Type", { exact: false })
    .selectOption("1099");
  await dialog.getByLabel("Pay Rate", { exact: true }).fill("37.25");
  await dialog.getByLabel("Pay OT Multiplier", { exact: true }).fill("1.5");
  await dialog
    .getByLabel("Per Diem Type", { exact: false })
    .selectOption("none");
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
      .getByLabel(worker.name + " payRate", { exact: true })
      .isDisabled(),
    true,
  );
  let pending = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "Export to Gusto", exact: true })
    .click();
  let download = await pending;
  const exported = Papa.parse(
    await fs.readFile(await download.path(), "utf8"),
    { header: true },
  ).data[0];
  assert.equal(exported.worker_code, "SYNTHETIC-WEB-ONLY");
  assert.equal(exported.flat_amount, "111.75");
  pending = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "Generate CTS Invoice", exact: true })
    .click();
  download = await pending;
  assert.ok(
    (await fs.readFile(await download.path(), "utf8")).includes("1811.75"),
  );
  await page.reload();
  await page
    .locator(".concept-history button")
    .filter({ hasText: "2099-12-27" })
    .click();
  await page
    .locator(".concept-header .concept-pill")
    .filter({ hasText: "Exported" })
    .waitFor();
  const [saved] = await api(
    "concept_payrolls?week_ending=eq.2099-12-27&select=id,status,payload,version",
  );
  assert.equal(saved.status, "Exported");
  assert.equal(saved.payload.rows[0].payRate, "37.25");
  const audit = await api(
    "concept_audit?payroll_id=eq." + saved.id + "&select=action",
  );
  assert.ok(audit.length >= 5);
  const output = process.env.CONCEPT_TEST_OUTPUT || "/tmp/uts-concept-deployed";
  await fs.mkdir(output, { recursive: true });
  await page.screenshot({
    path: output + "/hosted-concept.png",
    fullPage: true,
  });
  await fs.writeFile(
    output + "/result.json",
    JSON.stringify(
      {
        preview: base,
        status: saved.status,
        version: saved.version,
        auditEvents: audit.length,
        auth: true,
        persistence: true,
        gustoDownload: true,
        invoiceDownload: true,
        anonymousDenied: true,
        productionRequests: productionRequests.length,
        errors,
      },
      null,
      2,
    ),
  );
  assert.deepEqual(productionRequests, []);
  assert.deepEqual(errors, []);
  console.log(
    JSON.stringify(
      {
        hostedLogin: true,
        realSupabase: true,
        persistence: true,
        gustoDownload: true,
        invoiceDownload: true,
        anonymousDenied: true,
        auditEvents: audit.length,
        productionRequests: 0,
        errors,
      },
      null,
      2,
    ),
  );
} catch (error) {
  console.error(await page.locator("[role=alert]").allTextContents());
  throw error;
} finally {
  await browser.close();
}
