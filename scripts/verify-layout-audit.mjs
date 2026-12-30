import assert from "node:assert/strict";
import { newLine } from "../src/lib/conceptEngine.js";
// Run against Vite with VITE_SUPABASE_URL=https://concept-preview.invalid and a synthetic anon key.
import { mkdir, writeFile } from "node:fs/promises";
const { chromium } = await import(
  process.env.UTS_PLAYWRIGHT_MODULE || "playwright"
);
const browser = await chromium.launch({
  executablePath: process.env.UTS_CHROME_PATH,
});
const base = "http://127.0.0.1:4179";
const out = process.env.AUDIT_DIR || "/tmp/uts-audit";
await mkdir(out, { recursive: true });
const id = "00000000-0000-4000-8000-000000000002";
const routes = [
  "admin/candidate",
  "admin/overview",
  "admin/onboarding",
  "admin/onboarding/planner",
  "admin/onboarding/certs",
  "cts-jobs",
  "cts-jobs/" + id,
  "concept",
  "payroll",
  "hours/cts-weekly",
  "hours/cts-monthly",
  "invoice",
  "invoice/cts-weekly",
  "finance",
  "breakdown",
  "admin/docs",
  "admin/activity",
  ...[
    "details",
    "profile",
    "documents",
    "bio",
    "public-profile",
    "cts-form",
  ].map((x) => "admin/workers/" + id + "/" + x),
  "register",
  "login",
  "worker/profile",
  "worker/documents",
  "worker/paystubs",
  "client/cts-jobs",
  "client/cts-jobs/" + id,
  "profile/example",
  "worker/hours/example",
];
const user = {
  id,
  email: "test@example.test",
  app_metadata: {},
  user_metadata: {},
  aud: "authenticated",
};
const worker = {
  id,
  name: "Alexandra Fernández Rodríguez",
  email: "alexandra.fernandez.rodriguez@example.test",
  phone: "317-555-0134",
  city: "Indianapolis",
  state: "Indiana",
  status: "completed",
  created_at: "2026-12-10",
  worker_languages: [],
  worker_projects: [],
  worker_certifications: [],
  worker_documents: [],
  trades: { name: "Electrician" },
};
const job = {
  id,
  level_type: "North Campus Electrical Installation",
  project_name: "North Campus Electrical Installation",
  job_name: "North Campus Electrical Installation",
  city: "Indianapolis",
  state: "Indiana",
  status: "active",
  contractor_name: "Demo Contractor",
  cts_job_candidates: [],
};
// WORKFLOWS=1 ONLY=0,7,17 or WORKFLOWS=restricted ONLY=0,17
const workflows = process.env.WORKFLOWS;
const restricted = workflows === "restricted";
const line = newLine({
  workerId: id,
  sourceName: worker.name,
  project: "North Campus",
  regular: 36,
  overtime: 0,
  doubleTime: 0,
  payRate: 30,
  employmentType: "1099",
  perDiemType: "none",
  billRate: 45,
  serviceFee: 0,
  billPerDiem: 0,
  sourceBilling: 1670,
  billingConfirmed: true,
  paymentConfirmed: true,
});
const draft = {
  id,
  week_ending: "2026-12-27",
  status: "Draft",
  version: 1,
  payload: {
    rows: [
      { ...line, paymentConfirmed: false },
      {
        ...line,
        id: crypto.randomUUID(),
        project: "South",
        sourceBilling: 1620,
      },
    ],
    adjustments: [],
    sourceTotal: 3290,
  },
};
const results = [];
async function inspect(width, height) {
  const ctx = await browser.newContext({
    viewport: { width, height },
    isMobile: width < 1200,
    hasTouch: width < 1200,
    serviceWorkers: "block",
    reducedMotion: "reduce",
  });
  let role = "admin";
  const payrollCalls = [];
  await ctx.addInitScript((user) => {
    if (window.top !== window || location.origin !== "http://127.0.0.1:4179")
      return;
    if (/^\/(login|register|profile\/|worker\/hours)/.test(location.pathname))
      return;
    const exp = Math.floor(Date.now() / 1000) + 3600;
    localStorage.setItem(
      "sb-concept-preview-auth-token",
      JSON.stringify({
        user,
        access_token:
          "e30." +
          btoa(JSON.stringify({ sub: user.id, role: "authenticated", exp })) +
          ".mock",
        token_type: "bearer",
        refresh_token: "mock",
        expires_at: exp,
      }),
    );
  }, user);
  await ctx.route("**/*", async (route) => {
    const req = route.request(),
      url = new URL(req.url());
    if (url.origin === base) return route.continue();
    if (url.hostname !== "concept-preview.invalid") return route.abort();
    const table = url.pathname.split("/").at(-1);
    const send = (json) => route.fulfill({ json });
    const single = req.headers().accept?.includes("object+json");
    if (url.pathname.includes("/auth/v1/user")) return send(user);
    if (workflows) {
      if (["contractor_paystub_history", "concept_payrolls"].includes(table))
        payrollCalls.push(table);
      if (table === "cts_weekly_reports" && url.searchParams.has("week_ending"))
        return send([
          { id, invoice: { invoice_number: "TEST-42", total: 3290 } },
        ]);
      if (table === "concept_payrolls" && url.searchParams.has("payload"))
        return send([
          {
            week_ending: "2026-12-20",
            lines: [{ ...line, employmentType: "W2" }],
          },
        ]);
      if (table === "concept_payrolls") return send(single ? draft : [draft]);
      if (table === "worker_recruiter_notes")
        return send([
          {
            id,
            created_at: "2026-12-27T12:00:00Z",
            note: "[Call] Available Monday",
          },
        ]);
      if (table === "invoices")
        return send([
          {
            id,
            invoice_number: "INV-123",
            client_name: "Test",
            invoice_date: "2026-12-27",
          },
        ]);
      if (table === "contractor_paystub_history")
        return send([
          {
            id,
            worker_name: worker.name,
            period_start: "2026-12-21",
            regular_hours: 36,
            overtime_hours: 0,
            per_diem: 0,
            extras: 0,
            deductions: 0,
            revision: 1,
            is_current: true,
            statement_number: "TEST",
            period_end: "2026-12-27",
            payment_date: "2026-12-30",
            net_payment: 1080,
            hourly_rate: 30,
            project_name: "North Campus",
          },
        ]);
    }
    if (table === "finance_snapshot")
      return send({ expenses: [], entries: [], annotations: [] });
    if (table === "search_admin_documents")
      return send({
        documents: [],
        categories: [],
        total: 0,
        total_documents: 0,
      });
    if (table === "admin_permissions")
      return send(
        role === "admin"
          ? {
              user_id: id,
              can_edit_workers: true,
              can_delete_workers: !restricted,
              can_access_payroll: !restricted,
            }
          : null,
      );
    if (table === "client_users")
      return send(
        role === "client"
          ? { client_name: "CTS", is_active: true, can_view_cts_jobs: true }
          : null,
      );
    if (table.endsWith("can_access")) return send(role === "admin");
    if (role === "public" && table === "workers") return send(null);
    if (table === "workers")
      return send(
        single || url.searchParams.has("auth_user_id") ? worker : [worker],
      );
    if (table === "cts_jobs") return send(single ? job : [job]);
    return send(single ? null : []);
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  for (const [i, path] of routes.entries()) {
    if (process.env.ONLY && !process.env.ONLY.split(",").includes(String(i)))
      continue;
    role = path === "login" ? "public" : path.split("/")[0];
    if (!["worker", "client", "public"].includes(role)) role = "admin";
    await page.goto(base + "/" + path, { waitUntil: "domcontentloaded" });
    await page
      .waitForFunction(() => document.body.innerText.trim().length > 60, null, {
        timeout: 1800,
      })
      .catch(() => {});
    await page.waitForTimeout(320);
    if (workflows) {
      page.setDefaultTimeout(5500);
      if (i === 0) {
        await page.keyboard.press("Control+k");
        const modal = page.getByRole("dialog", { name: "Search UTS" });
        await modal.getByRole("textbox").fill("North");
        await modal.getByText("Invoices", { exact: true }).waitFor();
        assert.equal(
          await modal.locator("section").count(),
          restricted ? 3 : 4,
        );
      }
      if (i === 17) {
        await page.locator(".candidate-history summary").click();
        await page.getByText("Available Monday", { exact: true }).waitFor();
        if (restricted)
          assert.equal(
            await page
              .locator(".candidate-history option[value=Payments]")
              .count(),
            0,
          );
        else
          await page.getByText("W2 gross · Week ending 2026-12-20").waitFor();
        await page.locator(".candidate-history").scrollIntoViewIfNeeded();
      }
      if (i === 7) {
        await page
          .getByRole("button", { name: "Historial", exact: true })
          .click();
        await page.locator(".concept-history button").first().click();
        await page.locator(".concept-steps button").nth(2).click();
        const marked = page.locator(
          ".concept-payroll-table tr[data-review=true]",
        );
        await marked.first().waitFor();
        assert.equal(await marked.count(), 1);
        await page.locator(".concept-filters input[type=checkbox]").check();
        assert.equal(
          await page.locator(".concept-payroll-table tbody tr").count(),
          1,
        );
        await page.locator(".concept-payment-review input").check();
        await page
          .getByText("Confirmar pagos visibles", { exact: true })
          .click();
        assert.doesNotMatch(
          await marked.first().innerText(),
          /Confirm payment rules/,
        );
        await page.locator(".reconcile-panel > summary").click();
        assert.match(
          await page.locator(".reconcile-panel > summary").innerText(),
          /-\$50/,
        );
        await page.getByText("Factura guardada TEST-42").waitFor();
        await page
          .locator(".reconcile-panel .concept-table-scroll")
          .evaluate((el) => el.scrollIntoView({ block: "center" }));
        await page.screenshot({ path: out + "/" + width + "-comparison.png" });
        await marked.first().scrollIntoViewIfNeeded();
      }
    }
    if (!workflows && i === 0)
      await page.getByRole("searchbox").first().focus({ timeout: 3000 });
    if (i === 20) {
      await page
        .getByRole("button", { name: "Generate BIO" })
        .click({ timeout: 3000 });
      await page.getByRole("dialog").waitFor({ timeout: 3000 });
    }
    const result = await page.evaluate(() => {
      const over = [...document.querySelectorAll("body *")]
        .filter(
          (el) =>
            !el.matches(".uts-ops-sidebar") &&
            !(el.closest("thead")?.offsetWidth <= 1) &&
            el.clientWidth &&
            el.scrollWidth > el.clientWidth + 3 &&
            getComputedStyle(el).overflowX === "visible" &&
            !el.closest("svg"),
        )
        .map((el) => [
          el.tagName,
          el.className?.slice?.(0, 45),
          el.scrollWidth - el.clientWidth,
        ])
        .slice(-8);
      return {
        route: location.pathname,
        overflow: document.documentElement.scrollWidth - innerWidth,
        over,
        heading:
          document.querySelector("h1,h2")?.innerText ||
          document.body.innerText.slice(-65),
      };
    });
    results.push({ width, i, path, ...result, errors: errors.splice(0) });
    await page.screenshot({ path: out + "/" + width + "-" + i + ".png" });
    if (restricted) assert.deepEqual(payrollCalls, []);
    if (workflows && !restricted && (i === 0 || i === 17)) {
      await page
        .locator(
          i === 0
            ? ".ops-results section button"
            : ".candidate-history li button",
        )
        .first()
        .click();
      await page.locator("dialog.paystub-preview-dialog[open]").waitFor();
      await page.keyboard.press("Escape");
      if (i === 0) {
        await page.locator(".ops-results a[href^='/invoice?']").click();
        await page.locator(".invoice-grid.read-only").waitFor();
      }
      assert.deepEqual(errors, []);
    }
  }
  await ctx.close();
}
try {
  await Promise.all(
    (process.env.EDGE
      ? [
          [320, 568],
          [1024, 768],
          [1280, 800],
        ]
      : [
          [390, 844],
          [820, 1180],
          [1440, 900],
        ]
    ).map((v) => inspect(...v)),
  );
  await writeFile(out + "/results.json", JSON.stringify(results));
  if (
    results.some(
      (r) =>
        r.errors.length ||
        r.route !== "/" + r.path ||
        r.overflow > 1 ||
        r.over.length,
    )
  ) {
    console.error("Review layout issues in " + out + "/results.json");
    process.exitCode = 1;
  }
} finally {
  await browser.close();
}
