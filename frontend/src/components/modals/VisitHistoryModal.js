'use client';

import { useState, useEffect } from 'react';
import { Lock, AlertCircle, FileText, X } from 'lucide-react';
import { visitRecordAPI } from '../../lib/api';
import { getErrorMessage } from '../../lib/errorMessages';
import { formatDate } from '../../lib/dateTime';
import { VISIT_RECORD_FIELDS } from '../../config/visitRecordFields';
import Button from '../ui/Button';
import Skeleton from '../ui/Skeleton';
import EmptyState from '../ui/EmptyState';

export default function VisitHistoryModal({ isOpen, onClose, motherId, motherName }) {
  const [records, setRecords] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isOpen || !motherId) return;

    let active = true;
    setLoading(true);
    setError('');

    visitRecordAPI
      .listByMother(motherId)
      .then((res) => {
        if (!active) return;
        setRecords(res?.data?.data || []);
      })
      .catch((err) => {
        if (!active) return;
        setRecords([]);
        setError(getErrorMessage(err, 'Failed to load visit history.'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [isOpen, motherId]);

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4 overflow-y-auto"
    >
      <div className="bg-white rounded-2xl max-w-6xl w-full p-5 sm:p-6 space-y-4 shadow-xl my-8 max-h-[90vh] flex flex-col">
        <div className="flex items-start justify-between gap-3 border-b border-border pb-3">
          <div>
            <span className="text-[10px] font-bold uppercase tracking-wider text-primary-600">
              Med. 88A Antenatal Card — Visit Table
            </span>
            <h3 className="text-base font-bold text-clinic-dark mt-0.5">
              Visit History — {motherName || 'Patient'}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close visit history dialog"
            className="text-body-muted hover:text-body p-1 rounded-lg"
          >
            <X size={18} />
          </button>
        </div>

        <div className="flex items-center gap-2 bg-primary-50 border border-primary-200 rounded-xl px-3.5 py-2 text-xs text-clinic-dark font-semibold">
          <Lock size={15} className="text-primary-600 flex-shrink-0" />
          <span>Visible only to midwives and doctors</span>
        </div>

        <div className="overflow-auto flex-1">
          {loading ? (
            <div className="space-y-2 py-2">
              <Skeleton height={42} className="rounded-xl w-full" />
              <Skeleton height={42} className="rounded-xl w-full" />
              <Skeleton height={42} className="rounded-xl w-full" />
            </div>
          ) : error ? (
            <div className="text-xs text-status-emergency bg-red-50 border border-red-200 rounded-xl p-4 flex items-start gap-2">
              <AlertCircle size={16} className="flex-shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          ) : records.length === 0 ? (
            <EmptyState
              icon={FileText}
              title="No visit records yet"
              description="No antenatal visit table entries have been recorded for this patient yet."
            />
          ) : (
            <div className="border border-border rounded-xl overflow-x-auto">
              <table className="min-w-full border-collapse text-xs">
                <thead>
                  <tr className="bg-clinic-50 text-body border-b border-border">
                    <th className="px-3 py-2.5 text-left font-bold whitespace-nowrap border-r border-border">
                      Date
                    </th>
                    {VISIT_RECORD_FIELDS.map((field) => (
                      <th
                        key={field.key}
                        className="px-3 py-2.5 text-left font-bold whitespace-nowrap border-r border-border"
                      >
                        {field.label}
                      </th>
                    ))}
                    <th className="px-3 py-2.5 text-left font-bold whitespace-nowrap">
                      Initials
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border bg-white">
                  {records.map((rec) => (
                    <tr key={rec.id} className="hover:bg-clinic-50/50 align-top">
                      <td className="px-3 py-2.5 font-semibold text-body whitespace-nowrap border-r border-border">
                        {formatDate(rec.visit_date)}
                      </td>
                      {VISIT_RECORD_FIELDS.map((field) => {
                        const rawVal = rec[field.key];
                        const displayVal =
                          field.type === 'date'
                            ? rawVal
                              ? formatDate(rawVal)
                              : '—'
                            : rawVal || '—';
                        return (
                          <td
                            key={field.key}
                            className={`px-3 py-2.5 text-body border-r border-border ${
                              field.key === 'remarks' ? 'min-w-[180px] whitespace-pre-wrap' : 'whitespace-nowrap'
                            }`}
                          >
                            {displayVal}
                          </td>
                        );
                      })}
                      <td className="px-3 py-2.5 font-mono font-bold text-primary-700 whitespace-nowrap">
                        {rec.recorded_by_initials || '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="flex justify-end pt-2 border-t border-border">
          <Button type="button" variant="outline" onClick={onClose} className="h-9 px-5 text-xs">
            Close
          </Button>
        </div>
      </div>
    </div>
  );
}
