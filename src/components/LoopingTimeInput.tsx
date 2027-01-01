import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';

interface SingleLoopFieldProps {
  value: number | null;
  max: number; // 24 for hours, 60 for minutes
  ariaLabel: string;
  onChange: (val: number | null) => void;
  onStepFromBlank?: (initialVal: number) => void;
  inputClass: string;
  borderColor: string;
  allowBlank?: boolean;
}

const SingleLoopField: React.FC<SingleLoopFieldProps> = ({
  value,
  max,
  ariaLabel,
  onChange,
  onStepFromBlank,
  inputClass,
  borderColor,
  allowBlank = false,
}) => {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const [isFocused, setIsFocused] = useState(false);
  const [draftText, setDraftText] = useState('');

  // Keep latest props in refs so native non-passive wheel listener always uses fresh state
  const stateRef = useRef({ value, max, onChange, onStepFromBlank });
  stateRef.current = { value, max, onChange, onStepFromBlank };

  const stepValue = (delta: 1 | -1) => {
    const { value: cur, max: m, onChange: commit, onStepFromBlank: onInit } = stateRef.current;
    if (cur === null) {
      const initVal = delta > 0 ? 0 : m - 1;
      if (onInit) {
        onInit(initVal);
      } else {
        commit(initVal);
      }
      setDraftText(String(initVal).padStart(2, '0'));
      return;
    }
    const next = ((cur + delta) % m + m) % m;
    commit(next);
    setDraftText(String(next).padStart(2, '0'));
  };

  useEffect(() => {
    const el = wrapperRef.current;
    if (!el) return;
    const handleWheel = (e: WheelEvent) => {
      if (e.deltaY === 0) return;
      e.preventDefault();
      e.stopPropagation();
      stepValue(e.deltaY < 0 ? 1 : -1);
    };
    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => el.removeEventListener('wheel', handleWheel);
  }, []);

  const displayValue = isFocused
    ? draftText
    : value === null
      ? ''
      : String(value).padStart(2, '0');

  const commitDraft = (raw: string) => {
    const cleaned = raw.replace(/\D/g, '');
    if (!cleaned) {
      if (allowBlank) {
        onChange(null);
      } else if (value === null) {
        onChange(0);
      }
      return;
    }
    const parsed = parseInt(cleaned, 10);
    if (!Number.isFinite(parsed)) return;
    const clamped = Math.max(0, Math.min(max - 1, parsed));
    onChange(clamped);
  };

  return (
    <div
      ref={wrapperRef}
      title={`${ariaLabel} — scroll mouse wheel or click ▲/▼ (loops 00–${String(max - 1).padStart(2, '0')})`}
      className={`inline-flex items-stretch overflow-hidden border ${inputClass}`}
      style={{
        backgroundColor: 'var(--theme-input)',
        borderColor,
      }}
    >
      <input
        type="text"
        inputMode="numeric"
        aria-label={ariaLabel}
        placeholder="--"
        value={displayValue}
        onFocus={(e) => {
          setIsFocused(true);
          setDraftText(value === null ? '' : String(value).padStart(2, '0'));
          e.currentTarget.select();
        }}
        onChange={(e) => {
          const digits = e.target.value.replace(/\D/g, '').slice(0, 2);
          setDraftText(digits);
          if (digits === '') {
            if (allowBlank) onChange(null);
            return;
          }
          const num = parseInt(digits, 10);
          if (Number.isFinite(num) && num < max) {
            onChange(num);
          }
        }}
        onBlur={() => {
          setIsFocused(false);
          commitDraft(draftText);
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowUp') {
            e.preventDefault();
            stepValue(1);
          } else if (e.key === 'ArrowDown') {
            e.preventDefault();
            stepValue(-1);
          } else if (e.key === 'Enter') {
            commitDraft(draftText);
            e.currentTarget.blur();
          }
        }}
        className="font-mono-tabular w-9 bg-transparent py-1.5 pl-1.5 pr-0.5 text-center text-sm font-semibold outline-none"
        style={{ color: 'var(--theme-text)' }}
      />
      <div className="flex flex-col border-l" style={{ borderColor }}>
        <button
          type="button"
          tabIndex={-1}
          aria-label={`Increase ${ariaLabel}`}
          onClick={() => stepValue(1)}
          className="no-btn-3d flex h-4 w-5 items-center justify-center hover:bg-white/10 active:bg-white/20"
          style={{ color: 'var(--theme-sub)' }}
        >
          <ChevronUp className="h-3 w-3" />
        </button>
        <button
          type="button"
          tabIndex={-1}
          aria-label={`Decrease ${ariaLabel}`}
          onClick={() => stepValue(-1)}
          className="no-btn-3d flex h-4 w-5 items-center justify-center border-t hover:bg-white/10 active:bg-white/20"
          style={{ borderColor, color: 'var(--theme-sub)' }}
        >
          <ChevronDown className="h-3 w-3" />
        </button>
      </div>
    </div>
  );
};

interface LoopingTimeInputProps {
  hour: number | null;
  minute: number | null;
  onChangeHour: (val: number | null) => void;
  onChangeMinute: (val: number | null) => void;
  onInitializeFromBlank?: (partial: { hour?: number; minute?: number }) => void;
  inputClass: string;
  borderColor: string;
  allowBlank?: boolean;
  labelPrefix?: string;
}

export const LoopingTimeInput: React.FC<LoopingTimeInputProps> = ({
  hour,
  minute,
  onChangeHour,
  onChangeMinute,
  onInitializeFromBlank,
  inputClass,
  borderColor,
  allowBlank = false,
  labelPrefix = 'Time',
}) => {
  return (
    <div className="flex items-center gap-1 shrink-0">
      <SingleLoopField
        value={hour}
        max={24}
        ariaLabel={`${labelPrefix} Hour`}
        onChange={onChangeHour}
        onStepFromBlank={(initH) => {
          if (onInitializeFromBlank) {
            onInitializeFromBlank({ hour: initH });
          } else {
            onChangeHour(initH);
          }
        }}
        inputClass={inputClass}
        borderColor={borderColor}
        allowBlank={allowBlank}
      />
      <span className="font-mono-tabular text-sm font-bold" style={{ color: 'var(--theme-sub)' }}>
        :
      </span>
      <SingleLoopField
        value={minute}
        max={60}
        ariaLabel={`${labelPrefix} Minute`}
        onChange={onChangeMinute}
        onStepFromBlank={(initM) => {
          if (onInitializeFromBlank) {
            onInitializeFromBlank({ minute: initM });
          } else {
            onChangeMinute(initM);
          }
        }}
        inputClass={inputClass}
        borderColor={borderColor}
        allowBlank={allowBlank}
      />
    </div>
  );
};
