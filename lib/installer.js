'use strict';
// @ts-check

const fs = require('node:fs');
const { randomUUID } = require('node:crypto');
const { setTimeout: sleep } = require('node:timers/promises');
const helper = require('./chromedriver');
const { withLockFile } = require('./lock-file');
const axios = require('axios');
const path = require('node:path');
const child_process = require('node:child_process');
const os = require('node:os');
const { ProxyAgent } = require('proxy-agent');
const { finished, pipeline } = require('node:stream/promises');
const AdmZip = require("adm-zip");
const { getChromeVersion } = require('@testim/chrome-version');
const { compareVersions } = require('compare-versions');
const process = require('node:process');
const console = require('node:console');

/**
 * @typedef {Object} InstallOptions
 * @property {string} [version] a version, LATEST, or LATEST_ and a major version, like LATEST_150
 * @property {boolean} [detectVersion] use the version of the installed Chrome
 * @property {boolean} [includeChromium] also look for Chromium when detecting the version
 * @property {boolean} [forceDownload] download even if it is already installed or in the cache
 * @property {boolean} [skipDownload] do nothing
 * @property {string} [filePath] a zip file or a binary to use instead of downloading
 * @property {string} [cdnUrl] where the metadata is
 * @property {string} [cdnBinariesUrl] where the binaries are
 */

/** @type {Record<keyof InstallOptions, string>} */
const settingNames = {
  version: 'chromedriver_version',
  detectVersion: 'detect_chromedriver_version',
  includeChromium: 'include_chromium',
  forceDownload: 'chromedriver_force_download',
  skipDownload: 'chromedriver_skip_download',
  filePath: 'chromedriver_filepath',
  cdnUrl: 'chromedriver_cdnurl',
  cdnBinariesUrl: 'chromedriver_cdnbinariesurl',
};

const workDirectoryPrefix = 'install-';
// the first one in Chrome for Testing
const oldestMajorVersion = 115;

class Installer {
  /**
   * @param {InstallOptions} [options] they override the environment variables
   */
  constructor(options = {}) {
    const unknownOptions = Object.keys(options).filter(name => !Object.hasOwn(settingNames, name));
    if (unknownOptions.length > 0)
      throw new TypeError(`Unknown options: ${unknownOptions.join(', ')}. The options are: ${Object.keys(settingNames).join(', ')}.`);
    this.options = options;
  }

  /**
   * @param {keyof InstallOptions} optionName
   * @returns {string | undefined}
   */
  getSetting(optionName) {
    const option = this.options[optionName];
    if (option != null)
      return String(option);
    const name = settingNames[optionName];
    return process.env[name.toUpperCase()] ??
      process.env[`npm_package_config_${name}`] ??
      process.env[`npm_config_${name}`];
  }

