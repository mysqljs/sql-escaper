'use strict';

const { writeFileSync } = require('node:fs');
const process = require('node:process');
// biome-ignore lint/correctness/noUndeclaredDependencies: this file runs in MySQL2's clone, which installs Poku
const { reporterRegistry } = require('poku/plugins');
const mysql2Config = require('./poku.config.js');

const resultsFile = process.env.SQL_ESCAPER_RESULTS_FILE;
const files = [];

const recording = (plugin) => (configs) => {
  const reporter = plugin(configs);

  return {
    ...reporter,
    onFileResult: (result) => {
      files.push({ path: result.path.relative, passed: result.status });
      reporter.onFileResult(result);
    },
    onRunResult: (run) => {
      writeFileSync(
        resultsFile,
        JSON.stringify({ totals: run.results, files })
      );
      reporter.onRunResult(run);
    },
  };
};

// MySQL2's multi-suite plugin finds each suite's reporter by name in `reporterRegistry`, which `poku/plugins` exports without documenting.
Object.assign(
  reporterRegistry,
  Object.fromEntries(
    Object.entries(reporterRegistry).map(([name, plugin]) => [
      name,
      recording(plugin),
    ])
  )
);

module.exports = {
  ...mysql2Config,
  reporter: reporterRegistry[mysql2Config.reporter ?? 'poku'],
};
