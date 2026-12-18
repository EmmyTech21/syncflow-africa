import React, { useState, useMemo } from 'react';
import { ChevronLeft, ChevronRight, Clock, Calendar as CalendarIcon } from 'lucide-react';

const DAYS_OF_WEEK = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const TIME_SLOTS = ['10:00 AM WAT', '11:30 AM WAT', '1:00 PM WAT', '3:00 PM WAT', '4:30 PM WAT'];

export default function BookingCalendar({ selectedDateISO, onSelectDate, selectedTime, onSelectTime }) {
  const today = useMemo(() => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d;
  }, []);

  const [viewYear, setViewYear] = useState(today.getFullYear());
  const [viewMonth, setViewMonth] = useState(today.getMonth());

  const monthLabel = new Date(viewYear, viewMonth, 1).toLocaleDateString('en-NG', {
    month: 'long',
    year: 'numeric',
  });

  const calendarCells = useMemo(() => {
    const firstDayIdx = new Date(viewYear, viewMonth, 1).getDay();
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const cells = [];

    for (let i = 0; i < firstDayIdx; i++) cells.push(null);
    for (let day = 1; day <= daysInMonth; day++) {
      const dateObj = new Date(viewYear, viewMonth, day);
      const iso = `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      const isWeekend = dateObj.getDay() === 0 || dateObj.getDay() === 6;
      const isPast = dateObj < today;
      cells.push({ day, iso, disabled: isPast || isWeekend, isToday: dateObj.getTime() === today.getTime() });
    }
    return cells;
  }, [viewYear, viewMonth, today]);

  const prevMonth = () => {
    if (viewMonth === 0) {
      setViewMonth(11);
      setViewYear((y) => y - 1);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const nextMonth = () => {
    if (viewMonth === 11) {
      setViewMonth(0);
      setViewYear((y) => y + 1);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  return (
    <div className="space-y-5">
      {/* Month Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <CalendarIcon className="w-4 h-4 text-emerald-400" />
          <span className="font-bold text-sm text-white">{monthLabel}</span>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={prevMonth}
            className="p-1.5 rounded-lg bg-slate-950 border border-slate-800 hover:border-slate-600 text-slate-300 transition"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={nextMonth}
            className="p-1.5 rounded-lg bg-slate-950 border border-slate-800 hover:border-slate-600 text-slate-300 transition"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Day Grid */}
      <div className="bg-slate-950 border border-slate-800 rounded-2xl p-3.5">
        <div className="grid grid-cols-7 gap-1 mb-2">
          {DAYS_OF_WEEK.map((d) => (
            <div key={d} className="text-center text-[11px] font-semibold text-slate-500 py-1">
              {d}
            </div>
          ))}
        </div>
        <div className="grid grid-cols-7 gap-1">
          {calendarCells.map((cell, idx) => {
            if (!cell) return <div key={`empty-${idx}`} />;
            const isSelected = selectedDateISO === cell.iso;
            return (
              <button
                key={cell.iso}
                type="button"
                disabled={cell.disabled}
                onClick={() => onSelectDate(cell.iso)}
                className={`h-9 rounded-xl text-xs font-semibold transition flex items-center justify-center relative ${
                  isSelected
                    ? 'bg-emerald-500 text-slate-950 font-bold shadow-md shadow-emerald-500/30'
                    : cell.disabled
                    ? 'text-slate-700 cursor-not-allowed'
                    : 'text-slate-200 hover:bg-slate-800'
                }`}
              >
                {cell.day}
                {cell.isToday && !isSelected && (
                  <span className="w-1 h-1 rounded-full bg-emerald-400 absolute bottom-1" />
                )}
              </button>
            );
          })}
        </div>
        <p className="text-[11px] text-slate-500 mt-3 text-center">
          Mon–Fri available • West Africa Time (Lagos, WAT)
        </p>
      </div>

      {/* Time Slots */}
      <div>
        <label className="text-xs font-semibold text-slate-300 flex items-center gap-1.5 mb-2.5">
          <Clock className="w-3.5 h-3.5 text-emerald-400" /> Available 30-Min Slots (WAT)
        </label>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          {TIME_SLOTS.map((slot) => {
            const active = selectedTime === slot;
            return (
              <button
                key={slot}
                type="button"
                onClick={() => onSelectTime(slot)}
                className={`py-2 px-2.5 rounded-xl text-xs font-semibold border transition ${
                  active
                    ? 'bg-emerald-500/20 border-emerald-500 text-emerald-300'
                    : 'bg-slate-950 border-slate-800 text-slate-400 hover:border-slate-600 hover:text-white'
                }`}
              >
                {slot}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
