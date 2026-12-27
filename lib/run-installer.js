const console = require("node:console");
const process = require("node:process");
const Installer = require("./installer");

/** Installs and ends the process if it fails. Used by the install script and by the `chromedriver install` command. */
async function runInstaller() {
  try {
    await new Installer().install();
  } catch (err) {
    console.error("ChromeDriver installation failed", err);
    process.exit(1);
  }
}

module.exports = { runInstaller };
