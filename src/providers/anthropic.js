const Anthropic = require('@anthropic-ai/sdk');
const BaseProvider = require('./base');

class AnthropicProvider extends BaseProvider {
  constructor(apiKey, options = {}) {
    super(apiKey, options);
    this.client = new Anthropic({ apiKey });
    this.model = options.model || 'claude-sonnet-5-6';
  }

  async ask(prompt, { screenshots, maxTokens }) {
    const images = screenshots?.flatMap((screenshot) => [
      {
        type: 'image',
        source: {
          type: 'base64',
          media_type: 'image/png',
          data: screenshot.buffer.toString('base64'),
        },
      },
      { type: 'text', text: this.describeScreenshot(screenshot) },
    ]);

    const content = images ? [...images, { type: 'text', text: prompt }] : prompt;
    const response = await this.client.messages.create({
      model: this.model,
      max_tokens: maxTokens,
      messages: [{ role: 'user', content }],
    });

    if (response.stop_reason === 'refusal') {
      throw new Error('The model declined this request, so there is no result.');
    }
    return response.content
      .filter((block) => block.type === 'text')
      .map((block) => block.text)
      .join('\n');
  }
}

module.exports = AnthropicProvider;
