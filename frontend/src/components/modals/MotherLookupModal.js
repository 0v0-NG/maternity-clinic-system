'use client';

import { useState, useEffect } from 'react';
import {
  X,
  Search,
  User,
  Baby,
  Calendar,
  AlertCircle,
  ArrowLeft,
  CalendarPlus,
  Clock,
  KeyRound,
  Copy,
  Check,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { motherAPI } from '../../lib/api';
import { getErrorMessage } from '../../lib/errorMessages';
import { formatDate, formatTimeRange, formatWhoFor, getLagosToday } from '../../lib/dateTime';
import Card from '../ui/Card';
import Button from '../ui/Button';
import Skeleton from '../ui/Skeleton';
import StatusBadge from '../ui/StatusBadge';
import { VerificationStatusBadge } from '../clinic/VerificationBanner';

export default function MotherLookupModal({
  isOpen,
  onClose,
  onBookForMother,
}) {
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [isSearching, setIsSearching] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [searchError, setSearchError] = useState('');

  // Selected mother full details (via GET /api/mothers/:id)
  const [selectedMotherId, setSelectedMotherId] = useState(null);
  const [motherProfile, setMotherProfile] = useState(null);
  const [isLoadingProfile, setIsLoadingProfile] = useState(false);
  const [profileError, setProfileError] = useState('');

  // Issue activation code flow
  const [showCodeConfirm, setShowCodeConfirm] = useState(false);
  const [isIssuingCode, setIsIssuingCode] = useState(false);
  const [issuedCodeData, setIssuedCodeData] = useState(null);
  const [codeCopied, setCodeCopied] = useState(false);

  // Reset state when modal opens
  useEffect(() => {
    if (isOpen) {
      setSearchQuery('');
      setSearchResults([]);
      setIsSearching(false);
      setHasSearched(false);
      setSearchError('');
      setSelectedMotherId(null);
      setMotherProfile(null);
      setIsLoadingProfile(false);
      setProfileError('');
      setShowCodeConfirm(false);
      setIsIssuingCode(false);
      setIssuedCodeData(null);
      setCodeCopied(false);
    }
  }, [isOpen]);

  // Debounced search
  useEffect(() => {
    if (!isOpen || selectedMotherId) return;
    const trimmed = searchQuery.trim();
    if (trimmed.length < 3) {
      setSearchResults([]);
      setIsSearching(false);
      setHasSearched(false);
      setSearchError('');
      return;
    }

    setIsSearching(true);
    setSearchError('');

    const timer = setTimeout(async () => {
      try {
        const res = await motherAPI.search(trimmed);
        const data = res?.data?.data || [];
        setSearchResults(data);
        setHasSearched(true);
      } catch (err) {
        setSearchError(getErrorMessage(err, 'Failed to search for patients.'));
        setSearchResults([]);
      } finally {
        setIsSearching(false);
      }
    }, 350);

    return () => clearTimeout(timer);
  }, [searchQuery, isOpen, selectedMotherId]);

  // Fetch full mother profile via GET /api/mothers/:id
  const handleSelectMother = async (id) => {
    setSelectedMotherId(id);
    setIsLoadingProfile(true);
    setProfileError('');
    setShowCodeConfirm(false);
    setIssuedCodeData(null);
    setCodeCopied(false);
    try {
      const res = await motherAPI.getById(id);
      setMotherProfile(res?.data?.data || null);
    } catch (err) {
      setProfileError(getErrorMessage(err, 'Failed to load mother profile.'));
    } finally {
      setIsLoadingProfile(false);
    }
  };

  const handleIssueActivationCode = async () => {
    if (!motherProfile || isIssuingCode) return;
    setIsIssuingCode(true);
    try {
      const res = await motherAPI.issueActivationCode(motherProfile.id);
      const data = res?.data?.data;
      setShowCodeConfirm(false);
      setIssuedCodeData(data || null);
      setCodeCopied(false);
      toast.success('Activation code generated.');
    } catch (err) {
      toast.error(getErrorMessage(err, 'Failed to generate activation code.'));
      setShowCodeConfirm(false);
    } finally {
      setIsIssuingCode(false);
    }
  };

  const handleCopyCode = async () => {
    if (!issuedCodeData?.code) return;
    try {
      await navigator.clipboard.writeText(issuedCodeData.code);
      setCodeCopied(true);
      toast.success('Code copied to clipboard.');
    } catch {
      toast.error('Please copy the code manually.');
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl border border-border shadow-2xl w-full max-w-xl max-h-[90vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        {/* Modal Header */}
        <div className="bg-clinic-50 border-b border-border px-5 py-3.5 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-primary-100 text-primary-700 flex items-center justify-center font-bold text-sm">
              🔍
            </div>
            <div>
              <h2 className="text-sm font-bold text-body">Look Up Patient Record</h2>
              <p className="text-[11px] text-body-muted">
                {selectedMotherId
                  ? 'Patient profile, registered babies & visits (Read-Only)'
                  : 'Search hospital records by name, phone, folder ID, or NHIS number'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-body-muted hover:text-body p-1.5 rounded-lg hover:bg-white border border-transparent hover:border-border transition-colors"
            aria-label="Close"
          >
            <X size={18} />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-5 sm:p-6 overflow-y-auto flex-1 space-y-4">
          {!selectedMotherId ? (
            /* Search View */
            <div className="space-y-4">
              <div className="space-y-2">
                <label className="block text-xs font-bold text-body">
                  Patient Search
                </label>
                <div className="relative">
                  <Search
                    size={16}
                    className="absolute left-3 top-1/2 -translate-y-1/2 text-body-muted"
                  />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Name, phone, NHIS, folder or ID number"
                    className="w-full text-xs pl-9 pr-4 py-2.5 bg-white border border-border rounded-xl focus:outline-none focus:ring-2 focus:ring-primary-500 shadow-xs"
                    autoFocus
                  />
                </div>
                <p className="text-[11px] text-body-muted">
                  Type at least 3 characters to search.
                </p>
              </div>

              {isSearching ? (
                <div className="space-y-2 py-2">
                  <Skeleton height={56} className="w-full rounded-xl" />
                  <Skeleton height={56} className="w-full rounded-xl" />
                </div>
              ) : searchError ? (
                <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-xs text-status-emergency flex items-center gap-2">
                  <AlertCircle size={15} />
                  <span>{searchError}</span>
                </div>
              ) : searchResults.length > 0 ? (
                <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                  <p className="text-[11px] font-semibold text-body-muted">
                    Matches ({searchResults.length}):
                  </p>
                  {searchResults.map((m) => (
                    <div
                      key={m.id}
                      onClick={() => handleSelectMother(m.id)}
                      className="p-3 border border-border rounded-xl hover:border-primary-500 hover:bg-primary-50/40 cursor-pointer transition-all flex items-center justify-between gap-3 shadow-2xs"
                    >
                      <div className="flex items-center gap-3">
                        <div className="w-9 h-9 rounded-full bg-primary-100 text-primary-700 flex items-center justify-center font-bold text-xs">
                          <User size={16} />
                        </div>
                        <div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-bold text-xs text-body">
                              {m.name}
                            </span>
                            <VerificationStatusBadge status={m.verification_status} />
                          </div>
                          <p className="text-[11px] text-body-muted">
                            Phone: <strong>{m.phone}</strong> ·{' '}
                            <span className="capitalize">{m.id_type || 'ID'}</span>:{' '}
                            <strong>{m.id_number || 'None'}</strong>
                          </p>
                          <p className="text-[11px] text-body-muted">
                            Folder: <strong>{m.hospital_id || 'None'}</strong> · NHIS:{' '}
                            <strong>{m.hmo_number || 'None'}</strong>
                          </p>
                        </div>
                      </div>
                      <span className="text-[11px] font-semibold text-primary-700 bg-primary-50 border border-primary-200 px-2.5 py-1 rounded-lg">
                        {m.babies?.length || 0}{' '}
                        {m.babies?.length === 1 ? 'baby' : 'babies'}
                      </span>
                    </div>
                  ))}
                </div>
              ) : hasSearched && searchQuery.trim().length >= 3 ? (
                <Card className="p-6 text-center text-xs text-body-muted">
                  No patient found matching &ldquo;{searchQuery}&rdquo;.
                </Card>
              ) : null}
            </div>
          ) : (
            /* Profile Detail View */
            <div className="space-y-4">
              <button
                type="button"
                onClick={() => {
                  setSelectedMotherId(null);
                  setMotherProfile(null);
                  setShowCodeConfirm(false);
                  setIssuedCodeData(null);
                }}
                className="text-xs text-primary-700 font-bold hover:underline flex items-center gap-1"
              >
                <ArrowLeft size={13} /> Back to search results
              </button>

              {isLoadingProfile ? (
                <div className="space-y-3">
                  <Skeleton height={80} className="w-full rounded-xl" />
                  <Skeleton height={120} className="w-full rounded-xl" />
                </div>
              ) : profileError ? (
                <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-xs text-status-emergency flex items-center gap-2">
                  <AlertCircle size={15} />
                  <span>{profileError}</span>
                </div>
              ) : motherProfile ? (
                <div className="space-y-4">
                  {/* Mother Card */}
                  <Card className="p-4 space-y-3 border-primary-200 bg-clinic-50/30">
                    <div className="flex items-start justify-between">
                      <div className="flex items-center gap-3">
                        <div className="w-11 h-11 rounded-full bg-primary-100 text-primary-700 flex items-center justify-center font-bold text-sm">
                          <User size={20} />
                        </div>
                        <div>
                          <h3 className="font-bold text-sm text-body">
                            {motherProfile.name}
                          </h3>
                          <p className="text-xs text-body-muted font-medium">
                            {motherProfile.phone}
                          </p>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <VerificationStatusBadge status={motherProfile.verification_status} />
                        {motherProfile.registered_by_staff && (
                          <span className="text-[10px] bg-primary-100 text-primary-800 border border-primary-200 px-2 py-0.5 rounded-full font-bold">
                            Desk Registered
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3 pt-2 border-t border-border text-xs">
                      <div>
                        <span className="text-body-muted text-[11px] block">
                          ID Type
                        </span>
                        <strong className="text-body capitalize">
                          {motherProfile.id_type || 'Not specified'}
                        </strong>
                      </div>
                      <div>
                        <span className="text-body-muted text-[11px] block">
                          ID Number
                        </span>
                        <strong className="text-body">
                          {motherProfile.id_number || 'None'}
                        </strong>
                      </div>
                      <div>
                        <span className="text-body-muted text-[11px] block">
                          Folder number
                        </span>
                        <strong className="text-body">
                          {motherProfile.hospital_id || 'None'}
                        </strong>
                      </div>
                      <div>
                        <span className="text-body-muted text-[11px] block">
                          NHIS number
                        </span>
                        <strong className="text-body">
                          {motherProfile.hmo_number || 'None'}
                        </strong>
                      </div>
                      <div className="col-span-2">
                        <span className="text-body-muted text-[11px] block">
                          Registered On
                        </span>
                        <strong className="text-body">
                          {formatDate(motherProfile.created_at)}
                        </strong>
                      </div>
                    </div>
                  </Card>

                  {motherProfile.verification_status !== 'verified' && (
                    <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-900 flex items-start gap-2">
                      <AlertCircle size={15} className="text-amber-600 flex-shrink-0 mt-0.5" />
                      <span>
                        Account status is <strong className="capitalize">{motherProfile.verification_status}</strong>. Verify her student or staff ID at the front desk before booking or issuing an activation code.
                      </span>
                    </div>
                  )}

                  {/* Registered Babies List */}
                  <div className="space-y-2">
                    <h4 className="text-xs font-bold text-body flex items-center gap-1.5">
                      <Baby size={14} className="text-primary-600" />
                      Registered Babies ({motherProfile.babies?.length || 0})
                    </h4>

                    {motherProfile.babies && motherProfile.babies.length > 0 ? (
                      <div className="space-y-2">
                        {motherProfile.babies.map((baby) => (
                          <div
                            key={baby.id}
                            className="p-3 bg-white border border-border rounded-xl text-xs flex items-center justify-between"
                          >
                            <div className="space-y-0.5">
                              <span className="font-bold text-body block">
                                {baby.name}
                              </span>
                              <span className="text-body-muted text-[11px] capitalize">
                                Gender: {baby.sex}
                              </span>
                            </div>
                            <div className="text-right text-[11px]">
                              <span className="text-body-muted block">Date of Birth</span>
                              <strong className="text-body">
                                {formatDate(baby.date_of_birth)}
                              </strong>
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-xs text-body-muted italic p-3 bg-clinic-50 border border-border rounded-xl">
                        No babies registered for this patient yet.
                      </p>
                    )}
                  </div>

                  {/* Visits History (Past & Upcoming, Newest First, Non-Clinical) */}
                  <div className="space-y-2">
                    <h4 className="text-xs font-bold text-body flex items-center gap-1.5">
                      <Calendar size={14} className="text-primary-600" />
                      Visits ({motherProfile.visits?.length || 0})
                    </h4>

                    {motherProfile.visits && motherProfile.visits.length > 0 ? (
                      <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                        {motherProfile.visits.map((visit) => {
                          const isUpcoming =
                            visit.date >= getLagosToday() &&
                            !['completed', 'cancelled', 'no_show'].includes(visit.status);
                          const attendeeLabel =
                            visit.babies && visit.babies.length > 0
                              ? `${formatWhoFor(visit.booking_type, visit.babies)}`
                              : formatWhoFor(visit.booking_type, []);

                          return (
                            <div
                              key={visit.id}
                              className="p-3 bg-white border border-border rounded-xl text-xs space-y-1.5"
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div>
                                  <span className="font-bold text-body block">
                                    {visit.clinic_name}
                                  </span>
                                  <span className="text-[11px] text-body-muted flex items-center gap-1 mt-0.5">
                                    <Clock size={11} className="text-primary-600" />
                                    {formatDate(visit.date)} ·{' '}
                                    {formatTimeRange(visit.start_time, visit.end_time)}
                                  </span>
                                </div>
                                <div className="flex items-center gap-1.5 flex-shrink-0">
                                  <span
                                    className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${
                                      isUpcoming
                                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                        : 'bg-gray-50 text-gray-600 border-gray-200'
                                    }`}
                                  >
                                    {isUpcoming ? 'Upcoming' : 'Past'}
                                  </span>
                                  <StatusBadge
                                    status={visit.status}
                                    late_arrival={Boolean(visit.late_arrival)}
                                    size="small"
                                  />
                                </div>
                              </div>
                              <p className="text-[11px] text-body-muted">
                                For: <strong className="text-body">{attendeeLabel}</strong>
                              </p>
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <p className="text-xs text-body-muted italic p-3 bg-clinic-50 border border-border rounded-xl">
                        No past or upcoming visits found for this patient.
                      </p>
                    )}
                  </div>

                  {/* Actions: Issue Activation Code & Book Appointment */}
                  <div className="pt-2 space-y-2.5">
                    {motherProfile.verification_status === 'verified' && (
                      <Button
                        type="button"
                        variant="secondary"
                        onClick={() => setShowCodeConfirm(true)}
                        className="w-full text-xs h-9 font-bold gap-1.5"
                      >
                        <KeyRound size={15} />
                        Issue activation code
                      </Button>
                    )}

                    {onBookForMother && (
                      <Button
                        type="button"
                        variant="primary"
                        disabled={motherProfile.verification_status !== 'verified'}
                        onClick={() => {
                          onBookForMother(motherProfile);
                          onClose();
                        }}
                        className="w-full text-xs h-9 font-bold gap-1.5"
                      >
                        <CalendarPlus size={15} />
                        Book appointment for {motherProfile.name}
                      </Button>
                    )}
                  </div>
                </div>
              ) : null}
            </div>
          )}
        </div>

        {/* Confirmation Dialog for Issuing Activation Code */}
        {showCodeConfirm && motherProfile && (
          <div
            role="dialog"
            aria-modal="true"
            className="fixed inset-0 z-[60] bg-black/50 flex items-center justify-center p-4"
          >
            <div className="bg-white rounded-2xl max-w-sm w-full p-5 space-y-4 shadow-xl">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-primary-100 text-primary-700 flex items-center justify-center flex-shrink-0">
                  <KeyRound size={20} />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-body">Issue Activation Code?</h3>
                  <p className="text-xs text-body-muted mt-1 leading-relaxed">
                    Generate a new single-use 24-hour activation code for <strong>{motherProfile.name}</strong>? Any earlier unused code will be replaced.
                  </p>
                </div>
              </div>
              <div className="flex gap-2.5">
                <Button
                  type="button"
                  variant="outline"
                  disabled={isIssuingCode}
                  onClick={() => setShowCodeConfirm(false)}
                  className="flex-1 text-xs h-9"
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  variant="primary"
                  disabled={isIssuingCode}
                  onClick={handleIssueActivationCode}
                  className="flex-1 text-xs h-9 font-bold"
                >
                  {isIssuingCode ? 'Generating...' : 'Confirm'}
                </Button>
              </div>
            </div>
          </div>
        )}

        {/* One-Time Activation Code Display Dialog */}
        {issuedCodeData && (
          <div
            role="dialog"
            aria-modal="true"
            className="fixed inset-0 z-[60] bg-black/60 flex items-center justify-center p-4"
          >
            <div className="bg-white rounded-2xl max-w-sm w-full p-5 space-y-4 shadow-2xl border border-primary-200">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-primary-100 text-primary-700 flex items-center justify-center flex-shrink-0">
                  <KeyRound size={20} />
                </div>
                <div>
                  <h3 className="text-base font-bold text-body">Activation Code</h3>
                  <p className="text-xs text-body-muted mt-0.5">
                    For {motherProfile?.name} ({motherProfile?.phone})
                  </p>
                </div>
              </div>

              <div className="bg-clinic-50 border border-primary-200 rounded-xl p-4 text-center space-y-2">
                <p className="text-2xl font-mono font-black tracking-[0.25em] text-clinic-dark select-all">
                  {issuedCodeData.code}
                </p>
                <button
                  type="button"
                  onClick={handleCopyCode}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary-700 hover:underline"
                >
                  {codeCopied ? <Check size={14} /> : <Copy size={14} />}
                  {codeCopied ? 'Copied' : 'Copy code'}
                </button>
              </div>

              <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-xs text-amber-900 font-medium leading-relaxed">
                Give this code to the mother. It is shown only once and expires in 24 hours.
              </div>

              <Button
                type="button"
                variant="primary"
                onClick={() => {
                  setIssuedCodeData(null);
                  setCodeCopied(false);
                }}
                className="w-full text-xs h-9 font-bold"
              >
                Done
              </Button>
            </div>
          </div>
        )}

        {/* Modal Footer */}
        <div className="bg-clinic-50 border-t border-border px-5 py-3 flex justify-end">
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setIssuedCodeData(null);
              onClose();
            }}
            className="text-xs h-8 px-4"
          >
            Close
          </Button>
        </div>
      </div>
    </div>
  );
}
