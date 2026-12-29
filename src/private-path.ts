// Private key and raw-report output policy. Read only fixed local metadata;
// no shell, no arbitrary executable, no printed inspection output.
import { lstatSync, realpathSync, fstatSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { spawnSync } from "node:child_process";

function require(condition: unknown): asserts condition {
  if (!condition) throw new Error("Private file or directory could not be verified secure.");
}

function noExtendedAcl(path: string): void {
  if (process.platform === "darwin") {
    // -e prints ACL entries even if an @ extended-attribute indicator
    // hides the + ACL marker. -b escapes nonprinting name characters.
    const r = spawnSync("/bin/ls", ["-ldeb", "--", path], {
      encoding: "utf8", timeout: 4000, maxBuffer: 16384, env: { LC_ALL: "C" }, shell: false,
    });
    require(!r.error && r.status === 0 && !r.stderr);
    const text = r.stdout.trimEnd();
    require(!text.includes("\n") && /^[d-][rwxStTs-]{9}(?:@| )\s*\d+\s/.test(text));
  } else if (process.platform === "linux") {
    const r = spawnSync("/usr/bin/getfacl", ["-cp", "--", path], {
      encoding: "utf8", timeout: 4000, maxBuffer: 16384, env: { LC_ALL: "C" }, shell: false,
    });
    require(!r.error && r.status === 0 && !r.stderr);
    const lines = r.stdout.trim().split("\n");
    require(lines.length === 3 && lines.every(line => /^(?:user|group|other)::[rwx-]{3}$/.test(line)) &&
      new Set(lines.map(line => line.split(":")[0])).size === 3);
  } else {
    throw new Error("Private mode is unavailable on this platform; ACL verification is unsupported.");
  }
}

export function privateDirectory(path: string): string {
  require(typeof process.getuid === "function");
  // Canonicalize intermediate system aliases, reject final directory link.
  const supplied = lstatSync(path);
  require(supplied.isDirectory() && !supplied.isSymbolicLink());
  const real = realpathSync(path);
  const stat = lstatSync(real);
  require(stat.isDirectory() && !stat.isSymbolicLink() && stat.uid === process.getuid() &&
    !(stat.mode & 0o077) && stat.dev === supplied.dev && stat.ino === supplied.ino);
  noExtendedAcl(real);
  const after = lstatSync(real);
  require(after.dev === stat.dev && after.ino === stat.ino && after.uid === stat.uid &&
    after.mode === stat.mode && after.ctimeMs === stat.ctimeMs && after.isDirectory());
  return real;
}

export function privateDestination(file: string): string {
  const absolute = resolve(file);
  return join(privateDirectory(dirname(absolute)), basename(absolute));
}

export function privateRegular(file: string, fd?: number): string {
  const real = privateDestination(file);
  const stat = lstatSync(real);
  require(stat.isFile() && !stat.isSymbolicLink() && stat.nlink === 1 &&
    typeof process.getuid === "function" && stat.uid === process.getuid() &&
    !(stat.mode & 0o077));
  if (fd !== undefined) {
    const opened = fstatSync(fd);
    require(opened.isFile() && opened.dev === stat.dev && opened.ino === stat.ino);
  }
  noExtendedAcl(real);
  const after = lstatSync(real);
  require(after.dev === stat.dev && after.ino === stat.ino && after.uid === stat.uid &&
    after.mode === stat.mode && after.ctimeMs === stat.ctimeMs && after.nlink === 1 && after.isFile());
  if (fd !== undefined) {
    const opened = fstatSync(fd);
    require(opened.dev === after.dev && opened.ino === after.ino && opened.ctimeMs === after.ctimeMs);
  }
  return real;
}
