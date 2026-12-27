const AdmZip = require("adm-zip");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

jest.mock("proxy-agent", () => ({ ProxyAgent: jest.fn() }));

const uid = process.geteuid?.();
const version = "159.0.0";
/** @param {string} file */
const modeOf = (file) => fs.statSync(file).mode & 0o777;

// Windows has no POSIX owners and permissions
(uid === undefined ? describe.skip : describe)("temp directory", () => {
  const Installer = require("../lib/installer");
  const installer = new Installer();
  const originalEnv = process.env;
  /** @type {string} */
  let root;
  /** @type {string} */
  let home;
  /** @type {string} */
  let shared;
  /** @type {string} */
  let privateDir;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "chromedriver-test-"));
    home = path.join(root, "home");
    shared = path.join(root, "shared");
    privateDir = path.join(shared, `chromedriver-${uid}`);
    fs.mkdirSync(home);
    fs.mkdirSync(shared);
    fs.chmodSync(shared, 0o1777);
    process.env = { ...originalEnv };
    delete process.env.npm_config_tmp;
    delete process.env.XDG_CACHE_HOME;
    jest.spyOn(os, "homedir").mockReturnValue(home);
    jest.spyOn(os, "tmpdir").mockReturnValue(shared);
  });
  afterEach(() => {
    jest.restoreAllMocks();
    process.env = originalEnv;
    fs.rmSync(root, { recursive: true, force: true });
  });
  /** @param {string} dir */
  const versionDir = (dir) => path.join(dir, "chromedriver", version);

  it("uses ~/.cache when it exists", () => {
    const cache = path.join(home, ".cache");
    fs.mkdirSync(cache, { mode: 0o755 });
    expect(installer.findSuitableTempDirectory(version)).toBe(versionDir(cache));
    expect(fs.readdirSync(shared)).toEqual([]);
  });
  it("prefers XDG_CACHE_HOME to ~/.cache", () => {
    fs.mkdirSync(path.join(home, ".cache"));
    const xdg = path.join(root, "xdg");
    fs.mkdirSync(xdg, { mode: 0o755 });
    process.env.XDG_CACHE_HOME = xdg;
    expect(installer.findSuitableTempDirectory(version)).toBe(versionDir(xdg));
  });
  it("falls back to the temp directory without creating ~/.cache", () => {
    expect(installer.findSuitableTempDirectory(version)).toBe(versionDir(privateDir));
    expect(fs.readdirSync(home)).toEqual([]);
  });
  it("falls back to the temp directory when ~/.cache is a file", () => {
    fs.writeFileSync(path.join(home, ".cache"), "");
    expect(installer.findSuitableTempDirectory(version)).toBe(versionDir(privateDir));
  });
  it("falls back to the temp directory when there is no home", () => {
    jest.spyOn(os, "homedir").mockImplementation(() => {
      throw new Error("no home");
    });
    expect(installer.findSuitableTempDirectory(version)).toBe(versionDir(privateDir));
  });
  it("does not use ~/.cache of another user", () => {
    fs.mkdirSync(path.join(home, ".cache"));
    jest.spyOn(process, "geteuid").mockReturnValue(Number(uid) + 1);
    expect(installer.getUserCacheDirectory()).toBeUndefined();
  });
  it("reuses the same private directory in a shared directory", () => {
    const first = installer.findSuitableTempDirectory(version);
    expect(modeOf(privateDir)).toBe(0o700);
    expect(installer.findSuitableTempDirectory(version)).toBe(first);
    expect(fs.readdirSync(shared)).toEqual([path.basename(privateDir)]);
  });
  it.each([
    ["a symlink", () => fs.symlinkSync(home, privateDir)],
    ["a file", () => fs.writeFileSync(privateDir, "")],
    ["a directory open to others", () => {
      fs.mkdirSync(privateDir);
      fs.chmodSync(privateDir, 0o777);
    }],
  ])("uses a new directory when %s has the name of the private one", (_, plant) => {
    plant();
    const dir = installer.getPrivateTempDirectory(shared);
    expect(dir.startsWith(`${privateDir}-`)).toBe(true);
    expect(modeOf(dir)).toBe(0o700);
  });
  it("uses a new directory when another user owns the private one", () => {
    const otherUid = Number(uid) + 1;
    const planted = path.join(shared, `chromedriver-${otherUid}`);
    fs.mkdirSync(planted, { mode: 0o700 });
    jest.spyOn(process, "geteuid").mockReturnValue(otherUid);
    expect(installer.getPrivateTempDirectory(shared).startsWith(`${planted}-`)).toBe(true);
  });
  it("extracts the binary executable and writable only by its owner", () => {
    const zip = new AdmZip();
    zip.addFile("chromedriver", Buffer.from("x"), "", 0o755);
    const zipPath = path.join(root, "chromedriver.zip");
    zip.writeZip(zipPath);
    installer.extractDownload(root, path.join(root, "chromedriver"), zipPath);
    expect(modeOf(path.join(root, "chromedriver"))).toBe(0o755);
  });
  it("installs the binary executable whatever its original permissions are", async () => {
    const source = path.join(root, "source");
    const target = path.join(root, "lib", "chromedriver");
    fs.writeFileSync(source, "x", { mode: 0o600 });
    await installer.copyIntoPlace(source, target);
    expect(modeOf(target)).toBe(0o755);
  });
  it("removes only the old work directories", () => {
    const old = new Date(Date.now() - 2 * 60 * 60 * 1000);
    for (const name of ["install-old", "install-recent", "chromedriver-linux64"])
      fs.mkdirSync(path.join(shared, name));
    fs.utimesSync(path.join(shared, "install-old"), old, old);
    fs.utimesSync(path.join(shared, "chromedriver-linux64"), old, old);
    installer.removeAbandonedWorkDirectories(shared);
    expect(fs.readdirSync(shared).sort()).toEqual(["chromedriver-linux64", "install-recent"]);
  });
});