  async install() {
    const skipDownload = (this.getSetting('skipDownload') === 'true');
    if (skipDownload) {
      console.log('The download is set to be skipped (CHROMEDRIVER_SKIP_DOWNLOAD), skipping installation.');
      return;
    }
    const cdnUrl = (this.getSetting('cdnUrl') || 'https://googlechromelabs.github.io').replace(/\/+$/, '');
    let chromedriverVersion = this.getSetting('version') || helper.version;
    // a version in the options also overrides an environment variable that asks to detect it
    const isDetectionOverridden = this.options.version != null && this.options.detectVersion == null;
    const detectChromedriverVersion = !isDetectionOverridden && this.getSetting('detectVersion') === 'true';
    if (detectChromedriverVersion) {
      const includeChromium = (this.getSetting('includeChromium') === 'true');
      // Refer http://chromedriver.chromium.org/downloads/version-selection
      const chromeVersion = await getChromeVersion(includeChromium);
      console.log("Your Chrome version is " + chromeVersion);
      const versionMatch = /^(.*?)\.\d+$/.exec(chromeVersion);
      if (versionMatch) {
        chromedriverVersion = await this.getChromeDriverVersion(cdnUrl, parseInt(versionMatch[1]));
        console.log("Compatible ChromeDriver version is " + chromedriverVersion);
      }
    } else if (chromedriverVersion === 'LATEST') {
      chromedriverVersion = await this.getChromeDriverVersion(cdnUrl);
    } else {
      const latestReleaseForVersionMatch = chromedriverVersion.match(/LATEST_(\d+)/);
      if (latestReleaseForVersionMatch) {
        chromedriverVersion = await this.getChromeDriverVersion(cdnUrl, parseInt(latestReleaseForVersionMatch[1]));
      }
    }
    this.checkIfVersionIsSupported(parseInt(chromedriverVersion));
    const isInstalled = !this.getSetting('filePath') &&
      await this.verifyIfChromedriverIsAvailableAndHasCorrectVersion(chromedriverVersion, helper.path);
    if (isInstalled)
      return;
    const cacheDirectory = this.findSuitableTempDirectory(chromedriverVersion);
    const platform = this.getPlatform(chromedriverVersion);
    const chromedriverBinaryFileName = process.platform === 'win32' ? 'chromedriver.exe' : 'chromedriver';
    // the path inside the zip file, which is also the one in the cache
    const relativeBinaryPath = path.join(`chromedriver-${platform}`, chromedriverBinaryFileName);
    const cachedBinaryPath = path.join(cacheDirectory, relativeBinaryPath);
    const initialFileId = this.getFileId(cachedBinaryPath);
    const isAvailable = () => this.verifyIfChromedriverIsAvailableAndHasCorrectVersion(chromedriverVersion, cachedBinaryPath);
    if (!await isAvailable()) {
      await withLockFile(path.join(cacheDirectory, 'install.lock'), async () => {
        const configuredFilePath = this.getSetting('filePath');
        // The file is only replaced when it is complete, so there is no need to run it, which fails when the operating
        // system does not have its dependencies. With a configured file the other install may have used a different one.
        const wasJustDownloaded = !configuredFilePath && this.getFileId(cachedBinaryPath) !== initialFileId;
        if (wasJustDownloaded) {
          console.log('Another install just downloaded ChromeDriver, using it.');
          return;
        }
        console.log('Current existing ChromeDriver binary is unavailable, proceeding with download and extraction.');
        this.removeAbandonedWorkDirectories(cacheDirectory);
        // nothing incomplete can be in the final path, as other installs may be reading it
        const workDirectory = fs.mkdtempSync(path.join(cacheDirectory, workDirectoryPrefix));
        try {
          let downloadedFile = configuredFilePath;
          if (downloadedFile) {
            console.log('Using file: ', downloadedFile);
          } else {
            downloadedFile = this.getDownloadFilePath(workDirectory, platform);
            await this.downloadFile(cdnUrl, downloadedFile, chromedriverVersion, platform);
          }
          const extractedBinaryPath = path.join(workDirectory, relativeBinaryPath);
          this.extractDownload(workDirectory, extractedBinaryPath, downloadedFile);
          await this.moveIntoPlace(extractedBinaryPath, cachedBinaryPath);
        } finally {
          fs.rmSync(workDirectory, { recursive: true, force: true });
        }
      });
    }
    await this.copyIntoPlace(cachedBinaryPath, helper.path);
    console.log('Done. ChromeDriver binary available at', helper.path);
  }

  /**
   * @param {number} majorVersion
   */
  checkIfVersionIsSupported(majorVersion) {
    if (majorVersion < oldestMajorVersion)
      throw new Error(
        `ChromeDriver ${majorVersion} is not supported, the oldest supported version is ${oldestMajorVersion}. ` +
        'The last version of this package that supports older ones is 159.0.4: npm install chromedriver@159.0.4'
      );
  }

