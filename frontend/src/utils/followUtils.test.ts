import { describe, it, expect } from 'vitest';
import { buildFollowShareUrl, mergeFollowedClubIds, parseFollowParam } from './followUtils';

describe('followUtils', () => {
    it('builds and parses shareable ?follow= links', () => {
        const url = buildFollowShareUrl(['club-1', 'club-2', 'club-1'], 'https://bcss-calendar.vercel.app');
        expect(url).toBe('https://bcss-calendar.vercel.app/?follow=club-1%2Cclub-2');

        const parsed = parseFollowParam('?follow=club-1,club-2,club-1');
        expect(parsed).toEqual(['club-1', 'club-2']);
        expect(parseFollowParam('?follow=')).toEqual([]);
        expect(parseFollowParam('?follow=%20,%20')).toEqual([]);
        expect(parseFollowParam('?tab=clubs')).toBeNull();
    });

    it('merges incoming club IDs without duplicating or accepting deleted clubs', () => {
        const valid = new Set(['club-1', 'club-2', 'club-3']);
        const res = mergeFollowedClubIds(['club-1'], ['club-1', 'club-2', 'deleted-club'], valid);
        expect(res).toEqual({
            merged: ['club-1', 'club-2'],
            addedCount: 1,
            validIncomingCount: 2,
        });
    });
});
