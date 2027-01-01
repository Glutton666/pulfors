import { getAppPreparationLayout } from "../components/app-preparation-layout";

describe("app preparation responsive layout", () => {
  test("fits the logo banner to the phone width and keeps column, and status sizing", () => {
    const layout = getAppPreparationLayout(375, 812, 44, 34);

    expect(layout.roomy).toBe(false);
    expect(layout.bannerHeight).toBe(149);
    expect(layout.contentMaxWidth).toBe(420);
    expect(layout.statusFontSize).toBe(13);
    expect(layout.statusBottom).toBe(34);
  });

  test("enlarges the banner and status for tablet portrait", () => {
    const layout = getAppPreparationLayout(768, 1024, 24, 24);

    expect(layout.roomy).toBe(true);
    expect(layout.bannerHeight).toBe(260);
    expect(layout.contentMaxWidth).toBe(560);
    expect(layout.statusFontSize).toBe(18);
  });

  test("caps the banner in tablet landscape", () => {
    const layout = getAppPreparationLayout(1024, 768, 24, 24);

    expect(layout.roomy).toBe(true);
    expect(layout.bannerHeight).toBe(260);
  });

  test("enlarges for wide browser viewports, bounded by the window height", () => {
    const layout = getAppPreparationLayout(1440, 900);

    expect(layout.roomy).toBe(true);
    expect(layout.bannerHeight).toBe(260);
    expect(layout.contentMaxWidth).toBe(560);
  });

  test.each([
    [844, 390],
    [1200, 360],
  ])("keeps short windows compact at %s×%s", (width, height) => {
    const layout = getAppPreparationLayout(width, height);

    expect(layout.roomy).toBe(false);
    expect(layout.bannerHeight).toBeLessThanOrEqual(200);
    expect(layout.statusFontSize).toBe(13);
  });

  test("recomputes geometry when the live viewport changes", () => {
    const phone = getAppPreparationLayout(390, 844);
    const tablet = getAppPreparationLayout(1024, 768);

    expect(tablet.bannerHeight).toBeGreaterThan(phone.bannerHeight);
    expect(tablet.roomy).toBe(true);
  });
});
