'use client';

import { ShieldAlert, Clock } from 'lucide-react';

export const PENDING_VERIFICATION_MESSAGE =
  'Your account is waiting for verification. Please bring your student or staff ID card to the clinic registration desk.';

export function getVerificationNotice(status, note) {
  if (status === 'pending') {
    return PENDING_VERIFICATION_MESSAGE;
  }
  if (status === 'rejected') {
    if (note && String(note).trim()) {
      return `Account verification rejected: ${note}. Please bring your valid student or staff ID card to the clinic registration desk.`;
    }
    return 'Your account verification was rejected. Please bring your valid student or staff ID card to the clinic registration desk.';
  }
  return null;
}

export function VerificationStatusBadge({ status }) {
  if (status === 'verified') {
    return (
      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-green-100 text-green-800 border border-green-200">
        Verified
      </span>
    );
  }
  if (status === 'rejected') {
    return (
      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-red-100 text-red-800 border border-red-200">
        Rejected
      </span>
    );
  }
  return (
    <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-800 border border-amber-200">
      Pending Verification
    </span>
  );
}

export default function VerificationBanner({ status, note, className = '' }) {
  const message = getVerificationNotice(status, note);
  if (!message) return null;

  const isRejected = status === 'rejected';

  return (
    <div
      role="alert"
      className={`rounded-xl border p-3.5 flex items-start gap-3 text-xs leading-relaxed ${
        isRejected
          ? 'bg-red-50 border-red-200 text-red-900'
          : 'bg-amber-50 border-amber-200 text-amber-900'
      } ${className}`}
    >
      {isRejected ? (
        <ShieldAlert size={18} className="text-red-600 flex-shrink-0 mt-0.5" />
      ) : (
        <Clock size={18} className="text-amber-600 flex-shrink-0 mt-0.5" />
      )}
      <div className="space-y-0.5">
        <p className="font-bold">
          {isRejected ? 'Verification Rejected' : 'Verification Pending'}
        </p>
        <p>{message}</p>
      </div>
    </div>
  );
}
