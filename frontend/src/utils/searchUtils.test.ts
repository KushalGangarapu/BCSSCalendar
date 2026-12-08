import { describe, it, expect } from 'vitest';
import { rankAndFilter } from './searchUtils';

describe('searchUtils', () => {
    const clubs = [
        { name: 'Crochet Club', category: 'Arts', desc: 'Knitting and yarn crafts', ig: '@bcss_crochet.club' },
        { name: 'Robotics Club', category: 'STEM', desc: 'Build VEX robots and code', ig: '@bcss.robotics' },
        { name: 'Literature Club', category: 'Academics', desc: 'Book talks and creative writing', ig: '' },
        { name: 'Coding & Robotics', category: 'STEM', desc: 'Software and robotics workshops', ig: '' },
    ];

    const getFields = (c: (typeof clubs)[number]) => [
        { text: c.name, weight: 5 },
        { text: c.category, weight: 3 },
        { text: c.desc, weight: 1.5 },
        { text: c.ig, weight: 1.5 },
    ];

    it('ranks stronger name matches ahead of substring/secondary matches', () => {
        const res = rankAndFilter(clubs, 'robotics', getFields);
        expect(res.map((c) => c.name)).toEqual(['Robotics Club', 'Coding & Robotics']);
    });

    it('supports typo tolerance and multi-token queries across fields', () => {
        expect(rankAndFilter(clubs, 'robotcs', getFields)[0]?.name).toBe('Robotics Club');
        expect(rankAndFilter(clubs, 'croche', getFields)[0]?.name).toBe('Crochet Club');
        expect(rankAndFilter(clubs, 'stem vex', getFields).map((c) => c.name)).toEqual(['Robotics Club']);
    });

    it('preserves original order when query is empty', () => {
        expect(rankAndFilter(clubs, '   ', getFields).map((c) => c.name)).toEqual(clubs.map((c) => c.name));
    });
});