  /**
   * @param {string} chromedriverVersion
   */
  getPlatform(chromedriverVersion) {
    const thePlatform = process.platform;
    if (thePlatform === 'linux') {
      if (process.arch === 'arm64') {
        // Chrome for Testing first published linux-arm64 drivers in 153.0.8001.0.
        return compareVersions(chromedriverVersion, '153.0.8001.0') < 0 ? 'linux64' : 'linux-arm64';
      } else if (process.arch === 's390x' || process.arch === 'x64') {
        return 'linux64';
      } else if (process.arch === 'riscv64') {
        // Check if --chromedriver_filepath is provided via env vars
        const configuredfilePath = this.getSetting('filePath');
        if (!configuredfilePath) {
          throw new Error(
            'RISC-V detected: No official Chromedriver binary is available for RISC-V 64-bit. ' +
            'Please provide a local Chromedriver binary using the CHROMEDRIVER_FILEPATH environment variable. ' +
            'Example: CHROMEDRIVER_FILEPATH=/path/to/chromedriver npm install chromedriver. ' +
            'You may need to build Chromedriver from source or obtain it from a third-party source.'
          );
        }
        // Return a placeholder platform; actual file will come from configuredfilePath
        return 'linux64'; // Compatible with downstream logic, though download is skipped
      } else {
        throw new Error('Only Linux 64 bits supported.');
      }
    } else if (thePlatform === 'darwin' || thePlatform === 'freebsd') {
      const osxPlatform = this.getMacOsRealArch();

      if (!osxPlatform) {
        throw new Error('Only Mac 64 bits supported.');
      }

      return osxPlatform;
    } else if (thePlatform === 'win32') {
      return (process.arch === 'x64') ? 'win64' : 'win32';
    }
    throw new Error(`Unexpected platform or architecture: ${process.platform} ${process.arch}`);
  }

  /**
   * @param {string} cdnUrl
   * @param {string} downloadedFile
   * @param {string} chromedriverVersion
   * @param {string} platform
   */
  async downloadFile(cdnUrl, downloadedFile, chromedriverVersion, platform) {
    const cdnBinariesUrl = (this.getSetting('cdnBinariesUrl'))?.replace(/\/+$/, '');
    const url = cdnBinariesUrl
      ? `${cdnBinariesUrl}/${chromedriverVersion}/${platform}/${path.basename(downloadedFile)}`
      : await this.getDownloadUrl(cdnUrl, chromedriverVersion, platform);
    if (!url) {
      throw new Error(`Download url could not be found for version ${chromedriverVersion} and platform '${platform}'`);
    }
    console.log('Downloading from file: ', url);
    await this.requestBinary(this.getRequestOptions(url), downloadedFile);
  }

  /**
   * @param {string} dirToLoadTo
   * @param {string} platform
   */
  getDownloadFilePath(dirToLoadTo, platform) {
    const downloadedFile = path.resolve(dirToLoadTo, `chromedriver-${platform}.zip`);
    console.log('Saving to file:', downloadedFile);
    return downloadedFile;
  }

  /**
   * @param {string} chromedriverVersion
   * @param {string} chromedriverBinaryFilePath
   */
  verifyIfChromedriverIsAvailableAndHasCorrectVersion(chromedriverVersion, chromedriverBinaryFilePath) {
    if (!fs.existsSync(chromedriverBinaryFilePath))
      return Promise.resolve(false);
    const forceDownload = this.getSetting('forceDownload') === 'true';
    if (forceDownload)
      return Promise.resolve(false);
    console.log('ChromeDriver binary exists. Validating...');
    /** @type {Deferred<boolean>} */
    const deferred = new Deferred();
    try {
      fs.accessSync(chromedriverBinaryFilePath, fs.constants.X_OK);
      const cp = child_process.spawn(chromedriverBinaryFilePath, ['--version']);
      let str = '';
      cp.stdout.on('data', data => str += data);
      cp.on('error', () => deferred.resolve(false));
      cp.on('close', code => {
        if (code !== 0)
          return deferred.resolve(false);
        const parts = str.split(' ');
        if (parts.length < 3)
          return deferred.resolve(false);
        if (parts[1].startsWith(chromedriverVersion)) {
          console.log(`ChromeDriver is already available at '${chromedriverBinaryFilePath}'.`);
          return deferred.resolve(true);
        }
        deferred.resolve(false);
      });
    }
    catch {
      deferred.resolve(false);
    }
    return deferred.promise;
  }

  /**
   * The XDG default for when XDG_CACHE_HOME is not set.
   * @returns {string | undefined}
   */
  getUserCacheDirectory() {
    try {
      const cacheDir = path.join(os.homedir(), '.cache');
      const stat = fs.statSync(cacheDir);
      const uid = process.geteuid?.();
      // sudo may keep HOME, and then root would run a binary from a directory another user controls
      const isOwnedByUser = uid === undefined || stat.uid === uid;
      return stat.isDirectory() && isOwnedByUser ? cacheDir : undefined;
    } catch {
      return undefined;
    }
  }

