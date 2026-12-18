import { describe, it, expect } from 'vitest';
import { isSafeUrl, normalizeSocialUrl, extractLinksFromText } from './linkUtils';

describe('linkUtils', () => {
    it('allows safe http, https, and mailto URLs and blocks unsafe protocols', () => {
        expect(isSafeUrl('https://instagram.com/bcss_club')).toBe(true);
        expect(isSafeUrl('mailto:info@example.com')).toBe(true);
        expect(isSafeUrl('javascript:alert(1)')).toBe(false);
        expect(isSafeUrl('data:text/html,<script>alert(1)</script>')).toBe(false);
    });

    it('normalizes Instagram and Discord handles and rejects invalid values', () => {
        expect(normalizeSocialUrl('bcss_crochet.club (instagram)', 'instagram')).toBe('https://instagram.com/bcss_crochet.club');
        expect(normalizeSocialUrl('@bcss_club', 'instagram')).toBe('https://instagram.com/bcss_club');
        expect(normalizeSocialUrl('instagram.com/foo', 'instagram')).toBe('https://instagram.com/foo');
        expect(normalizeSocialUrl('discord.gg/abc123', 'discord')).toBe('https://discord.gg/abc123');
        expect(normalizeSocialUrl('abc123', 'discord')).toBe('https://discord.gg/abc123');
        expect(normalizeSocialUrl('linktr.ee/bcss_club', 'instagram')).toBe('https://linktr.ee/bcss_club');
        expect(normalizeSocialUrl('bcss.ca/discord-info', 'discord')).toBe('https://bcss.ca/discord-info');
        expect(normalizeSocialUrl('myclub (discord)', 'instagram')).toBeNull();
        expect(normalizeSocialUrl('@user.name/foo', 'instagram')).toBeNull();
        expect(normalizeSocialUrl('javascript:alert(1)', 'instagram')).toBeNull();
        expect(normalizeSocialUrl('   ', 'instagram')).toBeNull();
    });

    it('extracts markdown links with escaped brackets in labels without corrupting the link', () => {
        expect(extractLinksFromText('See [Sign-Up \\[Draft\\]](https://example.com/form) for details')).toEqual([
            { label: 'Sign-Up [Draft]', url: 'https://example.com/form' },
        ]);
    });
});
