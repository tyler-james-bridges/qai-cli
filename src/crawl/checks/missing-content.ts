import { Check, findingsFor } from '../types';

export const titleKey = (title: string) => title.trim().toLowerCase().replace(/\s+/g, ' ');

export const missingContent: Check = (page, { titles }) => {
  const { add, findings } = findingsFor(page, 'missing-content');
  if (page.markdownLength < 200) {
    add('error', `Short body: ${page.markdownLength} markdown characters (minimum 200).`);
  }
  const title = titleKey(page.title);
  if (!title) add('error', 'Missing title.');
  else if ((titles.get(title) ?? 0) > 1) add('warn', 'Duplicate title across pages.');
  if (!page.description.trim()) add('warn', 'Missing meta description.');
  if (page.h1Count === 0) add('warn', 'Missing h1.');
  if (page.h1Count > 1) add('warn', `Found ${page.h1Count} h1 elements. Use one.`);
  return findings;
};
