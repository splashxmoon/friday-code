/**
 * Talk to Friday's ears for the app being packaged (src/hear-pick.ts), into build/hear/<os>-<arch>, which electron-builder puts in
 * the app as Resources/hear (extraResources in package.json and scripts/oss-export.mts):
 *   Mac:      hear/hear.swift compiled with swiftc into friday-hear (Apple's speech recognition, on the Mac only), with hear/Info.plist
 *             linked in: macOS refuses speech recognition to a program without its usage line
 *   Windows:  hear/hear.ps1 as it is (System.Speech in Windows PowerShell; nothing to compile)
 *   Linux:    nothing: Friday hears with its own Whisper model
 *
 *   npx tsx scripts/hear-bundle.mts                    this computer's system and chip
 *   FRIDAY_HEAR_TARGETS=mac-arm64,mac-x64,win-x64 npx tsx scripts/hear-bundle.mts
 *
 * Without swiftc (a Mac with no Xcode tools) the Mac part is skipped, saying so: that app hears with Whisper.
 */
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const src = path.join(root, "hear");
const here = `${process.platform === "darwin" ? "mac" : process.platform === "win32" ? "win" : "linux"}-${os.arch()}`;
const targets = (process.env.FRIDAY_HEAR_TARGETS || here).split(",").map((t) => t.trim()).filter(Boolean);

let swiftc = "";
if (process.platform === "darwin") {
  try {
    execFileSync("xcrun", ["--find", "swiftc"], { stdio: "ignore" });
    swiftc = "xcrun";
  } catch {
    swiftc = "";
  }
}

for (const t of targets) {
  const [o, a] = t.split("-");
  const out = path.join(root, "build", "hear", t);
  rmSync(out, { recursive: true, force: true });
  if (o === "win") {
    mkdirSync(out, { recursive: true });
    copyFileSync(path.join(src, "hear.ps1"), path.join(out, "hear.ps1"));
    console.log(`[hear] ${t}: hear.ps1`);
    continue;
  }
  if (o !== "mac") {
    console.log(`[hear] ${t}: none (Friday hears with Whisper)`);
    continue;
  }
  if (!swiftc) {
    console.log(`[hear] ${t}: swiftc isn't here, so this Mac app hears with Whisper.`);
    continue;
  }
  mkdirSync(out, { recursive: true });
  const arch = a === "x64" ? "x86_64" : "arm64";
  execFileSync(swiftc, ["swiftc", "-O", "-target", `${arch}-apple-macos12.0`, "-o", path.join(out, "friday-hear"), "-Xlinker", "-sectcreate", "-Xlinker", "__TEXT", "-Xlinker", "__info_plist", "-Xlinker", path.join(src, "Info.plist"), path.join(src, "hear.swift")], { stdio: "inherit" });
  if (!existsSync(path.join(out, "friday-hear"))) throw new Error(`[hear] ${t}: swiftc made nothing`);
  console.log(`[hear] ${t}: friday-hear`);
}
