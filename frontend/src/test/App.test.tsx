import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import App from "../App";

describe("App scaffold", () => {
  it("renders the Second Opinion wordmark and workspace route", () => {
    render(<App />);
    expect(screen.getByText("Second Opinion")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Workspace" })).toBeInTheDocument();
  });
});
