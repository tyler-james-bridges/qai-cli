function globToRegExp(glob) {
  let pattern = '';
  for (let i = 0; i < glob.length; i += 1) {
    const char = glob[i];
    if (char === '*' && glob[i + 1] === '*') {
      pattern += '.*';
      i += 1;
      if (glob[i + 1] === '/') i += 1;
      continue;
    }
    if (char === '*') {
      pattern += '[^/]*';
      continue;
    }
    if ('\\.+^${}()|[]'.includes(char)) {
      pattern += `\\${char}`;
      continue;
    }
    pattern += char;
  }
  return new RegExp(`^${pattern}$`, 'i');
}

function matchesGlob(pattern, urlString) {
  let url;
  try {
    url = new URL(urlString);
  } catch {
    return false;
  }
  if (pattern.includes('://')) {
    return globToRegExp(pattern).test(url.href);
  }
  const pathGlob = pattern.startsWith('/') ? pattern : `/${pattern}`;
  return globToRegExp(pathGlob).test(url.pathname || '/');
}

function passesGlobs(urlString, include = [], exclude = []) {
  if (exclude.some((pattern) => matchesGlob(pattern, urlString))) return false;
  if (include.length === 0) return true;
  return include.some((pattern) => matchesGlob(pattern, urlString));
}

module.exports = {
  globToRegExp,
  matchesGlob,
  passesGlobs,
};
