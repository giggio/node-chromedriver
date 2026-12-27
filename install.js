'use strict';

const { runInstaller } = require('./lib/run-installer');

if (require.main === module)
  runInstaller();
