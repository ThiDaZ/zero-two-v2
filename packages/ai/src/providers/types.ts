/** A model backend. Swap Gemini for Ollama / an HF Endpoint by adding another implementation. */
export interface TextProvider {
  readonly name: string;
  generate(prompt: string): Promise<string>;
}
