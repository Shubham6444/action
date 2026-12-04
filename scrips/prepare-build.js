const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

function regularFile(file) {
  const stat = fs.lstatSync(file, { throwIfNoEntry: false });
  if (!stat) return false;
  if (!stat.isFile()) throw new Error(path.basename(file) + " must be a regular file.");
  return true;
}

function prepare(root) {
  const detector = path.join(__dirname, "..", "detect.js");
  const report = JSON.parse(execFileSync(process.execPath, [detector, root, "--build-only"], { encoding: "utf8" }));
  const plan = report.production;
  for (const warning of report.warnings) console.error(warning);
  if (!["generated", "unchanged"].includes(plan?.status)) {
    throw new Error("No usable production Dockerfile. Check the detector warnings or add a root Dockerfile.");
  }

  const dockerfile = plan.template === "existing-dockerfile" ? "Dockerfile" : "Dockerfile.production";
  if (!regularFile(path.join(root, dockerfile))) throw new Error(dockerfile + " is missing.");
  const ignore = path.join(root, dockerfile + ".dockerignore");
  const fallback = path.join(root, ".dockerignore");
  const current = regularFile(ignore) ? ignore : regularFile(fallback) ? fallback : null;
  const original = current ? fs.readFileSync(current, "utf8").trimEnd() : "";
  fs.writeFileSync(ignore, [
    original, "# PixelForge build context exclusions", ".git", "**/.git",
    ".env*", "**/.env*",
    "!.env.example", "!.env.sample", "!**/.env.example", "!**/.env.sample", "",
  ].join("\n"));

  const port = plan.port || 8080;
  const type = report.frameworks[0] || report.applicationTypes[0] || "Unknown";
  fs.appendFileSync(process.env.GITHUB_OUTPUT, [
    "strategy=docker", "type=" + type, "dockerfile=" + dockerfile, "port=" + port, "",
  ].join("\n"));
  console.log("Building " + type + " with " + dockerfile + " on application port " + port + ".");
}

try {
  prepare(path.resolve(process.argv[2]));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
