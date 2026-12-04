/**
 * @file email_service.js
 * @description Transactional Email Service supporting Resend HTTP API and SMTP (Nodemailer).
 * Handles email verification codes/links, password reset codes, and admin account notifications.
 * Falls back cleanly in offline dev/test environments without leaking secrets.
 */

import nodemailer from 'nodemailer';
import { config } from '../config/environment.js';
import { auditLogger } from '../middleware/audit_logger.js';

export class EmailService {
  constructor(options = {}) {
    this.resendApiKey = options.resendApiKey ?? config.email.resendApiKey;
    this.from = options.from ?? config.email.from;
    this.smtpConfig = options.smtpConfig ?? config.email.smtp;
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch;
    this.transporterFactory = options.transporterFactory ?? nodemailer.createTransport.bind(nodemailer);
    this.outbox = [];
  }

  get activeProvider() {
    if (this.resendApiKey && !this.resendApiKey.includes('your_')) {
      return 'resend';
    }
    if (this.smtpConfig?.host && this.smtpConfig?.user && this.smtpConfig?.pass) {
      return 'smtp';
    }
    return 'unconfigured';
  }

  get isConfigured() {
    return this.activeProvider !== 'unconfigured';
  }

  async sendEmail({ to, subject, html, text }) {
    const provider = this.activeProvider;
    const message = {
      to,
      from: this.from,
      subject,
      html,
      text,
      sentAt: new Date().toISOString()
    };

    if (provider === 'resend') {
      try {
        const res = await this.fetchImpl('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${this.resendApiKey}`
          },
          body: JSON.stringify({
            from: this.from,
            to: [to],
            subject,
            html,
            text
          })
        });
        if (!res.ok) {
          const errBody = await res.text().catch(() => '');
          auditLogger.log({
            action: 'EMAIL_DELIVERY_FAILED',
            entityType: 'email',
            status: 'failure',
            failureReason: `Resend HTTP ${res.status}`,
            details: { to, subject, errBody: errBody.slice(0, 200) }
          });
          return { sent: false, provider: 'resend', error: `Resend HTTP ${res.status}` };
        }
        const data = await res.json().catch(() => ({}));
        this.outbox.push({ ...message, provider: 'resend', id: data.id });
        return { sent: true, provider: 'resend', id: data.id };
      } catch (err) {
        return { sent: false, provider: 'resend', error: err.message };
      }
    }

    if (provider === 'smtp') {
      try {
        const transporter = this.transporterFactory({
          host: this.smtpConfig.host,
          port: this.smtpConfig.port,
          secure: Boolean(this.smtpConfig.secure),
          auth: {
            user: this.smtpConfig.user,
            pass: this.smtpConfig.pass
          }
        });
        const info = await transporter.sendMail({
          from: this.from,
          to,
          subject,
          text,
          html
        });
        this.outbox.push({ ...message, provider: 'smtp', id: info.messageId });
        return { sent: true, provider: 'smtp', id: info.messageId };
      } catch (err) {
        auditLogger.log({
          action: 'EMAIL_DELIVERY_FAILED',
          entityType: 'email',
          status: 'failure',
          failureReason: err.message,
          details: { to, subject }
        });
        return { sent: false, provider: 'smtp', error: err.message };
      }
    }

    // Unconfigured fallback (unit tests / local offline dev)
    this.outbox.push({ ...message, provider: 'unconfigured' });
    return {
      sent: false,
      provider: 'unconfigured',
      message: 'Configure RESEND_API_KEY or SMTP_* variables to dispatch live transactional emails.'
    };
  }

  async sendVerificationEmail({ to, name, code, verificationToken }) {
    const gatewayBase = (config.gatewayPublicUrl || 'http://localhost:4000').replace(/\/$/, '');
    const verificationUrl = `${gatewayBase}/api/v1/auth/verify-email-link?token=${encodeURIComponent(verificationToken)}`;
    const safeName = name || 'Traveler';

    const subject = 'Verify your TRAVEL GO account';
    const text = [
      `Hello ${safeName},`,
      '',
      `Your TRAVEL GO verification code is: ${code}`,
      '',
      `Or verify directly via link: ${verificationUrl}`,
      '',
      'This code expires in 15 minutes.'
    ].join('\n');

    const html = `
      <div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:12px;">
        <h2 style="color:#0f4c81;margin-top:0;">Verify Your TRAVEL GO Account</h2>
        <p>Hello <strong>${safeName}</strong>,</p>
        <p>Use the 6-digit verification code below to activate your account:</p>
        <div style="font-size:28px;font-weight:bold;letter-spacing:6px;background:#f1f5f9;padding:16px;text-align:center;border-radius:8px;color:#0a2540;margin:16px 0;">
          ${code}
        </div>
        <p>Or click the button below to verify immediately:</p>
        <p style="text-align:center;margin:20px 0;">
          <a href="${verificationUrl}" style="background:#0f4c81;color:#ffffff;padding:12px 24px;border-radius:8px;text-decoration:none;font-weight:bold;">
            Verify Email Address
          </a>
        </p>
        <p style="font-size:12px;color:#64748b;">This code expires in 15 minutes. If you did not create a TRAVEL GO account, ignore this email.</p>
      </div>
    `;

    return this.sendEmail({ to, subject, html, text });
  }

  async sendPasswordResetEmail({ to, name, code }) {
    const safeName = name || 'Traveler';
    const subject = 'TRAVEL GO Password Reset Code';
    const text = [
      `Hello ${safeName},`,
      '',
      `Your TRAVEL GO password reset code is: ${code}`,
      '',
      'Enter this code in the app to choose a new password. It expires in 15 minutes.'
    ].join('\n');

    const html = `
      <div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:12px;">
        <h2 style="color:#0f4c81;margin-top:0;">Password Reset Request</h2>
        <p>Hello <strong>${safeName}</strong>,</p>
        <p>Use the 6-digit reset code below inside the TRAVEL GO app to set a new password:</p>
        <div style="font-size:28px;font-weight:bold;letter-spacing:6px;background:#f1f5f9;padding:16px;text-align:center;border-radius:8px;color:#0a2540;margin:16px 0;">
          ${code}
        </div>
        <p style="font-size:12px;color:#64748b;">This code expires in 15 minutes. If you did not request a reset, ignore this email.</p>
      </div>
    `;

    return this.sendEmail({ to, subject, html, text });
  }

  async sendAccountStatusEmail({ to, name, status, reason = '' }) {
    const safeName = name || 'Traveler';
    const subject = `TRAVEL GO Account Status Update: ${status}`;
    const text = `Hello ${safeName},\n\nYour TRAVEL GO account status has been updated to: ${status}.${reason ? `\nReason: ${reason}` : ''}`;
    const html = `
      <div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:12px;">
        <h2 style="color:#0f4c81;margin-top:0;">Account Status Update</h2>
        <p>Hello <strong>${safeName}</strong>,</p>
        <p>Your TRAVEL GO account status is now: <strong>${status}</strong>.</p>
        ${reason ? `<p><strong>Details:</strong> ${reason}</p>` : ''}
      </div>
    `;
    return this.sendEmail({ to, subject, html, text });
  }

  async sendSupportNotificationEmail({ to, ticket }) {
    const safeSubject = ticket?.subject || 'New Support Message';
    const subject = `[TRAVEL GO Contact] ${ticket?.ticketNumber || ''}: ${safeSubject}`;
    const text = [
      `Ticket: ${ticket?.ticketNumber || 'N/A'}`,
      `From: ${ticket?.customerName || 'Visitor'} <${ticket?.customerEmail || 'no-email'}>`,
      `Category: ${ticket?.category || 'contact'}`,
      ticket?.bookingReference ? `Booking Reference: ${ticket.bookingReference}` : '',
      '',
      ticket?.description || ''
    ]
      .filter(Boolean)
      .join('\n');

    const html = `
      <div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:12px;">
        <h2 style="color:#0f4c81;margin-top:0;">New Customer Contact Message</h2>
        <p><strong>Ticket:</strong> ${ticket?.ticketNumber || 'N/A'}</p>
        <p><strong>From:</strong> ${ticket?.customerName || 'Visitor'} (${ticket?.customerEmail || 'N/A'})</p>
        <p><strong>Category:</strong> ${ticket?.category || 'contact'}</p>
        ${ticket?.bookingReference ? `<p><strong>Booking Ref:</strong> ${ticket.bookingReference}</p>` : ''}
        <p><strong>Subject:</strong> ${safeSubject}</p>
        <div style="background:#f8fafc;padding:14px;border-radius:8px;border:1px solid #e2e8f0;white-space:pre-wrap;">${ticket?.description || ''}</div>
      </div>
    `;
    return this.sendEmail({ to, subject, html, text });
  }
}
