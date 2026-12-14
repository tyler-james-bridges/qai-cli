// Optional preload for the example.com smoke run. Only record allowlisted response fields.
const axios = require('axios');
const { writeFileSync } = require('node:fs');
const create = axios.create.bind(axios);
axios.create = (...args) => {
  const client = create(...args);
  client.interceptors.response.use((response) => {
    const { success, links, status, completed, total, data } = response.data;
    if (success && (links || status === 'completed')) {
      const docs = data?.map(({ metadata, markdown, html, rawHtml, links }) => {
        const { sourceURL, url, statusCode, title, description, language } = metadata;
        return {
          metadata: { sourceURL, url, statusCode, title, description, language },
          markdown,
          html,
          rawHtml,
          links,
        };
      });
      const json = JSON.stringify(
        { success, links, status, completed, total, data: docs },
        null,
        2,
      );
      if (json.includes(process.env.FIRECRAWL_API_KEY)) throw new Error('Unsafe response');
      writeFileSync(links ? 'example-map.json' : 'example-batch.json', json + '\n');
    }
    return response;
  });
  return client;
};
