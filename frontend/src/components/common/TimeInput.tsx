import { useState, useRef, useEffect, useId } from 'react';
import { Clock, X } from 'lucide-react';
import {
    splitTime12h,
    joinTime12h,
    formatClockPart12h,
    parseTypedTime,
} from '../../utils/timeInputUtils';

interface TimeInputProps {
    value: string;
    onChange: (value: string) => void;
    required?: boolean;
    allowClear?: boolean;
    placeholder?: string;
    referenceStartTime?: string;
    ariaLabel?: string;
    disabled?: boolean;
}

export const TimeInput = ({
    value,
    onChange,
    required = false,
    allowClear = false,
    placeholder = '3:00',
    referenceStartTime,
    ariaLabel = 'Time',
    disabled = false,
}: TimeInputProps) => {
    const parts = splitTime12h(value);
    const refParts = splitTime12h(referenceStartTime);

    const [draftText, setDraftText] = useState<string | null>(null);
    const [userPeriodOverride, setUserPeriodOverride] = useState<'AM' | 'PM' | null>(null);
    const [parseError, setParseError] = useState(false);
    const [prevValue, setPrevValue] = useState(value);
    const inputRef = useRef<HTMLInputElement>(null);
    const errorId = useId();

    if (value !== prevValue) {
        setPrevValue(value);
        setDraftText(null);
        setUserPeriodOverride(null);
        setParseError(false);
    }

    const activePeriod: 'AM' | 'PM' = parts?.period ?? userPeriodOverride ?? refParts?.period ?? 'PM';
    const displayText = draftText !== null ? draftText : formatClockPart12h(value);

    useEffect(() => {
        if (inputRef.current) {
            inputRef.current.setCustomValidity(
                parseError ? 'Enter a valid time (e.g. 6:50 or 3:00)' : ''
            );
        }
    }, [parseError]);

    const commitText = (raw: string, periodOverride?: 'AM' | 'PM'): boolean => {
        const trimmed = raw.trim();
        if (!trimmed) {
            if (!required && allowClear) {
                onChange('');
                setDraftText(null);
                setUserPeriodOverride(null);
                setParseError(false);
                inputRef.current?.setCustomValidity('');
                return true;
            }
            setDraftText(null);
            setParseError(false);
            inputRef.current?.setCustomValidity('');
            return false;
        }
        const effectiveRef = (periodOverride !== undefined || userPeriodOverride !== null)
            ? undefined
            : referenceStartTime;
        const parsed = parseTypedTime(trimmed, periodOverride ?? activePeriod, effectiveRef);
        if (parsed) {
            setUserPeriodOverride(null);
            onChange(parsed);
            setDraftText(null);
            setParseError(false);
            inputRef.current?.setCustomValidity('');
            return true;
        }
        setParseError(true);
        inputRef.current?.setCustomValidity('Enter a valid time (e.g. 6:50 or 3:00)');
        return false;
    };

    const handlePeriodChange = (nextPeriod: 'AM' | 'PM') => {
        setUserPeriodOverride(nextPeriod);
        if (draftText !== null && draftText.trim() !== '') {
            commitText(draftText, nextPeriod);
            return;
        }
        if (draftText === null && parts) {
            onChange(joinTime12h(parts.hour, parts.minute, nextPeriod));
        }
    };

    return (
        <div style={{ width: '100%', minWidth: 0 }}>
            <div
                className="input time-input-group"
                style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    padding: '0 10px 0 14px',
                    minHeight: '46px',
                    minWidth: 0,
                    background: disabled ? 'var(--bg-secondary)' : '#FFFFFF',
                    borderColor: parseError ? 'var(--bcss-red)' : undefined,
                }}
            >
                <Clock size={16} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />

                <input
                    ref={inputRef}
                    type="text"
                    size={1}
                    inputMode="text"
                    aria-label={ariaLabel}
                    aria-invalid={parseError}
                    aria-describedby={parseError ? errorId : undefined}
                    required={required}
                    disabled={disabled}
                    placeholder={placeholder}
                    value={displayText}
                    onFocus={e => {
                        if (draftText === null) {
                            setDraftText(formatClockPart12h(value));
                            setParseError(false);
                            inputRef.current?.setCustomValidity('');
                        }
                        e.currentTarget.select();
                    }}
                    onChange={e => {
                        setDraftText(e.target.value);
                        if (parseError) {
                            setParseError(false);
                            inputRef.current?.setCustomValidity('');
                        }
                    }}
                    onBlur={() => {
                        if (draftText !== null) {
                            commitText(draftText);
                        }
                    }}
                    onKeyDown={e => {
                        if (e.key === 'Enter') {
                            e.preventDefault();
                            if (draftText !== null) {
                                commitText(draftText);
                            }
                        } else if (e.key === 'Escape') {
                            setDraftText(null);
                            setParseError(false);
                            inputRef.current?.setCustomValidity('');
                        }
                    }}
                    style={{
                        flex: 1,
                        minWidth: 0,
                        border: 'none',
                        outline: 'none',
                        background: 'transparent',
                        color: 'var(--text-main)',
                        fontFamily: 'var(--font)',
                        fontSize: '0.95rem',
                        fontWeight: 600,
                        padding: '10px 0',
                    }}
                />

                {allowClear && (value || draftText) && !disabled && (
                    <button
                        type="button"
                        onMouseDown={e => e.preventDefault()}
                        onClick={() => {
                            onChange('');
                            setDraftText(null);
                            setUserPeriodOverride(null);
                            setParseError(false);
                            inputRef.current?.setCustomValidity('');
                        }}
                        aria-label={`Clear ${ariaLabel}`}
                        title="Clear time"
                        style={{
                            background: 'none',
                            border: 'none',
                            color: 'var(--text-muted)',
                            cursor: 'pointer',
                            padding: '4px',
                            display: 'flex',
                            borderRadius: '6px',
                            flexShrink: 0,
                        }}
                    >
                        <X size={15} />
                    </button>
                )}

                <span style={{ width: '1px', height: '22px', background: 'var(--border)', flexShrink: 0 }} />

                <select
                    aria-label={`${ariaLabel} AM or PM`}
                    disabled={disabled}
                    value={activePeriod}
                    onChange={e => handlePeriodChange(e.target.value as 'AM' | 'PM')}
                    style={{
                        border: 'none',
                        background: 'transparent',
                        color: 'var(--text-main)',
                        fontFamily: 'var(--font-display)',
                        fontSize: '0.88rem',
                        fontWeight: 800,
                        outline: 'none',
                        cursor: disabled ? 'default' : 'pointer',
                        padding: '6px 4px',
                        flexShrink: 0,
                    }}
                >
                    <option value="AM">AM</option>
                    <option value="PM">PM</option>
                </select>
            </div>

            {parseError && (
                <div id={errorId} role="alert" style={{ fontSize: '0.74rem', color: 'var(--bcss-red)', fontWeight: 600, marginTop: '4px' }}>
                    Enter a valid time (e.g. 6:50 or 3:00)
                </div>
            )}
        </div>
    );
};
