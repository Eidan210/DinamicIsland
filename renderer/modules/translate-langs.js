// =============================================================================
//  renderer/modules/translate-langs.js — Catálogo de 28 idiomas + detección
// =============================================================================

export const TRANSLATE_LANGUAGES = Object.freeze([
  { code: 'en', name: 'English', label: 'Inglés' },
  { code: 'es', name: 'Spanish', label: 'Español' },
  { code: 'id', name: 'Indonesian', label: 'Indonesio' },
  { code: 'ja', name: 'Japanese', label: 'Japonés' },
  { code: 'ko', name: 'Korean', label: 'Coreano' },
  { code: 'zh', name: 'Chinese (Simplified)', label: 'Chino (simpl.)' },
  { code: 'zh-TW', name: 'Chinese (Traditional)', label: 'Chino (trad.)' },
  { code: 'fr', name: 'French', label: 'Francés' },
  { code: 'de', name: 'German', label: 'Alemán' },
  { code: 'pt', name: 'Portuguese', label: 'Portugués' },
  { code: 'it', name: 'Italian', label: 'Italiano' },
  { code: 'ru', name: 'Russian', label: 'Ruso' },
  { code: 'ar', name: 'Arabic', label: 'Árabe' },
  { code: 'hi', name: 'Hindi', label: 'Hindi' },
  { code: 'nl', name: 'Dutch', label: 'Neerlandés' },
  { code: 'tr', name: 'Turkish', label: 'Turco' },
  { code: 'pl', name: 'Polish', label: 'Polaco' },
  { code: 'vi', name: 'Vietnamese', label: 'Vietnamita' },
  { code: 'th', name: 'Thai', label: 'Tailandés' },
  { code: 'ms', name: 'Malay', label: 'Malayo' },
  { code: 'tl', name: 'Filipino', label: 'Filipino' },
  { code: 'sv', name: 'Swedish', label: 'Sueco' },
  { code: 'no', name: 'Norwegian', label: 'Noruego' },
  { code: 'da', name: 'Danish', label: 'Danés' },
  { code: 'fi', name: 'Finnish', label: 'Finés' },
  { code: 'el', name: 'Greek', label: 'Griego' },
  { code: 'cs', name: 'Czech', label: 'Checo' },
  { code: 'uk', name: 'Ukrainian', label: 'Ucraniano' },
]);

export function languageLabelByCode(code) {
  if (!code || code === 'auto') return 'Detectar';
  const match = TRANSLATE_LANGUAGES.find((lang) => lang.code.toLowerCase() === String(code).toLowerCase());
  return match ? match.label : String(code).toUpperCase();
}
