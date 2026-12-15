import { Check, findingsFor } from '../types';

export const seoBasics: Check = (page) => {
  const { add, findings } = findingsFor(page, 'seo-basics');
  if (page.noindex && page.status === 200) add('warn', 'Robots directive prevents indexing.');
  if (!page.hasCanonical) add('warn', 'Missing canonical link.');
  if (!page.hasLang) add('warn', 'Missing html lang attribute.');
  return findings;
};
