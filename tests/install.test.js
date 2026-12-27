const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { Readable } = require("node:stream");
const { inspect } = require("node:util");
const axios = require("axios");
const process = require("node:process");
const console = require("node:console");

describe("install", () => {
  const mockProcess = {
    ...process,
    env: {
      NODE_ENV: "test",
    },
    exit: jest.fn(() => {
      throw new Error("The installer should not exit the process");
    }),
  };
  const mockConsole = {
    ...console,
    error: jest.fn(),
  };
  const mockInstall = {
    isEmulatedRosettaEnvironment: false,
  };
  jest.mock("node:process", () => mockProcess);
  jest.mock("node:console", () => mockConsole);
  jest.mock("proxy-agent", () => ({ ProxyAgent: jest.fn() }));
  beforeAll(() => {});
  /** @type {import('../lib/installer')} */
  let installer;
  beforeEach(() => {
    const Installer = require("../lib/installer");
    installer = new Installer();
    installer.isEmulatedRosettaEnvironment = jest.fn(
      () => mockInstall.isEmulatedRosettaEnvironment,
    );
  });
  afterEach(() => jest.resetAllMocks());
  afterAll(() => jest.restoreAllMocks());
  it("rejects a download interrupted after the first chunk", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "chromedriver-"));
    const error = new Error("connection reset");
    const data = Readable.from((async function* () {
      yield Buffer.from("partial");
      throw error;
    })());
    const request = jest.spyOn(axios, "request").mockResolvedValue({ data });
    try {
      await expect(installer.requestBinary({}, path.join(dir, "driver.zip"))).rejects.toBe(error);
    } finally {
      request.mockRestore();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
  it("rejects a failed request with the response, without the request", async () => {
    const response = { status: 404, data: Readable.from([Buffer.from("not here")]) };
    const error = Object.assign(new Error("status 404"), { response, config: { proxy: "secret" } });
    const request = jest.spyOn(axios, "request").mockRejectedValue(error);
    try {
      /** @type {any} */
      const failure = await installer.requestBinary({}, "driver.zip").catch((/** @type {any} */ err) => err);
      expect(failure.message).toMatch(/status 404[^]*not here/);
      expect(inspect(failure)).not.toContain("secret");
    } finally {
      request.mockRestore();
    }
  });
  it.each([
    ["the download url", () => installer.getDownloadUrl("https://cdn", "1.2.3", "linux64"), "https://cdn/chrome-for-testing/1.2.3.json"],
    ["the latest version", () => installer.getChromeDriverVersion("https://cdn"), "https://cdn/chrome-for-testing/last-known-good-versions.json"],
    ["a major version", () => installer.getChromeDriverVersion("https://cdn", 150), "https://cdn/chrome-for-testing/latest-versions-per-milestone.json"],
  ])("rejects a failed request for %s with the url, without the response", async (_, getMetadata, url) => {
    const error = Object.assign(new Error("status 404"), { response: { status: 404, data: "<html>" } });
    const request = jest.spyOn(axios, "request").mockRejectedValue(error);
    try {
      /** @type {any} */
      const failure = await getMetadata().catch((/** @type {any} */ err) => err);
      expect(failure.message).toBe(`Error requesting '${url}': status 404`);
      expect(inspect(failure)).not.toContain("<html>");
    } finally {
      request.mockRestore();
    }
  });
  describe("when the target can't be replaced, as in Windows when it is running", () => {
    /** @type {string} */
    let dir;
    /** @type {string} */
    let source;
    /** @type {string} */
    let target;
    /** @type {jest.SpyInstance} */
    let rename;
    beforeEach(() => {
      dir = fs.mkdtempSync(path.join(os.tmpdir(), "chromedriver-test-"));
      source = path.join(dir, "source");
      target = path.join(dir, "target");
      fs.writeFileSync(source, "new");
      rename = jest.spyOn(fs, "renameSync").mockImplementation(() => {
        throw Object.assign(new Error("operation not permitted"), { code: "EPERM" });
      });
    });
    afterEach(() => {
      rename.mockRestore();
      fs.rmSync(dir, { recursive: true, force: true });
    });
    it("succeeds if it is already the same file", async () => {
      fs.writeFileSync(target, "new");
      await installer.moveIntoPlace(source, target);
      expect(rename).toHaveBeenCalledTimes(1);
    });
    it("tries again and then fails if it is a different file", async () => {
      fs.writeFileSync(target, "old");
      await expect(installer.moveIntoPlace(source, target)).rejects.toThrow("operation not permitted");
      expect(rename).toHaveBeenCalledTimes(10);
    });
    it("keeps the current file and leaves no temporary one", async () => {
      fs.writeFileSync(target, "old");
      await expect(installer.copyIntoPlace(source, target)).rejects.toThrow("operation not permitted");
      expect(fs.readFileSync(target, "utf8")).toBe("old");
      expect(fs.readdirSync(dir).sort()).toEqual(["source", "target"]);
    });
  });
  it.each([
    ["a major version that does not exist", 999, { milestones: {} }, "Could not find ChromeDriver 999 in 'https://cdn'."],
    ["a major version without the metadata", 150, "<html>", "Could not find ChromeDriver 150 in 'https://cdn'."],
    ["the latest version without the metadata", undefined, "<html>", "Could not find the latest version of ChromeDriver in 'https://cdn'."],
  ])("rejects %s", async (_, majorVersion, data, message) => {
    const request = jest.spyOn(axios, "request").mockResolvedValue({ data });
    try {
      await expect(installer.getChromeDriverVersion("https://cdn", majorVersion)).rejects.toThrow(message);
    } finally {
      request.mockRestore();
    }
  });
  it("rejects a major version before 115 without a request", async () => {
    const request = jest.spyOn(axios, "request");
    try {
      await expect(installer.getChromeDriverVersion("https://cdn", 114)).rejects.toThrow("ChromeDriver 114 is not supported");
      expect(request).not.toHaveBeenCalled();
    } finally {
      request.mockRestore();
    }
  });
  it("platform linux on riscv64 fails without a file path", () => {
    mockProcess.platform = "linux";
    mockProcess.arch = "riscv64";
    expect(() => installer.getPlatform("120.0.0")).toThrow("CHROMEDRIVER_FILEPATH=/path/to/chromedriver npm install");
  });
  it("platform linux not x64 fails", () => {
    mockProcess.platform = "linux";
    // @ts-expect-error This is on purpose
    mockProcess.arch = "ppc";
    expect(() => installer.getPlatform("120.0.0")).toThrow("Only Linux 64 bits supported.");
  });
  it("fails with unexpected platform", () => {
    mockProcess.platform = "android";
    mockProcess.arch = "arm64";
    expect(() => installer.getPlatform("120.0.0")).toThrow("Unexpected platform or architecture: android arm64");
  });
  it.each([
    ["win32", "x64", "120.0.0", "win64"],
    ["win32", "x86", "120.0.0", "win32"],
    ["linux", "arm64", "115.0.0", "linux64"],
    ["linux", "arm64", "153.0.8000.0", "linux64"],
    ["linux", "arm64", "153.0.8001.0", "linux-arm64"],
    ["linux", "arm64", "158.0.8127.88", "linux-arm64"],
    ["linux", "x64", "158.0.8127.88", "linux64"],
    ["linux", "s390x", "158.0.8127.88", "linux64"],
  ])("finds platform for %s/%s, version %s is %s", (platform, arch, version, result) => {
    // @ts-expect-error String works
    mockProcess.platform = platform;
    // @ts-expect-error String works
    mockProcess.arch = arch;
    expect(installer.getPlatform(version)).toBe(result);
    expect(mockConsole.error.mock.calls).toHaveLength(0);
  });
  it.each([
    ["darwin", "x64", "116.0.0", false, "mac-x64"],
    ["darwin", "x64", "116.0.0", true, "mac-arm64"],
    ["freebsd", "arm64", "116.0.0", false, "mac-arm64"],
    ["darwin", "arm64", "116.0.0", false, "mac-arm64"],
  ])(
    "finds platform for Mac %s/%s, version %s, emulated rosetta is %s is %s",
    (platform, arch, version, isEmulatedRosettaEnvironment, result) => {
      // @ts-expect-error String works
      mockProcess.platform = platform;
      // @ts-expect-error String works
      mockProcess.arch = arch;
      mockInstall.isEmulatedRosettaEnvironment = isEmulatedRosettaEnvironment;
      expect(installer.getPlatform(version)).toBe(result);
      expect(mockConsole.error.mock.calls).toHaveLength(0);
    },
  );
  it.each([
    [undefined, true],
    ["true", true],
    ["", false],
    ["false", false],
  ])("with npm_config_strict_ssl as %j certificate validation is %s", (strictSsl, rejectUnauthorized) => {
    const { ProxyAgent } = require("proxy-agent");
    mockProcess.env = { NODE_ENV: "test", npm_config_strict_ssl: strictSsl };
    installer.getRequestOptions("https://localhost/file.zip");
    expect(ProxyAgent).toHaveBeenCalledWith(expect.objectContaining({ rejectUnauthorized }));
  });
});
