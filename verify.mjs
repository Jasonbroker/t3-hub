// Usage: node verify.mjs /path/to/checkout
// Reads a clean checkout or the exact staged patch. Never applies, resets or commits it.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, realpathSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const baseline = "54edf6af83e72fefa86c2977afdd762b9075101c";
const expectedDigest = "2de32f3e5e3fc4359c96fbea327d7a2a765dea1966628ef382879e779b40eb07";
const root = fileURLToPath(new URL(".", import.meta.url));
const source = join(root, "source");
const patch = join(root, "patches/tablet-workbench-v0.1.18.patch");
const manifest = "packages/client-runtime/package.json";

function requireMatch(ok, message) {
  if (!ok) throw new Error(message);
}

requireMatch(process.argv.length === 3, "Usage: node verify.mjs /path/to/checkout");
const client = realpathSync(process.argv[2]);
const git = (...args) => execFileSync("git", ["--no-optional-locks", "-C", client, ...args]);
const text = (...args) =>
  git(...args)
    .toString("utf8")
    .trimEnd();
const digest = createHash("sha256").update(readFileSync(patch)).digest("hex");
requireMatch(digest === expectedDigest, "Unexpected patch checksum");
requireMatch(
  realpathSync(text("rev-parse", "--show-toplevel")) === client,
  "Use the checkout root",
);
requireMatch(text("rev-parse", "HEAD") === baseline, "Expected upstream v0.1.18 at " + baseline);
const notice = "Copyright (c) 2026-2027 Tablet Workbench contributors\n";
const license = readFileSync(join(root, "LICENSE"), "utf8").replaceAll("\r\n", "\n");
requireMatch(
  license.includes(notice) &&
    license.replace(notice, "") === git("show", "HEAD:LICENSE").toString(),
  "MIT notice differs from the baseline",
);
requireMatch(!text("diff", "--no-ext-diff", "--name-only"), "Unstaged changes in the checkout");
const staged = git("diff", "--cached", "--no-renames", "--name-only", "-z", "HEAD")
  .toString()
  .split("\0")
  .filter(Boolean)
  .sort();
requireMatch(
  !text("ls-files", "--others", "--exclude-standard"),
  "Untracked files in the checkout",
);
if (!staged.length) {
  git("apply", "--check", "--index", "--whitespace=error-all", patch);
  console.log("Clean v0.1.18 base. Patch applies. SHA-256 " + digest);
} else {
  const added = readdirSync(source, { recursive: true, withFileTypes: true })
    .filter((entry) => !entry.isDirectory())
    .map((entry) => {
      requireMatch(entry.isFile(), "Expected regular source files");
      return relative(source, join(entry.parentPath, entry.name)).split(sep).join("/");
    });
  const expected = [...added, manifest].sort();
  requireMatch(
    text("diff", "--cached", "--diff-filter=M", "--name-only", "HEAD") === manifest &&
      git("diff", "--cached", "--diff-filter=A", "--name-only", "-z", "HEAD")
        .toString()
        .split("\0")
        .filter(Boolean).length === 24,
    "Only the export table may modify an existing file",
  );
  requireMatch(
    added.length === 24 && JSON.stringify(staged) === JSON.stringify(expected),
    "Expected exactly 24 source files and the shared package export",
  );
  for (const name of added) {
    const code = readFileSync(join(source, name), "utf8").replaceAll("\r\n", "\n");
    requireMatch(git("show", ":" + name).toString() === code, "Source mismatch in " + name);
  }
  const original = git("show", "HEAD:" + manifest).toString();
  const updated = original.replace(
    '  "exports": {\n',
    '  "exports": {\n    "./hub": "./src/hub/index.ts",\n',
  );
  requireMatch(git("show", ":" + manifest).toString() === updated, "Unexpected package export");
  git("diff", "--cached", "--check", "HEAD");
  git("apply", "--reverse", "--check", "--index", patch);
  console.log("Verified 24 matching source files and one export. SHA-256 " + digest);
}
