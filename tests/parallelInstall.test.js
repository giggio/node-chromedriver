const { spawn } = require("node:child_process");
const { randomBytes } = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const repoDir = path.join(__dirname, "..");
const version = "159.0.0.0";
const binaryName = process.platform === "win32" ? "chromedriver.exe" : "chromedriver";

describe("parallel installs", () => {
  /** @type {string} */
  let root;
  /** @type {string} */
  let source;
  /** @type {Buffer} */
  let content;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "chromedriver-test-"));
    source = path.join(root, "source");
    // big enough for a partial copy to be seen, and it answers to --version where a script can be executed
    content = Buffer.concat([Buffer.from(`#!/bin/sh\necho 'ChromeDriver ${version} (fake)'\nexit 0\n`), randomBytes(20 * 1024 * 1024)]);
    fs.writeFileSync(source, content);
    fs.mkdirSync(path.join(root, "cache"));
  });
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

  /** @param {string} name */
  const createPackage = (name) => {
    const packageDir = path.join(root, name);
    fs.mkdirSync(path.join(packageDir, "lib"), { recursive: true });
    for (const file of ["install.js", "lib/chromedriver.js", "lib/missing-binary.js"])
      fs.copyFileSync(path.join(repoDir, file), path.join(packageDir, file));
    return packageDir;
  };
  /** @param {string} packageDir */
  const binaryOf = (packageDir) => path.join(packageDir, "lib", "chromedriver", binaryName);
  /**
   * @param {string} packageDir
   * @returns {Promise<{ status: number | null, output: string }>}
   */
  const install = (packageDir) =>
    new Promise((resolve, reject) => {
      const child = spawn(process.execPath, ["install.js"], {
        cwd: packageDir,
        env: {
          ...process.env,
          NODE_PATH: path.join(repoDir, "node_modules"),
          npm_config_tmp: path.join(root, "cache"),
          CHROMEDRIVER_VERSION: version,
          CHROMEDRIVER_FILEPATH: source,
        },
      });
      let output = "";
      child.stdout.on("data", (data) => (output += data));
      child.stderr.on("data", (data) => (output += data));
      child.on("error", reject);
      child.on("close", (status) => resolve({ status, output }));
    });
  /** @param {string} dir */
  const filesIn = (dir) =>
    fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => e.name);

  it.each([
    ["the same package", 1],
    ["packages that share the cache", 4],
  ])("all succeed in %s", async (_, packageCount) => {
    const packages = Array.from({ length: packageCount }, (_, i) => createPackage(`package${i}`));
    const results = await Promise.all(Array.from({ length: 8 }, (_, i) => install(packages[i % packageCount])));
    const failures = results.filter(({ status }) => status !== 0).map(({ output }) => output);
    expect(failures).toEqual([]);
    for (const packageDir of packages) {
      expect(fs.readFileSync(binaryOf(packageDir)).equals(content)).toBe(true);
      expect(filesIn(path.join(packageDir, "lib", "chromedriver"))).toEqual([binaryName]);
    }
    expect(filesIn(path.join(root, "cache"))).toEqual([binaryName]);
  }, 60000);

  it("never leaves the package without a complete binary when installing again", async () => {
    const packageDir = createPackage("package");
    await install(packageDir);
    let isInstalling = true;
    const installs = Promise.all(Array.from({ length: 4 }, () => install(packageDir))).finally(() => (isInstalling = false));
    const sizes = new Set();
    while (isInstalling) {
      sizes.add(fs.statSync(binaryOf(packageDir), { throwIfNoEntry: false })?.size);
      await new Promise((resolve) => setTimeout(resolve, 1));
    }
    await installs;
    expect([...sizes]).toEqual([content.length]);
  }, 60000);
});
