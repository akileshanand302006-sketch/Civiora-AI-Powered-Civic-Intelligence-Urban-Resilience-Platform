// ============================================================
// Civiora Premium Contact Center
// "Let's Make Our Cities Better."
// Responsive Liquid Glass UI + Multi-Channel Coordination
// Rate-Limited Secure Backend Integration (Resend Email Provider)
// ============================================================

import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../services/api';
import { useAuthStore } from '../../stores/authStore';
import {
  GlassSurface,
  GlassCard,
  GlassButton,
  GlassInput,
} from '../../design-system/components';
import { AnimatedContent, FadeContent } from '../../components/reactbits';

type ContactCategory = 'general' | 'support' | 'municipal' | 'partnership' | 'incident_report';

interface FormState {
  name: string;
  email: string;
  phone: string;
  category: ContactCategory;
  subject: string;
  message: string;
  incidentReference: string;
  attachmentName?: string;
  attachmentMimeType?: string;
  attachmentSize?: number;
  privacyAccepted: boolean;
}

interface FormErrors {
  name?: string;
  email?: string;
  subject?: string;
  message?: string;
  privacy?: string;
  attachment?: string;
  general?: string;
}

export const ContactPage: React.FC = () => {
  const { user } = useAuthStore();

  const userDisplayName = (user as any)?.profile?.firstName
    ? `${(user as any).profile.firstName} ${(user as any).profile.lastName || ''}`.trim()
    : (user as any)?.name || '';

  const [formData, setFormData] = useState<FormState>({
    name: userDisplayName,
    email: user?.email || '',
    phone: '',
    category: 'general',
    subject: '',
    message: '',
    incidentReference: '',
    attachmentName: '',
    attachmentMimeType: '',
    attachmentSize: 0,
    privacyAccepted: false,
  });

  const [errors, setErrors] = useState<FormErrors>({});
  const [submitting, setSubmitting] = useState(false);
  const [submittedSuccess, setSubmittedSuccess] = useState<boolean>(false);
  const [submissionReceipt, setSubmissionReceipt] = useState<{
    inquiryId: string;
    message: string;
    emailNotified?: boolean;
  } | null>(null);

  // Validate form
  const validate = (): boolean => {
    const newErrors: FormErrors = {};

    if (!formData.name.trim() || formData.name.trim().length < 2) {
      newErrors.name = 'Full name must be at least 2 characters long.';
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!formData.email.trim() || !emailRegex.test(formData.email.trim())) {
      newErrors.email = 'Please provide a valid email address.';
    }

    if (!formData.subject.trim() || formData.subject.trim().length < 3) {
      newErrors.subject = 'Subject must be at least 3 characters long.';
    }

    if (!formData.message.trim() || formData.message.trim().length < 10) {
      newErrors.message = 'Message must be at least 10 characters long.';
    }

    if (!formData.privacyAccepted) {
      newErrors.privacy = 'Please acknowledge the privacy notice before transmitting your inquiry.';
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validate() || submitting) return;

    setSubmitting(true);
    setErrors({});

    try {
      const response = await api.post('/contact', {
        name: formData.name.trim(),
        email: formData.email.trim(),
        phone: formData.phone.trim() || undefined,
        category: formData.category,
        subject: formData.subject.trim(),
        message: formData.message.trim(),
        incidentReference: formData.incidentReference.trim() || undefined,
        privacyAccepted: formData.privacyAccepted,
        ...(formData.attachmentName
          ? {
              attachment: {
                name: formData.attachmentName,
                mimeType: formData.attachmentMimeType,
                size: formData.attachmentSize,
              },
            }
          : {}),
      });

      if (response.data?.success) {
        setSubmittedSuccess(true);
        setSubmissionReceipt({
          inquiryId: response.data.inquiryId,
          message: response.data.message || 'Inquiry successfully transmitted.',
          emailNotified: response.data.emailNotified,
        });
      } else {
        throw new Error(response.data?.error?.message || 'Transmission failed.');
      }
    } catch (err: any) {
      const serverMsg =
        err.response?.data?.error?.message ||
        err.message ||
        'Failed to connect to municipal contact gateway. Please try again.';
      setErrors({ general: serverMsg });
    } finally {
      setSubmitting(false);
    }
  };

  const handleReset = () => {
    setSubmittedSuccess(false);
    setSubmissionReceipt(null);
    setFormData({
      name: userDisplayName,
      email: user?.email || '',
      phone: '',
      category: 'general',
      subject: '',
      message: '',
      incidentReference: '',
      attachmentName: '',
      attachmentMimeType: '',
      attachmentSize: 0,
      privacyAccepted: false,
    });
    setErrors({});
  };

  const channels: Array<{
    category: ContactCategory;
    title: string;
    subtitle: string;
    detail: string;
    icon: string;
    accentBg: string;
    accentColor: string;
  }> = [
    {
      category: 'general',
      title: 'General Civic Inquiries',
      subtitle: 'Citizen support, feedback & statewide municipal coordination.',
      detail: 'Online Support Portal Active',
      icon: 'bi-chat-dots',
      accentBg: 'rgba(59, 130, 246, 0.24)',
      accentColor: '#7DB2FF',
    },
    {
      category: 'support',
      title: 'Technical & Telemetry Support',
      subtitle: 'Camera scanning, GPS lock, 3D digital twin & app diagnostics.',
      detail: 'Telemetry Engineering Desk',
      icon: 'bi-cpu',
      accentBg: 'rgba(125, 178, 255, 0.2)',
      accentColor: '#E6F0FF',
    },
    {
      category: 'municipal',
      title: 'Municipal Command Liaison',
      subtitle: 'Direct coordination for ward officers, highways & emergency dispatch.',
      detail: 'Direct Dispatch Coordination',
      icon: 'bi-building-check',
      accentBg: 'rgba(33, 217, 139, 0.18)',
      accentColor: '#21D98B',
    },
    {
      category: 'partnership',
      title: 'Partnerships & Urban Research',
      subtitle: 'Smart city grants, university labs & open civic data pilots.',
      detail: 'GovTech Collaborations',
      icon: 'bi-briefcase',
      accentBg: 'rgba(255, 181, 71, 0.18)',
      accentColor: '#FFB547',
    },
  ];

  return (
    <div className="container-fluid px-3 px-sm-4 px-lg-5 py-3 py-md-4" style={{ minHeight: '85vh' }}>
      <div className="mx-auto" style={{ maxWidth: '1180px' }}>
        {/* ── A. COMPACT CENTERED CONTACT HERO ───────────────── */}
        <FadeContent effect="fade" duration={0.5} trigger="mount" className="text-center mb-4 mb-lg-5">
          <div
            className="d-inline-flex align-items-center gap-2 px-3 py-1.5 rounded-pill mb-3"
            style={{
              background: 'rgba(23, 70, 162, 0.34)',
              color: '#E6F0FF',
              fontSize: '0.76rem',
              fontWeight: 700,
              letterSpacing: '0.08em',
            }}
          >
            <i className="bi bi-shield-check text-info" />
            <span>OFFICIAL CIVIC CONTACT CENTER</span>
          </div>

          <h1
            className="display-5 fw-extrabold text-white tracking-tight mb-2"
            style={{
              letterSpacing: '-0.03em',
              textShadow: '0 4px 20px rgba(3, 8, 28, 0.65)',
            }}
          >
            Contact <span className="cp-cosmic-gradient-text">Civiora</span>
          </h1>

          <p
            className="lead text-secondary mx-auto mb-0"
            style={{
              maxWidth: '640px',
              fontSize: '1rem',
              lineHeight: 1.6,
              color: '#A9C5F5',
            }}
          >
            Let&apos;s build safer, smarter cities together. Reach our municipal support desk, telemetry engineers, or partnership coordinators.
          </p>
        </FadeContent>

        {/* ── B. SPLIT-SCREEN GLASS ARCHITECTURE ─────────────── */}
        <div className="row g-4 g-lg-5 align-items-start justify-content-center">
          {/* Left Column: Direct Channels & Emergency Quick Launch */}
          <div className="col-12 col-lg-5">
            <AnimatedContent
              className="d-flex flex-column gap-3"
              distance={20}
              duration={0.5}
              stagger={0.05}
              trigger="mount"
            >
              {channels.map((ch) => {
                const isSelected = formData.category === ch.category;
                return (
                  <GlassCard
                    key={ch.category}
                    tier={isSelected ? 'strong' : 'medium'}
                    depth="subtle"
                    glow={isSelected}
                    rotateAmplitude={6}
                    scaleOnHover={1.015}
                    className="p-3"
                    style={{
                      borderRadius: '18px',
                      cursor: 'pointer',
                      background: isSelected
                        ? 'linear-gradient(135deg, rgba(59, 130, 246, 0.28) 0%, rgba(13, 44, 142, 0.56) 100%)'
                        : undefined,
                      boxShadow: isSelected
                        ? '0 14px 36px -8px rgba(59, 130, 246, 0.38)'
                        : undefined,
                    }}
                    onClick={() => setFormData((prev) => ({ ...prev, category: ch.category }))}
                  >
                    <div className="d-flex align-items-start gap-3">
                      <div
                        className="rounded-circle d-inline-flex align-items-center justify-content-center flex-shrink-0"
                        style={{
                          width: '46px',
                          height: '46px',
                          background: ch.accentBg,
                          color: ch.accentColor,
                          fontSize: '1.15rem',
                        }}
                      >
                        <i className={`bi ${ch.icon}`} />
                      </div>
                      <div className="flex-grow-1 min-w-0">
                        <div className="d-flex align-items-center justify-content-between gap-2 mb-1">
                          <h6 className="fw-bold text-white mb-0">{ch.title}</h6>
                          {isSelected && (
                            <span
                              className="badge rounded-pill"
                              style={{
                                fontSize: '0.66rem',
                                background: 'rgba(59, 130, 246, 0.34)',
                                color: '#E6F0FF',
                              }}
                            >
                              Active
                            </span>
                          )}
                        </div>
                        <p className="small text-secondary mb-1" style={{ fontSize: '0.8rem', lineHeight: 1.45 }}>
                          {ch.subtitle}
                        </p>
                        <span className="fw-semibold" style={{ fontSize: '0.74rem', color: ch.accentColor }}>
                          {ch.detail}
                        </span>
                      </div>
                    </div>
                  </GlassCard>
                );
              })}

              {/* Highlighted Urgent Hazard Shortcut Card */}
              <GlassSurface
                tier="strong"
                depth="3d"
                glow
                className="p-3 p-sm-4"
                style={{
                  borderRadius: '20px',
                  background: 'linear-gradient(135deg, rgba(23, 70, 162, 0.42) 0%, rgba(9, 23, 71, 0.68) 100%)',
                }}
              >
                <div className="d-flex align-items-center gap-3 mb-3">
                  <div
                    className="rounded-circle d-inline-flex align-items-center justify-content-center flex-shrink-0"
                    style={{
                      width: '46px',
                      height: '46px',
                      background: 'rgba(59, 130, 246, 0.34)',
                      color: '#E6F0FF',
                      fontSize: '1.15rem',
                    }}
                  >
                    <i className="bi bi-megaphone-fill" />
                  </div>
                  <div>
                    <h6 className="fw-bold text-white mb-0">Need Immediate Field Action?</h6>
                    <span className="small text-secondary" style={{ fontSize: '0.78rem' }}>
                      Submit road, drainage, or power hazards directly with GPS &amp; Vision AI.
                    </span>
                  </div>
                </div>
                <Link to="/report" className="text-decoration-none d-block">
                  <GlassButton variant="primary" size="sm" className="w-100" icon="camera" glow>
                    Launch Issue Reporter
                  </GlassButton>
                </Link>
              </GlassSurface>
            </AnimatedContent>
          </div>

          {/* Right Column: Main GlassSurface Message Form */}
          <div className="col-12 col-lg-7">
            <AnimatedContent distance={22} duration={0.55} trigger="mount">
              <GlassSurface
                tier="ultra"
                depth="3d"
                glow
                borderRadius={24}
                className="p-4 p-md-5 position-relative overflow-hidden"
                style={{ borderRadius: '24px' }}
              >
                {/* Submission Success State */}
                {submittedSuccess && submissionReceipt ? (
                  <div className="text-center py-5">
                    <div
                      style={{
                        width: '72px',
                        height: '72px',
                        borderRadius: '50%',
                        background: 'rgba(33, 217, 139, 0.2)',
                        color: '#21D98B',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontSize: '2.4rem',
                        marginBottom: '1.5rem',
                        boxShadow: '0 0 35px rgba(33, 217, 139, 0.42)',
                      }}
                    >
                      <i className="bi bi-check2-circle" />
                    </div>

                    <h3 className="fw-bold text-white mb-2">Message Successfully Dispatched</h3>
                    <p className="text-secondary mx-auto mb-4" style={{ maxWidth: '520px', lineHeight: 1.6 }}>
                      {submissionReceipt.message}
                    </p>

                    <div
                      className="p-3 rounded-4 mx-auto mb-4 text-start font-monospace small"
                      style={{
                        maxWidth: '480px',
                        background: 'rgba(9, 23, 71, 0.6)',
                      }}
                    >
                      <div className="d-flex justify-content-between mb-1">
                        <span className="text-secondary">Inquiry Reference:</span>
                        <span className="text-info fw-bold">{submissionReceipt.inquiryId}</span>
                      </div>
                      <div className="d-flex justify-content-between mb-1">
                        <span className="text-secondary">Sender Contact:</span>
                        <span className="text-light">{formData.email}</span>
                      </div>
                      <div className="d-flex justify-content-between">
                        <span className="text-secondary">Delivery Status:</span>
                        <span className="text-success fw-semibold">
                          {submissionReceipt.emailNotified
                            ? 'Transmitted to Municipal Inbox'
                            : 'Logged in Central Civic Registry'}
                        </span>
                      </div>
                    </div>

                    <div className="d-flex flex-wrap justify-content-center gap-3">
                      <GlassButton variant="primary" size="md" onClick={handleReset} icon="arrow-counterclockwise">
                        Send Another Inquiry
                      </GlassButton>
                      <Link to="/" className="text-decoration-none">
                        <GlassButton variant="secondary" size="md" icon="house">
                          Back to Overview
                        </GlassButton>
                      </Link>
                    </div>
                  </div>
                ) : (
                  /* Main Interactive Form */
                  <form onSubmit={handleSubmit} noValidate>
                    <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-4 pb-3 border-bottom border-secondary border-opacity-25">
                      <div>
                        <h4 className="fw-bold text-white mb-1">Send Message</h4>
                        <p className="text-secondary small mb-0">
                          Securely logged and routed to the Civiora municipal coordination desk.
                        </p>
                      </div>
                      <span
                        className="badge rounded-pill px-3 py-2 fw-semibold"
                        style={{
                          background: 'rgba(59, 130, 246, 0.22)',
                          color: '#7DB2FF',
                        }}
                      >
                        <i className="bi bi-building-check me-1" />
                        Official Support Desk
                      </span>
                    </div>

                    {errors.general && (
                      <div className="alert alert-danger d-flex align-items-center gap-2 mb-4" role="alert">
                        <i className="bi bi-exclamation-triangle-fill fs-5" />
                        <div>{errors.general}</div>
                      </div>
                    )}

                    <div className="row g-3">
                      {/* Full Name */}
                      <div className="col-12 col-md-6">
                        <GlassInput
                          label="Full Name *"
                          placeholder="e.g. Anandha Kumar"
                          icon="person"
                          value={formData.name}
                          onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                          error={errors.name}
                          disabled={submitting}
                          required
                        />
                      </div>

                      {/* Email Address */}
                      <div className="col-12 col-md-6">
                        <GlassInput
                          type="email"
                          label="Email Address *"
                          placeholder="e.g. anand@civicpulse.org"
                          icon="envelope"
                          value={formData.email}
                          onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                          error={errors.email}
                          disabled={submitting}
                          required
                        />
                      </div>

                      {/* Contact Number (Optional) */}
                      <div className="col-12 col-md-6">
                        <GlassInput
                          type="tel"
                          label="Contact Number (Optional)"
                          placeholder="e.g. +91 98765 43210"
                          icon="telephone"
                          value={formData.phone}
                          onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                          disabled={submitting}
                        />
                      </div>

                      {/* Inquiry Category */}
                      <div className="col-12 col-md-6">
                        <div className="d-flex flex-column gap-1">
                          <label
                            htmlFor="contact-category-select"
                            className="form-label mb-0"
                            style={{ fontSize: '0.875rem', fontWeight: 500, color: 'var(--cp-text-secondary)' }}
                          >
                            Inquiry Category *
                          </label>
                          <select
                            id="contact-category-select"
                            className="glass-input w-100"
                            value={formData.category}
                            onChange={(e) =>
                              setFormData({ ...formData, category: e.target.value as ContactCategory })
                            }
                            disabled={submitting}
                            style={{
                              height: '42px',
                              background: 'rgba(9, 23, 71, 0.64)',
                              color: '#E6F0FF',
                              borderRadius: '12px',
                              border: 'none',
                              padding: '0 12px',
                            }}
                          >
                            <option value="general">General Civic Inquiry</option>
                            <option value="support">Technical &amp; Telemetry Support</option>
                            <option value="municipal">Municipal Coordination &amp; Dispatch</option>
                            <option value="partnership">Partnership &amp; Smart City Grants</option>
                            <option value="incident_report">Specific Incident Follow-Up</option>
                          </select>
                        </div>
                      </div>

                      {/* Related Incident Reference (Optional) */}
                      <div className="col-12">
                        <GlassInput
                          label="Related Incident Reference / Dossier ID (Optional)"
                          placeholder="e.g. INC-2026-X8K9 or 670cd..."
                          icon="hash"
                          helperText="Provide if your inquiry pertains to an already submitted civic report."
                          value={formData.incidentReference}
                          onChange={(e) => setFormData({ ...formData, incidentReference: e.target.value })}
                          disabled={submitting}
                        />
                      </div>

                      {/* Subject */}
                      <div className="col-12">
                        <GlassInput
                          label="Subject Line *"
                          placeholder="Summary of your inquiry or request"
                          icon="card-heading"
                          value={formData.subject}
                          onChange={(e) => setFormData({ ...formData, subject: e.target.value })}
                          error={errors.subject}
                          disabled={submitting}
                          required
                        />
                      </div>

                      {/* Message */}
                      <div className="col-12">
                        <div className="d-flex flex-column gap-1">
                          <label
                            htmlFor="contact-message-textarea"
                            className="form-label mb-0"
                            style={{ fontSize: '0.875rem', fontWeight: 500, color: 'var(--cp-text-secondary)' }}
                          >
                            Detailed Message *
                          </label>
                          <textarea
                            id="contact-message-textarea"
                            rows={4}
                            className="glass-input w-100"
                            placeholder="Provide all relevant details, locations, municipal authorities involved, or technical concerns..."
                            value={formData.message}
                            onChange={(e) => setFormData({ ...formData, message: e.target.value })}
                            disabled={submitting}
                            style={{
                              background: 'rgba(9, 23, 71, 0.64)',
                              color: '#E6F0FF',
                              borderRadius: '14px',
                              border: errors.message
                                ? '1px solid var(--cp-accent-danger)'
                                : 'none',
                              padding: '12px 16px',
                              resize: 'vertical',
                              lineHeight: 1.6,
                            }}
                            required
                          />
                          {errors.message && (
                            <span style={{ fontSize: '0.75rem', color: 'var(--cp-accent-danger)' }}>
                              {errors.message}
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Glass Styled File Attachment Upload */}
                      <div className="col-12">
                        <span className="form-label small text-secondary d-block mb-1">
                          Optional Attachment (Screenshot or Document, max 5 MB)
                        </span>
                        <div
                          className="d-flex flex-wrap align-items-center justify-content-between gap-2 px-3 py-2 rounded-3"
                          style={{
                            background: 'rgba(9, 23, 71, 0.56)',
                          }}
                        >
                          <div className="d-flex align-items-center gap-2 min-w-0">
                            <i className="bi bi-paperclip text-info" />
                            <span className="small text-truncate" style={{ color: formData.attachmentName ? '#E6F0FF' : '#A9C5F5' }}>
                              {formData.attachmentName
                                ? `${formData.attachmentName} (${Math.max(1, Math.round((formData.attachmentSize || 0) / 1024))} KB)`
                                : 'No attachment chosen (PNG, JPG, WEBP, PDF)'}
                            </span>
                          </div>
                          <div className="d-flex align-items-center gap-2">
                            {formData.attachmentName && (
                              <GlassButton
                                type="button"
                                variant="ghost"
                                size="xs"
                                onClick={() =>
                                  setFormData((p) => ({ ...p, attachmentName: '', attachmentMimeType: '', attachmentSize: 0 }))
                                }
                              >
                                Clear
                              </GlassButton>
                            )}
                            <label
                              htmlFor="contact-attachment-input"
                              className="btn btn-sm rounded-pill px-3 mb-0 fw-semibold"
                              style={{
                                background: 'rgba(59, 130, 246, 0.26)',
                                color: '#E6F0FF',
                                cursor: submitting ? 'not-allowed' : 'pointer',
                                fontSize: '0.76rem',
                              }}
                            >
                              <i className="bi bi-upload me-1" />
                              Choose File
                              <input
                                id="contact-attachment-input"
                                type="file"
                                accept=".png,.jpg,.jpeg,.webp,.pdf"
                                className="d-none"
                                disabled={submitting}
                                onChange={(e) => {
                                  const file = e.target.files?.[0];
                                  if (!file) {
                                    setFormData((p) => ({ ...p, attachmentName: '', attachmentMimeType: '', attachmentSize: 0 }));
                                    return;
                                  }
                                  if (file.size > 5 * 1024 * 1024) {
                                    setErrors((p) => ({ ...p, attachment: 'Attachment must be 5 MB or smaller.' }));
                                    return;
                                  }
                                  setErrors((p) => ({ ...p, attachment: undefined }));
                                  setFormData((p) => ({
                                    ...p,
                                    attachmentName: file.name,
                                    attachmentMimeType: file.type,
                                    attachmentSize: file.size,
                                  }));
                                }}
                              />
                            </label>
                          </div>
                        </div>
                        {errors.attachment && (
                          <div className="small text-danger mt-1">{errors.attachment}</div>
                        )}
                      </div>

                      <div className="col-12">
                        <div className="form-check">
                          <input
                            id="contact-privacy-check"
                            type="checkbox"
                            className="form-check-input"
                            checked={formData.privacyAccepted}
                            disabled={submitting}
                            onChange={(e) => setFormData({ ...formData, privacyAccepted: e.target.checked })}
                          />
                          <label htmlFor="contact-privacy-check" className="form-check-label small text-secondary">
                            I acknowledge that this inquiry and provided contact details will be logged for municipal response coordination. *
                          </label>
                        </div>
                        {errors.privacy && (
                          <div className="small text-danger mt-1">{errors.privacy}</div>
                        )}
                      </div>
                    </div>

                    {/* Submission Row */}
                    <div className="d-flex flex-column flex-sm-row justify-content-between align-items-center gap-3 mt-4 pt-3 border-top border-secondary border-opacity-25">
                      <span className="small text-secondary">
                        <i className="bi bi-info-circle me-1" />
                        Processed under the Civiora Privacy Charter.
                      </span>

                      <GlassButton
                        variant="primary"
                        size="lg"
                        type="submit"
                        loading={submitting}
                        icon="send-fill"
                        glow
                        className="w-100 w-sm-auto px-4"
                      >
                        Transmit to Civiora
                      </GlassButton>
                    </div>
                  </form>
                )}
              </GlassSurface>
            </AnimatedContent>
          </div>
        </div>
      </div>
    </div>
  );
};

export default ContactPage;
