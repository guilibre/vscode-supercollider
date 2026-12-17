import { MARKER } from "./sclang";

export interface ServerStatus {
  running: boolean;
  avgCPU: number;
  peakCPU: number;
  ugens: number;
  synths: number;
  groups: number;
  synthDefs: number;
}

/**
 * sclang code that posts the default server's status once per `interval` seconds
 * as a marker line. SkipJack keeps running after CmdPeriod; the name makes
 * re-installing it (after a recompile) replace the old one instead of adding another.
 */
export function statusReporterCode(interval = 1): string {
  return (
    `SkipJack({ var s = Server.default; ` +
    `(${JSON.stringify(MARKER)} ++ "status " ++ [` +
    `s.serverRunning.binaryValue, ` +
    `(s.avgCPU ? 0).round(0.1), (s.peakCPU ? 0).round(0.1), ` +
    `s.numUGens ? 0, s.numSynths ? 0, s.numGroups ? 0, s.numSynthDefs ? 0` +
    `].join(" ")).postln }, ${interval}, name: \\vscodeServerStatus);`
  );
}

export const STOP_REPORTER_CODE = "SkipJack.stop(\\vscodeServerStatus);";

/** Parses the text after the marker; returns null if it is not a status message. */
export function parseStatus(message: string): ServerStatus | null {
  const m = /^status (\S+) (\S+) (\S+) (\S+) (\S+) (\S+) (\S+)\s*$/.exec(
    message,
  );
  if (!m) return null;
  const n = m.slice(1).map(Number);
  if (n.some(Number.isNaN)) return null;
  return {
    running: n[0] === 1,
    avgCPU: n[1],
    peakCPU: n[2],
    ugens: n[3],
    synths: n[4],
    groups: n[5],
    synthDefs: n[6],
  };
}
