const { GoogleGenerativeAI } = require('@google/generative-ai');
const BaseProvider = require('./base');

class GeminiProvider extends BaseProvider {
  constructor(apiKey, options = {}) {
    super(apiKey, options);
    this.genAI = new GoogleGenerativeAI(apiKey);
    this.model = options.model || 'gemini-1.5-flash';
  }

  async ask(prompt, { screenshots = [] }) {
    const images = screenshots.flatMap((screenshot) => [
      { inlineData: { mimeType: 'image/png', data: screenshot.buffer.toString('base64') } },
      { text: this.describeScreenshot(screenshot) },
    ]);

    const model = this.genAI.getGenerativeModel({ model: this.model });
    const result = await model.generateContent([...images, { text: prompt }]);
    const response = await result.response;
    return response.text();
  }
}

module.exports = GeminiProvider;
