const OpenAI = require('openai');
const BaseProvider = require('./base');

class OpenAIProvider extends BaseProvider {
  constructor(apiKey, options = {}) {
    super(apiKey, options);
    this.client = new OpenAI({ apiKey });
    this.model = options.model || 'gpt-6.2-sol';
  }

  async ask(prompt, { screenshots, maxTokens }) {
    const images = screenshots?.flatMap((screenshot) => [
      {
        type: 'image_url',
        image_url: {
          url: `data:image/png;base64,${screenshot.buffer.toString('base64')}`,
          detail: 'high',
        },
      },
      { type: 'text', text: this.describeScreenshot(screenshot) },
    ]);

    const content = images ? [...images, { type: 'text', text: prompt }] : prompt;
    const response = await this.client.chat.completions.create({
      model: this.model,
      max_completion_tokens: maxTokens,
      messages: [{ role: 'user', content }],
    });

    return response.choices[0]?.message?.content || '';
  }
}

module.exports = OpenAIProvider;
