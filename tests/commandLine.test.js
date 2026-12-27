const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const repoDir = path.join(__dirname, "..");

describe.each([
  ["install.js", [path.join(repoDir, "install.js")]],
  ["chromedriver install", [path.join(repoDir, "bin", "chromedriver"), "install"]],
])("%s", (_, command) => {
  /** @type {string} */
  let tempDir;
  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "chromedriver-test-"));
  });
  afterEach(() => fs.rmSync(tempDir, { recursive: true, force: true }));

  /** @param {NodeJS.ProcessEnv} env */
  const install = (env) =>
    spawnSync(process.execPath, command, {
      encoding: "utf8",
      env: { ...process.env, npm_config_tmp: tempDir, ...env },
    });

  it("exits with 0 when the download is skipped", () => {
    const { status, stdout } = install({ CHROMEDRIVER_SKIP_DOWNLOAD: "true" });
    expect(status).toBe(0);
    expect(stdout).toContain("skipping installation");
    expect(fs.readdirSync(tempDir)).toHaveLength(0);
  });

  it("exits with 1 and logs the error when the installation fails", () => {
    // it fails when extracting, before it touches the binary in lib
    const { status, stderr } = install({ CHROMEDRIVER_FILEPATH: path.join(tempDir, "missing.zip") });
    expect(status).toBe(1);
    expect(stderr).toContain("ChromeDriver installation failed");
    expect(stderr).toContain("Error extracting archive");
  });

  it.each(["113.0.5672.63", "LATEST_113"])("explains what to do when the version is too old (%s)", (version) => {
    const { status, stderr } = install({ CHROMEDRIVER_VERSION: version });
    expect(status).toBe(1);
    expect(stderr).toContain("ChromeDriver 113 is not supported, the oldest supported version is 115.");
    expect(stderr).toContain("npm install chromedriver@159.0.4");
    expect(fs.readdirSync(tempDir)).toHaveLength(0);
  });
});

describe("bin/chromedriver", () => {
  it("rejects arguments after install, as they would be ignored", () => {
    const { status, stderr } = spawnSync(process.execPath, [path.join(repoDir, "bin", "chromedriver"), "install", "LATEST"], { encoding: "utf8" });
    expect(status).toBe(1);
    expect(stderr).toContain("does not take arguments");
  });
});
