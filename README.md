# ChromeDriver

[![Build app](https://github.com/giggio/node-chromedriver/actions/workflows/build.yml/badge.svg)](https://github.com/giggio/node-chromedriver/actions/workflows/build.yml)
[![npm](https://img.shields.io/npm/dt/chromedriver.svg)](https://www.npmjs.com/package/chromedriver)

An NPM wrapper for Selenium [ChromeDriver](https://sites.google.com/chromium.org/driver/).

## Building and Installing

```bash
npm install chromedriver
```

Or grab the source and

```bash
node ./install.js
```

What this is really doing is just grabbing a particular "blessed" (by
this module) version of ChromeDriver. As new versions are released
and vetted, this module will be updated accordingly.

The package has been set up to fetch and run ChromeDriver for MacOS (darwin),
Linux based platforms (as identified by Node.js), and Windows.  If you
spot any platform weirdness, let us know or send a patch.

### NPM 12 and newer

Starting with version 12, NPM blocks the install scripts of your dependencies. This package downloads ChromeDriver in
its install script, so you will only get a warning and there will be no binary.

There are two ways to solve it. **Choose only one**, you don't need both:

- Run the `chromedriver install` command before your tests. This is the simplest one;
- Approve the install script, so NPM runs it when it installs the package, as it did before version 12.

#### Option 1: run the command

Add it to your `package.json`. You don't need to approve the install script, and it works on every version of NPM:

```json
{
  "scripts": {
    "pretest": "chromedriver install"
  }
}
```

See [Installing with a command or from code](#installing-with-a-command-or-from-code) for the details.

#### Option 2: approve the install script

With this one you don't need the `pretest` script. Add chromedriver to `allowScripts` in your `package.json` before
installing:

```json
{
  "allowScripts": {
    "chromedriver": true
  }
}
```

Or, if chromedriver is already installed, approve the script and run it. This changes `allowScripts` for you:

```bash
npm install-scripts approve chromedriver --no-allow-scripts-pin
npm rebuild chromedriver
```

Without `--no-allow-scripts-pin` NPM approves only the version that is installed, and you will have to approve it again
every time you update chromedriver.

If you use any of the environment variables below, also set them when running `npm rebuild`.

### Installing with a command or from code

The `chromedriver install` command does the same as the install script. If the right version is already installed it does
nothing, so you can run it every time. To run it outside of a script in your `package.json`:

```bash
npx chromedriver install
```

The command uses the same [configuration](#configuration-methods) and does not take arguments. When you run it from a
script in your `package.json`, you can also use `config`, which works on every operating system:

```json
{
  "config": {
    "detect_chromedriver_version": "true"
  },
  "scripts": {
    "pretest": "chromedriver install"
  }
}
```

You can also install it from code:

```javascript
const chromedriver = require('chromedriver');

await chromedriver.install({ version: 'LATEST' });
```

All the options are optional, and they override the environment variables:

| Option | Environment variable |
| --- | --- |
| `version` | `CHROMEDRIVER_VERSION` |
| `detectVersion` | `DETECT_CHROMEDRIVER_VERSION` |
| `includeChromium` | `INCLUDE_CHROMIUM` |
| `forceDownload` | `CHROMEDRIVER_FORCE_DOWNLOAD` |
| `skipDownload` | `CHROMEDRIVER_SKIP_DOWNLOAD` |
| `filePath` | `CHROMEDRIVER_FILEPATH` |
| `cdnUrl` | `CHROMEDRIVER_CDNURL` |
| `cdnBinariesUrl` | `CHROMEDRIVER_CDNBINARIESURL` |

It returns a promise, which is rejected if the installation fails. If you use Jest, call it in `globalSetup`, and not in
the test files.

## Configuration Methods

You can configure chromedriver using any of the following methods. The installer will check all of these, in order of
precedence:

- Environment variables in uppercase (e.g., `CHROMEDRIVER_VERSION`)
- `.npmrc` entries in lowercase (e.g., `chromedriver_version=LATEST`)

This applies to all options such as:

- `chromedriver_version`
- `chromedriver_cdnurl`
- `chromedriver_cdnbinariesurl`
- `chromedriver_skip_download`
- `chromedriver_force_download`
- `chromedriver_filepath`
- `detect_chromedriver_version`
- `include_chromium`

But not to native npm config options, which can be set as per
[NPM's documentation](https://docs.npmjs.com/cli/using-npm/config).

For example, to set the version, you can use:

```bash
CHROMEDRIVER_VERSION=LATEST npm install chromedriver
```

You can also add it to your `.npmrc`, but the NPM team is
[discouraging it](https://github.com/npm/cli/issues/8153).
It still works on version 12, with a warning, and will stop working in a future version:

```ini
chromedriver_version=LATEST
```

You can also use arguments, but only up to version 11. Version 12 fails with an error:

```bash
npm install chromedriver --chromedriver_version=LATEST
```

These last two way to configure the installation will be removed from this package a few months after the NPM
team removes support for them.

Setting these options under `config` in your `package.json` does not work for the install script. NPM only gives it the
`config` from chromedriver's own `package.json`, not from yours. It works with the
[`chromedriver install` command](#installing-with-a-command-or-from-code).

### Force download

By default this package, when installed, will search for an existing
Chromedriver binary in your configured temp directory. If found, and it is the
correct version, it will simply copy it to your node_modules directory. You can
force it to always download with the environment variable `CHROMEDRIVER_FORCE_DOWNLOAD`:

```bash
CHROMEDRIVER_FORCE_DOWNLOAD=true npm install chromedriver
```

The first of these directories that is writable is used:

1. The one in `npm_config_tmp`.
2. The one in `XDG_CACHE_HOME`, or `~/.cache` if the variable is not set and the
   directory exists and belongs to the current user.
3. The operating system temp directory, like `/tmp`.
4. `tmp` in the package directory.

If every user can write to the directory, as in `/tmp`, only a private
sub-directory of it, `chromedriver-<user id>`, is used. A binary placed directly in
`/tmp` is ignored, use [a custom binaries file](#custom-binaries-file) instead.

### Custom binaries url

This allows you to use your own endpoints for metadata and binaries. It is useful in air gapped
scenarios or if you have download restrictions, such as firewalls.

There are two urls that need to be configured, one for metadata and one for binaries.
The one for metadata is the "CDN url", and the one for binaries is the "CDN binaries url".
See [Chrome for Testing](https://googlechromelabs.github.io/chrome-for-testing/) to understand
how these urls work.

#### Config

For metadata use `chromedriver_cdnurl`. The default is `https://googlechromelabs.github.io`. You need to either supply
the binary download endpoint, or the binaries url config, see below.

For binaries use `chromedriver_cdnbinariesurl`. The default is to search for the download url using
`$chromedriver_cdnurl/chrome-for-testing/[version].json`, which forms a URL like:
<https://googlechromelabs.github.io/chrome-for-testing/122.0.6261.57.json>.

The resulting url will be something like:
<https://storage.googleapis.com/chrome-for-testing-public/122.0.6261.57/linux64/chromedriver-linux64.zip>.

Keep in mind that this last url is just an example and it might change (as it has happened in the past).

Use the environment variables `CHROMEDRIVER_CDNURL` and `CHROMEDRIVER_CDNBINARIESURL`:

```bash
CHROMEDRIVER_CDNURL=https://cdn.npmmirror.com/binaries CHROMEDRIVER_CDNBINARIESURL=https://cdn.npmmirror.com/binaries/chrome-for-testing npm install chromedriver
```

Or use the legacy arguments:

```bash
npm install chromedriver --chromedriver_cdnurl=https://cdn.npmmirror.com/binaries --chromedriver_cdnbinariesurl=https://cdn.npmmirror.com/binaries/chrome-for-testing
```

Or add these properties to your [`.npmrc`](https://docs.npmjs.com/cli/configuring-npm/npmrc) file:

```ini
chromedriver_cdnurl=https://cdn.npmmirror.com/binaries
chromedriver_cdnbinariesurl=https://cdn.npmmirror.com/binaries/chrome-for-testing
```

### Custom binaries file

To get the chromedriver from the filesystem instead of a web request use the environment variable
`CHROMEDRIVER_FILEPATH`:

```bash
CHROMEDRIVER_FILEPATH=/path/to/chromedriver-mac-arm64.zip npm install chromedriver
```

Or the legacy methods:

```bash
npm install chromedriver --chromedriver_filepath=/path/to/chromedriver-mac-arm64.zip
```

Or add property to your [`.npmrc`](https://docs.npmjs.com/files/npmrc) file.

```ini
chromedriver_filepath=/path/to/chromedriver-mac-arm64.zip
```

This variable can be used to set either a `.zip` file or the binary itself, eg:

```bash
CHROMEDRIVER_FILEPATH=/bin/chromedriver
```

### Installing on RISC-V 64-bit Systems

Chromedriver does not provide an official binary for RISC-V 64-bit architectures. To install on a RISC-V system, you must supply your own Chromedriver binary using the `CHROMEDRIVER_FILEPATH` environment variable. For example:

```bash
CHROMEDRIVER_FILEPATH=/path/to/chromedriver npm install chromedriver
```

### Custom download options

Install through a proxy.

```bash
npm config set proxy http://[user:pwd]@domain.tld:port
npm config set https-proxy http://[user:pwd]@domain.tld:port
```

Use different User-Agent.

```bash
npm config set user-agent "Mozilla/5.0 (X11; Linux x86_64; rv:52.0) Gecko/20100101 Firefox/52.0"
```

### Skipping chromedriver download

You may wish to skip the downloading of the chromedriver binary file, for example if you know for certain that it is already there or if you want to use a system binary and just use this module as an interface to interact with it.

To achieve this use the environment variable `CHROMEDRIVER_SKIP_DOWNLOAD`:

```bash
CHROMEDRIVER_SKIP_DOWNLOAD=true npm install chromedriver
```

Or using the legacy method, via argument:

```bash
npm install chromedriver --chromedriver_skip_download=true
```

Or adding a property to your [`.npmrc`](https://docs.npmjs.com/files/npmrc) file.

```ini
chromedriver_skip_download=true
```

### Versioning

The NPM package version tracks the version of chromedriver that will be installed,
with an additional build number that is used for revisions to the installer.
You can use the package version number to install a specific version, or use the
setting to a specific version. If there is a new Chromedriver version available which is not yet available as a version
of `node-chromedriver`, the npm command `npm run update-chromedriver` in this repository can be used to make the
required updates to this module, please submit the change as a PR. To always install the latest version of Chromedriver,
use `LATEST` as the version number:

```bash
CHROMEDRIVER_VERSION=LATEST npm install chromedriver
```

Or using the legacy method:

```bash
npm install chromedriver --chromedriver_version=LATEST
```

Or adding the property to your [`.npmrc`](https://docs.npmjs.com/files/npmrc) file.

```ini
chromedriver_version=LATEST
```

You can force the latest release for a specific major version by specifying `LATEST_{VERSION_NUMBER}`:

```bash
CHROMEDRIVER_VERSION=LATEST_150 npm install chromedriver
```

You can also force a different version of chromedriver by replacing `LATEST` with a version number:

```bash
CHROMEDRIVER_VERSION=150.0.7871.124 npm install chromedriver
```

#### Versions before 115

If the installation fails with this error, you are asking for a version of ChromeDriver that is too old:

```text
ChromeDriver 113 is not supported, the oldest supported version is 115.
```

Google changed how ChromeDriver is published in version 115 (July 2023), and this package does not support the old way
anymore. If you still need an older ChromeDriver, use the last version of this package that supports it, with the same
options:

```bash
CHROMEDRIVER_VERSION=LATEST_113 npm install chromedriver@159.0.4
```

If you did not ask for an old version, check if you are using `detect_chromedriver_version` with an old Chrome.

### Detect ChromeDriver Version

The NPM package version may not be always compatible to your Chrome version.
To get the chromedriver that corresponds to the version of Chrome installed,
use the environment variable `DETECT_CHROMEDRIVER_VERSION`:

```bash
DETECT_CHROMEDRIVER_VERSION=true npm install chromedriver
```

Or the legacy method with the argument:

```bash
npm install chromedriver --detect_chromedriver_version=true
```

Or add property to your [`.npmrc`](https://docs.npmjs.com/files/npmrc) file.

```ini
detect_chromedriver_version=true
```

**Note:** When the property `detect_chromedriver_version` is provided,
`chromedriver_version` and `chromedriver_filepath` properties are ignored.

### Include Chromium

If you don't have Chrome installed, you can check for the Chromium version instead. `INCLUDE_CHROMIUM` only works
together with `DETECT_CHROMEDRIVER_VERSION`, so set both:

```bash
DETECT_CHROMEDRIVER_VERSION=true INCLUDE_CHROMIUM=true npm install chromedriver
```

Or using the legacy argument:

```bash
npm install chromedriver --detect_chromedriver_version=true --include_chromium=true
```

Or add property to your [`.npmrc`](https://docs.npmjs.com/files/npmrc) file.

```ini
detect_chromedriver_version=true
include_chromium=true
```

## Running

```bash
bin/chromedriver [arguments]
```

And npm will install a link to the binary in `node_modules/.bin` as
it is wont to do.

## Running with Selenium WebDriver

```javascript
require('chromedriver');
var webdriver = require('selenium-webdriver');
var driver = new webdriver.Builder()
  .forBrowser('chrome')
  .build();
```

(Tested for selenium-webdriver version `2.48.2`)

The path will be added to the process automatically, you don't need to configure it.
But you can get it from `require('chromedriver').path` if you want it.

## Running via node

The package exports a `path` string that contains the path to the
chromedriver binary/executable.

Below is an example of using this package via node.

```javascript
var childProcess = require('child_process');
var chromedriver = require('chromedriver');
var binPath = chromedriver.path;

var childArgs = [
  'some argument'
];

childProcess.execFile(binPath, childArgs, function(err, stdout, stderr) {
  // handle results
});

```

You can also use the start and stop methods:

```javascript
var chromedriver = require('chromedriver');

args = [
 // optional arguments
];
chromedriver.start(args);
// run your tests
chromedriver.stop();
```

With the latest version, you can optionally receive a Promise from the `chromedriver.start` function:

```javascript
var returnPromise = true;
chromedriver
  .start(args, returnPromise)
  .then(() => {
    console.log('chromedriver is ready');
  });
```

Note: if your tests are ran asynchronously, chromedriver.stop() will have to be
executed as a callback at the end of your tests

## A Note on chromedriver

Chromedriver is not a library for NodeJS.

This is an _NPM wrapper_ and can be used to conveniently make ChromeDriver available.
It is not a Node.js wrapper.

## Supported Node.js versions

We will do our best to support every supported Node.js versions.
See [nodejs/Release](https://github.com/nodejs/Release) for
the current supported versions. You can also view our
[build scripts](https://github.com/giggio/node-chromedriver/blob/main/.github/workflows/build.yml#L41) and check the
versions there.

## Contributing

Questions, comments, bug reports, and pull requests are all welcome.  Submit them at
[the project on GitHub](https://github.com/giggio/node-chromedriver/).

Bug reports that include steps-to-reproduce (including code) are the
best. Even better, make them in the form of pull requests.

We have added
[VS Code Remote support with containers](https://code.visualstudio.com/docs/remote/containers).
If you are on Windows, set `git config core.autocrlf input` so you don't get git errors.

## Author

[Giovanni Bassi](https://github.com/giggio), with collaboration from
[lots of good people](https://github.com/giggio/node-chromedriver/graphs/contributors).

Thanks for the [PhantomJS](https://github.com/Medium/phantomjs) install project for heavy inspiration!

## License

Licensed under the Apache License, Version 2.0.
