import { LANGUAGES, type Language } from 'keshiki-engine/core/astro/language';
import { recall, remember } from './storage.ts';
import { useScene } from './store.ts';

const KEY = 'hoshizora:language';

/** 恢复上次选用的标注语言 */
export function restoreLanguage() {
  const language = LANGUAGES.find((id) => id === recall(KEY));
  if (language) useScene.setState({ language });
}

export function setLanguage(language: Language) {
  useScene.setState({ language });
  remember(KEY, language);
}
