const brokenLinks = require('./broken-links');
const httpStatus = require('./http-status');
const missingContent = require('./missing-content');
const performance = require('./performance');
const seoBasics = require('./seo-basics');

const CHECKS = [
  ['broken-links', brokenLinks],
  ['http-status', httpStatus],
  ['missing-content', missingContent],
  ['performance', performance],
  ['seo-basics', seoBasics],
];

function runChecks(pages, options) {
  return CHECKS.flatMap(([, check]) => check(pages, options));
}

module.exports = {
  CHECKS,
  brokenLinks,
  httpStatus,
  missingContent,
  performance,
  runChecks,
  seoBasics,
};
