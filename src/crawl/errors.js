class CrawlInputError extends Error {
  constructor(message) {
    super(message);
    this.name = 'CrawlInputError';
    this.exitCode = 2;
  }
}

class CrawlRuntimeError extends Error {
  constructor(message) {
    super(message);
    this.name = 'CrawlRuntimeError';
    this.exitCode = 2;
  }
}

module.exports = {
  CrawlInputError,
  CrawlRuntimeError,
};
