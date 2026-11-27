/** @jest-environment jsdom */
import React from "react";
import { act, render, screen } from "@testing-library/react";
import { LanguageProvider, useLanguage } from "@/contexts/LanguageContext";
import AsyncStorage from "@/lib/profile-storage";

jest.mock("@/lib/profile-storage", () => ({
  __esModule: true,
  default: { getItem: jest.fn(), setItem: jest.fn(async () => {}) },
}));

function LanguageControls() {
  const { language, setLanguage } = useLanguage();
  return <div>
    <span data-testid="locale">{language}</span>
    <button onClick={() => setLanguage("ko")}>한국어</button>
    <button onClick={() => setLanguage("en")}>English</button>
  </div>;
}

test("web document language follows the app and opts out of double translation", async () => {
  (AsyncStorage.getItem as jest.Mock).mockResolvedValue("ko");
  render(<LanguageProvider><LanguageControls /></LanguageProvider>);
  await act(async () => {});
  expect(document.documentElement.lang).toBe("ko");
  expect(document.documentElement.getAttribute("translate")).toBe("no");
  expect(document.documentElement.classList.contains("notranslate")).toBe(true);
  act(() => screen.getByText("English").click());
  expect(document.documentElement.lang).toBe("en");
  act(() => screen.getByText("한국어").click());
  expect(document.documentElement.lang).toBe("ko");
});

test("late saved language cannot overwrite an explicit selection", async () => {
  let finish!: (value: string) => void;
  (AsyncStorage.getItem as jest.Mock).mockReturnValue(new Promise<string>((resolve) => { finish = resolve; }));
  render(<LanguageProvider><LanguageControls /></LanguageProvider>);
  act(() => screen.getByText("한국어").click());
  await act(async () => { finish("en"); });
  expect(screen.getByTestId("locale").textContent).toBe("ko");
  expect(document.documentElement.lang).toBe("ko");
});
