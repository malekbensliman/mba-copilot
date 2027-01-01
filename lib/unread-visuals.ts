/**
 * The pictures and charts in an uploaded file that weren't read (the chat model describes
 * the others, and the copilot searches those descriptions): the backend's `unread` report from /extract. Each list has one entry per picture or chart, giving the
 * page or slide it's on, or null for Word files, which have no fixed pages.
 */
export interface UnreadVisuals {
  unit: 'page' | 'slide' | null;
  pictures: Array<number | null>;
  charts: Array<number | null>;
  /** True for PDFs, where a chart drawn with lines and shapes can only be guessed at. */
  charts_are_guesses: boolean;
  /** Set when a long PDF was checked for drawn charts only up to this page. */
  charts_checked_through: number | null;
}

/** Page or slide numbers listed before the rest are summed up as "and N more". */
const MAX_LISTED = 15;

const plural = (count: number, word: string): string =>
  `${count} ${word}${count === 1 ? '' : 's'}`;

/** "5", "5 and 7", "5, 7 and 9", in order, each number once. */
function listNumbers(numbers: number[]): string {
  const unique = [...new Set(numbers)].sort((a, b) => a - b);
  const shown = unique.slice(0, MAX_LISTED).map(String);
  const rest = unique.length - shown.length;
  if (rest > 0) shown.push(`${rest} more`);
  return shown.length === 1 ? shown[0] : `${shown.slice(0, -1).join(', ')} and ${shown.at(-1)}`;
}

/** "5 pictures (pages 5, 7 and 9)", or "3 pictures" when there are no page numbers. */
function describe(entries: Array<number | null>, word: string, unit: UnreadVisuals['unit']): string {
  const numbers = entries.filter((n): n is number => typeof n === 'number');
  const count = plural(entries.length, word);
  if (!unit || numbers.length === 0) return count;
  const unique = new Set(numbers).size;
  return `${count} (${unique === 1 ? unit : `${unit}s`} ${listNumbers(numbers)})`;
}

/**
 * One line telling the student what in a file the copilot couldn't read, or null when the
 * file has no pictures or charts (or wasn't checked).
 */
export function describeUnreadVisuals(
  filename: string,
  unread: UnreadVisuals | null | undefined,
): string | null {
  if (!unread) return null;
  const parts: string[] = [];
  if (unread.pictures.length > 0) parts.push(describe(unread.pictures, 'picture', unread.unit));
  if (unread.charts.length > 0) {
    const word = unread.charts_are_guesses ? 'possible chart' : 'chart';
    parts.push(describe(unread.charts, word, unread.unit));
  }
  let line = parts.length > 0 ? `"${filename}": couldn't read ${parts.join(' and ')}.` : '';
  if (unread.charts_checked_through !== null && unread.charts_checked_through !== undefined) {
    const lead = line ? `${line} ` : `"${filename}": `;
    line = `${lead}Charts were checked on the first ${plural(unread.charts_checked_through, 'page')} only.`;
  }
  return line || null;
}
