'use client';

import { useState, useEffect, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  Calendar,
  Clock,
  User,
  PlusCircle,
  Plus,
  LogOut,
  ChevronRight,
  Heart,
  Building2,
  AlertTriangle,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { useAuth } from '../../hooks/useAuth';
import { appointmentAPI, motherAPI } from '../../lib/api';
import {
  formatDate,
  formatTimeRange,
  formatWhoFor,
  getDashboardReminderBanner,
} from '../../lib/dateTime';
import EmergencyNotice from '../../components/clinic/EmergencyNotice';
import VerificationBanner, { getVerificationNotice } from '../../components/clinic/VerificationBanner';
import Card from '../../components/ui/Card';
import Button from '../../components/ui/Button';
import StatusBadge from '../../components/ui/StatusBadge';
import Skeleton from '../../components/ui/Skeleton';
import EmptyState from '../../components/ui/EmptyState';
import MotherBottomNav from '../../components/clinic/MotherBottomNav';

export default function DashboardPage() {
  const router = useRouter();
  const { user, logout } = useAuth();
  const [upcomingAppointments, setUpcomingAppointments] = useState([]);
  const [nextAppointment, setNextAppointment] = useState(null);
  const [verificationStatus, setVerificationStatus] = useState('verified');
  const [verificationNote, setVerificationNote] = useState(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [loading, setLoading] = useState(true);

  const applyAppointments = useCallback((appointments) => {
    setUpcomingAppointments(appointments);
    if (appointments.length > 0) {
      const sorted = [...appointments].sort((a, b) => {
        const dtA = `${a.slot_date} ${a.start_time}`;
        const dtB = `${b.slot_date} ${b.start_time}`;
        return dtA.localeCompare(dtB);
      });
      setNextAppointment(sorted[0]);
    } else {
      setNextAppointment(null);
    }
    setNowMs(Date.now());
  }, []);

  const refreshUpcomingAppointments = useCallback(async () => {
    try {
      const apptRes = await appointmentAPI.list({ view: 'upcoming' });
      applyAppointments(apptRes?.data?.data || []);
    } catch {
      setNowMs(Date.now());
    }
  }, [applyAppointments]);

  const loadDashboardData = useCallback(async () => {
    setLoading(true);
    try {
      const [apptRes, profileRes] = await Promise.all([
        appointmentAPI.list({ view: 'upcoming' }),
        motherAPI.getProfile().catch(() => null),
      ]);

      const profileData = profileRes?.data?.data;
      if (profileData) {
        const status = profileData.verification_status || 'pending';
        setVerificationStatus(status);
        setVerificationNote(profileData.verification_note || null);
        try {
          const stored = localStorage.getItem('user');
          if (stored) {
            const parsed = JSON.parse(stored);
            parsed.verification_status = status;
            parsed.verification_note = profileData.verification_note || null;
            parsed.id_type = profileData.id_type || null;
            parsed.id_number = profileData.id_number || null;
            localStorage.setItem('user', JSON.stringify(parsed));
          }
        } catch { }
      } else if (user?.verification_status) {
        setVerificationStatus(user.verification_status);
        setVerificationNote(user.verification_note || null);
      }

      applyAppointments(apptRes?.data?.data || []);
    } catch (err) {
      toast.error('Failed to load upcoming appointments.');
    } finally {
      setLoading(false);
    }
  }, [applyAppointments, user]);

  useEffect(() => {
    // Access control: only mothers may see this page
    const stored = localStorage.getItem('user');
    if (!stored || stored === 'undefined' || stored === 'null') {
      router.push('/login');
      return;
    }

    try {
      const parsed = JSON.parse(stored);
      if (!parsed || typeof parsed !== 'object') {
        router.push('/login');
        return;
      }
      if (parsed.role === 'admin') {
        router.push('/admin');
        return;
      }
      if (['front_desk', 'midwife', 'doctor'].includes(parsed.role)) {
        router.push('/staff');
        return;
      }
      if (parsed.role !== 'mother') {
        router.push('/login');
        return;
      }
    } catch {
      router.push('/login');
      return;
    }

    loadDashboardData();
  }, [router, loadDashboardData]);

  useEffect(() => {
    const intervalId = setInterval(() => {
      refreshUpcomingAppointments();
    }, 60 * 1000);

    const handleFocusOrVisible = () => {
      if (document.visibilityState === 'hidden') return;
      refreshUpcomingAppointments();
    };

    window.addEventListener('focus', handleFocusOrVisible);
    document.addEventListener('visibilitychange', handleFocusOrVisible);

    return () => {
      clearInterval(intervalId);
      window.removeEventListener('focus', handleFocusOrVisible);
      document.removeEventListener('visibilitychange', handleFocusOrVisible);
    };
  }, [refreshUpcomingAppointments]);

  const displayName = user?.name ? user.name.split(' ')[0] : 'Mother';
  const isVerifiedAccount = verificationStatus === 'verified';
  const verificationNotice = getVerificationNotice(verificationStatus, verificationNote);
  const reminderBanner = !loading
    ? getDashboardReminderBanner(upcomingAppointments, nowMs)
    : null;

  return (
    <div className="min-h-screen bg-clinic-50 pb-24">
      {/* Emergency Notice Banner */}
      <EmergencyNotice />

      {/* Top Header */}
      <header className="bg-white border-b border-border sticky top-0 z-10">
        <div className="max-w-md mx-auto px-4 py-3 flex items-center justify-between">
          <div>
            <span className="text-[11px] font-semibold text-clinic-dark uppercase tracking-wider">
              Maternity Clinic
            </span>
            <h1 className="text-base font-bold text-body">
              Hello, {displayName} 👋
            </h1>
          </div>
          <button
            type="button"
            onClick={logout}
            aria-label="Log out"
            className="text-body-muted hover:text-status-emergency p-2 rounded-xl hover:bg-clinic-50 transition-colors"
          >
            <LogOut size={20} />
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="max-w-md mx-auto px-4 py-5 space-y-6">
        {!loading && !isVerifiedAccount && (
          <VerificationBanner status={verificationStatus} note={verificationNote} />
        )}

        {reminderBanner && (
          <Link
            href={`/appointments/${reminderBanner.appointment.id}`}
            role="status"
            className={`block rounded-xl border p-3.5 transition-shadow hover:shadow-sm ${
              reminderBanner.urgency === 'urgent'
                ? 'bg-amber-50 border-2 border-amber-400 text-amber-950'
                : 'bg-primary-50 border-primary-300 text-clinic-dark'
            }`}
          >
            <div className="flex items-start gap-3 text-xs leading-relaxed">
              {reminderBanner.urgency === 'urgent' ? (
                <AlertTriangle size={18} className="text-amber-600 flex-shrink-0 mt-0.5" />
              ) : (
                <Clock size={18} className="text-primary-600 flex-shrink-0 mt-0.5" />
              )}
              <div className="flex-1 space-y-1">
                <p className="font-bold">{reminderBanner.message}</p>
                <span className="inline-flex items-center gap-0.5 text-[11px] font-semibold underline">
                  View appointment details <ChevronRight size={13} />
                </span>
              </div>
            </div>
          </Link>
        )}

        {/* Next Appointment Card */}
        <section aria-labelledby="next-appointment-heading">
          <div className="flex items-center justify-between mb-2">
            <h2
              id="next-appointment-heading"
              className="text-xs font-bold uppercase tracking-wider text-body-muted"
            >
              Next Appointment
            </h2>
            {nextAppointment && (
              <Link
                href="/appointments"
                className="text-xs font-semibold text-primary-600 hover:text-primary-700 flex items-center gap-0.5"
              >
                All Visits <ChevronRight size={14} />
              </Link>
            )}
          </div>

          {loading ? (
            <Card className="p-5 space-y-3">
              <div className="flex justify-between">
                <Skeleton height={20} className="w-1/2" />
                <Skeleton height={20} className="w-20 rounded-full" />
              </div>
              <Skeleton height={16} className="w-3/4" />
              <Skeleton height={16} className="w-1/3" />
              <Skeleton height={44} className="w-full rounded-xl mt-2" />
            </Card>
          ) : nextAppointment ? (
            <div className="space-y-3">
              <Card className="p-5 border-primary-200 shadow-sm space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="font-bold text-clinic-dark text-base">
                      {nextAppointment.clinic_name}
                    </h3>
                    <p className="text-xs text-body-muted mt-0.5">
                      For: {formatWhoFor(nextAppointment.booking_type, nextAppointment.babies)}
                    </p>
                  </div>
                  <StatusBadge
                    status={nextAppointment.status}
                    late_arrival={nextAppointment.late_arrival}
                  />
                </div>

                <div className="bg-clinic-50 rounded-xl p-3 text-xs space-y-1.5 border border-primary-100">
                  <div className="flex items-center gap-2 text-body">
                    <Calendar size={14} className="text-primary-600 flex-shrink-0" />
                    <span className="font-semibold">{formatDate(nextAppointment.slot_date)}</span>
                  </div>
                  <div className="flex items-center gap-2 text-body">
                    <Clock size={14} className="text-primary-600 flex-shrink-0" />
                    <span>
                      {formatTimeRange(nextAppointment.start_time, nextAppointment.end_time)}
                    </span>
                  </div>
                </div>

                <Link href={`/appointments/${nextAppointment.id}`} className="block pt-1">
                  <Button variant="secondary" className="w-full text-xs">
                    View Appointment Details
                  </Button>
                </Link>
              </Card>

              {/* Centered Book appointment button below the card */}
              <div className="flex flex-col items-center pt-1 gap-1.5">
                {isVerifiedAccount ? (
                  <Link href="/book" className="w-full sm:w-auto sm:max-w-xs block">
                    <Button variant="primary" className="w-full sm:w-auto sm:max-w-xs sm:px-8 text-sm gap-1.5">
                      <Plus size={16} /> Book Appointment
                    </Button>
                  </Link>
                ) : (
                  <>
                    <Button
                      type="button"
                      variant="primary"
                      disabled={true}
                      title={verificationNotice || ''}
                      className="w-full sm:w-auto sm:max-w-xs sm:px-8 text-sm gap-1.5"
                    >
                      <Plus size={16} /> Book Appointment
                    </Button>
                    <p className="text-[11px] text-center text-body-muted max-w-xs">
                      {verificationNotice}
                    </p>
                  </>
                )}
              </div>
            </div>
          ) : (
            <Card className="p-6">
              <EmptyState
                icon={Calendar}
                title="No Upcoming Appointment"
                description={
                  isVerifiedAccount
                    ? 'You have no visits scheduled right now. Book your next visit with the clinic easily.'
                    : verificationNotice || 'Account verification is required before booking.'
                }
                action={
                  isVerifiedAccount ? (
                    <Link href="/book" className="w-full sm:w-auto sm:max-w-xs block">
                      <Button variant="primary" className="w-full sm:w-auto sm:max-w-xs sm:px-8 text-sm gap-1.5">
                        <Plus size={16} /> Book Appointment
                      </Button>
                    </Link>
                  ) : (
                    <Button
                      type="button"
                      variant="primary"
                      disabled={true}
                      title={verificationNotice || ''}
                      className="w-full sm:w-auto sm:max-w-xs sm:px-8 text-sm gap-1.5"
                    >
                      <Plus size={16} /> Book Appointment
                    </Button>
                  )
                }
              />
            </Card>
          )}
        </section>

        {/* Quick Actions */}
        <section aria-labelledby="quick-actions-heading">
          <h2
            id="quick-actions-heading"
            className="text-xs font-bold uppercase tracking-wider text-body-muted mb-3"
          >
            Quick Actions
          </h2>
          <div className="grid grid-cols-2 gap-3">
            {isVerifiedAccount ? (
              <Link href="/book" className="block">
                <Card className="p-4 flex flex-col items-center justify-center text-center gap-2 hover:border-primary-400 hover:shadow-md transition-all h-28">
                  <div className="w-10 h-10 rounded-xl bg-primary-100 text-primary-700 flex items-center justify-center">
                    <PlusCircle size={22} />
                  </div>
                  <span className="font-semibold text-xs text-body leading-tight">
                    Book Appointment
                  </span>
                </Card>
              </Link>
            ) : (
              <button
                type="button"
                disabled={true}
                title={verificationNotice || ''}
                className="block w-full text-left opacity-60 cursor-not-allowed"
              >
                <Card className="p-4 flex flex-col items-center justify-center text-center gap-1.5 h-28 bg-gray-50">
                  <div className="w-10 h-10 rounded-xl bg-gray-200 text-gray-500 flex items-center justify-center">
                    <PlusCircle size={22} />
                  </div>
                  <span className="font-semibold text-xs text-body-muted leading-tight">
                    Book Appointment
                  </span>
                  <span className="text-[10px] text-body-muted leading-tight">
                    Verification required
                  </span>
                </Card>
              </button>
            )}

            <Link href="/appointments" className="block">
              <Card className="p-4 flex flex-col items-center justify-center text-center gap-2 hover:border-primary-400 hover:shadow-md transition-all h-28">
                <div className="w-10 h-10 rounded-xl bg-clinic-100 text-clinic-700 flex items-center justify-center">
                  <Calendar size={22} />
                </div>
                <span className="font-semibold text-xs text-body leading-tight">
                  My Appointments
                </span>
              </Card>
            </Link>

            <Link href="/queue" className="block">
              <Card className="p-4 flex flex-col items-center justify-center text-center gap-2 hover:border-primary-400 hover:shadow-md transition-all h-28">
                <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center">
                  <Clock size={22} />
                </div>
                <span className="font-semibold text-xs text-body leading-tight">
                  Live Queue
                </span>
              </Card>
            </Link>

            <Link href="/profile" className="block">
              <Card className="p-4 flex flex-col items-center justify-center text-center gap-2 hover:border-primary-400 hover:shadow-md transition-all h-28">
                <div className="w-10 h-10 rounded-xl bg-primary-100 text-primary-500 flex items-center justify-center">
                  <User size={22} />
                </div>
                <span className="font-semibold text-xs text-body leading-tight">
                  My Profile
                </span>
              </Card>
            </Link>

            <Link href="/clinic-info" className="block col-span-2">
              <Card className="p-3.5 flex items-center justify-between hover:border-primary-400 hover:shadow-sm transition-all bg-white">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-primary-100 text-primary-700 flex items-center justify-center flex-shrink-0">
                    <Building2 size={20} />
                  </div>
                  <div className="text-left">
                    <span className="font-semibold text-xs text-body block">
                      Hospital & Clinic Information
                    </span>
                    <span className="text-[11px] text-body-muted block">
                      Operating hours, location & clinic contacts
                    </span>
                  </div>
                </div>
                <ChevronRight size={16} className="text-body-muted" />
              </Card>
            </Link>
          </div>
        </section>

        {/* Informational Tip */}
        <div className="bg-white rounded-xl border border-border p-4 text-xs text-body-muted flex items-center gap-3">
          <Heart size={20} className="text-primary-500 flex-shrink-0" />
          <p>
            Please arrive at least 30 minutes before your consultation time to check in at the front desk.
          </p>
        </div>
      </main>

      {/* Bottom Navigation */}
      <MotherBottomNav />
    </div>
  );
}
