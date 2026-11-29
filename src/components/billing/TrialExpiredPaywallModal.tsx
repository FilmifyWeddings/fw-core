'use client';

import React, { useState } from 'react';
import { motion } from 'framer-motion';
import {
  AlertTriangle,
  CheckCircle2,
  Crown,
  Loader2,
  LogOut,
  RefreshCw,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { SubscriptionTier } from '@/lib/billing/plans';
import { openRazorpayCheckout } from '@/lib/billing/razorpay';
import UnifiedPricingCatalog from '@/components/pricing/UnifiedPricingCatalog';
import { supabase } from '@/lib/supabase';

export interface TrialExpiredPaywallModalProps {
  isOpen: boolean;
  planId: string;
  planName: string;
  expiresAt: string | null;
  isBlocked?: boolean;
  userId?: string | null;
  studioName?: string;
  onRenewed: (data: { planId: string; planName: string; expiresAt: string; billingCycle: string }) => void;
  onRefreshStatus?: () => Promise<void> | void;
}

export default function TrialExpiredPaywallModal({
  isOpen,
  planId,
  planName,
  expiresAt,
  isBlocked = false,
  userId,
  studioName,
  onRenewed,
  onRefreshStatus,
}: TrialExpiredPaywallModalProps) {
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [activatedPlan, setActivatedPlan] = useState<{
    planName: string;
    expiresAt: string;
    invoiceNumber: string;
  } | null>(null);

  if (!isOpen) return null;

  const isTrial = planId === 'trial';

  const getAuthHeaders = async () => {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (session?.access_token) headers['Authorization'] = `Bearer ${session.access_token}`;
    } catch (_) {}
    return headers;
  };

  const handleCheckout = async (tier: SubscriptionTier, billingCycle: 'monthly' | '6months' | 'yearly') => {
    if (tier.priceMonthly === 0 && tier.priceYearly === 0) {
      setErrorMessage('Please select a paid plan (Solo, Studio Pro, Advanced Studio, or Gallery 50+) to activate your studio.');
      return;
    }

    setLoading(true);
    setErrorMessage(null);

    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/billing/razorpay/create-order', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          planId: tier.id,
          billingCycle,
          userId,
        }),
      });

      const orderData = await res.json();
      if (!res.ok || !orderData.success) {
        throw new Error(orderData.error || 'Failed to initialize payment gateway.');
      }

      const applyVerification = async (payload: Record<string, any>) => {
        const vHeaders = await getAuthHeaders();
        const verifyRes = await fetch('/api/billing/razorpay/verify-payment', {
          method: 'POST',
          headers: vHeaders,
          body: JSON.stringify({
            planId: tier.id,
            billingCycle,
            userId,
            ...payload,
          }),
        });
        const verifyData = await verifyRes.json();
        if (!verifyRes.ok || !verifyData.success) {
          throw new Error(verifyData.error || 'Payment verification failed.');
        }

        const nextExpiry = verifyData.plan?.expiresAt || new Date(Date.now() + 30 * 86400000).toISOString();
        setActivatedPlan({
          planName: tier.name,
          expiresAt: nextExpiry,
          invoiceNumber: verifyData.invoice?.invoiceNumber || `SC-${Date.now().toString().slice(-6)}`,
        });

        if (typeof window !== 'undefined') {
          window.dispatchEvent(
            new CustomEvent('sc_subscription_updated', {
              detail: {
                planId: tier.id,
                planName: tier.name,
                expiresAt: nextExpiry,
                billingCycle,
              },
            })
          );
        }

        setTimeout(() => {
          onRenewed({
            planId: tier.id,
            planName: tier.name,
            expiresAt: nextExpiry,
            billingCycle,
          });
        }, 1200);
      };

      if (orderData.demoMode) {
        await applyVerification({
          demo: true,
          razorpay_order_id: orderData.orderId,
          razorpay_payment_id: `pay_demo_${Date.now()}`,
        });
        setLoading(false);
        return;
      }

      await openRazorpayCheckout({
        orderId: orderData.orderId,
        amount: orderData.amount,
        currency: orderData.currency || 'INR',
        keyId: orderData.keyId,
        name: 'StudioCore Creative Cloud',
        description: `${tier.name} (${billingCycle === 'yearly' ? 'Annual Plan' : billingCycle === '6months' ? '6 Months' : 'Monthly'})`,
        prefill: {
          email: orderData.prefill?.email,
          name: orderData.prefill?.name || studioName,
        },
        onSuccess: async (paymentRes) => {
          try {
            await applyVerification({
              razorpay_order_id: paymentRes.razorpay_order_id,
              razorpay_payment_id: paymentRes.razorpay_payment_id,
              razorpay_signature: paymentRes.razorpay_signature,
            });
          } catch (err: any) {
            setErrorMessage(err?.message || 'Payment verification failed.');
          } finally {
            setLoading(false);
          }
        },
        onDismiss: () => setLoading(false),
      });
    } catch (err: any) {
      setErrorMessage(err?.message || 'Could not process checkout. Please try again.');
      setLoading(false);
    }
  };

  const handleSignOut = async () => {
    try {
      await supabase.auth.signOut();
      if (typeof window !== 'undefined') {
        localStorage.removeItem('sc_user_id');
        localStorage.removeItem('sc_active_workspace_id');
        window.location.href = '/login';
      }
    } catch (_) {
      window.location.href = '/login';
    }
  };

  const handleManualRefresh = async () => {
    setRefreshing(true);
    try {
      if (onRefreshStatus) await onRefreshStatus();
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[100050] flex items-center justify-center p-3 sm:p-6 bg-zinc-950/75 backdrop-blur-md font-sans overflow-y-auto">
      <motion.div
        initial={{ opacity: 0, scale: 0.96, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ duration: 0.2 }}
        className="bg-[#FDFBF7] rounded-3xl max-w-6xl w-full max-h-[94vh] flex flex-col border border-amber-200/80 shadow-2xl overflow-hidden"
      >
        {/* Top Banner */}
        <div className="px-5 sm:px-8 py-5 bg-white border-b border-stone-200 flex flex-col md:flex-row md:items-center justify-between gap-4 shrink-0">
          <div className="flex items-start gap-3.5">
            <div className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 shadow-sm ${
              isBlocked
                ? 'bg-rose-100 text-rose-700 border border-rose-200'
                : 'bg-gradient-to-tr from-amber-500 to-orange-500 text-white'
            }`}>
              {isBlocked ? <AlertTriangle className="w-6 h-6" /> : <Crown className="w-6 h-6" />}
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-rose-100 text-rose-800 border border-rose-200">
                  {isBlocked ? 'Account Suspended' : isTrial ? '14-Day Free Trial Ended' : 'Subscription Expired'}
                </span>
                {studioName && (
                  <span className="text-xs font-bold text-stone-500">{studioName}</span>
                )}
              </div>
              <h2 className="text-lg sm:text-xl font-black text-stone-900 mt-1">
                {isBlocked
                  ? 'Workspace Access Paused'
                  : isTrial
                  ? 'Your 14-Day Free Trial Has Expired — Choose a Plan to Continue'
                  : `Your ${planName} Plan Expired${expiresAt ? ` on ${new Date(expiresAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}` : ''}`}
              </h2>
              <p className="text-xs text-stone-600 mt-0.5 flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                <span>
                  Your leads, clients, finance entries, schedules &amp; galleries are 100% safe and will unlock immediately after renewal.
                </span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 self-start md:self-center">
            <button
              type="button"
              onClick={handleManualRefresh}
              disabled={refreshing}
              className="px-3.5 py-2 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-700 text-xs font-bold flex items-center gap-1.5 transition cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              <span>Refresh Status</span>
            </button>
            <button
              type="button"
              onClick={handleSignOut}
              className="px-3.5 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold flex items-center gap-1.5 transition cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6">
          {errorMessage && (
            <div className="mb-4 p-3.5 bg-rose-50 border border-rose-200 text-rose-800 rounded-2xl text-xs font-bold text-center">
              {errorMessage}
            </div>
          )}

          {activatedPlan ? (
            <div className="py-16 text-center space-y-4 max-w-md mx-auto">
              <div className="mx-auto w-16 h-16 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center">
                <CheckCircle2 className="w-9 h-9" />
              </div>
              <h3 className="text-2xl font-black text-stone-900">Plan Activated!</h3>
              <p className="text-sm text-stone-600">
                Your <strong>{activatedPlan.planName}</strong> subscription is now active until{' '}
                <strong>{new Date(activatedPlan.expiresAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })}</strong>.
              </p>
              <div className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-bold text-emerald-800">
                <Sparkles className="w-4 h-4" />
                Unlocking your workspace &amp; data now...
              </div>
            </div>
          ) : isBlocked ? (
            <div className="py-16 text-center space-y-3 max-w-md mx-auto">
              <p className="text-sm font-bold text-stone-700">
                This studio workspace has been temporarily paused by the platform administrator.
              </p>
              <p className="text-xs text-stone-500">
                Please contact StudioCore Support to restore access.
              </p>
            </div>
          ) : (
            <div className="relative">
              {loading && (
                <div className="absolute inset-0 z-50 bg-white/80 backdrop-blur-xs rounded-2xl flex flex-col items-center justify-center gap-2">
                  <Loader2 className="w-8 h-8 animate-spin text-amber-600" />
                  <p className="text-xs font-black text-stone-800">Initializing Secure Payment Checkout...</p>
                </div>
              )}
              <UnifiedPricingCatalog
                variant="modal"
                defaultTab="crm"
                currentPlanId={planId}
                onSelectPlan={handleCheckout}
              />
            </div>
          )}
        </div>
      </motion.div>
    </div>
  );
}