  /**
   * In a directory where every user can write, like /tmp, another user could plant a binary for us to run.
   * There, use a sub-directory only the current user can access.
   * @param {string} tempDir
   */
  getPrivateTempDirectory(tempDir) {
    const uid = process.geteuid?.(); // undefined on Windows, where the temp directory is already per user
    const tempDirStat = fs.statSync(tempDir, { throwIfNoEntry: false });
    const isShared = tempDirStat && (tempDirStat.mode & 0o002);
    if (uid === undefined || !isShared)
      return tempDir;

    const privateDir = path.join(tempDir, `chromedriver-${uid}`);
    try {
      fs.mkdirSync(privateDir, { mode: 0o700 });
    } catch (/** @type {any} */ e) {
      if (e.code !== 'EEXIST')
        throw e;
    }
    // lstat, so that a planted symlink is rejected
    const stat = fs.lstatSync(privateDir);
    const isPrivate = stat.isDirectory() && stat.uid === uid && !(stat.mode & 0o077);
    return isPrivate ? privateDir : fs.mkdtempSync(`${privateDir}-`);
  }

  /**
   * @param {string} chromedriverVersion
   */
  findSuitableTempDirectory(chromedriverVersion) {
    const candidateTmpDirs = [
      process.env.npm_config_tmp,
      process.env.XDG_CACHE_HOME || this.getUserCacheDirectory(),
      // Platform specific default, including TMPDIR/TMP/TEMP env
      os.tmpdir(),
      path.join(process.cwd(), 'tmp')
    ];

    for (const tempDir of candidateTmpDirs) {
      if (!tempDir) continue;
      let candidatePath = path.join(tempDir, 'chromedriver', chromedriverVersion);
      try {
        candidatePath = path.join(this.getPrivateTempDirectory(tempDir), 'chromedriver', chromedriverVersion);
        fs.mkdirSync(candidatePath, { recursive: true });
        const testFile = path.join(candidatePath, randomUUID() + '.tmp');
        fs.writeFileSync(testFile, 'test');
        fs.unlinkSync(testFile);
        return candidatePath;
      } catch (/** @type {any} */e) {
        console.log(candidatePath, 'is not writable:', e.message);
      }
    }
    throw new Error('Can not find a writable tmp directory, please report issue on https://github.com/giggio/chromedriver/issues/ with as much information as possible.');
  }

  getRequestOptions(downloadPath) {
    /** @type import('axios').AxiosRequestConfig */
    const options = { url: downloadPath, method: "GET" };
    const urlParts = new URL(downloadPath);
    const isHttps = urlParts.protocol === 'https:';

    if (isHttps) {
      // Use certificate authority settings from npm
      let ca = process.env.npm_config_ca;
      if (ca)
        console.log('Using npmconf ca.');

      if (!ca && process.env.npm_config_cafile) {
        try {
          ca = fs.readFileSync(process.env.npm_config_cafile, { encoding: 'utf8' });
        } catch (e) {
          console.error('Could not read cafile', process.env.npm_config_cafile, e);
        }
        console.log('Using npmconf cafile.');
      }
      // npm 7+ only sets this variable when strict-ssl is not the default (true), and sets it to '' when it is false.
      const strictSsl = !['', 'false'].includes(process.env.npm_config_strict_ssl ?? 'true');
      options.httpsAgent = new ProxyAgent({
        rejectUnauthorized: strictSsl,
        ca: ca
      });
      options.proxy = false;
    } else {
      const { getProxyForUrl } = require("proxy-from-env");
      const proxyUrl = getProxyForUrl(downloadPath);
      if (proxyUrl) {
        const proxyUrlParts = new URL(proxyUrl);
        if (proxyUrlParts.hostname && proxyUrlParts.protocol)
          options.proxy = {
            host: proxyUrlParts.hostname,
            port: proxyUrlParts.port ? parseInt(proxyUrlParts.port) : 80,
            protocol: proxyUrlParts.protocol
          };
      }
    }

    // Use specific User-Agent
    if (process.env.npm_config_user_agent) {
      options.headers = { 'User-Agent': process.env.npm_config_user_agent };
    }

    return options;
  }

