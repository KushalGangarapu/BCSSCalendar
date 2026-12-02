export interface SearchField {
    text?: string | null;
    weight?: number;
}

const normalizeSearchText = (raw: string): string => {
    return raw
        .normalize('NFKD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, ' ')
        .trim();
};

const damerauLevenshtein = (a: string, b: string): number => {
    const m = a.length;
    const n = b.length;
    if (m === 0) return n;
    if (n === 0) return m;
    const dp: number[][] = Array.from({ length: m + 1 }, () => Array<number>(n + 1).fill(0));
    for (let i = 0; i <= m; i += 1) dp[i][0] = i;
    for (let j = 0; j <= n; j += 1) dp[0][j] = j;

    for (let i = 1; i <= m; i += 1) {
        for (let j = 1; j <= n; j += 1) {
            const cost = a[i - 1] === b[j - 1] ? 0 : 1;
            let val = Math.min(
                dp[i - 1][j] + 1,
                dp[i][j - 1] + 1,
                dp[i - 1][j - 1] + cost
            );
            if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
                val = Math.min(val, dp[i - 2][j - 2] + 1);
            }
            dp[i][j] = val;
        }
    }
    return dp[m][n];
};

const scoreTokenInField = (
    token: string,
    fieldNorm: string,
    compactField: string,
    words: string[]
): number => {
    if (!fieldNorm) return 0;
    if (fieldNorm === token) return 120;
    if (fieldNorm.startsWith(token)) return 95;

    for (const word of words) {
        if (word === token) return 90;
        if (word.startsWith(token)) return 80;
    }

    if (fieldNorm.includes(token) || (token.length >= 3 && compactField.includes(token))) {
        return 60;
    }

    if (token.length >= 4) {
        const maxDist = token.length >= 7 ? 2 : 1;
        let bestFuzzy = 0;
        for (const word of words) {
            if (Math.abs(word.length - token.length) > maxDist) continue;
            const dist = damerauLevenshtein(token, word);
            if (dist <= maxDist) {
                bestFuzzy = Math.max(bestFuzzy, dist === 1 ? 38 : 24);
            }
        }
        return bestFuzzy;
    }

    return 0;
};

/**
 * Multi-token, typo-tolerant, relevance-ranked search filter.
 * Every token in the query must match at least one provided field.
 * Returns matching items sorted by relevance score descending, preserving input order on ties.
 */
export const rankAndFilter = <T>(
    items: T[],
    query: string,
    getFields: (item: T) => SearchField[]
): T[] => {
    const normalizedQuery = normalizeSearchText(query);
    if (!normalizedQuery) return items;

    const tokens = normalizedQuery.split(' ').filter(Boolean);
    if (tokens.length === 0) return items;

    const compactQuery = normalizedQuery.replace(/\s+/g, '');
    const scored: Array<{ item: T; score: number; index: number }> = [];

    items.forEach((item, index) => {
        const preparedFields = getFields(item)
            .map(f => {
                const norm = f.text ? normalizeSearchText(f.text) : '';
                return {
                    norm,
                    compact: norm.replace(/\s+/g, ''),
                    words: norm ? norm.split(' ') : [],
                    weight: f.weight ?? 1,
                };
            })
            .filter(f => f.norm.length > 0);

        if (preparedFields.length === 0) return;

        let totalScore = 0;
        for (const token of tokens) {
            let bestTokenScore = 0;
            for (const field of preparedFields) {
                const rawScore = scoreTokenInField(token, field.norm, field.compact, field.words);
                if (rawScore > 0) {
                    bestTokenScore = Math.max(bestTokenScore, rawScore * field.weight);
                }
            }
            if (bestTokenScore === 0) {
                return;
            }
            totalScore += bestTokenScore;
        }

        // Phrase bonus when the full normalized query matches contiguously in a field
        for (const field of preparedFields) {
            if (field.norm === normalizedQuery) {
                totalScore += 150 * field.weight;
            } else if (field.norm.startsWith(normalizedQuery)) {
                totalScore += 90 * field.weight;
            } else if (field.norm.includes(normalizedQuery) || (compactQuery.length >= 3 && field.compact.includes(compactQuery))) {
                totalScore += 45 * field.weight;
            }
        }

        scored.push({ item, score: totalScore, index });
    });

    scored.sort((a, b) => (b.score !== a.score ? b.score - a.score : a.index - b.index));
    return scored.map(entry => entry.item);
};
