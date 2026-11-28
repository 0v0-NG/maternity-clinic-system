'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import toast from 'react-hot-toast';
import { KeyRound, ArrowLeft } from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { getErrorMessage } from '../../lib/errorMessages';
import Button from '../../components/ui/Button';

export default function ActivateAccountPage() {
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const router = useRouter();
  const { activate } = useAuth();

  const handleSubmit = async (e) => {
    e.preventDefault();

    if (!phone.trim() || !code.trim()) {
      return toast.error('Invalid phone number or code');
    }
    if (newPassword.length < 6) {
      return toast.error('Password must be at least 6 characters.');
    }
    if (newPassword !== confirmPassword) {
      return toast.error('Passwords do not match.');
    }

    setLoading(true);
    try {
      await activate(phone.trim(), code.trim().toUpperCase(), newPassword);
      toast.success('Account activated! Welcome.');
      router.push('/dashboard');
    } catch (error) {
      setNewPassword('');
      setConfirmPassword('');
      toast.error(getErrorMessage(error, 'Invalid phone number or code'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-clinic-50 px-4 py-8">
      <div className="w-full max-w-md">
        <div className="bg-white rounded-xl border border-border shadow-sm p-6 sm:p-8">
          <div className="text-center mb-8">
            <div className="mx-auto w-14 h-14 rounded-full bg-primary-50 flex items-center justify-center mb-3">
              <KeyRound className="text-primary-500" size={26} />
            </div>
            <h1 className="text-2xl font-bold text-body">Activate your account</h1>
            <p className="text-body-muted mt-1 text-base">
              Enter the 8-character code given to you at the clinic registration desk to set your password.
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-5">
            <div>
              <label className="block text-base font-medium text-body mb-1.5" htmlFor="phone">
                Phone number
              </label>
              <input
                id="phone"
                type="tel"
                className="input-field text-base"
                placeholder="08012345678"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                required
              />
            </div>

            <div>
              <label className="block text-base font-medium text-body mb-1.5" htmlFor="code">
                Activation code
              </label>
              <input
                id="code"
                type="text"
                className="input-field text-base font-mono uppercase tracking-widest"
                placeholder="e.g. A7K9M2P4"
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                required
              />
            </div>

            <div>
              <label className="block text-base font-medium text-body mb-1.5" htmlFor="newPassword">
                New password
              </label>
              <input
                id="newPassword"
                type="password"
                className="input-field text-base"
                placeholder="At least 6 characters"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                minLength={6}
                required
              />
            </div>

            <div>
              <label className="block text-base font-medium text-body mb-1.5" htmlFor="confirmPassword">
                Confirm password
              </label>
              <input
                id="confirmPassword"
                type="password"
                className="input-field text-base"
                placeholder="Re-enter your new password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                minLength={6}
                required
              />
            </div>

            <Button type="submit" className="w-full text-base" disabled={loading}>
              {loading ? 'Activating...' : 'Activate and log in'}
            </Button>
          </form>

          <p className="text-center text-base text-body-muted mt-6">
            <Link href="/login" className="inline-flex items-center gap-1.5 text-primary-700 font-semibold hover:underline">
              <ArrowLeft size={16} /> Back to log in
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}