  /**
   * @param {string} url
   */
  async requestMetadata(url) {
    try {
      return await axios.request(this.getRequestOptions(url));
    } catch (/** @type {any} */ error) {
      // with the axios error as the cause, logging this error would print the whole request and response
      // eslint-disable-next-line preserve-caught-error
      throw new Error(`Error requesting '${url}': ${error.message}`);
    }
  }

  /**
   * @param {string} cdnUrl
   * @param {number} [majorVersion]
   * @returns {Promise<string>}
   */
  async getChromeDriverVersion(cdnUrl, majorVersion) {
    if (majorVersion != null)
      this.checkIfVersionIsSupported(majorVersion);
    console.log('Finding Chromedriver version.');
    let chromedriverVersion;
    if (majorVersion != null) {
      const response = await this.requestMetadata(`${cdnUrl}/chrome-for-testing/latest-versions-per-milestone.json`);
      chromedriverVersion = response.data?.milestones?.[majorVersion.toString()]?.version;
    } else {
      const response = await this.requestMetadata(`${cdnUrl}/chrome-for-testing/last-known-good-versions.json`);
      chromedriverVersion = response.data?.channels?.Stable?.version;
    }
    if (!chromedriverVersion)
      throw new Error(`Could not find ${majorVersion == null ? 'the latest version of ChromeDriver' : `ChromeDriver ${majorVersion}`} in '${cdnUrl}'.`);
    console.log(`Chromedriver version is ${chromedriverVersion}.`);
    return chromedriverVersion;
  }

  /**
   * @param {string} cdnUrl
   * @param {string} version
   * @param {string} platform
   * @returns {Promise<[string]>}
   */
  async getDownloadUrl(cdnUrl, version, platform) {
    const getUrlUrl = `${cdnUrl}/chrome-for-testing/${version}.json`;
    const response = await this.requestMetadata(getUrlUrl);
    const url = response.data?.downloads?.chromedriver?.find((/** @type {{ platform: string; }} */ c) => c.platform == platform)?.url;
    return url;
  }

  /**
   *
   * @param {import('axios').AxiosRequestConfig} requestOptions
   * @param {string} filePath
   */
  async requestBinary(requestOptions, filePath) {
    let response;
    try {
      response = await axios.request({ responseType: 'stream', ...requestOptions });
    } catch (/** @type {any} */ error) {
      let errorData = '';
      if (error && error.response) {
        if (error.response.status)
          console.error('Error status code:', error.response.status);
        if (error.response.data) {
          error.response.data.on('data', data => errorData += data.toString('utf8'));
          try {
            await finished(error.response.data);
          } catch (error) {
            console.error('Error downloading entire response:', error);
          }
        }
      }
      // with the axios error as the cause, logging this error would print the whole request and response
      // eslint-disable-next-line preserve-caught-error
      throw new Error(`Error with http(s) request:\n${error}\nError data:\n${errorData}`);
    }
    let count = 0;
    let notifiedCount = 0;
    response.data.on('data', data => {
      count += data.length;
      if ((count - notifiedCount) > 1024 * 1024) {
        console.log('Received ' + Math.floor(count / 1024) + 'K...');
        notifiedCount = count;
      }
    });
    response.data.on('end', () => console.log('Received ' + Math.floor(count / 1024) + 'K total.'));
    await pipeline(response.data, fs.createWriteStream(filePath));
  }

  /**
   * @param {string} dirToExtractTo
   * @param {string} chromedriverBinaryFilePath
   * @param {string} downloadedFile
   */
  extractDownload(dirToExtractTo, chromedriverBinaryFilePath, downloadedFile) {
    if (path.extname(downloadedFile) !== '.zip') {
      fs.mkdirSync(path.dirname(chromedriverBinaryFilePath), { recursive: true });
      fs.copyFileSync(downloadedFile, chromedriverBinaryFilePath);
      console.log('Skipping zip extraction - binary file found.');
      return;
    }
    console.log(`Extracting zip contents to ${dirToExtractTo}.`);
    try {
      // without keeping the original permissions every file is extracted as 0666, writable by any user
      new AdmZip(path.resolve(downloadedFile)).extractAllTo(dirToExtractTo, true, true);
    } catch (error) {
      throw new Error('Error extracting archive: ' + error, { cause: error });
    }
  }

