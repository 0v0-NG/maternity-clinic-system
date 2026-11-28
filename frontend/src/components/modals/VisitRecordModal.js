'use client';

import { useState, useEffect } from 'react';
import { Lock, AlertCircle, CalendarCheck2, CheckCircle2, X } from 'lucide-react';
import toast from 'react-hot-toast';
import { visitRecordAPI } from '../../lib/api';
import { getErrorMessage, getErrorCode } from '../../lib/errorMessages';
import { formatDate } from '../../lib/dateTime';
import { VISIT_RECORD_FIELDS } from '../../config/visitRecordFields';
import Button from '../ui/Button';

function buildEmptyForm(record, visitDate) {
  const initial = {};
  for (const field of VISIT_RECORD_FIELDS) {
    initial[field.key] = record && record[field.key] ? String(record[field.key]) : '';
  }
  if (!initial.return_date && visitDate) {
    initial.return_date = '';
  }
  return initial;
}

export default function VisitRecordModal({
  isOpen,
  onClose,
  appointment,
  existingRecord,
  onSaved,
  onBookFollowUpOnDate,
}) {
  const [record, setRecord] = useState(existingRecord || null);
  const [form, setForm] = useState(() => buildEmptyForm(existingRecord, appointment?.slot_date));
  const [loadingRecord, setLoadingRecord] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [savedWithReturnDate, setSavedWithReturnDate] = useState(false);

  const visitDate = appointment?.slot_date ? String(appointment.slot_date).slice(0, 10) : '';

  useEffect(() => {
    if (!isOpen || !appointment) return;

    setError('');
    setSavedWithReturnDate(false);

    if (existingRecord) {
      setRecord(existingRecord);
      setForm(buildEmptyForm(existingRecord, visitDate));
      return;
    }

    let active = true;
    setLoadingRecord(true);
    visitRecordAPI
      .getByAppointment(appointment.id)
      .then((res) => {
        if (!active) return;
        const found = res?.data?.data || null;
        setRecord(found);
        setForm(buildEmptyForm(found, visitDate));
      })
      .catch((err) => {
        if (!active) return;
        setRecord(null);
        setForm(buildEmptyForm(null, visitDate));
        const code = getErrorCode(err);
        if (code === 'FEATURE_DISABLED' || code === 'FORBIDDEN') {
          setError(getErrorMessage(err));
        }
      })
      .finally(() => {
        if (active) setLoadingRecord(false);
      });

    return () => {
      active = false;
    };
  }, [isOpen, appointment, existingRecord, visitDate]);

  if (!isOpen || !appointment) return null;

  const isEditing = Boolean(record?.id);

  const handleFieldChange = (key, value) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    if (error) setError('');
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (saving) return;

    const payload = {};
    let hasFilledField = false;

    for (const field of VISIT_RECORD_FIELDS) {
      const val = (form[field.key] || '').trim();
      if (val) {
        hasFilledField = true;
        payload[field.key] = val;
      } else {
        payload[field.key] = null;
      }
    }

    if (!hasFilledField) {
      setError('Please enter at least one field before saving.');
      return;
    }

    if (payload.return_date && visitDate && payload.return_date < visitDate) {
      setError('Return date must not be before the appointment date.');
      return;
    }

    setSaving(true);
    setError('');

    try {
      const res = isEditing
        ? await visitRecordAPI.update(record.id, payload)
        : await visitRecordAPI.create({ appointment_id: appointment.id, ...payload });

      const saved = res?.data?.data || null;
      setRecord(saved);
      setForm(buildEmptyForm(saved, visitDate));
      onSaved && saved && onSaved(saved);
      toast.success(isEditing ? 'Visit record updated.' : 'Visit record saved.');

      if (saved?.return_date) {
        setSavedWithReturnDate(true);
      } else {
        onClose();
      }
    } catch (err) {
      const code = getErrorCode(err);
      if (code === 'FEATURE_DISABLED' || code === 'FORBIDDEN' || code === 'CONFLICT') {
        setError(getErrorMessage(err));
      } else {
        const serverMsg = err?.response?.data?.error?.message || err?.response?.data?.message;
        setError(serverMsg || getErrorMessage(err, 'Failed to save visit record.'));
      }
    } finally {
      setSaving(false);
    }
  };

  const offerReturnDate = record?.return_date || null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4 overflow-y-auto"
    >
      <div className="bg-white rounded-2xl max-w-2xl w-full p-5 sm:p-6 space-y-4 shadow-xl my-8 max-h-[90vh] overflow-y-auto">
        <div className="flex items-start justify-between gap-3 border-b border-border pb-3">
          <div>
            <span className="text-[10px] font-bold uppercase tracking-wider text-primary-600">
              Med. 88A Antenatal Card
            </span>
            <h3 className="text-base font-bold text-clinic-dark mt-0.5">
              {isEditing ? 'Edit record' : 'Record visit'}
            </h3>
            <p className="text-xs text-body-muted mt-0.5">
              Patient: <strong>{appointment.mother_name || 'Patient'}</strong> · Date:{' '}
              <strong>{formatDate(visitDate)}</strong> · Clinic: <strong>{appointment.clinic_name}</strong>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close visit record dialog"
            className="text-body-muted hover:text-body p-1 rounded-lg"
          >
            <X size={18} />
          </button>
        </div>

        {/* Confidentiality notice */}
        <div className="flex items-center gap-2 bg-primary-50 border border-primary-200 rounded-xl px-3.5 py-2.5 text-xs text-clinic-dark font-semibold">
          <Lock size={15} className="text-primary-600 flex-shrink-0" />
          <span>Visible only to midwives and doctors</span>
        </div>

        {error && (
          <div className="text-xs text-status-emergency bg-red-50 border border-red-200 rounded-xl p-3 flex items-start gap-2">
            <AlertCircle size={15} className="flex-shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {savedWithReturnDate && offerReturnDate && (
          <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3.5 space-y-2.5">
            <div className="flex items-center gap-2 text-xs font-bold text-emerald-900">
              <CheckCircle2 size={16} className="text-emerald-600 flex-shrink-0" />
              <span>Visit record saved. Return date set for {formatDate(offerReturnDate)}.</span>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="primary"
                onClick={() => onBookFollowUpOnDate && onBookFollowUpOnDate(appointment, offerReturnDate)}
                className="h-9 px-4 text-xs font-bold gap-1.5"
              >
                <CalendarCheck2 size={15} />
                Book follow-up on this date
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={onClose}
                className="h-9 px-4 text-xs"
              >
                Done
              </Button>
            </div>
          </div>
        )}

        {loadingRecord ? (
          <div className="py-8 text-center text-xs text-body-muted">Loading visit record...</div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {VISIT_RECORD_FIELDS.map((field) => {
                const isWide = field.type === 'textarea';
                return (
                  <div key={field.key} className={isWide ? 'sm:col-span-2' : ''}>
                    <label
                      htmlFor={`vr-${field.key}`}
                      className="block text-xs font-bold text-body mb-1"
                    >
                      {field.label}
                    </label>

                    {field.type === 'textarea' ? (
                      <textarea
                        id={`vr-${field.key}`}
                        rows={3}
                        maxLength={field.maxLength || undefined}
                        value={form[field.key] || ''}
                        onChange={(e) => handleFieldChange(field.key, e.target.value)}
                        className="w-full text-xs p-2.5 border border-border rounded-xl focus:outline-none focus:ring-2 focus:ring-primary-500"
                      />
                    ) : field.type === 'date' ? (
                      <div className="space-y-1">
                        <input
                          id={`vr-${field.key}`}
                          type="date"
                          min={visitDate || undefined}
                          value={form[field.key] || ''}
                          onChange={(e) => handleFieldChange(field.key, e.target.value)}
                          className="w-full text-xs px-3 py-2 border border-border rounded-xl focus:outline-none focus:ring-2 focus:ring-primary-500 bg-white"
                        />
                        {visitDate && (
                          <p className="text-[11px] text-body-muted">
                            Must not be before {formatDate(visitDate)}.
                          </p>
                        )}
                      </div>
                    ) : (
                      <input
                        id={`vr-${field.key}`}
                        type="text"
                        maxLength={field.maxLength || undefined}
                        value={form[field.key] || ''}
                        onChange={(e) => handleFieldChange(field.key, e.target.value)}
                        className="w-full text-xs px-3 py-2 border border-border rounded-xl focus:outline-none focus:ring-2 focus:ring-primary-500"
                      />
                    )}
                  </div>
                );
              })}
            </div>

            {offerReturnDate && !savedWithReturnDate && (
              <div className="flex flex-wrap items-center justify-between gap-2 bg-clinic-50 border border-border rounded-xl p-3">
                <span className="text-xs text-body">
                  Return date recorded: <strong>{formatDate(offerReturnDate)}</strong>
                </span>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => onBookFollowUpOnDate && onBookFollowUpOnDate(appointment, offerReturnDate)}
                  className="h-8 px-3 text-xs font-bold gap-1.5 border-primary-300 text-primary-700 hover:bg-primary-50"
                >
                  <CalendarCheck2 size={14} />
                  Book follow-up on this date
                </Button>
              </div>
            )}

            <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-border">
              <Button
                type="button"
                variant="outline"
                disabled={saving}
                onClick={onClose}
                className="h-9 px-4 text-xs"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                variant="primary"
                disabled={saving}
                className="h-9 px-5 text-xs font-bold"
              >
                {saving ? 'Saving...' : 'Save'}
              </Button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
