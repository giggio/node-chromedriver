const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { setTimeout: sleep } = require("node:timers/promises");
const { withLockFile } = require("../lib/lock-file");

describe("lock file", () => {
  /** @type {string} */
  let dir;
  /** @type {string} */
  let lockPath;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "chromedriver-test-"));
    lockPath = path.join(dir, "install.lock");
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  /** @param {Object} content */
  const plantLock = (content) => fs.writeFileSync(lockPath, JSON.stringify(content));
  const hostname = os.hostname();
  const deadPid = spawnSync(process.execPath, ["-e", ""]).pid;

  it("runs one action at a time and removes the file", async () => {
    let running = 0;
    let maxRunning = 0;
    const action = async () => {
      maxRunning = Math.max(maxRunning, ++running);
      await sleep(20);
      running--;
    };
    await Promise.all(Array.from({ length: 5 }, () => withLockFile(lockPath, action)));
    expect(maxRunning).toBe(1);
    expect(fs.readdirSync(dir)).toEqual([]);
  });

  it("removes the file and rejects when the action fails", async () => {
    await expect(withLockFile(lockPath, async () => {
      throw new Error("no network");
    })).rejects.toThrow("no network");
    expect(fs.readdirSync(dir)).toEqual([]);
  });

  it("takes over the lock of a process that is not running anymore", async () => {
    plantLock({ hostname, pid: deadPid });
    expect(await withLockFile(lockPath, async () => "done")).toBe("done");
  });

  it("takes over a lock that was not refreshed", async () => {
    plantLock({ hostname, pid: process.pid });
    const old = new Date(Date.now() - 60000);
    fs.utimesSync(lockPath, old, old);
    expect(await withLockFile(lockPath, async () => "done")).toBe("done");
  });

  it.each([
    ["of a running process", { hostname, pid: process.pid }],
    ["of another computer", { hostname: `not-${hostname}`, pid: deadPid }],
  ])("waits for a recent lock %s", async (_, content) => {
    plantLock(content);
    const action = jest.fn(async () => {});
    const result = withLockFile(lockPath, action);
    await sleep(500);
    expect(action).not.toHaveBeenCalled();
    fs.rmSync(lockPath);
    await result;
    expect(action).toHaveBeenCalledTimes(1);
  });

  it("does not remove the lock if another process took it over", async () => {
    await withLockFile(lockPath, async () => plantLock({ hostname, pid: 1 }));
    expect(fs.existsSync(lockPath)).toBe(true);
  });
});
