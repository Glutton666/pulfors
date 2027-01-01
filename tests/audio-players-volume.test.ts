/**
 * @jest-environment jsdom
 *
 * Tests for useAudioPlayers.setPoolsVolume:
 *  1. Volume change updates all players in an already-created pool.
 *  2. A pool created lazily AFTER the volume change inherits the new volume.
 *  3. Out-of-range values are clamped to [0, 1].
 */

import { renderHook, act } from "@testing-library/react";

import { useAudioPlayers } from "../hooks/useAudioPlayers";
import { createAudioOutputOwner } from "@/lib/audio-output-owner";
import { releaseSpareAudioPools } from "@/lib/spare-audio-pools";

// ── expo-audio stub ──────────────────────────────────────────────────────────
// Variable name must start with "mock" to be accessible inside jest.mock factories.
function mockMakePlayer() {
  return { volume: 1, loop: false, remove: jest.fn() };
}
jest.mock("expo-audio", () => ({
  createAudioPlayer: jest.fn(() => mockMakePlayer()),
}));

// ── soundSets stub ───────────────────────────────────────────────────────────
jest.mock("@/lib/metronome-engine", () => ({
  soundSets: {
    classic:   { high: "h1", low: "l1", strong: "s1" },
    woodblock: { high: "h2", low: "l2", strong: "s2" },
    digital:   { high: "h3", low: "l3", strong: "s3" },
    sine:      { high: "h4", low: "l4", strong: "s4" },
  },
}));

// ── helper ───────────────────────────────────────────────────────────────────
function poolVolumes(allPlayersRef: React.MutableRefObject<any>, key: string): number[] {
  const pool = allPlayersRef.current[key];
  if (!pool) return [];
  return [
    pool.highA.volume, pool.highB.volume, pool.highC.volume, pool.highD.volume,
    pool.lowA.volume,  pool.lowB.volume,  pool.lowC.volume,  pool.lowD.volume,
    pool.strongA.volume, pool.strongB.volume, pool.strongC.volume, pool.strongD.volume,
  ];
}

// ────────────────────────────────────────────────────────────────────────────

describe("useAudioPlayers — setPoolsVolume", () => {
  const renderAudioPlayers = () => {
    const soundSetRef = { current: "classic" as const };
    const owner = createAudioOutputOwner();
    const rendered = renderHook(() => useAudioPlayers("classic", soundSetRef, owner));
    return { ...rendered, owner };
  };

  beforeEach(() => {
    const { createAudioPlayer } = require("expo-audio") as { createAudioPlayer: jest.Mock };
    createAudioPlayer.mockImplementation(() => mockMakePlayer());
  });

  it("updates all 12 players in an already-created pool", () => {
    const { result } = renderAudioPlayers();

    // Trigger lazy creation of the "classic" pool.
    act(() => { void result.current.allPlayersRef.current["classic"]; });
    expect(poolVolumes(result.current.allPlayersRef, "classic")).toHaveLength(12);

    act(() => { result.current.setPoolsVolume(0.4); });

    expect(poolVolumes(result.current.allPlayersRef, "classic").every(v => v === 0.4)).toBe(true);
  });

  it("a pool created AFTER setPoolsVolume inherits the stored volume", () => {
    const { result } = renderAudioPlayers();

    // Set volume before "woodblock" pool exists.
    act(() => { result.current.setPoolsVolume(0.25); });

    // Lazily create "woodblock" pool.
    act(() => { void result.current.allPlayersRef.current["woodblock"]; });

    expect(poolVolumes(result.current.allPlayersRef, "woodblock").every(v => v === 0.25)).toBe(true);
  });

  it("clamps over-drive values to 1 and negative values to 0", () => {
    const { result } = renderAudioPlayers();
    act(() => { void result.current.allPlayersRef.current["classic"]; });

    act(() => { result.current.setPoolsVolume(1.8); });
    expect(poolVolumes(result.current.allPlayersRef, "classic").every(v => v === 1)).toBe(true);

    act(() => { result.current.setPoolsVolume(-0.5); });
    expect(poolVolumes(result.current.allPlayersRef, "classic").every(v => v === 0)).toBe(true);
  });
});

describe("useAudioPlayers — pool release", () => {
  it("keeps only the current set while sets are chosen without a sound, as at app start", () => {
    const owner = createAudioOutputOwner();
    const soundSetRef = { current: "classic" as const };
    const { rerender } = renderHook(({ set }) => useAudioPlayers(set as "classic", soundSetRef, owner), {
      initialProps: { set: "classic" },
    });
    for (const set of ["woodblock", "digital", "sine", "classic", "woodblock"]) rerender({ set });
    expect(owner.snapshot().managedCount).toBe(1);
  });

  it("keeps the previous set too once it has made sound, and no older one", () => {
    const now = jest.spyOn(Date, "now");
    let clock = 1_000_000;
    now.mockImplementation(() => clock);
    const owner = createAudioOutputOwner();
    const soundSetRef = { current: "classic" as const };
    const { result, rerender } = renderHook(({ set }) => useAudioPlayers(set as "classic", soundSetRef, owner), {
      initialProps: { set: "classic" },
    });
    for (const set of ["woodblock", "digital", "sine"]) {
      void (result.current.allPlayersRef.current as any)[soundSetRef.current];
      clock += 20_000;
      rerender({ set });
    }
    expect(owner.snapshot().managedCount).toBe(2);
    now.mockRestore();
  });

  it("gives back every set but the chosen one when the drum kit needs the tracks", () => {
    const now = jest.spyOn(Date, "now");
    let clock = 1_000_000;
    now.mockImplementation(() => clock);
    const owner = createAudioOutputOwner();
    const soundSetRef = { current: "classic" as const };
    const { result, rerender, unmount } = renderHook(({ set }) => useAudioPlayers(set as "classic", soundSetRef, owner), {
      initialProps: { set: "classic" },
    });
    const pools = () => result.current.allPlayersRef.current as any;
    const first = pools().classic;
    rerender({ set: "woodblock" });
    const chosen = pools().woodblock;
    clock += 1_000;
    releaseSpareAudioPools();
    expect(owner.snapshot().managedCount).toBe(2); // both may still be sounding
    clock += 5_000;
    releaseSpareAudioPools();
    expect(owner.snapshot().managedCount).toBe(1);
    expect(first.highA.remove).toHaveBeenCalled();
    expect(pools().woodblock).toBe(chosen);
    expect(pools().classic).not.toBe(first); // made again when asked for
    unmount();
    now.mockRestore();
  });

  it("keeps a set that a layer has just played", () => {
    const owner = createAudioOutputOwner();
    const soundSetRef = { current: "classic" as const };
    const { result, rerender } = renderHook(({ set }) => useAudioPlayers(set as "classic", soundSetRef, owner), {
      initialProps: { set: "classic" },
    });
    const layer = (result.current.allPlayersRef.current as any).sine;
    for (const set of ["woodblock", "digital"]) rerender({ set });
    expect((result.current.allPlayersRef.current as any).sine).toBe(layer);
  });
});
