/**
 * @param {string} binaryPath
 */
function getMissingBinaryMessage(binaryPath) {
  return `ChromeDriver binary not found at '${binaryPath}'.
The install script of the chromedriver package downloads it, so it probably did not run or did not finish.
NPM 12 and newer block install scripts until you approve them. To download ChromeDriver now, run:

  npx chromedriver install

To not have to do it again after every install, see:
https://github.com/giggio/node-chromedriver#npm-12-and-newer`;
}

module.exports = { getMissingBinaryMessage };
