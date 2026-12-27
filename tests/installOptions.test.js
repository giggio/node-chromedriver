const chromedriver = require("../lib/chromedriver");
const Installer = require("../lib/installer");

jest.mock("proxy-agent", () => ({ ProxyAgent: jest.fn() }));
jest.mock("@testim/chrome-version", () => ({ getChromeVersion: jest.fn(async () => "150.0.0.1") }));

describe("install options", () => {
  const originalEnv = process.env;
  beforeEach(() => {
    process.env = { ...originalEnv };
    jest.spyOn(console, "log").mockImplementation(() => {});
  });
  afterEach(() => {
    process.env = originalEnv;
    jest.restoreAllMocks();
  });

  it.each([
    ["the option", { filePath: "option" }, "option"],
    ["the environment variable", {}, "variable"],
    ["the environment variable when the option is undefined", { filePath: undefined }, "variable"],
  ])("uses %s", (_, options, expected) => {
    process.env.CHROMEDRIVER_FILEPATH = "variable";
    process.env.npm_package_config_chromedriver_filepath = "config";
    expect(new Installer(options).getSetting("filePath")).toBe(expected);
  });

  it("overrides an environment variable with false", () => {
    process.env.CHROMEDRIVER_FORCE_DOWNLOAD = "true";
    expect(new Installer({ forceDownload: false }).getSetting("forceDownload")).toBe("false");
  });

  /** @param {import("../lib/installer").InstallOptions} [options] */
  const getInstalledVersion = async (options) => {
    const verify = jest
      .spyOn(Installer.prototype, "verifyIfChromedriverIsAvailableAndHasCorrectVersion")
      .mockResolvedValue(true);
    jest.spyOn(Installer.prototype, "getChromeDriverVersion").mockResolvedValue("150.0.0.0");
    await chromedriver.install(options);
    return verify.mock.calls[0]?.[0];
  };

  it.each([
    ["installs the version of the package without options", {}, undefined, chromedriver.version],
    ["installs the version in the options", {}, { version: "151.0.0.0" }, "151.0.0.0"],
    ["detects the version", {}, { detectVersion: true }, "150.0.0.0"],
    ["does not detect if there is a version in the options", { DETECT_CHROMEDRIVER_VERSION: "true" }, { version: "151.0.0.0" }, "151.0.0.0"],
    ["respects CHROMEDRIVER_SKIP_DOWNLOAD", { CHROMEDRIVER_SKIP_DOWNLOAD: "true" }, {}, undefined],
    ["can override CHROMEDRIVER_SKIP_DOWNLOAD", { CHROMEDRIVER_SKIP_DOWNLOAD: "true" }, { skipDownload: false }, chromedriver.version],
  ])("%s", async (_, env, options, expected) => {
    Object.assign(process.env, env);
    expect(await getInstalledVersion(options)).toBe(expected);
  });

  it("rejects options that do not exist", async () => {
    // @ts-expect-error This is on purpose
    await expect(chromedriver.install({ detectversion: true })).rejects.toThrow("Unknown options: detectversion.");
  });

  it("rejects when it fails, without exiting", async () => {
    await expect(chromedriver.install({ version: "113.0.0.0" })).rejects.toThrow("ChromeDriver 113 is not supported");
  });
});
