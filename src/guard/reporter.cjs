// The native runner reports the actual assertion. A nonzero shell exit on its
// own could mean a syntax error, dependency failure or timeout.
module.exports = async function* report(events) {
  for await (const { type, data } of events) {
    if (type !== 'test:pass' && type !== 'test:fail') continue;
    const cause = data.details?.error?.cause;
    const skipped = data.skip !== undefined || data.todo !== undefined;
    const assertion = cause?.code === 'ERR_ASSERTION';
    const result = skipped ? 'skipped' : type === 'test:pass' ? 'passed'
      : assertion ? 'assertion' : 'error';
    const location = assertion ? cause.stack?.split('\n').find((s) => s.includes(data.file)) : '';
    const at = location?.match(/:(\d+):\d+\)?$/);
    yield JSON.stringify({ name: data.name, result, line: data.line,
      assertionLine: at ? Number(at[1]) : undefined,
      operator: assertion ? cause.operator : undefined }) + '\n';
  }
};
