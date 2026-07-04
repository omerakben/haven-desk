import { readdirSync, readFileSync } from "fs";
import { join } from "path";

import { describe, expect, it } from "vitest";

// Drift test for the "zero outbound calls" claim: walks every non-test
// TypeScript/TSX file under src and fails if it finds a network-call
// construct (fetch/WebSocket/EventSource) whose FIRST argument is a string
// literal (or the literal PREFIX of a template literal, up to its first
// `${` interpolation) that starts with an absolute http(s) URL pointing at a
// host outside the local allowlist.
//
// Honest limits (read before extending this test):
// - This pins literal call sites only — `fetch(someVariable)` is invisible to
//   a source grep. Dynamic URLs (the OWUI sync base, the Ollama base URL,
//   Settings-configured hosts, …) are enforced at RUNTIME by
//   `isLocalEngineUrl` (see engineUrl.ts + engineUrl.test.ts), not here.
// - A template literal whose interpolation supplies the WHOLE host (e.g.
//   `` fetch(`${base}/x`) ``) has an empty literal prefix and never starts
//   with "http(s)://", so it's silently allowed here by construction — it
//   relies on the runtime gate. A template literal that hardcodes an
//   absolute scheme before the interpolation (e.g. `` fetch(`http://${h}/x`) ``)
//   DOES get flagged, conservatively, even though the actual host is only
//   known at runtime — the call site itself shouldn't be building an
//   absolute non-local URL by hand.
// - Only `http://`/`https://` prefixes are checked (per spec) — `ws://`,
//   `wss://`, and other schemes are out of scope.
// - XML namespace URIs, `href`/`src` links, and copy/documentation strings are
//   out of scope BY CONSTRUCTION: this only matches strings passed as the
//   first argument to a real call expression (`fetch(`, `new WebSocket(`,
//   `new EventSource(`), not arbitrary string literals in the file.

const SRC_ROOT = join(__dirname, "..");
const ALLOWED_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "host.docker.internal"]);

const CALL_START_RE = /\b(?:fetch|new\s+WebSocket|new\s+EventSource)\s*\(/g;
const ABSOLUTE_RE = /^https?:\/\//i;
const HOST_RE = /^https?:\/\/([^/:?#]+)/i;

// Extracts the literal (non-interpolated) prefix of the first call argument,
// starting just after the call's opening "(". Returns null if the argument
// isn't a string/template literal at all (a bare variable, an object, …).
function extractLiteralPrefix(src: string, openParenEnd: number): string | null {
  let i = openParenEnd;
  while (i < src.length && /\s/.test(src[i])) i++;
  const quote = src[i];
  if (quote !== '"' && quote !== "'" && quote !== "`") return null;
  i++;
  let out = "";
  while (i < src.length) {
    const ch = src[i];
    if (ch === "\\") {
      out += src.slice(i, i + 2);
      i += 2;
      continue;
    }
    if (quote === "`" && ch === "$" && src[i + 1] === "{") break; // interpolation starts
    if (ch === quote) break; // closing quote/backtick reached
    out += ch;
    i++;
  }
  return out;
}

function listSourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name.startsWith(".")) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...listSourceFiles(full));
      continue;
    }
    if (!/\.(ts|tsx)$/.test(entry.name)) continue;
    if (/\.test\.(ts|tsx)$/.test(entry.name)) continue;
    out.push(full);
  }
  return out;
}

type Violation = { file: string; literal: string };

function findViolations(): Violation[] {
  const violations: Violation[] = [];
  for (const file of listSourceFiles(SRC_ROOT)) {
    const src = readFileSync(file, "utf8");
    for (const match of src.matchAll(CALL_START_RE)) {
      const literal = extractLiteralPrefix(src, match.index + match[0].length);
      if (literal === null || !ABSOLUTE_RE.test(literal)) continue;
      const hostMatch = literal.match(HOST_RE);
      const host = hostMatch ? hostMatch[1] : "";
      if (!ALLOWED_HOSTS.has(host)) {
        violations.push({ file: file.slice(SRC_ROOT.length + 1), literal });
      }
    }
  }
  return violations;
}

describe("local egress drift", () => {
  it("has no literal call-site URLs pointing off-machine", () => {
    // Sanity check the walker itself finds source files, so a refactor that
    // moves everything out of src can't silently make this test vacuous.
    expect(listSourceFiles(SRC_ROOT).length).toBeGreaterThan(50);

    const violations = findViolations();
    if (violations.length > 0) {
      const detail = violations.map((v) => `  ${v.file}: ${v.literal}`).join("\n");
      throw new Error(
        `Found call-site URL(s) pointing off-machine (or an unrecognized host):\n${detail}\n` +
          `If this is real, this is a finding — do not allowlist it here.`,
      );
    }
    expect(violations).toEqual([]);
  });
});
