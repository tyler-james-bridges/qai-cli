const {
  redactString,
}: { redactString: (text: string) => string } = require('../../src/verify/redact');

const sensitive =
  /(?:token|password|secret|credentials?|signature|authorization|cookie|session(?:[-_]?id)?|api[-_]?key|private[-_]?key)$|^(key|sig)$/i;

function redactUrl(url: string) {
  const query = url.indexOf('?');
  if (query < 0) return redactString(url);

  // Decode names for comparison only. Keep spelling, order, duplicate keys and safe values.
  const fields = url
    .slice(query + 1)
    .split('&')
    .map((field) => {
      const equals = field.indexOf('=');
      if (equals < 0) return redactString(field);
      const name = field.slice(0, equals);
      const decoded = new URLSearchParams(field).keys().next().value ?? '';
      return sensitive.test(decoded) ? `${name}=[REDACTED]` : redactString(field);
    });
  return `${redactString(url.slice(0, query))}?${fields.join('&')}`;
}

export function reportRedactor(key: string) {
  return (value: string, field?: string) => {
    const masked = value.replaceAll(key, '[REDACTED]');
    // Keep free text intact for credential patterns that can span an entire URL.
    const text = field === 'title' || field === 'description' ? redactString(masked) : masked;
    // Leave the colon before the HTTP result outside the target URL.
    return text.replace(/https?:\/\/\S+(?<!:)/gi, redactUrl);
  };
}
