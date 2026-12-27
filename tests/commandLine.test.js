const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

describe("install.js from the command line", () => {
  /** @type {string} */
  let tempDir;
  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "chromedriver-test-"));
  });
  afterEach(() => fs.rmSync(tempDir, { recursive: true, force: true }));

  /** @param {NodeJS.ProcessEnv} env */
  const install = (env) =>
    spawnSync(process.execPath, [path.join(__dirname, "..", "install.js")], {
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
});
