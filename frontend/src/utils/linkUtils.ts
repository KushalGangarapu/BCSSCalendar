// Ensure URLs only use safe protocols (prevent javascript:, data:, etc.)
export const isSafeUrl = (url?: string): boolean => {
    if (!url) return false;
    const trimmed = url.trim().toLowerCase();
    return trimmed.startsWith('https://') || trimmed.startsWith('http://') || trimmed.startsWith('mailto:');
};

// Robust Markdown link regex supporting escaped brackets in labels and balanced parentheses in URLs
export const MARKDOWN_LINK_REGEX = /\[((?:\\.|[^\]])+)\]\((https?:\/\/[^\s()]+(?:\([^\s()]+\)[^\s()]*)*)\)/g;

// Utility to extract all valid external URLs and Markdown links from text
export const extractLinksFromText = (text?: string | null): Array<{ label: string; url: string }> => {
    if (!text) return [];

    const links: Array<{ label: string; url: string }> = [];
    const seenUrls = new Set<string>();

    // 1. Match Markdown links: [Label](url)
    let match: RegExpExecArray | null;
    const mdRegex = new RegExp(MARKDOWN_LINK_REGEX.source, 'g');
    while ((match = mdRegex.exec(text)) !== null) {
        const label = match[1].replace(/\\([[\]\\])/g, '$1').trim();
        const url = match[2].trim();
        if (isSafeUrl(url) && !seenUrls.has(url)) {
            seenUrls.add(url);
            links.push({ label: label || 'External Link', url });
        }
    }

    // 2. Match bare URLs: https://... or http://...
    // Replace markdown links with blanks first to avoid duplicating URLs already matched in markdown
    const textWithoutMarkdown = text.replace(new RegExp(MARKDOWN_LINK_REGEX.source, 'g'), '');
    const bareUrlRegex = /(https?:\/\/[^\s<>"']+)/g;
    while ((match = bareUrlRegex.exec(textWithoutMarkdown)) !== null) {
        let url = match[1].trim();
        // Clean trailing sentence punctuation while safely preserving balanced parentheses (e.g. Wikipedia)
        url = url.replace(/[.,;:!?]+$/, '');
        const openCount = (url.match(/\(/g) || []).length;
        let closeCount = (url.match(/\)/g) || []).length;
        while (closeCount > openCount && url.endsWith(')')) {
            url = url.slice(0, -1);
            closeCount--;
            url = url.replace(/[.,;:!?]+$/, '');
        }
        if (isSafeUrl(url) && !seenUrls.has(url)) {
            seenUrls.add(url);
            let displayLabel = 'Open Link';
            try {
                const parsed = new URL(url);
                if (parsed.hostname.includes('forms.gle') || parsed.pathname.includes('/forms/')) {
                    displayLabel = 'Sign-Up Form';
                } else if (parsed.hostname.includes('zoom.us') || parsed.hostname.includes('meet.google.com')) {
                    displayLabel = 'Meeting Link';
                } else if (parsed.hostname.includes('instagram.com')) {
                    displayLabel = 'Instagram';
                } else if (parsed.hostname.includes('discord.')) {
                    displayLabel = 'Discord';
                } else {
                    displayLabel = parsed.hostname.replace(/^www\./, '');
                }
            } catch {
                displayLabel = 'Open Link';
            }
            links.push({ label: displayLabel, url });
        }
    }

    return links;
};

export type SocialPlatform = 'instagram' | 'discord';

const DANGEROUS_SCHEME_REGEX = /^(javascript|data|vbscript|file):/i;
const KNOWN_SOCIAL_HOST_REGEX = /^(?:www\.)?(?:instagram\.com|instagr\.am|discord\.gg|discord\.com|discordapp\.com)(?:\/.*)?$/i;
const INSTAGRAM_HANDLE_REGEX = /^[A-Za-z0-9._]{1,30}$/;
const DISCORD_INVITE_CODE_REGEX = /^[A-Za-z0-9-]{2,32}$/;

/**
 * Parses and normalizes social handles or URLs (e.g. `@bcss_club`,
 * `bcss_crochet.club (instagram)`, `discord.gg/abc`, or full URLs) into a
 * validated `http://` or `https://` URL using `isSafeUrl`, returning `null`
 * if empty or invalid.
 */
export const normalizeSocialUrl = (
    raw?: string | null,
    platform?: SocialPlatform
): string | null => {
    if (!raw) return null;

    let value = raw.trim();
    if (!value) return null;

    // Extract optional trailing platform annotation matching the target field
    let hintedPlatform: SocialPlatform | undefined = platform;
    if (platform === 'instagram') {
        value = value.replace(/\s*\((instagram|ig)\)\s*$/i, '').trim();
    } else if (platform === 'discord') {
        value = value.replace(/\s*\(discord\)\s*$/i, '').trim();
    } else {
        const hintMatch = value.match(/\s*\((instagram|ig|discord)\)\s*$/i);
        if (hintMatch) {
            const hint = hintMatch[1].toLowerCase();
            hintedPlatform = hint === 'discord' ? 'discord' : 'instagram';
            value = value.slice(0, hintMatch.index).trim();
        }
    }

    if (!value || DANGEROUS_SCHEME_REGEX.test(value)) {
        return null;
    }

    const authority = value.split('/')[0];
    const isSchemeLessUrl =
        !/\s/.test(value) &&
        !authority.includes('@') &&
        (/^www\./i.test(value) || (value.includes('/') && value.includes('.')));

    let candidate: string | null = null;

    if (/^https?:\/\//i.test(value)) {
        candidate = value;
    } else if (KNOWN_SOCIAL_HOST_REGEX.test(value)) {
        candidate = `https://${value}`;
    } else if (isSchemeLessUrl) {
        candidate = `https://${value}`;
    } else if (hintedPlatform === 'instagram' || (!hintedPlatform && value.startsWith('@'))) {
        const handle = value.replace(/^@+/, '').replace(/\/+$/, '');
        if (INSTAGRAM_HANDLE_REGEX.test(handle)) {
            candidate = `https://instagram.com/${handle}`;
        }
    } else if (hintedPlatform === 'discord') {
        const cleaned = value.replace(/^\/+/, '');
        if (/^invite\/[A-Za-z0-9-]{2,32}$/i.test(cleaned)) {
            candidate = `https://discord.gg/${cleaned.slice(7)}`;
        } else if (DISCORD_INVITE_CODE_REGEX.test(cleaned)) {
            candidate = `https://discord.gg/${cleaned}`;
        }
    }

    if (!candidate || !isSafeUrl(candidate)) {
        return null;
    }

    const lower = candidate.toLowerCase();
    if (!lower.startsWith('https://') && !lower.startsWith('http://')) {
        return null;
    }

    try {
        const parsed = new URL(candidate);
        if (!parsed.hostname || !parsed.hostname.includes('.')) {
            return null;
        }
        return parsed.toString();
    } catch {
        return null;
    }
};
