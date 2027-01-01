const SENSITIVE_KEY =
  /(authorization|api[-_]?key|password|secret|token|cookie|credential|private[-_]?key)/i;
const TOKEN_PATTERNS = [
  /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/g,
  /\bgithub_pat_[A-Za-z0-9_]{20,}\b/g,
  /\bsk-[A-Za-z0-9_-]{12,}\b/g,
  /\bAKIA[0-9A-Z]{16}\b/g,
  /\b(?:eyJ[A-Za-z0-9_-]{8,})\.(?:[A-Za-z0-9_-]{8,})\.(?:[A-Za-z0-9_-]{8,})\b/g,
  /\bBearer\s+[^\s,;]+/gi,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
];

// Numbers and objects are often ordinary data ("max_tokens": 4096, "tokens": {"input": 12}),
// so those values are only masked when the key itself names a secret.
const EXACT_SECRET_KEY =
  /(?:authorization|password|secrets?|token|cookies?|credentials?|(?:api|private)[-_]?keys?)$/i;
const NESTED_VALUE = String.raw`[[{](?:[^[\]{}]|[[{][^[\]{}]*[\]}])*[\]}]|-?\d[\d.eE+-]*`;
const JSON_FIELDS = [
  // "key": "value"
  new RegExp(String.raw`(")([^"\\]+)"(\s*:\s*)("(?:[^"\\]|\\[^])*"?|${NESTED_VALUE})`, 'g'),
  // The same field inside a JSON string: \"key\": \"value\"
  new RegExp(
    String.raw`(\\")([^"\\]+)\\"(\s*:\s*)` +
      String.raw`(\\"(?:[^"\\]|\\\\(?:[^"\\]|\\["\\]))*(?:\\")?|${NESTED_VALUE})`,
    'g',
  ),
];

function redactJsonField(field, quote, key, colon, value) {
  const ordinaryType = /^[-\d{]/.test(value);
  if ((ordinaryType ? EXACT_SECRET_KEY : SENSITIVE_KEY).test(key)) {
    return `${quote}${key}${quote}${colon}${quote}[REDACTED]${quote}`;
  }
  // The match swallowed any fields nested in this harmless one.
  if (/^[[{]/.test(value)) return field.slice(0, -value.length) + redactJsonFields(value);
  return field;
}

function redactJsonFields(text) {
  return JSON_FIELDS.reduce((result, pattern) => result.replace(pattern, redactJsonField), text);
}

function redactString(value) {
  // First, because the patterns below can consume a closing JSON quote.
  let redacted = redactJsonFields(value);

  for (const pattern of TOKEN_PATTERNS) {
    redacted = redacted.replace(pattern, '[REDACTED]');
  }

  redacted = redacted.replace(
    /\b(api[-_]?key|password|secret|token|client[_-]?credentials?|private[_-]?key)\s*[:=]\s*/gi,
    '$1=',
  );
  redacted = redacted.replace(
    /\b(api[-_]?key|password|secret|token|client[_-]?credentials?|private[_-]?key)=([^\s,;]+)/gi,
    '$1=[REDACTED]',
  );
  redacted = redacted.replace(
    /([?&](?:access_token|api_key|key|token)=)[^&#\s]+/gi,
    '$1[REDACTED]',
  );
  redacted = redacted.replace(/(https?:\/\/)[^/@\s]+:[^/@\s]+@/gi, '$1[REDACTED]@');

  return redacted;
}

function redact(value, key = '') {
  if (SENSITIVE_KEY.test(key)) return '[REDACTED]';
  if (typeof value === 'string') return redactString(value);
  if (Array.isArray(value)) return value.map((item) => redact(item));
  if (!value || typeof value !== 'object') return value;

  return Object.fromEntries(
    Object.entries(value).map(([entryKey, entryValue]) => [entryKey, redact(entryValue, entryKey)]),
  );
}

module.exports = {
  redact,
  redactString,
};
