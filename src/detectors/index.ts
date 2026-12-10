import type { Detector } from './types';
import { chatgptDetector } from './chatgpt';
import { claudeDetector } from './claude';
import { geminiDetector } from './gemini';
import { grokDetector } from './grok';
import { perplexityDetector } from './perplexity';

export const detectors: Detector[] = [
  chatgptDetector,
  claudeDetector,
  perplexityDetector,
  geminiDetector,
  grokDetector,
];

export function getDetector(id: string): Detector | undefined {
  return detectors.find((d) => d.id === id);
}
