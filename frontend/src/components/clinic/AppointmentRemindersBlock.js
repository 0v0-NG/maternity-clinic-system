'use client';

import { CheckCircle2, Clock, MinusCircle } from 'lucide-react';
import { getAppointmentReminders } from '../../lib/dateTime';

export default function AppointmentRemindersBlock({
  appointment,
  nowMs,
  className = '',
}) {
  const lines = getAppointmentReminders(appointment, nowMs);

  return (
    <div
      className={`rounded-xl border border-border bg-white p-3 space-y-2 text-xs ${className}`}
    >
      <p className="text-[11px] font-bold uppercase tracking-wider text-clinic-dark">
        Reminders
      </p>

      {lines.length > 0 && (
        <div className="space-y-1.5">
          {lines.map((line) => (
            <div
              key={line.key}
              className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-0.5 py-1 border-b last:border-b-0 border-dashed border-border"
            >
              <span className="text-body-muted">
                <span className="font-semibold text-body">{line.label}</span>
                {line.dueText ? ` (${line.dueText})` : ''}
              </span>

              <span
                className={`inline-flex items-center gap-1 font-medium ${
                  line.statusType === 'sent'
                    ? 'text-green-700'
                    : line.statusType === 'scheduled'
                      ? 'text-primary-700'
                      : 'text-body-muted'
                }`}
              >
                {line.statusType === 'sent' && (
                  <CheckCircle2 size={13} className="text-green-600 flex-shrink-0" />
                )}
                {line.statusType === 'scheduled' && (
                  <Clock size={13} className="text-primary-600 flex-shrink-0" />
                )}
                {line.statusType === 'na' && (
                  <MinusCircle size={13} className="text-body-muted flex-shrink-0" />
                )}
                <span>{line.statusText}</span>
              </span>
            </div>
          ))}
        </div>
      )}

      <p className="text-[11px] text-body-muted">
        SMS reminders go to the phone number on your account.
      </p>
    </div>
  );
}
