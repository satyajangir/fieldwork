import { RegExpMatcher, englishDataset, englishRecommendedTransformers } from 'obscenity';
import { detect as detectHinglish } from 'hinglish-profanity';
import { BlockedWord } from '../models/index.js';

const englishMatcher = new RegExpMatcher({
  ...englishDataset.build(),
  ...englishRecommendedTransformers,
});

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function normalizeWord(value) {
  return String(value || '')
    .normalize('NFKC')
    .trim()
    .toLowerCase();
}

function matchesCustomWord(normalizedText, normalizedWord) {
  if (!normalizedWord) return false;
  const pattern = new RegExp(
    `(?:^|[^\\p{L}\\p{N}\\p{M}])${escapeRegex(normalizedWord)}(?=$|[^\\p{L}\\p{N}\\p{M}])`,
    'u'
  );
  return pattern.test(normalizedText);
}

/**
 * Checks review text against English (`obscenity`), Hindi/Hinglish
 * (`hinglish-profanity`), and admin-configured `BlockedWord` entries.
 */
export async function checkProfanity(text) {
  const input = String(text || '').trim();
  if (!input) return { blocked: false, source: null };

  if (englishMatcher.hasMatch(input)) {
    return { blocked: true, source: 'english' };
  }

  const hinglishResult = detectHinglish(input);
  if (
    hinglishResult &&
    Array.isArray(hinglishResult.matches) &&
    hinglishResult.matches.length > 0
  ) {
    return { blocked: true, source: 'hinglish' };
  }

  const customWords = await BlockedWord.find().select('normalized').lean();
  if (customWords.length > 0) {
    const normalizedInput = normalizeWord(input);
    for (const entry of customWords) {
      if (matchesCustomWord(normalizedInput, entry.normalized)) {
        return { blocked: true, source: 'custom' };
      }
    }
  }

  return { blocked: false, source: null };
}
