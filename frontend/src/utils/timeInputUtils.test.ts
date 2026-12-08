import { describe, it, expect } from 'vitest';
import {
    parseTypedTime,
    formatClockPart12h,
    formatTime12h,
    addMinutesToTime,
    splitTime12h,
    joinTime12h,
} from './timeInputUtils';

describe('timeInputUtils', () => {
    it('parses flexible typed times with the selected AM/PM period', () => {
        expect(parseTypedTime('6:50', 'AM')).toBe('06:50');
        expect(parseTypedTime('6:50', 'PM')).toBe('18:50');
        expect(parseTypedTime('3', 'PM')).toBe('15:00');
        expect(parseTypedTime('3', 'AM')).toBe('03:00');
        expect(parseTypedTime('650', 'AM')).toBe('06:50');
        expect(parseTypedTime('15:30', 'AM')).toBe('15:30');
        expect(parseTypedTime('6:50a', 'PM')).toBe('06:50');
        expect(parseTypedTime('8:30pm', 'AM')).toBe('20:30');
        expect(parseTypedTime('noon', 'AM')).toBe('12:00');
        expect(parseTypedTime('midnight', 'PM')).toBe('00:00');
        expect(parseTypedTime('bad', 'PM')).toBeNull();
    });

    it('auto-flips end time AM -> PM when end time would precede an AM start time', () => {
        expect(parseTypedTime('1:00', 'AM', '11:30')).toBe('13:00');
        // Without referenceStartTime (e.g. multi-day or explicit AM dropdown selection), stays AM
        expect(parseTypedTime('10:00', 'AM')).toBe('10:00');
    });

    it('rejects out-of-range hours, minutes, and single-digit colon minutes', () => {
        expect(parseTypedTime('3:60', 'PM')).toBeNull();
        expect(parseTypedTime('24:00', 'AM')).toBeNull();
        expect(parseTypedTime('13:00pm', 'PM')).toBeNull();
        expect(parseTypedTime('3:5', 'PM')).toBeNull();
        expect(parseTypedTime('3:05', 'PM')).toBe('15:05');
        expect(parseTypedTime('0:30', 'PM')).toBe('00:30');
    });

    it('formats and splits 12h times accurately', () => {
        expect(splitTime12h('06:50')).toEqual({ hour: '6', minute: '50', period: 'AM' });
        expect(splitTime12h('15:00')).toEqual({ hour: '3', minute: '00', period: 'PM' });
        expect(joinTime12h('12', '00', 'AM')).toBe('00:00');
        expect(joinTime12h('12', '15', 'PM')).toBe('12:15');
        expect(formatClockPart12h('06:50')).toBe('6:50');
        expect(formatTime12h('15:00')).toBe('3:00 PM');
        expect(addMinutesToTime('15:00', 60)).toBe('16:00');
        expect(addMinutesToTime('23:30', 60)).toBeNull();
    });
});
