const BaseProvider = require('./base');

class OllamaProvider extends BaseProvider {
  constructor(apiKey, options = {}) {
    super(apiKey, options);
    this.baseUrl = options.baseUrl || 'http://localhost:11434';
    this.model = options.model || 'llava';
  }

  async ask(prompt, { screenshots }) {
    // Ollama takes images as a separate list of base64 strings.
    const withImages = screenshots && {
      prompt: [...screenshots.map(this.describeScreenshot), '', prompt].join('\n'),
      images: screenshots.map((s) => s.buffer.toString('base64')),
    };

    const response = await fetch(`${this.baseUrl}/api/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: this.model,
        prompt,
        ...withImages,
        stream: false,
        options: { temperature: 0.1 },
      }),
    });

    if (!response.ok) {
      throw new Error(`Ollama request failed: ${response.status} ${response.statusText}`);
    }

    const data = await response.json();
    return data.response || '';
  }
}

module.exports = OllamaProvider;
