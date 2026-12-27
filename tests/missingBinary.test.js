const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const repoDir = path.join(__dirname, "..");
const missingBinary = "ChromeDriver binary not found at";
const installCommand = "npx chromedriver install";

describe("missing binary", () => {
  /** @type {string} */
  let packageDir;

  // a copy of the package, as the one in the repository may have a binary
  beforeEach(() => {
    packageDir = fs.mkdtempSync(path.join(os.tmpdir(), "chromedriver-test-"));
    for (const file of ["bin/chromedriver", "lib/chromedriver.js", "lib/missing-binary.js"]) {
      fs.mkdirSync(path.dirname(path.join(packageDir, file)), { recursive: true });
      fs.copyFileSync(path.join(repoDir, file), path.join(packageDir, file));
    }
  });
  afterEach(() => fs.rmSync(packageDir, { recursive: true, force: true }));

  /**
   * @param {string[]} args
   * @param {string} [pathVariable]
   */
  const runNode = (args, pathVariable = packageDir) => {
    // Windows may have it as Path, and a duplicate would make the one that is used unpredictable
    const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => name.toUpperCase() !== "PATH"));
    return spawnSync(process.execPath, args, {
      cwd: packageDir,
      encoding: "utf8",
      env: { ...env, PATH: pathVariable, NODE_PATH: path.join(repoDir, "node_modules") },
    });
  };

  it("bin explains how to install it and fails", () => {
    const { status, stderr } = runNode([path.join("bin", "chromedriver"), "--version"]);
    expect(status).toBe(1);
    expect(stderr).toContain(missingBinary);
    expect(stderr).toContain(installCommand);
    expect(stderr).not.toContain("ENOENT");
  });

  it("start explains how to install it and still fails when there is none in the PATH", () => {
    const { status, stderr } = runNode(["-e", "require('./lib/chromedriver').start()"]);
    expect(status).toBe(1);
    expect(stderr).toContain(missingBinary);
    expect(stderr).toContain(installCommand);
    expect(stderr).toContain("ENOENT");
  });

  it("start still sends the error to the listener of the caller", () => {
    const { status, stdout } = runNode([
      "-e",
      "require('./lib/chromedriver').start().on('error', err => console.log('caught', err.code))",
    ]);
    expect(status).toBe(0);
    expect(stdout).toContain("caught ENOENT");
  });

  // a script can't be spawned as chromedriver.exe on Windows
  (process.platform === "win32" ? it.skip : it)("start uses the one in the PATH without the message", () => {
    const binDir = path.join(packageDir, "global");
    fs.mkdirSync(binDir);
    fs.writeFileSync(path.join(binDir, "chromedriver"), "#!/bin/sh\necho global chromedriver\n", { mode: 0o755 });
    const { status, stdout, stderr } = runNode(["-e", "require('./lib/chromedriver').start()"], binDir);
    expect(status).toBe(0);
    expect(stdout).toContain("global chromedriver");
    expect(stderr).not.toContain(missingBinary);
  });
});
