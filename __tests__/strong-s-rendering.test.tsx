/** @jest-environment jsdom */

import React from "react";
import { render, screen } from "@testing-library/react";
import fs from "node:fs";
import path from "node:path";

jest.mock("react-native-svg", () => {
  const React = require("react");
  return {
    __esModule: true,
    default: ({ testID, children, ...props }: any) =>
      React.createElement("svg", { ...props, "data-testid": testID }, children),
    Path: ({ testID, ...props }: any) =>
      React.createElement("path", { ...props, "data-testid": testID }),
  };
});

import { GradientLetter } from "@/components/GradientLetter";

describe("strong beat S rendering", () => {
  test("renders the S vector without relying on native Text or a text mask", () => {
    render(
      <GradientLetter
        letter="S"
        width={18}
        height={18}
        fontSize={8}
        lineHeight={10}
        colors={["#ffffff", "#cccccc"]}
        textShadowColor="#000000"
      />,
    );

    expect(screen.getByTestId("strong-letter-path").getAttribute("d")).toMatch(/^M.+C.+/);
    expect(screen.getByTestId("strong-letter-path").getAttribute("stroke")).toBe("#ffffff");
    expect(screen.queryByTestId("gradient-letter-text")).toBeNull();
  });

  test("Beat and Bar strong paths both use the shared S renderer", () => {
    const dialSource = fs.readFileSync(
      path.join(process.cwd(), "components/DialBeatDot.tsx"),
      "utf8",
    );
    const subdivisionSource = fs.readFileSync(
      path.join(process.cwd(), "components/SubdivisionBar.tsx"),
      "utf8",
    );
    const cellSource = fs.readFileSync(
      path.join(process.cwd(), "components/SubdivisionCell.tsx"),
      "utf8",
    );
    const barSource = fs.readFileSync(
      path.join(process.cwd(), "components/BarModeView.tsx"),
      "utf8",
    );

    expect(dialSource).toContain('const isStrong = beatType === "strong"');
    expect(dialSource).toContain('letter="S"');
    expect(subdivisionSource).toContain('type === "strong" ? (');
    expect(subdivisionSource).toContain("<SubdivisionCell");
    expect(cellSource).toContain('if (type === "strong") {');
    // The bar's cells come from SubdivisionCell; the drag ghost draws its own.
    expect(cellSource.match(/letter="S"/g)).toHaveLength(1);
    expect(subdivisionSource.match(/letter="S"/g)).toHaveLength(1);
    expect(barSource).toContain(
      'const bType = beatTypes[sourceBeat] || "normal";',
    );
    expect(barSource).toContain("beatType={bType}");
  });
});