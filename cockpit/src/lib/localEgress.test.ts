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
// - COMPLETE literals (no `${` at all, i.e. a plain string or an entirely
//   static template literal) are parsed with the real WHATWG `new URL()`
//   parser and compared on `url.hostname` — this is what correctly handles
//   an IPv6 loopback (`http://[::1]:11434`, which the old naive
//   `^https?:\/\/([^/:?#]+)` regex mis-split at the colons INSIDE the
//   brackets, capturing just `[` as the "host") and an uppercase host
//   (`HOST_RE` did no case-folding; `new URL()` normalizes to lowercase).
//   A template literal that hardcodes a scheme but has a dynamic
//   host/rest (INCOMPLETE — cut short by `${`) can't be built into a valid
//   URL, so it keeps the old conservative regex-based flag-it behavior.

const SRC_ROOT = join(__dirname, "..");
const ALLOWED_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "host.docker.internal"]);

const CALL_START_RE = /\b(?:fetch|new\s+WebSocket|new\s+EventSource)\s*\(/g;
const ABSOLUTE_RE = /^https?:\/\//i;
const HOST_RE = /^https?:\/\/([^/:?#]+)/i;

type LiteralExtraction = { literal: string; complete: boolean };

// Extracts the first call argument's string/template literal, starting just
// after the call's opening "(". `complete` is true when the literal has no
// interpolation at all (a plain string, or a template literal that never
// hits `${`) — i.e. `literal` is the WHOLE runtime value, not just a prefix.
// Returns null if the argument isn't a string/template literal (a bare
// variable, an object, …).
function extractLiteral(src: string, openParenEnd: number): LiteralExtraction | null {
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
    if (quote === "`" && ch === "$" && src[i + 1] === "{") {
      return { literal: out, complete: false }; // interpolation starts — prefix only
    }
    if (ch === quote) {
      return { literal: out, complete: true }; // closing quote/backtick — the WHOLE literal
    }
    out += ch;
    i++;
  }
  return { literal: out, complete: false }; // unterminated (shouldn't happen in valid source)
}

// Resolves the host of a COMPLETE literal via the real URL parser. Returns
// null when it isn't an http(s) absolute URL at all (out of scope) or fails
// to parse (left to the caller's conservative fallback).
function hostFromCompleteLiteral(literal: string): string | null {
  try {
    const u = new URL(literal);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    return u.hostname.replace(/^\[|\]$/g, "").toLowerCase(); // strip IPv6 brackets, e.g. "[::1]" -> "::1"
  } catch {
    return null;
  }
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
      const extracted = extractLiteral(src, match.index + match[0].length);
      if (extracted === null || !ABSOLUTE_RE.test(extracted.literal)) continue;
      const { literal, complete } = extracted;

      let host: string;
      if (complete) {
        // The whole runtime value is known statically — parse it for real.
        const parsedHost = hostFromCompleteLiteral(literal);
        if (parsedHost === null) continue; // not http(s), or unparseable — out of scope
        host = parsedHost;
      } else {
        // Interpolated tail — can't build a valid URL from a prefix; stay
        // conservative with the old best-effort host extraction.
        const hostMatch = literal.match(HOST_RE);
        host = hostMatch ? hostMatch[1] : "";
      }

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

  // Self-checks for the parser fix: pin `hostFromCompleteLiteral` directly
  // against the two cases the old `HOST_RE` regex got wrong for a COMPLETE
  // literal (no `${` at all), instead of relying on drift through real source.
  it("resolves an IPv6 loopback literal to the bracket-free allowlisted host", () => {
    // The old regex split on the colons INSIDE `[::1]` and captured just "["
    // as the host, which is not in ALLOWED_HOSTS — a false positive.
    expect(hostFromCompleteLiteral("http://[::1]:11434/api/tags")).toBe("::1");
    expect(ALLOWED_HOSTS.has(hostFromCompleteLiteral("http://[::1]:11434/api/tags")!)).toBe(true);
  });

  it("resolves an uppercase host literal case-insensitively", () => {
    // The old regex did no case-folding, so "LOCALHOST" would fail an
    // ALLOWED_HOSTS.has() lookup even though it's the same host.
    expect(hostFromCompleteLiteral("http://LOCALHOST:11434/v1")).toBe("localhost");
    // And a real off-machine host stays flagged regardless of case.
    expect(hostFromCompleteLiteral("http://EVIL.EXAMPLE.COM/x")).toBe("evil.example.com");
    expect(ALLOWED_HOSTS.has(hostFromCompleteLiteral("http://EVIL.EXAMPLE.COM/x")!)).toBe(false);
  });
});
