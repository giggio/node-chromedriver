/**
 * @param {string} binaryPath
 */
function getMissingBinaryMessage(binaryPath) {
  return `ChromeDriver binary not found at '${binaryPath}'.
The install script of the chromedriver package downloads it, so it probably did not run or did not finish.
NPM 12 and newer block install scripts until you approve them. To approve it and download ChromeDriver, run:

  npm install-scripts approve chromedriver --no-allow-scripts-pin
  npm rebuild chromedriver

On older versions of NPM you only need the last command.
See https://github.com/giggio/node-chromedriver#npm-12-and-newer`;
}

module.exports = { getMissingBinaryMessage };
