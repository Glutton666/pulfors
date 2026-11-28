/** @jest-environment jsdom */
import React, { useState } from "react";
import { fireEvent, render } from "@testing-library/react";
import { SetupWizard } from "@/components/setup/SetupWizard";
import { SettingsGroup } from "@/components/setup/SettingsGroup";
jest.mock("@/contexts/ThemeContext", () => ({ useTheme: () => ({ colors: {} }) }));
jest.mock("@/contexts/LanguageContext", () => ({ useLanguage: () => ({ language: "en" }) }));
jest.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));

it("gates the next step, preserves navigation, and commits only from final review", () => {
  const finish = jest.fn();
  function Form({ valid }: { valid: boolean }) {
    const [step, setStep] = useState(0);
    return <SetupWizard step={step} onStepChange={setStep} onComplete={finish}
      steps={[{ id: "file", title: "Source", summary: "take.wav", valid, content: <span>File inputs</span> },
        { id: "balance", title: "Balance", summary: "35% / 25%", content: <span>Mix inputs</span> }]} />;
  }
  const view = render(<Form valid={false} />);
  fireEvent.click(view.getByTestId("setup-wizard-next"));
  expect(view.queryByText("Mix inputs")).toBeNull();
  view.rerender(<Form valid />);
  fireEvent.click(view.getByTestId("setup-wizard-next"));
  expect(view.getByText("Mix inputs")).toBeTruthy();
  fireEvent.click(view.getByTestId("setup-wizard-back"));
  expect(view.getByText("File inputs")).toBeTruthy();
  fireEvent.click(view.getByTestId("setup-wizard-next"));
  fireEvent.click(view.getByTestId("setup-wizard-next"));
  expect(finish).not.toHaveBeenCalled();
  fireEvent.click(view.getByTestId("setup-wizard-review-file"));
  expect(view.getByText("File inputs")).toBeTruthy();
  fireEvent.click(view.getByTestId("setup-wizard-next"));
  fireEvent.click(view.getByTestId("setup-wizard-next"));
  fireEvent.click(view.getByTestId("setup-wizard-complete"));
  expect(finish).toHaveBeenCalledTimes(1);
});
it("always shows settings and uses a static heading instead of a collapse button", () => {
  const view = render(<SettingsGroup title="Sound" summary="Classic · 75%" testID="sound"><span>Choices</span></SettingsGroup>);
  expect(view.getByText("Classic · 75%")).toBeTruthy();
  expect(view.getByText("Choices")).toBeTruthy();
  expect(view.queryByTestId("sound-toggle")).toBeNull();
  expect(view.queryAllByRole("button")).toHaveLength(0);
  fireEvent.click(view.getByTestId("sound-heading"));
  expect(view.getByText("Choices")).toBeTruthy();
});
it("keeps unreadable draft recovery available without enabling completion", () => {
  const discard = jest.fn(), complete = jest.fn();
  const view = render(<SetupWizard busy draftLoadFailed error="Could not load the draft" step={1}
    steps={[{ id: "input", title: "Input", content: null }]} onStepChange={jest.fn()} onComplete={complete} onDiscard={discard} />);
  fireEvent.click(view.getByTestId("setup-wizard-complete"));
  expect(complete).not.toHaveBeenCalled();
  fireEvent.click(view.getByTestId("setup-wizard-discard"));
  expect(discard).toHaveBeenCalledTimes(1);
});
