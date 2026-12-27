const { randomUUID } = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const { setTimeout: sleep } = require("node:timers/promises");

const refreshInterval = 5000;
const staleAfter = 30000;
const pollInterval = 200;

/**
 * Runs the action while holding the lock file, so other processes wait for it.
 * An abandoned lock is taken over, and then two processes may rarely hold it together. Use it to avoid repeated work,
 * the action has to be safe without it.
 * @template T
 * @param {string} lockPath
 * @param {() => Promise<T>} action
 * @returns {Promise<T>}
 */
async function withLockFile(lockPath, action) {
  const content = JSON.stringify({ id: randomUUID(), hostname: os.hostname(), pid: process.pid });
  await acquire(lockPath, content);
  const refresh = setInterval(() => {
    const now = new Date();
    fs.utimes(lockPath, now, now, () => {});
  }, refreshInterval);
  refresh.unref();
  try {
    return await action();
  } finally {
    clearInterval(refresh);
    // it is from another process if this one stopped for too long, as when the computer sleeps
    if (read(lockPath) === content)
      fs.rmSync(lockPath, { force: true });
  }
}

/**
 * @param {string} lockPath
 * @param {string} content
 */
async function acquire(lockPath, content) {
  const start = Date.now();
  for (let isFirstAttempt = true; ; isFirstAttempt = false) {
    try {
      // wx fails if the file exists, and only one process can create it
      fs.writeFileSync(lockPath, content, { flag: "wx" });
      return;
    } catch (/** @type {any} */ error) {
      // Windows fails with the other two for a moment while the file is being deleted
      if (!["EEXIST", "EPERM", "EACCES"].includes(error.code))
        throw error;
      if (error.code !== "EEXIST" && !fs.existsSync(lockPath) && Date.now() - start > staleAfter)
        throw error;
    }
    if (isAbandoned(lockPath)) {
      fs.rmSync(lockPath, { force: true });
      continue;
    }
    if (isFirstAttempt)
      console.log(`Waiting for another install, which has the lock file '${lockPath}'.`);
    await sleep(pollInterval);
  }
}

/** @param {string} lockPath */
function isAbandoned(lockPath) {
  const stat = fs.statSync(lockPath, { throwIfNoEntry: false });
  if (!stat)
    return false;
  if (Date.now() - stat.mtimeMs > staleAfter)
    return true;
  try {
    const { hostname, pid } = JSON.parse(read(lockPath) ?? "");
    // a pid means nothing in another computer or container
    return hostname === os.hostname() && !isRunning(pid);
  } catch {
    return false; // it was created but its content was not written yet
  }
}

/** @param {number} pid */
function isRunning(pid) {
  try {
    process.kill(pid, 0); // only checks if it exists
    return true;
  } catch (/** @type {any} */ error) {
    return error.code !== "ESRCH";
  }
}

/** @param {string} filePath */
function read(filePath) {
  try {
    return fs.readFileSync(filePath, "utf8");
  } catch {
    return undefined;
  }
}

module.exports = { withLockFile };