  /**
   * Changes when the file is replaced, even by one with the same content.
   * @param {string} filePath
   */
  getFileId(filePath) {
    const stat = fs.statSync(filePath, { throwIfNoEntry: false });
    return stat && `${stat.ino} ${stat.ctimeMs}`;
  }

  /**
   * They are left behind when an install is killed.
   * @param {string} cacheDirectory
   */
  removeAbandonedWorkDirectories(cacheDirectory) {
    const oneHour = 60 * 60 * 1000;
    for (const name of fs.readdirSync(cacheDirectory)) {
      const directory = path.join(cacheDirectory, name);
      const stat = fs.statSync(directory, { throwIfNoEntry: false });
      // the lock can't guarantee that a recent one is not in use
      if (name.startsWith(workDirectoryPrefix) && stat?.isDirectory() && Date.now() - stat.mtimeMs > oneHour)
        fs.rmSync(directory, { recursive: true, force: true });
    }
  }

  /**
   * Copies to a temporary name and then renames, so targetPath never has an incomplete file.
   * @param {string} sourcePath
   * @param {string} targetPath
   */
  async copyIntoPlace(sourcePath, targetPath) {
    console.log(`Copying from ${sourcePath} to target path ${targetPath}`);
    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
    const temporaryPath = `${targetPath}.${randomUUID()}`;
    try {
      await fs.promises.copyFile(sourcePath, temporaryPath);
      if (process.platform !== 'win32')
        fs.chmodSync(temporaryPath, 0o755);
      await this.moveIntoPlace(temporaryPath, targetPath);
    } finally {
      fs.rmSync(temporaryPath, { force: true });
    }
  }

  /**
   * Both paths have to be in the same file system.
   * @param {string} sourcePath
   * @param {string} targetPath
   */
  async moveIntoPlace(sourcePath, targetPath) {
    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
    const maxAttempts = 10;
    for (let attempt = 1; ; attempt++) {
      try {
        fs.renameSync(sourcePath, targetPath);
        return;
      } catch (/** @type {any} */ error) {
        // Windows does not replace a file that is running or open. It is fine if it is already the same file,
        // otherwise wait, as another install may be about to close it.
        if (!['EPERM', 'EACCES', 'EBUSY'].includes(error.code))
          throw error;
        if (this.haveSameContent(sourcePath, targetPath))
          return;
        if (attempt === maxAttempts)
          throw error;
        await sleep(100);
      }
    }
  }

  /**
   * @param {string} firstPath
   * @param {string} secondPath
   */
  haveSameContent(firstPath, secondPath) {
    try {
      return fs.readFileSync(firstPath).equals(fs.readFileSync(secondPath));
    } catch {
      return false;
    }
  }

  getMacOsRealArch() {
    if (process.arch === 'arm64' || this.isEmulatedRosettaEnvironment())
      return 'mac-arm64';

    if (process.arch === 'x64')
      return 'mac-x64';

    return null;
  }

  isEmulatedRosettaEnvironment() {
    const archName = child_process.spawnSync('uname', ['-m']).stdout.toString().trim();

    if (archName === 'x86_64') {
      const proc = child_process.spawnSync('sysctl', ['-in', 'sysctl.proc_translated']);

      // When run with `-in`, the return code is 0 even if there is no `sysctl.proc_translated`
      if (proc.status) {
        throw new Error('Unexpected return code from sysctl: ' + proc.status);
      }

      // If there is no `sysctl.proc_translated` (i.e. not rosetta) then nothing is printed to
      // stdout
      if (!proc.stdout) {
        return false;
      }

      const processTranslated = proc.stdout.toString().trim();

      return processTranslated === '1';
    }

    return false;
  }

}

/**
 * @template T
 */
class Deferred {
  constructor() {
    /** @type {(value: T | PromiseLike<T>) => void} */
    this.resolve = () => { };
    /** @type {(reason?: unknown) => void} */
    this.reject = () => { };
    /** @type {Promise<T>} */
    this.promise = new Promise((resolve, reject) => {
      this.resolve = resolve;
      this.reject = reject;
    });
    Object.freeze(this);
  }
}

module.exports = Installer;
