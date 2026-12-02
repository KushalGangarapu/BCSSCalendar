export interface DurationOption {
    label: string;
    minutes: number;
}

export const DURATION_OPTIONS: DurationOption[] = [
    { label: '+30m', minutes: 30 },
    { label: '+1h', minutes: 60 },
];

export const isValidHHmm = (value?: string | null): value is string => {
    if (!value) return false;
    return /^([01]\d|2[0-3]):[0-5]\d$/.test(value.trim());
};

export const toMinutes = (hhmm: string): number | null => {
    if (!isValidHHmm(hhmm)) return null;
    const [h, m] = hhmm.split(':').map(Number);
    return h * 60 + m;
};

export const fromMinutes = (totalMinutes: number): string | null => {
    if (!Number.isFinite(totalMinutes) || totalMinutes < 0 || totalMinutes > 23 * 60 + 59) {
        return null;
    }
    const h = Math.floor(totalMinutes / 60);
    const m = totalMinutes % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
};

export const addMinutesToTime = (hhmm: string, deltaMinutes: number): string | null => {
    const base = toMinutes(hhmm);
    if (base === null) return null;
    return fromMinutes(base + deltaMinutes);
};

export const splitTime12h = (hhmm?: string | null): { hour: string; minute: string; period: 'AM' | 'PM' } | null => {
    if (!hhmm || !isValidHHmm(hhmm)) return null;
    const [h, m] = hhmm.split(':').map(Number);
    const period: 'AM' | 'PM' = h >= 12 ? 'PM' : 'AM';
    const hour12 = h % 12 === 0 ? 12 : h % 12;
    return {
        hour: String(hour12),
        minute: String(m).padStart(2, '0'),
        period,
    };
};

export const joinTime12h = (hour: string | number, minute: string | number, period: 'AM' | 'PM'): string => {
    let h = Number(hour);
    if (period === 'PM' && h !== 12) h += 12;
    if (period === 'AM' && h === 12) h = 0;
    return `${String(h).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
};

export const formatClockPart12h = (hhmm?: string | null): string => {
    const parts = splitTime12h(hhmm);
    if (!parts) return '';
    return `${parts.hour}:${parts.minute}`;
};

export const formatTime12h = (hhmm?: string | null): string => {
    const parts = splitTime12h(hhmm);
    if (!parts) return '';
    return `${parts.hour}:${parts.minute} ${parts.period}`;
};

/**
 * Parses typed time text (e.g. "6:50", "3", "330", "15:30", "6:50a", "8:30pm")
 * using the currently selected AM/PM dropdown period when no meridiem or 24h hour is given.
 */
export const parseTypedTime = (
    raw: string,
    selectedPeriod: 'AM' | 'PM',
    referenceStartTime?: string
): string | null => {
    const cleaned = raw.trim().toLowerCase().replace(/\./g, '');
    if (!cleaned) return null;
    if (cleaned === 'noon') return '12:00';
    if (cleaned === 'midnight') return '00:00';

    const match = cleaned.match(/^(\d{1,4})(?:[:\s](\d{1,2}))?\s*(a|am|p|pm)?$/i);
    if (!match) return null;

    const digits = match[1];
    const explicitMin = match[2];
    const inlineMeridiem = match[3]?.toLowerCase() || '';

    let hour: number;
    let minute: number;

    if (explicitMin !== undefined) {
        if (digits.length > 2) return null;
        hour = Number(digits);
        minute = Number(explicitMin);
    } else if (digits.length <= 2) {
        hour = Number(digits);
        minute = 0;
    } else if (digits.length === 3) {
        hour = Number(digits.slice(0, 1));
        minute = Number(digits.slice(1));
    } else {
        hour = Number(digits.slice(0, 2));
        minute = Number(digits.slice(2));
    }

    if (!Number.isInteger(hour) || !Number.isInteger(minute) || minute < 0 || minute > 59) {
        return null;
    }

    if (inlineMeridiem) {
        if (hour < 1 || hour > 12) return null;
        const p: 'AM' | 'PM' = inlineMeridiem.startsWith('p') ? 'PM' : 'AM';
        return joinTime12h(hour, minute, p);
    }

    // Explicit 24-hour input like 15:30 or 00:30
    if (hour >= 13 && hour <= 23) {
        return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
    }
    if (hour === 0) {
        return `00:${String(minute).padStart(2, '0')}`;
    }
    if (hour < 1 || hour > 12) return null;

    // If this is an End Time with a reference Start Time, auto-flip AM -> PM if same period would be earlier than Start Time (e.g. 11:30 AM -> typing "1:00")
    if (referenceStartTime && isValidHHmm(referenceStartTime)) {
        const refMins = toMinutes(referenceStartTime);
        const candidateSame = toMinutes(joinTime12h(hour, minute, selectedPeriod));
        if (refMins !== null && candidateSame !== null && candidateSame < refMins && selectedPeriod === 'AM') {
            const candidatePm = toMinutes(joinTime12h(hour, minute, 'PM'));
            if (candidatePm !== null && candidatePm >= refMins) {
                return joinTime12h(hour, minute, 'PM');
            }
        }
    }

    return joinTime12h(hour, minute, selectedPeriod);
};
