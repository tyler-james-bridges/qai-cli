function redactText(value, secrets = []) {
  let text = String(value ?? '');
  const unique = [...new Set(secrets.filter((secret) => typeof secret === 'string' && secret.length >= 6))];
  for (const secret of unique) {
    text = text.split(secret).join('[REDACTED]');
  }
  text = text.replace(/\bfc-[A-Za-z0-9_-]{6,}\b/g, '[REDACTED]');
  text = text.replace(/Bearer\s+\S+/gi, 'Bearer [REDACTED]');
  return text;
}

module.exports = {
  redactText,
};
