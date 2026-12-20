import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import path from "node:path";

const FORBIDDEN_WORDS = [
  "Traceback (most recent call last)",
  "SECRET_KEY_LEAK",
];

function assertNoForbiddenWords(visibleText: string) {
  for (const word of FORBIDDEN_WORDS) {
    const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
    expect(visibleText).not.toMatch(new RegExp(`\\b${escaped}\\b`, "i"));
  }
}

const SCREENSHOT_DIR = path.resolve(__dirname, "../../docs/ui/screenshots");

test.describe("Second Opinion E2E Flow", () => {
  test("completes login, compare, review gate, report preview/download, viewer >=60% width, a11y, and forbidden-word scan", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });

    // 1. About page check
    await page.goto("/about");
    await expect(page.getByRole("heading", { name: /A second pair of eyes/i })).toBeVisible();
    await expect(page.getByTestId("agentic-flow-diagram")).toBeVisible();
    assertNoForbiddenWords(await page.locator("body").innerText());
    const axeAbout = await new AxeBuilder({ page }).analyze();
    expect(axeAbout.violations.filter((v) => v.impact === "critical" || v.impact === "serious")).toEqual([]);
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "about.png") });

    // 2. Sign-in page check
    await page.goto("/login");
    assertNoForbiddenWords(await page.locator("body").innerText());
    const axeLogin = await new AxeBuilder({ page }).analyze();
    expect(axeLogin.violations.filter((v) => v.impact === "critical" || v.impact === "serious")).toEqual([]);
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "login.png") });

    // Demo login -> Workspace Idle
    await page.getByTestId("demo-signin-button").click();
    await expect(page.getByTestId("left-compare-button")).toBeVisible();
    await expect(page.getByTestId("patient-details-banner")).toBeVisible();
    const axeWorkspace = await new AxeBuilder({ page }).analyze();
    expect(axeWorkspace.violations.filter((v) => v.impact === "critical" || v.impact === "serious")).toEqual([]);
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "workspace-idle.png") });

    // Upload page check (Patient banner visible at top + Axe + zero forbidden words)
    await page.getByTestId("banner-upload-link").click();
    await expect(page.getByRole("heading", { name: /Upload chest studies for comparison/i })).toBeVisible();
    await expect(page.getByTestId("patient-details-banner")).toBeVisible();
    assertNoForbiddenWords(await page.locator("body").innerText());
    const axeUpload = await new AxeBuilder({ page }).analyze();
    expect(axeUpload.violations.filter((v) => v.impact === "critical" || v.impact === "serious")).toEqual([]);
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "upload.png") });
    await page.getByTestId("banner-workspace-link").click();
    await expect(page.getByTestId("left-compare-button")).toBeVisible();

    // 3. Viewer >= 60% of 1440px viewport width with both panels open
    const viewerBox = await page.getByTestId("viewer-column").boundingBox();
    expect(viewerBox).not.toBeNull();
    expect(viewerBox!.width).toBeGreaterThanOrEqual(1440 * 0.6);

    // Toggle Live Agentic Flow view in Workspace & verify diagram + Axe
    await page.getByTestId("toggle-agentic-view").click();
    await expect(page.getByTestId("agentic-flow-diagram")).toBeVisible();
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "workspace-agentic-flow.png") });
    await page.getByTestId("toggle-scans-view").click();

    // 4. Start Compare -> Running -> Review
    await page.getByTestId("left-compare-button").click();
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "workspace-running.png") });

    await expect(page.getByTestId("review-panel")).toBeVisible({ timeout: 80000 });
    assertNoForbiddenWords(await page.locator("body").innerText());
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "workspace-review.png") });

    const saveBtn = page.getByTestId("save-report-button");
    const cardA = page.getByTestId("finding-card-A");
    if (await cardA.isVisible()) {
      await expect(saveBtn).toBeDisabled();
      await cardA.getByRole("button", { name: "Accept" }).click();
    }
    const cardB = page.getByTestId("finding-card-B");
    if (await cardB.isVisible()) {
      await cardB.getByRole("button", { name: "Edit" }).click();
      await cardB.getByRole("textbox").fill("Reviewed and confirmed interval change on follow-up scan.");
      await cardB.getByRole("button", { name: "Save edit" }).click();
    }
    const cardC = page.getByTestId("finding-card-C");
    if (await cardC.isVisible()) {
      await cardC.getByRole("button", { name: "Reject" }).click();
    }
    for (const letter of ["D", "E", "F", "G", "H"]) {
      const extraCard = page.getByTestId(`finding-card-${letter}`);
      if (await extraCard.isVisible()) {
        await extraCard.getByRole("button", { name: "Accept" }).click();
      }
    }

    await expect(saveBtn).toBeEnabled();
    await saveBtn.click();
    await expect(page.getByTestId("saved-panel")).toBeVisible();
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "workspace-saved.png") });

    // Preview & Download PDF
    await page.getByRole("button", { name: "Preview report" }).click();
    await expect(page.getByTestId("report-preview-modal")).toBeVisible();
    assertNoForbiddenWords(await page.getByTestId("report-preview-modal").innerText());
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "report-preview.png") });

    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: "Download PDF" }).click(),
    ]);
    expect(download.suggestedFilename()).toMatch(/^BioImAgent_DEMO-CT-01_\d{8}-\d{4}\.pdf$/);
  });
});
