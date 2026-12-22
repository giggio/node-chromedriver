const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { Readable } = require("node:stream");
const axios = require("axios");
const process = require("node:process");
const console = require("node:console");

describe("install", () => {
  const mockProcess = {
    ...process,
    env: {
      NODE_ENV: "test",
    },
    exit: jest.fn(),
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
  /** @type {import('../install')} */
  let installer;
  beforeEach(() => {
    const Installer = require("../install");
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
  it("platform linux not x64 fails", () => {
    mockProcess.platform = "linux";
    // @ts-expect-error This is on purpose
    mockProcess.arch = "ppc";
    expect(installer.getPlatform("120.0.0")).toBeUndefined();
    expect(mockProcess.exit.mock.calls).toHaveLength(2);
    expect(mockConsole.error.mock.calls).toHaveLength(2);
  });
  it("fails with unexpected platform", () => {
    mockProcess.platform = "android";
    mockProcess.arch = "arm64";
    expect(installer.getPlatform("120.0.0")).toBeUndefined();
    expect(mockProcess.exit.mock.calls).toHaveLength(1);
    expect(mockConsole.error.mock.calls).toHaveLength(1);
  });
  it.each([
    ["win32", "x64", "120.0.0", "win64"],
    ["win32", "x86", "114.0.0", "win32"],
    ["win32", "x64", "114.0.0", "win32"],
    ["linux", "arm64", "114.0.0", "linux64"],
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
    expect(mockProcess.exit.mock.calls).toHaveLength(0);
    expect(mockConsole.error.mock.calls).toHaveLength(0);
  });
  it.each([
    ["darwin", "x64", "116.0.0", false, "mac-x64"],
    ["darwin", "x64", "114.0.0", false, "mac64"],
    ["darwin", "x64", "105.0.0", true, "mac64_m1"],
    ["darwin", "x64", "116.0.0", true, "mac-arm64"],
    ["darwin", "x64", "114.0.0", true, "mac_arm64"],
    ["freebsd", "arm64", "116.0.0", false, "mac-arm64"],
    ["darwin", "arm64", "116.0.0", false, "mac-arm64"],
    ["darwin", "arm64", "114.0.0", false, "mac_arm64"],
    ["darwin", "arm64", "105.0.0", false, "mac64_m1"],
  ])(
    "finds platform for Mac %s/%s, version %s, emulated rosetta is %s is %s",
    (platform, arch, version, isEmulatedRosettaEnvironment, result) => {
      // @ts-expect-error String works
      mockProcess.platform = platform;
      // @ts-expect-error String works
      mockProcess.arch = arch;
      mockInstall.isEmulatedRosettaEnvironment = isEmulatedRosettaEnvironment;
      expect(installer.getPlatform(version)).toBe(result);
      expect(mockProcess.exit.mock.calls).toHaveLength(0);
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
