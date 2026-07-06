import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { expect, test, vi, afterEach, beforeEach } from "vitest";
import Upload from "./Upload";

beforeEach(() => {
  vi.restoreAllMocks();
});

afterEach(() => {
  cleanup();
});

test("renders drop zone text", () => {
  render(<Upload onFileSelected={() => {}} />);
  expect(screen.getByText(/drop a match file/i)).not.toBeNull();
});

test("selecting a .mat file calls onFileSelected with the file and ply", async () => {
  const onFileSelected = vi.fn();

  const { container } = render(<Upload onFileSelected={onFileSelected} />);

  const file = new File(["; mat data"], "game.mat", {
    type: "application/octet-stream",
  });

  const input = container.querySelector('input[type="file"]') as HTMLInputElement;
  fireEvent.change(input, { target: { files: [file] } });

  await waitFor(() => expect(onFileSelected).toHaveBeenCalledWith(file, 2));
});

test("shows error for unsupported files", async () => {
  const { container } = render(<Upload onFileSelected={() => {}} />);

  const file = new File(["data"], "game.pdf", {
    type: "application/pdf",
  });

  const input = container.querySelector('input[type="file"]') as HTMLInputElement;
  fireEvent.change(input, { target: { files: [file] } });

  await waitFor(() =>
    expect(screen.getByTestId("upload-error").textContent).toBe(
      "Unsupported file type",
    ),
  );
});
