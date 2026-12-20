import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it } from "vitest";
import { createMockClient, setApiClientForTests } from "../api";
import { createMockAuthAdapter } from "../auth/mock";
import { setAuthAdapterForTests } from "../auth";
import { ProtectedRoute } from "../components/ProtectedRoute";
import { AboutPage } from "../pages/AboutPage";
import { LoginPage } from "../pages/LoginPage";
import { UploadPage } from "../pages/UploadPage";
import { WorkspacePage } from "../pages/WorkspacePage";
import { useWorkspaceStore } from "../store/useWorkspaceStore";
import { encodePcmToWav } from "../utils/audio";
import { FAILURE_MESSAGES, findForbiddenWords } from "../utils/copy";
import { extractReportText, generateReportPdf } from "../utils/pdf";

function renderWithRouter(initialEntry = "/login") {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/about" element={<AboutPage />} />
        <Route
          path="/upload"
          element={
            <ProtectedRoute>
              <UploadPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/"
          element={
            <ProtectedRoute>
              <WorkspacePage />
            </ProtectedRoute>
          }
        />
      </Routes>
    </MemoryRouter>,
  );
}

describe("BioImAgent Frontend (P1)", () => {
  beforeEach(() => {
    sessionStorage.clear();
    const mockClient = createMockClient({ stepDelayMs: 10, mockFail: null });
    setApiClientForTests(mockClient);
    setAuthAdapterForTests(createMockAuthAdapter());
    useWorkspaceStore.getState().resetForTests();
  });

  it("validates login inputs and supports demo sign-in", async () => {
    const { container } = renderWithRouter("/login");
    expect(findForbiddenWords(container.textContent ?? "")).toEqual([]);

    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByText("Enter a valid work email.")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Work email"), {
      target: { value: "radiologist@hospital.org" },
    });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "123" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByText("Password must be at least 6 characters.")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("demo-signin-button"));
    expect(await screen.findByTestId("left-compare-button")).toBeInTheDocument();
  });

  it("completes CT comparison, enforces review gate, excludes rejected text from PDF, and has zero forbidden words", async () => {
    const { container } = renderWithRouter("/login");
    fireEvent.click(screen.getByTestId("demo-signin-button"));

    const compareBtn = await screen.findByTestId("left-compare-button");
    await waitFor(() => expect(compareBtn).not.toBeDisabled());
    expect(findForbiddenWords(container.textContent ?? "")).toEqual([]);

    fireEvent.click(compareBtn);

    const cardA = await screen.findByTestId("finding-card-A", {}, { timeout: 3000 });
    const cardB = screen.getByTestId("finding-card-B");
    const cardC = screen.getByTestId("finding-card-C");
    expect(screen.getByTestId("held-back-card")).toBeInTheDocument();

    const saveBtn = screen.getByTestId("save-report-button");
    expect(saveBtn).toBeDisabled();

    // Accept A
    fireEvent.click(within(cardA).getByRole("button", { name: "Accept" }));
    expect(saveBtn).toBeDisabled();

    // Edit B — empty text rejected first, then saved
    fireEvent.click(within(cardB).getByRole("button", { name: "Edit" }));
    const editBox = within(cardB).getByRole("textbox");
    fireEvent.change(editBox, { target: { value: "   " } });
    fireEvent.click(within(cardB).getByRole("button", { name: "Save edit" }));
    expect(within(cardB).getByRole("alert")).toBeInTheDocument();
    expect(saveBtn).toBeDisabled();

    fireEvent.change(editBox, {
      target: { value: "Left lower lobe nodular opacity increased on follow-up scan." },
    });
    fireEvent.click(within(cardB).getByRole("button", { name: "Save edit" }));
    expect(saveBtn).toBeDisabled();

    // Reject C
    fireEvent.click(within(cardC).getByRole("button", { name: "Reject" }));
    expect(saveBtn).not.toBeDisabled();
    expect(findForbiddenWords(container.textContent ?? "")).toEqual([]);

    // Save report
    fireEvent.click(saveBtn);
    await screen.findByTestId("saved-panel");

    // Open preview modal & scan for forbidden words
    fireEvent.click(screen.getByRole("button", { name: "Preview report" }));
    const modal = await screen.findByTestId("report-preview-modal");
    expect(findForbiddenWords(modal.textContent ?? "")).toEqual([]);

    // Verify server-confirmed SavedReport -> PDF model & binary generation
    const saved = useWorkspaceStore.getState().savedReport!;
    expect(saved).not.toBeNull();
    const pdfText = extractReportText(saved);
    expect(pdfText).toContain("Focal rounded opacity visible on the current chest CT");
    expect(pdfText).toContain("Left lower lobe nodular opacity increased on follow-up scan.");
    expect(pdfText).not.toContain("Patchy opacity seen on the earlier scan is no longer visible");
    expect(pdfText).not.toContain("Right middle lobe patchy opacity");
    expect(pdfText).toContain("Rejected by reviewer: 1 item(s)");
    expect(findForbiddenWords(pdfText)).toEqual([]);

    const { filename, doc } = generateReportPdf(saved);
    expect(filename).toMatch(/^BioImAgent_DEMO-CT-01_\d{8}-\d{4}\.pdf$/);
    expect(doc.getNumberOfPages()).toBeGreaterThanOrEqual(1);
  });

  it("enforces cross-modality xr_ct warning and zero mm size claims on DEMO-MX-01", async () => {
    renderWithRouter("/login");
    fireEvent.click(screen.getByTestId("demo-signin-button"));
    await screen.findByTestId("left-compare-button");

    const caseSelect = await screen.findByLabelText("Case");
    fireEvent.change(caseSelect, { target: { value: "DEMO-MX-01" } });

    expect(await screen.findByTestId("cross-modality-note")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("left-compare-button"));

    const reviewPanel = await screen.findByTestId("review-panel", {}, { timeout: 3000 });
    expect(reviewPanel.textContent).not.toMatch(/\bmm\b/i);
    expect(findForbiddenWords(reviewPanel.textContent ?? "")).toEqual([]);
  });

  it("maps failure keys and supports two_priors choice flow", async () => {
    setApiClientForTests(createMockClient({ stepDelayMs: 10, mockFail: "analysis_unavailable" }));
    renderWithRouter("/login");
    fireEvent.click(screen.getByTestId("demo-signin-button"));
    const compareBtn = await screen.findByTestId("left-compare-button");
    await waitFor(() => expect(compareBtn).not.toBeDisabled());
    fireEvent.click(compareBtn);

    const failPanel = await screen.findByTestId("failure-panel", {}, { timeout: 2000 });
    expect(failPanel.textContent).toContain(FAILURE_MESSAGES.analysis_unavailable);
    expect(findForbiddenWords(failPanel.textContent ?? "")).toEqual([]);

    // Switch to two_priors mode and verify needs_choice -> resume -> review
    setApiClientForTests(createMockClient({ stepDelayMs: 10, mockFail: "two_priors" }));
    await useWorkspaceStore.getState().loadCases("DEMO-CT-01");
    fireEvent.click(screen.getByTestId("left-compare-button"));
    const choicePanel = await screen.findByTestId("needs-choice-panel", {}, { timeout: 2000 });
    const choiceButtons = within(choicePanel).getAllByRole("button");
    expect(choiceButtons.length).toBeGreaterThanOrEqual(2);
    fireEvent.click(choiceButtons[0]);
    expect(await screen.findByTestId("review-panel", {}, { timeout: 3000 })).toBeInTheDocument();
  });

  it("renders About page with zero forbidden words and encodes 16 kHz mono PCM16 WAV headers", async () => {
    const { container } = renderWithRouter("/about");
    expect(
      screen.getByRole("heading", { name: /A second pair of eyes/i }),
    ).toBeInTheDocument();
    expect(findForbiddenWords(container.textContent ?? "")).toEqual([]);

    const samples = new Float32Array(1600);
    const blob = encodePcmToWav(samples, 16000);
    expect(blob.type).toBe("audio/wav");
    expect(blob.size).toBe(44 + 1600 * 2);
    const bytes = await new Promise<Uint8Array>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
      reader.onerror = () => reject(reader.error);
      reader.readAsArrayBuffer(blob);
    });
    const view = new DataView(bytes.buffer);
    expect(String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3])).toBe("RIFF");
    expect(view.getUint16(22, true)).toBe(1); // mono
    expect(view.getUint32(24, true)).toBe(16000); // 16 kHz
    expect(view.getUint16(34, true)).toBe(16); // 16-bit
  });

  it("displays top patient details banner, validates upload form, uploads studies, and opens in workspace with zero forbidden words", async () => {
    const { container } = renderWithRouter("/login");
    fireEvent.click(screen.getByTestId("demo-signin-button"));
    await screen.findByTestId("left-compare-button");

    // Patient banner is visible at top of Workspace
    const wsBanner = screen.getByTestId("patient-details-banner");
    expect(wsBanner).toHaveTextContent("NLST-205235");

    // Navigate to Upload page via top banner button
    fireEvent.click(screen.getByTestId("banner-upload-link"));
    expect(
      await screen.findByRole("heading", { name: /Upload chest studies for comparison/i }),
    ).toBeInTheDocument();
    expect(findForbiddenWords(container.textContent ?? "")).toEqual([]);

    // Live patient banner at top updates as Patient ID changes
    fireEvent.change(screen.getByLabelText("Patient ID"), {
      target: { value: "PT-9090" },
    });
    expect(screen.getByTestId("patient-banner-id")).toHaveTextContent("PT-9090");

    // Submitting without files shows clinical validation error
    fireEvent.click(screen.getByTestId("upload-submit-button"));
    expect(await screen.findByTestId("upload-error")).toBeInTheDocument();

    // Attach prior and current files and submit
    const priorInput = document.getElementById("prior-files-input") as HTMLInputElement;
    const currentInput = document.getElementById("current-files-input") as HTMLInputElement;
    const filePri = new File([new Uint8Array([1, 2, 3])], "prior_01.dcm", {
      type: "application/dicom",
    });
    const fileCur = new File([new Uint8Array([4, 5, 6])], "current_01.dcm", {
      type: "application/dicom",
    });
    fireEvent.change(priorInput, { target: { files: [filePri] } });
    fireEvent.change(currentInput, { target: { files: [fileCur] } });

    fireEvent.click(screen.getByTestId("upload-submit-button"));

    // Navigates back to Workspace with newly uploaded patient active in top banner
    await screen.findByTestId("left-compare-button");
    await waitFor(() => {
      expect(screen.getByTestId("patient-banner-id")).toHaveTextContent("PT-9090");
    });
    expect(findForbiddenWords(container.textContent ?? "")).toEqual([]);
  });

  it("supports clinician account registration and renders interactive Agentic Flow Diagram in workspace", async () => {
    renderWithRouter("/login");
    expect(screen.getByTestId("agentic-flow-diagram")).toBeInTheDocument();

    // Switch to Register tab and create clinician account
    fireEvent.click(screen.getByTestId("tab-register"));
    fireEvent.change(screen.getByLabelText("Full name"), {
      target: { value: "Dr. Shreya Sancheti" },
    });
    fireEvent.change(screen.getByLabelText("Work email"), {
      target: { value: "shreya@hospital.org" },
    });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "ClinicalPass123" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create account & sign in" }));

    await screen.findByTestId("left-compare-button");

    // Toggle Workspace center view to Live Agentic Flow Diagram
    fireEvent.click(screen.getByTestId("toggle-agentic-view"));
    expect(await screen.findByTestId("agentic-flow-diagram")).toBeInTheDocument();

    // Toggle back to side-by-side scans
    fireEvent.click(screen.getByTestId("toggle-scans-view"));
    expect(await screen.findByTestId("viewport-current")).toBeInTheDocument();
  });
});
